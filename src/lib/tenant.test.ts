import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertSameBusiness,
  canDeleteAuditLog,
  canPerformAction,
  computeAuditRetainUntil,
  CrossTenantAccessError,
  MIN_AUDIT_RETENTION_DAYS,
} from './tenant';

test('RBAC separates Owner governance actions from Staff operational actions', () => {
  assert.equal(canPerformAction('OWNER', 'business:update'), true);
  assert.equal(canPerformAction('OWNER', 'members:manage'), true);
  assert.equal(canPerformAction('OWNER', 'audit:read'), true);
  assert.equal(canPerformAction('OWNER', 'notice:publish'), true);

  assert.equal(canPerformAction('STAFF', 'business:read'), true);
  assert.equal(canPerformAction('STAFF', 'members:read'), true);
  assert.equal(canPerformAction('STAFF', 'business:update'), false);
  assert.equal(canPerformAction('STAFF', 'members:manage'), false);
  assert.equal(canPerformAction('STAFF', 'audit:read'), false);
  assert.equal(canPerformAction('STAFF', 'notice:publish'), false);
});

test('assertSameBusiness throws CrossTenantAccessError across businesses', () => {
  assert.doesNotThrow(() => assertSameBusiness('biz-1', 'biz-1'));
  assert.throws(() => assertSameBusiness('biz-1', 'biz-2'), CrossTenantAccessError);
  assert.throws(() => assertSameBusiness('', 'biz-1'), CrossTenantAccessError);
});

test('Audit log retention enforces at least 365 days and blocks early deletion', () => {
  const created = new Date('2026-01-01T00:00:00.000Z');
  const retainUntil = computeAuditRetainUntil(created, 30); // Attempt shorter than 365 days
  const diffDays = (retainUntil.getTime() - created.getTime()) / (24 * 60 * 60 * 1000);

  assert.equal(diffDays, MIN_AUDIT_RETENTION_DAYS);
  assert.equal(canDeleteAuditLog(retainUntil, new Date('2026-12-31T23:59:59.000Z')), false);
  assert.equal(canDeleteAuditLog(retainUntil, new Date('2027-01-02T00:00:00.000Z')), true);
});
