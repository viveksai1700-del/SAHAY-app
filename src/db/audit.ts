import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { auditLogs, type AuditOutcome } from './schema.ts';
import { sanitizeLogPayload } from '../lib/logger.ts';
import { AuditRetentionError, canDeleteAuditLog, computeAuditRetainUntil } from '../lib/tenant.ts';

export interface RecordAuditInput {
  businessId: string;
  actorUserId?: string | null;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  outcome: AuditOutcome;
  metadata?: Record<string, unknown>;
}

export async function recordAuditLog(input: RecordAuditInput) {
  const now = new Date();
  const retainUntil = computeAuditRetainUntil(now);
  const safeMetadata = (sanitizeLogPayload(input.metadata ?? {}) ?? {}) as Record<string, unknown>;

  try {
    const [inserted] = await db
      .insert(auditLogs)
      .values({
        businessId: input.businessId,
        actorUserId: input.actorUserId ?? null,
        actorRole: input.actorRole,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        outcome: input.outcome,
        metadataSafeJson: safeMetadata,
        createdAt: now,
        retainUntil,
      })
      .returning();

    return inserted;
  } catch (error) {
    throw new Error('Failed to write audit log entry.', { cause: error });
  }
}

export async function listAuditLogsForBusiness(businessId: string, limit = 50) {
  const safeLimit = Math.min(Math.max(limit, 1), 200);
  try {
    return await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.businessId, businessId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(safeLimit);
  } catch (error) {
    throw new Error('Failed to load audit logs.', { cause: error });
  }
}

export async function attemptDeleteAuditLog(businessId: string, auditLogId: string) {
  const [existing] = await db
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.id, auditLogId), eq(auditLogs.businessId, businessId)))
    .limit(1);

  if (!existing) {
    return { deleted: false, reason: 'NOT_FOUND' as const };
  }

  if (!canDeleteAuditLog(existing.retainUntil, new Date())) {
    throw new AuditRetentionError();
  }

  await db
    .delete(auditLogs)
    .where(and(eq(auditLogs.id, auditLogId), eq(auditLogs.businessId, businessId)));

  return { deleted: true as const };
}
