import type { NextFunction, Request, Response } from 'express';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  businesses,
  businessMemberships,
  users,
  type MembershipRole,
} from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifyDemoSessionToken } from '../lib/crypto.ts';
import { canPerformAction, type TenantAction } from '../lib/tenant.ts';
import { appLogger } from '../lib/logger.ts';
import { recordAuditLog } from '../db/audit.ts';

export interface TenantContext {
  userId: string;
  authUid: string;
  displayName: string;
  email: string;
  businessId: string;
  businessSlug: string;
  businessName: string;
  isDemoBusiness: boolean;
  role: MembershipRole;
  authMethod: 'firebase' | 'demo';
}

export interface AuthRequest extends Request {
  tenant?: TenantContext;
}

function slugifyClinicName(seed: string): string {
  const base = seed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const suffix = Math.random().toString(36).slice(2, 7);
  return `${base || 'clinic'}-${suffix}`;
}

async function resolveOrProvisionFirebaseTenant(
  authUid: string,
  email: string,
  displayName: string
): Promise<TenantContext | null> {
  const safeEmail = email.trim().toLowerCase();
  const safeName = displayName.trim() || 'Clinic Owner';

  // Upsert user by authUid or adopt an invited user matching email
  const [existingByUid] = await db
    .select()
    .from(users)
    .where(eq(users.authUid, authUid))
    .limit(1);

  let userRow = existingByUid;

  if (!userRow) {
    const [existingByEmail] = await db
      .select()
      .from(users)
      .where(eq(users.email, safeEmail))
      .limit(1);

    if (existingByEmail) {
      const [updated] = await db
        .update(users)
        .set({ authUid, displayName: safeName })
        .where(eq(users.id, existingByEmail.id))
        .returning();
      userRow = updated;
    } else {
      const [inserted] = await db
        .insert(users)
        .values({
          authUid,
          email: safeEmail,
          displayName: safeName,
        })
        .onConflictDoUpdate({
          target: users.authUid,
          set: { email: safeEmail, displayName: safeName },
        })
        .returning();
      userRow = inserted;
    }
  }

  const memberships = await db
    .select({
      membershipId: businessMemberships.id,
      role: businessMemberships.role,
      status: businessMemberships.status,
      businessId: businesses.id,
      businessSlug: businesses.slug,
      businessName: businesses.name,
      isDemo: businesses.isDemo,
    })
    .from(businessMemberships)
    .innerJoin(businesses, eq(businessMemberships.businessId, businesses.id))
    .where(
      and(
        eq(businessMemberships.userId, userRow.id),
        eq(businessMemberships.status, 'ACTIVE')
      )
    )
    .limit(1);

  if (memberships.length > 0) {
    const m = memberships[0];
    return {
      userId: userRow.id,
      authUid: userRow.authUid,
      displayName: userRow.displayName,
      email: userRow.email,
      businessId: m.businessId,
      businessSlug: m.businessSlug,
      businessName: m.businessName,
      isDemoBusiness: m.isDemo,
      role: m.role,
      authMethod: 'firebase',
    };
  }

  // First-time Google Sign-In user without an existing clinic invite:
  // provision their own strictly isolated clinic workspace as OWNER.
  const [createdBusiness] = await db
    .insert(businesses)
    .values({
      slug: slugifyClinicName(safeName),
      name: `${safeName}'s Clinic (Workspace)`,
      businessType: 'clinic',
      grievanceContactName: safeName,
      grievanceContactEmail: safeEmail,
      isDemo: false,
    })
    .returning();

  await db.insert(businessMemberships).values({
    businessId: createdBusiness.id,
    userId: userRow.id,
    role: 'OWNER',
    status: 'ACTIVE',
  });

  await recordAuditLog({
    businessId: createdBusiness.id,
    actorUserId: userRow.id,
    actorRole: 'OWNER',
    action: 'BUSINESS_WORKSPACE_CREATED',
    resourceType: 'business',
    resourceId: createdBusiness.id,
    outcome: 'SUCCESS',
    metadata: { authMethod: 'firebase' },
  });

  return {
    userId: userRow.id,
    authUid: userRow.authUid,
    displayName: userRow.displayName,
    email: userRow.email,
    businessId: createdBusiness.id,
    businessSlug: createdBusiness.slug,
    businessName: createdBusiness.name,
    isDemoBusiness: createdBusiness.isDemo,
    role: 'OWNER',
    authMethod: 'firebase',
  };
}

async function resolveDemoTenant(token: string): Promise<TenantContext | null> {
  const payload = verifyDemoSessionToken(token);
  if (!payload) return null;

  const rows = await db
    .select({
      userId: users.id,
      authUid: users.authUid,
      displayName: users.displayName,
      email: users.email,
      role: businessMemberships.role,
      status: businessMemberships.status,
      businessId: businesses.id,
      businessSlug: businesses.slug,
      businessName: businesses.name,
      isDemo: businesses.isDemo,
    })
    .from(users)
    .innerJoin(businessMemberships, eq(businessMemberships.userId, users.id))
    .innerJoin(businesses, eq(businessMemberships.businessId, businesses.id))
    .where(
      and(
        eq(users.authUid, payload.sub),
        eq(businessMemberships.businessId, payload.businessId),
        eq(businessMemberships.status, 'ACTIVE'),
        eq(businesses.isDemo, true)
      )
    )
    .limit(1);

  if (rows.length === 0) return null;

  const row = rows[0];
  return {
    userId: row.userId,
    authUid: row.authUid,
    displayName: row.displayName,
    email: row.email,
    businessId: row.businessId,
    businessSlug: row.businessSlug,
    businessName: row.businessName,
    isDemoBusiness: row.isDemo,
    role: row.role,
    authMethod: 'demo',
  };
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: missing bearer token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: empty bearer token' });
    return;
  }

  try {
    if (token.startsWith('demo.')) {
      const demoTenant = await resolveDemoTenant(token);
      if (!demoTenant) {
        res.status(401).json({ error: 'Unauthorized: invalid or expired session' });
        return;
      }
      req.tenant = demoTenant;
      next();
      return;
    }

    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email) {
      res.status(401).json({ error: 'Unauthorized: account email is required' });
      return;
    }

    const tenant = await resolveOrProvisionFirebaseTenant(
      decoded.uid,
      decoded.email,
      decoded.name || decoded.email.split('@')[0]
    );
    if (!tenant) {
      res.status(403).json({ error: 'Forbidden: no active business membership' });
      return;
    }

    req.tenant = tenant;
    next();
  } catch (error) {
    appLogger.warn('auth_verification_failed', {
      reason: error instanceof Error ? error.name : 'UnknownError',
    });
    res.status(401).json({ error: 'Unauthorized: invalid authentication token' });
  }
}

export function requireAction(action: TenantAction) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    if (!req.tenant) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (!canPerformAction(req.tenant.role, action)) {
      await recordAuditLog({
        businessId: req.tenant.businessId,
        actorUserId: req.tenant.userId,
        actorRole: req.tenant.role,
        action: 'ROLE_ACTION_DENIED',
        resourceType: action.split(':')[0] || 'workspace',
        resourceId: req.tenant.businessId,
        outcome: 'DENIED',
        metadata: { attemptedAction: action },
      }).catch(() => {});

      res.status(403).json({
        error: 'Forbidden: your role does not have permission for this action',
        requiredRole: 'OWNER',
      });
      return;
    }
    next();
  };
}
