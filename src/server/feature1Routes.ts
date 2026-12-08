import { Router, type Response } from 'express';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import { businesses, businessMemberships, users } from '../db/schema.ts';
import { DEMO_ACCOUNTS, ensureDemoClinicsSeeded } from '../db/seed.ts';
import {
  attemptDeleteAuditLog,
  listAuditLogsForBusiness,
  recordAuditLog,
} from '../db/audit.ts';
import { signDemoSessionToken } from '../lib/crypto.ts';
import { appLogger } from '../lib/logger.ts';
import {
  AuditRetentionError,
  canPerformAction,
  MIN_AUDIT_RETENTION_DAYS,
} from '../lib/tenant.ts';
import { requireAction, requireAuth, type AuthRequest } from '../middleware/auth.ts';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const demoLoginSchema = z.object({
  accountKey: z.enum(['arogya-owner', 'arogya-staff', 'narmada-owner', 'narmada-staff']),
});

const updateBusinessSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  grievanceContactName: z.string().trim().min(2).max(120).optional(),
  grievanceContactEmail: z.string().trim().email().max(160).optional(),
  grievanceContactPhone: z.string().trim().max(40).nullable().optional(),
  addressLine: z.string().trim().max(240).nullable().optional(),
});

const createMemberSchema = z.object({
  email: z.string().trim().email().max(160),
  displayName: z.string().trim().min(2).max(100),
  role: z.enum(['OWNER', 'STAFF']),
});

const updateMemberSchema = z.object({
  role: z.enum(['OWNER', 'STAFF']).optional(),
  status: z.enum(['ACTIVE', 'REVOKED']).optional(),
});

function buildPermissionsSummary(role: 'OWNER' | 'STAFF') {
  return {
    canUpdateBusiness: canPerformAction(role, 'business:update'),
    canManageMembers: canPerformAction(role, 'members:manage'),
    canReadAuditLogs: canPerformAction(role, 'audit:read'),
    canPublishNotices: canPerformAction(role, 'notice:publish'),
    canDeleteInventory: canPerformAction(role, 'inventory:delete'),
    canManageBreaches: canPerformAction(role, 'breach:manage'),
  };
}

async function handleCrossTenantDenial(
  req: AuthRequest,
  res: Response,
  resourceType: string,
  attemptedResourceId: string
): Promise<void> {
  if (req.tenant) {
    await recordAuditLog({
      businessId: req.tenant.businessId,
      actorUserId: req.tenant.userId,
      actorRole: req.tenant.role,
      action: 'CROSS_TENANT_ACCESS_DENIED',
      resourceType,
      resourceId: attemptedResourceId,
      outcome: 'DENIED',
      metadata: { path: req.path, method: req.method },
    }).catch(() => {});

    appLogger.warn('cross_tenant_access_denied', {
      actorBusinessId: req.tenant.businessId,
      resourceType,
      attemptedResourceId,
    });
  }

  res.status(403).json({
    error: 'Forbidden: resource belongs to another business',
  });
}

