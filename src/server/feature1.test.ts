import 'dotenv/config';
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApiApp } from './app';
import { pool } from '../db/index.ts';

let server: Server;
let baseUrl = '';

async function apiJson<T = Record<string, unknown>>(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, data };
}

before(async () => {
  const app = createApiApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await pool.end();
});

test('Feature 1: Unauthenticated and forged tokens are rejected with 401', async () => {
  const noToken = await apiJson('/api/business');
  assert.equal(noToken.status, 401);

  const badToken = await apiJson('/api/members', { token: 'demo.forged.signature' });
  assert.equal(badToken.status, 401);

  const noTokenAudit = await apiJson('/api/audit-logs');
  assert.equal(noTokenAudit.status, 401);
});

test('Feature 1: Strict cross-business isolation between Arogya Clinic and Narmada Dental', async () => {
  const arogyaLogin = await apiJson<{
    token: string;
    session: { businessId: string; businessSlug: string; role: string };
  }>('/api/auth/demo-login', {
    method: 'POST',
    body: { accountKey: 'arogya-owner' },
  });
  assert.equal(arogyaLogin.status, 200);
  const arogyaToken = arogyaLogin.data.token;
  const arogyaBizId = arogyaLogin.data.session.businessId;

  const narmadaLogin = await apiJson<{
    token: string;
    session: { businessId: string; businessSlug: string; role: string };
  }>('/api/auth/demo-login', {
    method: 'POST',
    body: { accountKey: 'narmada-owner' },
  });
  assert.equal(narmadaLogin.status, 200);
  const narmadaToken = narmadaLogin.data.token;
  const narmadaBizId = narmadaLogin.data.session.businessId;

  assert.notEqual(arogyaBizId, narmadaBizId);

  // Fetch Narmada's members so we have a real foreign member ID to attack
  const narmadaMembers = await apiJson<{
    members: { id: string; businessId: string; email: string }[];
  }>('/api/members', { token: narmadaToken });
  assert.equal(narmadaMembers.status, 200);
  assert.ok(narmadaMembers.data.members.length >= 1);
  assert.ok(narmadaMembers.data.members.every((m) => m.businessId === narmadaBizId));
  const foreignMemberId = narmadaMembers.data.members[0].id;

  // Arogya Owner sees ONLY Arogya members
  const arogyaMembers = await apiJson<{
    members: { id: string; businessId: string; email: string }[];
  }>('/api/members', { token: arogyaToken });
  assert.equal(arogyaMembers.status, 200);
  assert.ok(arogyaMembers.data.members.every((m) => m.businessId === arogyaBizId));

  // Cross-business GET business by foreign ID -> 403
  const crossBizGet = await apiJson(`/api/businesses/${narmadaBizId}`, { token: arogyaToken });
  assert.equal(crossBizGet.status, 403);

  // Cross-business PATCH business by foreign ID -> 403
  const crossBizPatch = await apiJson(`/api/businesses/${narmadaBizId}`, {
    method: 'PATCH',
    token: arogyaToken,
    body: { name: 'Hijacked Clinic Name' },
  });
  assert.equal(crossBizPatch.status, 403);

  // Cross-business query override on members & audit logs -> 403
  const crossMembersQuery = await apiJson(`/api/members?businessId=${narmadaBizId}`, {
    token: arogyaToken,
  });
  assert.equal(crossMembersQuery.status, 403);

  const crossAuditQuery = await apiJson(`/api/audit-logs?businessId=${narmadaBizId}`, {
    token: arogyaToken,
  });
  assert.equal(crossAuditQuery.status, 403);

  // Cross-business POST member with injected businessId -> 403
  const crossMemberPost = await apiJson('/api/members', {
    method: 'POST',
    token: arogyaToken,
    body: {
      businessId: narmadaBizId,
      displayName: 'Intruder Demo',
      email: 'intruder@example.invalid',
      role: 'OWNER',
    },
  });
  assert.equal(crossMemberPost.status, 403);

  // Cross-business PATCH & DELETE on foreign member ID -> 403
  const crossMemberPatch = await apiJson(`/api/members/${foreignMemberId}`, {
    method: 'PATCH',
    token: arogyaToken,
    body: { role: 'STAFF' },
  });
  assert.equal(crossMemberPatch.status, 403);

  const crossMemberDelete = await apiJson(`/api/members/${foreignMemberId}`, {
    method: 'DELETE',
    token: arogyaToken,
  });
  assert.equal(crossMemberDelete.status, 403);

  // Confirm cross-tenant denials were recorded in Arogya's audit log with 1-year retention
  const arogyaAudit = await apiJson<{
    retentionPolicyDays: number;
    logs: {
      id: string;
      businessId: string;
      action: string;
      outcome: string;
      createdAt: string;
      retainUntil: string;
      metadataSafeJson: Record<string, unknown>;
    }[];
  }>('/api/audit-logs', { token: arogyaToken });
  assert.equal(arogyaAudit.status, 200);
  assert.equal(arogyaAudit.data.retentionPolicyDays, 365);
  assert.ok(arogyaAudit.data.logs.every((l) => l.businessId === arogyaBizId));
  assert.ok(
    arogyaAudit.data.logs.some(
      (l) => l.action === 'CROSS_TENANT_ACCESS_DENIED' && l.outcome === 'DENIED'
    )
  );

  // Verify audit log deletion is blocked during 1-year retention period
  const latestAudit = arogyaAudit.data.logs[0];
  const createdMs = new Date(latestAudit.createdAt).getTime();
  const retainMs = new Date(latestAudit.retainUntil).getTime();
  assert.ok(retainMs - createdMs >= 365 * 24 * 60 * 60 * 1000 - 1000);

  const deleteAuditAttempt = await apiJson(`/api/audit-logs/${latestAudit.id}`, {
    method: 'DELETE',
    token: arogyaToken,
  });
  assert.equal(deleteAuditAttempt.status, 403);
});

