import type { MembershipRole } from '../db/schema.ts';

export const MIN_AUDIT_RETENTION_DAYS = 365;

export type TenantAction =
  | 'business:read'
  | 'business:update'
  | 'members:read'
  | 'members:manage'
  | 'audit:read'
  | 'inventory:read'
  | 'inventory:write'
  | 'inventory:delete'
  | 'notice:read'
  | 'notice:draft'
  | 'notice:publish'
  | 'consent:read'
  | 'consent:record'
  | 'request:read'
  | 'request:manage'
  | 'breach:read'
  | 'breach:create'
  | 'breach:manage';

const ROLE_PERMISSIONS: Record<MembershipRole, ReadonlySet<TenantAction>> = {
  OWNER: new Set<TenantAction>([
    'business:read',
    'business:update',
    'members:read',
    'members:manage',
    'audit:read',
    'inventory:read',
    'inventory:write',
    'inventory:delete',
    'notice:read',
    'notice:draft',
    'notice:publish',
    'consent:read',
    'consent:record',
    'request:read',
    'request:manage',
    'breach:read',
    'breach:create',
    'breach:manage',
  ]),
  STAFF: new Set<TenantAction>([
    'business:read',
    'members:read',
    'inventory:read',
    'inventory:write',
    'notice:read',
    'consent:read',
    'consent:record',
    'request:read',
    'request:manage',
    'breach:read',
    'breach:create',
  ]),
};

export function canPerformAction(role: MembershipRole, action: TenantAction): boolean {
  return ROLE_PERMISSIONS[role].has(action);
}

export class CrossTenantAccessError extends Error {
  public readonly statusCode = 403;
  constructor(message = 'Access denied: resource belongs to another business') {
    super(message);
    this.name = 'CrossTenantAccessError';
  }
}

export class AuditRetentionError extends Error {
  public readonly statusCode = 403;
  constructor(message = 'Audit logs cannot be deleted before their 1-year minimum retention period expires') {
    super(message);
    this.name = 'AuditRetentionError';
  }
}

export function assertSameBusiness(actorBusinessId: string, targetBusinessId: string): void {
  if (!actorBusinessId || !targetBusinessId || actorBusinessId !== targetBusinessId) {
    throw new CrossTenantAccessError();
  }
}

export function computeAuditRetainUntil(
  createdAt: Date = new Date(),
  retentionDays: number = MIN_AUDIT_RETENTION_DAYS
): Date {
  const safeDays = Math.max(MIN_AUDIT_RETENTION_DAYS, Math.floor(retentionDays));
  const ms = safeDays * 24 * 60 * 60 * 1000;
  return new Date(createdAt.getTime() + ms);
}

export function canDeleteAuditLog(retainUntil: Date, now: Date = new Date()): boolean {
  return now.getTime() >= retainUntil.getTime();
}