export function createFeature1Router(): Router {
  const router = Router();

  // List synthetic demo accounts for preview & isolation testing
  router.get('/auth/demo-accounts', async (_req, res) => {
    try {
      await ensureDemoClinicsSeeded();
      res.json({
        accounts: DEMO_ACCOUNTS.map((a) => ({
          key: a.key,
          displayName: a.displayName,
          role: a.role,
          businessSlug: a.businessSlug,
          businessName: a.businessName,
          cityLabel: a.cityLabel,
        })),
      });
    } catch (error) {
      appLogger.error('demo_accounts_fetch_failed', {
        reason: error instanceof Error ? error.name : 'UnknownError',
      });
      res.status(500).json({ error: 'Failed to load demo clinic workspaces' });
    }
  });

  // Sign into a fake demo clinic account (returns server-signed in-memory bearer token)
  router.post('/auth/demo-login', async (req, res) => {
    const parsed = demoLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid demo account selection' });
      return;
    }

    try {
      await ensureDemoClinicsSeeded();
      const spec = DEMO_ACCOUNTS.find((a) => a.key === parsed.data.accountKey);
      if (!spec) {
        res.status(404).json({ error: 'Demo account not found' });
        return;
      }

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
            eq(users.authUid, spec.authUid),
            eq(businesses.slug, spec.businessSlug),
            eq(businesses.isDemo, true)
          )
        )
        .limit(1);

      if (rows.length === 0 || rows[0].status !== 'ACTIVE') {
        res.status(403).json({ error: 'Account membership is not active' });
        return;
      }

      const acct = rows[0];
      const token = signDemoSessionToken({
        sub: acct.authUid,
        businessId: acct.businessId,
        role: acct.role,
      });

      await recordAuditLog({
        businessId: acct.businessId,
        actorUserId: acct.userId,
        actorRole: acct.role,
        action: 'USER_LOGIN_DEMO',
        resourceType: 'session',
        resourceId: acct.userId,
        outcome: 'SUCCESS',
        metadata: { authMethod: 'demo' },
      });

      appLogger.info('user_login_success', {
        businessId: acct.businessId,
        role: acct.role,
        authMethod: 'demo',
      });

      res.json({
        token,
        session: {
          userId: acct.userId,
          displayName: acct.displayName,
          email: acct.email,
          role: acct.role,
          businessId: acct.businessId,
          businessSlug: acct.businessSlug,
          businessName: acct.businessName,
          isDemoBusiness: acct.isDemo,
          authMethod: 'demo',
          permissions: buildPermissionsSummary(acct.role),
        },
      });
    } catch (error) {
      appLogger.error('demo_login_failed', {
        reason: error instanceof Error ? error.name : 'UnknownError',
      });
      res.status(500).json({ error: 'Sign-in failed. Please try again.' });
    }
  });

  // Current authenticated session + clinic profile
  router.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
    const tenant = req.tenant!;
    try {
      const [business] = await db
        .select()
        .from(businesses)
        .where(eq(businesses.id, tenant.businessId))
        .limit(1);

      if (!business) {
        res.status(404).json({ error: 'Business workspace not found' });
        return;
      }

      res.json({
        session: {
          userId: tenant.userId,
          displayName: tenant.displayName,
          email: tenant.email,
          role: tenant.role,
          businessId: tenant.businessId,
          businessSlug: tenant.businessSlug,
          businessName: tenant.businessName,
          isDemoBusiness: tenant.isDemoBusiness,
          authMethod: tenant.authMethod,
          permissions: buildPermissionsSummary(tenant.role),
        },
        business,
      });
    } catch (error) {
      appLogger.error('auth_me_failed', {
        businessId: tenant.businessId,
        reason: error instanceof Error ? error.name : 'UnknownError',
      });
      res.status(500).json({ error: 'Failed to load workspace session' });
    }
  });

  // Explicit logout audit trail
  router.post('/auth/logout', requireAuth, async (req: AuthRequest, res) => {
    const tenant = req.tenant!;
    await recordAuditLog({
      businessId: tenant.businessId,
      actorUserId: tenant.userId,
      actorRole: tenant.role,
      action: 'USER_LOGOUT',
      resourceType: 'session',
      resourceId: tenant.userId,
      outcome: 'SUCCESS',
      metadata: { authMethod: tenant.authMethod },
    }).catch(() => {});

    res.json({ ok: true });
  });

  // Read authenticated user's own business
  router.get(
    '/business',
    requireAuth,
    requireAction('business:read'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      try {
        const [business] = await db
          .select()
          .from(businesses)
          .where(eq(businesses.id, tenant.businessId))
          .limit(1);

        if (!business) {
          res.status(404).json({ error: 'Business not found' });
          return;
        }
        res.json({ business });
      } catch (error) {
        appLogger.error('business_read_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to load business profile' });
      }
    }
  );

  // Direct business lookup by ID (strictly rejects cross-business access)
  router.get(
    '/businesses/:businessId',
    requireAuth,
    requireAction('business:read'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      const targetBusinessId = req.params.businessId;
      if (!UUID_REGEX.test(targetBusinessId)) {
        res.status(400).json({ error: 'Invalid business ID format' });
        return;
      }

      if (targetBusinessId !== tenant.businessId) {
        await handleCrossTenantDenial(req, res, 'business', targetBusinessId);
        return;
      }

      const [business] = await db
        .select()
        .from(businesses)
        .where(eq(businesses.id, tenant.businessId))
        .limit(1);

      res.json({ business });
    }
  );

  // Update business profile (OWNER only)
  const updateBusinessHandler = async (req: AuthRequest, res: Response) => {
    const tenant = req.tenant!;
    const paramBusinessId = req.params.businessId;
    if (paramBusinessId) {
      if (!UUID_REGEX.test(paramBusinessId)) {
        res.status(400).json({ error: 'Invalid business ID format' });
        return;
      }
      if (paramBusinessId !== tenant.businessId) {
        await handleCrossTenantDenial(req, res, 'business', paramBusinessId);
        return;
      }
    }

    const parsed = updateBusinessSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Validation failed',
        issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
      return;
    }

    try {
      const [updated] = await db
        .update(businesses)
        .set({
          ...parsed.data,
          updatedAt: new Date(),
        })
        .where(eq(businesses.id, tenant.businessId))
        .returning();

      await recordAuditLog({
        businessId: tenant.businessId,
        actorUserId: tenant.userId,
        actorRole: tenant.role,
        action: 'BUSINESS_PROFILE_UPDATED',
        resourceType: 'business',
        resourceId: tenant.businessId,
        outcome: 'SUCCESS',
        metadata: { updatedFields: Object.keys(parsed.data) },
      });

      res.json({ business: updated });
    } catch (error) {
      appLogger.error('business_update_failed', {
        businessId: tenant.businessId,
        reason: error instanceof Error ? error.name : 'UnknownError',
      });
      res.status(500).json({ error: 'Failed to update business profile' });
    }
  };

  router.patch(
    '/business',
    requireAuth,
    requireAction('business:update'),
    updateBusinessHandler
  );

  router.patch(
    '/businesses/:businessId',
    requireAuth,
    requireAction('business:update'),
    updateBusinessHandler
  );

  // List members belonging strictly to the authenticated business
  router.get(
    '/members',
    requireAuth,
    requireAction('members:read'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      const requestedBusinessId =
        typeof req.query.businessId === 'string' ? req.query.businessId : undefined;
      if (requestedBusinessId && requestedBusinessId !== tenant.businessId) {
        await handleCrossTenantDenial(req, res, 'business_memberships', requestedBusinessId);
        return;
      }

      try {
        const rows = await db
          .select({
            id: businessMemberships.id,
            businessId: businessMemberships.businessId,
            userId: users.id,
            displayName: users.displayName,
            email: users.email,
            role: businessMemberships.role,
            status: businessMemberships.status,
            createdAt: businessMemberships.createdAt,
          })
          .from(businessMemberships)
          .innerJoin(users, eq(businessMemberships.userId, users.id))
          .where(eq(businessMemberships.businessId, tenant.businessId))
          .orderBy(asc(businessMemberships.createdAt));

        res.json({ members: rows });
      } catch (error) {
        appLogger.error('members_list_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to load team members' });
      }
    }
  );

  // Invite / add a member (OWNER only, strictly scoped to tenant.businessId)
  router.post(
    '/members',
    requireAuth,
    requireAction('members:manage'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      // Reject explicit cross-tenant businessId injection attempts in payload
      if (
        typeof req.body?.businessId === 'string' &&
        req.body.businessId !== tenant.businessId
      ) {
        await handleCrossTenantDenial(req, res, 'business_memberships', req.body.businessId);
        return;
      }

      const parsed = createMemberSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Please enter a valid name, email, and role.',
          issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        });
        return;
      }

      const normalizedEmail = parsed.data.email.toLowerCase();

      try {
        let [userRow] = await db
          .select()
          .from(users)
          .where(eq(users.email, normalizedEmail))
          .limit(1);

        if (!userRow) {
          const [inserted] = await db
            .insert(users)
            .values({
              authUid: `invited:${tenant.businessId}:${normalizedEmail}`,
              email: normalizedEmail,
              displayName: parsed.data.displayName,
            })
            .returning();
          userRow = inserted;
        }

        const [existingMembership] = await db
          .select()
          .from(businessMemberships)
          .where(
            and(
              eq(businessMemberships.businessId, tenant.businessId),
              eq(businessMemberships.userId, userRow.id)
            )
          )
          .limit(1);

        let membership;
        if (existingMembership) {
          const [updated] = await db
            .update(businessMemberships)
            .set({ role: parsed.data.role, status: 'ACTIVE' })
            .where(
              and(
                eq(businessMemberships.id, existingMembership.id),
                eq(businessMemberships.businessId, tenant.businessId)
              )
            )
            .returning();
          membership = updated;
        } else {
          const [created] = await db
            .insert(businessMemberships)
            .values({
              businessId: tenant.businessId,
              userId: userRow.id,
              role: parsed.data.role,
              status: 'ACTIVE',
            })
            .returning();
          membership = created;
        }

        await recordAuditLog({
          businessId: tenant.businessId,
          actorUserId: tenant.userId,
          actorRole: tenant.role,
          action: 'TEAM_MEMBER_ADDED',
          resourceType: 'business_membership',
          resourceId: membership.id,
          outcome: 'SUCCESS',
          metadata: { assignedRole: membership.role },
        });

        res.status(201).json({
          member: {
            id: membership.id,
            businessId: membership.businessId,
            userId: userRow.id,
            displayName: userRow.displayName,
            email: userRow.email,
            role: membership.role,
            status: membership.status,
            createdAt: membership.createdAt,
          },
        });
      } catch (error) {
        appLogger.error('member_add_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to add team member' });
      }
    }
  );

  // Update member role or status (OWNER only, cross-business strictly denied)
  router.patch(
    '/members/:memberId',
    requireAuth,
    requireAction('members:manage'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      const memberId = req.params.memberId;
      if (!UUID_REGEX.test(memberId)) {
        res.status(400).json({ error: 'Invalid member ID format' });
        return;
      }

      const parsed = updateMemberSchema.safeParse(req.body);
      if (!parsed.success || (!parsed.data.role && !parsed.data.status)) {
        res.status(400).json({ error: 'Provide role or status to update' });
        return;
      }

      try {
        const [target] = await db
          .select()
          .from(businessMemberships)
          .where(eq(businessMemberships.id, memberId))
          .limit(1);

        if (!target) {
          res.status(404).json({ error: 'Team member not found' });
          return;
        }

        if (target.businessId !== tenant.businessId) {
          await handleCrossTenantDenial(req, res, 'business_membership', memberId);
          return;
        }

        // Prevent demoting or revoking the last active OWNER of the business
        const wouldRemoveOwner =
          target.role === 'OWNER' &&
          target.status === 'ACTIVE' &&
          (parsed.data.role === 'STAFF' || parsed.data.status === 'REVOKED');

        if (wouldRemoveOwner) {
          const activeOwners = await db
            .select({ id: businessMemberships.id })
            .from(businessMemberships)
            .where(
              and(
                eq(businessMemberships.businessId, tenant.businessId),
                eq(businessMemberships.role, 'OWNER'),
                eq(businessMemberships.status, 'ACTIVE')
              )
            );

          if (activeOwners.length <= 1) {
            res.status(409).json({
              error: 'Cannot demote or revoke the only active owner of this business',
            });
            return;
          }
        }

        const [updated] = await db
          .update(businessMemberships)
          .set({
            ...(parsed.data.role ? { role: parsed.data.role } : {}),
            ...(parsed.data.status ? { status: parsed.data.status } : {}),
          })
          .where(
            and(
              eq(businessMemberships.id, memberId),
              eq(businessMemberships.businessId, tenant.businessId)
            )
          )
          .returning();

        await recordAuditLog({
          businessId: tenant.businessId,
          actorUserId: tenant.userId,
          actorRole: tenant.role,
          action: 'TEAM_MEMBER_UPDATED',
          resourceType: 'business_membership',
          resourceId: updated.id,
          outcome: 'SUCCESS',
          metadata: { role: updated.role, status: updated.status },
        });

        res.json({ member: updated });
      } catch (error) {
        appLogger.error('member_update_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to update team member' });
      }
    }
  );

  // Remove member (OWNER only, cross-business strictly denied)
  router.delete(
    '/members/:memberId',
    requireAuth,
    requireAction('members:manage'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      const memberId = req.params.memberId;
      if (!UUID_REGEX.test(memberId)) {
        res.status(400).json({ error: 'Invalid member ID format' });
        return;
      }

      try {
        const [target] = await db
          .select()
          .from(businessMemberships)
          .where(eq(businessMemberships.id, memberId))
          .limit(1);

        if (!target) {
          res.status(404).json({ error: 'Team member not found' });
          return;
        }

        if (target.businessId !== tenant.businessId) {
          await handleCrossTenantDenial(req, res, 'business_membership', memberId);
          return;
        }

        if (target.role === 'OWNER' && target.status === 'ACTIVE') {
          const activeOwners = await db
            .select({ id: businessMemberships.id })
            .from(businessMemberships)
            .where(
              and(
                eq(businessMemberships.businessId, tenant.businessId),
                eq(businessMemberships.role, 'OWNER'),
                eq(businessMemberships.status, 'ACTIVE')
              )
            );
          if (activeOwners.length <= 1) {
            res.status(409).json({
              error: 'Cannot remove the only active owner of this business',
            });
            return;
          }
        }

        await db
          .delete(businessMemberships)
          .where(
            and(
              eq(businessMemberships.id, memberId),
              eq(businessMemberships.businessId, tenant.businessId)
            )
          );

        await recordAuditLog({
          businessId: tenant.businessId,
          actorUserId: tenant.userId,
          actorRole: tenant.role,
          action: 'TEAM_MEMBER_REMOVED',
          resourceType: 'business_membership',
          resourceId: memberId,
          outcome: 'SUCCESS',
          metadata: {},
        });

        res.json({ deleted: true });
      } catch (error) {
        appLogger.error('member_delete_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to remove team member' });
      }
    }
  );

  // Audit logs (OWNER only, strictly scoped to tenant.businessId, minimum 1-year retention)
  router.get(
    '/audit-logs',
    requireAuth,
    requireAction('audit:read'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      const requestedBusinessId =
        typeof req.query.businessId === 'string' ? req.query.businessId : undefined;
      if (requestedBusinessId && requestedBusinessId !== tenant.businessId) {
        await handleCrossTenantDenial(req, res, 'audit_logs', requestedBusinessId);
        return;
      }

      const limit = Number(req.query.limit ?? 50);
      try {
        const logs = await listAuditLogsForBusiness(
          tenant.businessId,
          Number.isFinite(limit) ? limit : 50
        );
        res.json({
          retentionPolicyDays: MIN_AUDIT_RETENTION_DAYS,
          logs,
        });
      } catch (error) {
        appLogger.error('audit_logs_list_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to load audit logs' });
      }
    }
  );

  // Enforce 1-year immutability on audit log deletion attempts
  router.delete(
    '/audit-logs/:auditId',
    requireAuth,
    requireAction('audit:read'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      const auditId = req.params.auditId;
      if (!UUID_REGEX.test(auditId)) {
        res.status(400).json({ error: 'Invalid audit log ID format' });
        return;
      }

      try {
        const result = await attemptDeleteAuditLog(tenant.businessId, auditId);
        if (!result.deleted) {
          res.status(404).json({ error: 'Audit log entry not found' });
          return;
        }
        res.json({ deleted: true });
      } catch (error) {
        if (error instanceof AuditRetentionError) {
          res.status(403).json({ error: error.message });
          return;
        }
        appLogger.error('audit_delete_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to process audit log request' });
      }
    }
  );

  return router;
}