test('Feature 1: Owner vs Staff role enforcement and member management lifecycle', async () => {
  const staffLogin = await apiJson<{ token: string; session: { role: string } }>(
    '/api/auth/demo-login',
    {
      method: 'POST',
      body: { accountKey: 'arogya-staff' },
    }
  );
  assert.equal(staffLogin.status, 200);
  assert.equal(staffLogin.data.session.role, 'STAFF');
  const staffToken = staffLogin.data.token;

  // Staff CAN read clinic & team
  const staffReadBiz = await apiJson('/api/business', { token: staffToken });
  assert.equal(staffReadBiz.status, 200);
  const staffReadMembers = await apiJson('/api/members', { token: staffToken });
  assert.equal(staffReadMembers.status, 200);

  // Staff CANNOT edit clinic profile, manage members, or view audit logs
  const staffPatchBiz = await apiJson('/api/business', {
    method: 'PATCH',
    token: staffToken,
    body: { name: 'Unauthorized Rename' },
  });
  assert.equal(staffPatchBiz.status, 403);

  const staffAddMember = await apiJson('/api/members', {
    method: 'POST',
    token: staffToken,
    body: {
      displayName: 'Unauthorized Staff',
      email: 'unauth.staff@arogya-demo.invalid',
      role: 'STAFF',
    },
  });
  assert.equal(staffAddMember.status, 403);

  const staffReadAudit = await apiJson('/api/audit-logs', { token: staffToken });
  assert.equal(staffReadAudit.status, 403);

  // Owner CAN add, update, and remove a fake team member strictly inside their own clinic
  const ownerLogin = await apiJson<{ token: string }>('/api/auth/demo-login', {
    method: 'POST',
    body: { accountKey: 'arogya-owner' },
  });
  const ownerToken = ownerLogin.data.token;

  const tempEmail = `temp.staff.${Date.now()}@arogya-demo.invalid`;
  const created = await apiJson<{ member: { id: string; role: string; email: string } }>(
    '/api/members',
    {
      method: 'POST',
      token: ownerToken,
      body: { displayName: 'Kavita Demo Staff', email: tempEmail, role: 'STAFF' },
    }
  );
  assert.equal(created.status, 201);
  assert.equal(created.data.member.role, 'STAFF');

  const updated = await apiJson<{ member: { id: string; role: string } }>(
    `/api/members/${created.data.member.id}`,
    {
      method: 'PATCH',
      token: ownerToken,
      body: { role: 'OWNER' },
    }
  );
  assert.equal(updated.status, 200);
  assert.equal(updated.data.member.role, 'OWNER');

  const removed = await apiJson<{ deleted: boolean }>(
    `/api/members/${created.data.member.id}`,
    {
      method: 'DELETE',
      token: ownerToken,
    }
  );
  assert.equal(removed.status, 200);
  assert.equal(removed.data.deleted, true);
});
