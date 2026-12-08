import 'dotenv/config';
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { eq, inArray } from 'drizzle-orm';
import { createApiApp } from './app';
import { db, pool } from '../db/index.ts';
import {
  breachIncidents,
  childParentalConsents,
  consentRecords,
  dataInventoryItems,
  dataPrincipals,
  noticeTranslations,
  noticeVersions,
  notices,
  principalRequests,
} from '../db/schema.ts';

let server: Server;
let baseUrl = '';

// Track temporary records created during tests so demo clinics remain tidy
const createdInventoryIds: string[] = [];
const createdRequestIds: string[] = [];
const createdBreachIds: string[] = [];
const createdPrincipalIds: string[] = [];
const createdNoticeVersionIds: string[] = [];
const restoreActiveNoticeVersionByNoticeId = new Map<string, string>();

interface LoginSession {
  token: string;
  businessId: string;
  businessSlug: string;
  role: string;
}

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

async function loginDemo(
  accountKey: 'arogya-owner' | 'arogya-staff' | 'narmada-owner' | 'narmada-staff'
): Promise<LoginSession> {
  const res = await apiJson<{
    token: string;
    session: { businessId: string; businessSlug: string; role: string };
  }>('/api/auth/demo-login', {
    method: 'POST',
    body: { accountKey },
  });
  assert.equal(res.status, 200);
  return {
    token: res.data.token,
    businessId: res.data.session.businessId,
    businessSlug: res.data.session.businessSlug,
    role: res.data.session.role,
  };
}

before(async () => {
  const app = createApiApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  // Clean up test-created records so seeded demo clinics remain spotless
  try {
    if (createdPrincipalIds.length > 0) {
      await db
        .delete(consentRecords)
        .where(inArray(consentRecords.dataPrincipalId, createdPrincipalIds));
      await db
        .delete(childParentalConsents)
        .where(inArray(childParentalConsents.dataPrincipalId, createdPrincipalIds));
      await db
        .delete(dataPrincipals)
        .where(inArray(dataPrincipals.id, createdPrincipalIds));
    }
    for (const [noticeId, origVersionId] of restoreActiveNoticeVersionByNoticeId.entries()) {
      await db
        .update(notices)
        .set({ activeVersionId: origVersionId })
        .where(eq(notices.id, noticeId));
      await db
        .update(noticeVersions)
        .set({ status: 'PUBLISHED' })
        .where(eq(noticeVersions.id, origVersionId));
    }
    if (createdNoticeVersionIds.length > 0) {
      await db
        .delete(noticeTranslations)
        .where(inArray(noticeTranslations.noticeVersionId, createdNoticeVersionIds));
      await db
        .delete(noticeVersions)
        .where(inArray(noticeVersions.id, createdNoticeVersionIds));
    }
    if (createdRequestIds.length > 0) {
      await db
        .delete(principalRequests)
        .where(inArray(principalRequests.id, createdRequestIds));
    }
    if (createdBreachIds.length > 0) {
      await db
        .delete(breachIncidents)
        .where(inArray(breachIncidents.id, createdBreachIds));
    }
    if (createdInventoryIds.length > 0) {
      await db
        .delete(dataInventoryItems)
        .where(inArray(dataInventoryItems.id, createdInventoryIds));
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end();
  }
});

test('Feature 2: Data Inventory CRUD, Staff vs Owner RBAC, and strict cross-business isolation', async () => {
  const arogyaOwner = await loginDemo('arogya-owner');
  const arogyaStaff = await loginDemo('arogya-staff');
  const narmadaOwner = await loginDemo('narmada-owner');

  // Seeded inventory is visible only to its own business
  const arogyaList = await apiJson<{ items: { id: string; businessId: string }[] }>(
    '/api/inventory',
    { token: arogyaOwner.token }
  );
  assert.equal(arogyaList.status, 200);
  assert.ok(arogyaList.data.items.length >= 4);
  assert.ok(arogyaList.data.items.every((i) => i.businessId === arogyaOwner.businessId));

  const narmadaList = await apiJson<{ items: { id: string; businessId: string }[] }>(
    '/api/inventory',
    { token: narmadaOwner.token }
  );
  assert.equal(narmadaList.status, 200);
  assert.ok(narmadaList.data.items.length >= 2);
  const foreignItemId = narmadaList.data.items[0].id;

  // Staff CAN create & update inventory item inside own clinic
  const createdByStaff = await apiJson<{ item: { id: string; purposeCode: string } }>(
    '/api/inventory',
    {
      method: 'POST',
      token: arogyaStaff.token,
      body: {
        dataType: 'Pharmacy Delivery Contact (Test)',
        purposeCode: 'pharmacy_delivery_test',
        purposeSummary: 'Coordinating home delivery of prescribed medicines',
        storageLocation: 'Clinic reception EHR',
        sharedWith: 'Local Demo Pharmacy',
        retentionPeriodValue: 1,
        retentionPeriodUnit: 'YEARS',
        retentionBasis: 'Delivery confirmation & billing follow-up',
        includesChildrenData: false,
        needsLegalReview: true,
        legalReviewNote: 'Verify processor agreement with delivery pharmacy.',
      },
    }
  );
  assert.equal(createdByStaff.status, 201);
  const newItemId = createdByStaff.data.item.id;
  createdInventoryIds.push(newItemId);

  const patchedByStaff = await apiJson<{ item: { sharedWith: string } }>(
    `/api/inventory/${newItemId}`,
    {
      method: 'PATCH',
      token: arogyaStaff.token,
      body: { sharedWith: 'Verified Demo Pharmacy Partner' },
    }
  );
  assert.equal(patchedByStaff.status, 200);
  assert.equal(patchedByStaff.data.item.sharedWith, 'Verified Demo Pharmacy Partner');

  // Staff CANNOT delete inventory items (403)
  const deleteByStaff = await apiJson(`/api/inventory/${newItemId}`, {
    method: 'DELETE',
    token: arogyaStaff.token,
  });
  assert.equal(deleteByStaff.status, 403);

  // Cross-business isolation: Arogya Owner CANNOT list, patch, or delete Narmada's inventory
  const crossQuery = await apiJson(`/api/inventory?businessId=${narmadaOwner.businessId}`, {
    token: arogyaOwner.token,
  });
  assert.equal(crossQuery.status, 403);

  const crossPatch = await apiJson(`/api/inventory/${foreignItemId}`, {
    method: 'PATCH',
    token: arogyaOwner.token,
    body: { sharedWith: 'Hijacked' },
  });
  assert.equal(crossPatch.status, 403);

  const crossDelete = await apiJson(`/api/inventory/${foreignItemId}`, {
    method: 'DELETE',
    token: arogyaOwner.token,
  });
  assert.equal(crossDelete.status, 403);

  // Owner CAN delete own clinic's test item
  const deleteByOwner = await apiJson<{ deleted: boolean }>(`/api/inventory/${newItemId}`, {
    method: 'DELETE',
    token: arogyaOwner.token,
  });
  assert.equal(deleteByOwner.status, 200);
  assert.equal(deleteByOwner.data.deleted, true);
});

test('Feature 3: Plain-language Notice Builder, i18n translations, publishing immutability, RBAC, and cross-business isolation', async () => {
  const arogyaOwner = await loginDemo('arogya-owner');
  const arogyaStaff = await loginDemo('arogya-staff');
  const narmadaOwner = await loginDemo('narmada-owner');

  const initialNotice = await apiJson<{
    notice: { id: string; activeVersionId: string };
    versions: { id: string; versionNumber: number; status: string }[];
  }>('/api/notice', { token: arogyaOwner.token });
  assert.equal(initialNotice.status, 200);
  assert.ok(initialNotice.data.notice?.activeVersionId);
  restoreActiveNoticeVersionByNoticeId.set(
    initialNotice.data.notice.id,
    initialNotice.data.notice.activeVersionId
  );

  // Staff CANNOT generate a draft or publish
  const staffDraft = await apiJson('/api/notice/draft', {
    method: 'POST',
    token: arogyaStaff.token,
  });
  assert.equal(staffDraft.status, 403);

  // Owner generates a new draft from inventory
  const draftRes = await apiJson<{
    version: {
      id: string;
      versionNumber: number;
      status: string;
      withdrawUrlPath: string;
      rightsUrlPath: string;
      grievanceUrlPath: string;
      translations: { locale: string }[];
    };
  }>('/api/notice/draft', {
    method: 'POST',
    token: arogyaOwner.token,
  });
  assert.equal(draftRes.status, 201);
  assert.equal(draftRes.data.version.status, 'DRAFT');
  assert.equal(draftRes.data.version.withdrawUrlPath, '/c/arogya-family-clinic?mode=withdraw');
  assert.equal(draftRes.data.version.rightsUrlPath, '/rights/arogya-family-clinic?tab=rights');
  assert.equal(
    draftRes.data.version.grievanceUrlPath,
    '/rights/arogya-family-clinic?tab=grievance'
  );
  const draftVersionId = draftRes.data.version.id;
  createdNoticeVersionIds.push(draftVersionId);

  // Owner adds a Hindi (hi) language translation slot
  const hiRes = await apiJson<{ translation: { locale: string; headline: string } }>(
    `/api/notice/versions/${draftVersionId}/translations`,
    {
      method: 'PUT',
      token: arogyaOwner.token,
      body: {
        locale: 'hi',
        headline: 'गोपनीयता और सहमति सूचना — आरोग्य फैमिली क्लिनिक (डेमो)',
        introBody:
          'यह सरल सूचना बताती है कि हम कौन सा व्यक्तिगत डेटा एकत्र करते हैं और आप सहमति कैसे वापस ले सकते हैं।',
        renderedSections: [
          {
            key: 'what_we_collect',
            heading: '1. हम कौन सा डेटा एकत्र करते हैं',
            body: 'अपॉइंटमेंट और चिकित्सा परामर्श के लिए आवश्यक विवरण।',
          },
        ],
        legalReviewNotes: ['LEGAL REVIEW: Have Hindi notice reviewed by counsel before publishing.'],
      },
    }
  );
  assert.equal(hiRes.status, 200);
  assert.equal(hiRes.data.translation.locale, 'hi');

  // Staff CANNOT publish
  const staffPublish = await apiJson(`/api/notice/versions/${draftVersionId}/publish`, {
    method: 'POST',
    token: arogyaStaff.token,
  });
  assert.equal(staffPublish.status, 403);

  // Cross-business: Narmada Owner CANNOT translate or publish Arogya's notice version
  const crossTranslate = await apiJson(`/api/notice/versions/${draftVersionId}/translations`, {
    method: 'PUT',
    token: narmadaOwner.token,
    body: {
      locale: 'mr',
      headline: 'Unauthorized translation',
      introBody: 'Cross-tenant attempt should fail with 403.',
      renderedSections: [{ key: 's1', heading: 'S1', body: 'Body text' }],
    },
  });
  assert.equal(crossTranslate.status, 403);

  const crossPublish = await apiJson(`/api/notice/versions/${draftVersionId}/publish`, {
    method: 'POST',
    token: narmadaOwner.token,
  });
  assert.equal(crossPublish.status, 403);

  // Owner publishes the draft
  const pubRes = await apiJson<{ version: { status: string; publishedAt: string } }>(
    `/api/notice/versions/${draftVersionId}/publish`,
    {
      method: 'POST',
      token: arogyaOwner.token,
    }
  );
  assert.equal(pubRes.status, 200);
  assert.equal(pubRes.data.version.status, 'PUBLISHED');
  assert.ok(pubRes.data.version.publishedAt);

  // Published English translation is immutable (409)
  const mutatePublishedEn = await apiJson(`/api/notice/versions/${draftVersionId}/translations`, {
    method: 'PUT',
    token: arogyaOwner.token,
    body: {
      locale: 'en',
      headline: 'Attempted overwrite of published English notice',
      introBody: 'Should be rejected because published notice versions are immutable.',
      renderedSections: [{ key: 's1', heading: 'S1', body: 'Body text' }],
    },
  });
  assert.equal(mutatePublishedEn.status, 409);
});

test('Feature 4: Public Consent recording (GIVEN/REFUSED), 1-tap WITHDRAWN flow, and cross-business isolation', async () => {
  const arogyaOwner = await loginDemo('arogya-owner');
  const narmadaOwner = await loginDemo('narmada-owner');

  const pubNotice = await apiJson<{
    clinic: { slug: string; name: string };
    noticeVersion: {
      id: string;
      versionNumber: number;
      purposes: { purposeCode: string; dataType: string }[];
    };
  }>('/api/public/clinics/arogya-family-clinic/notice');
  assert.equal(pubNotice.status, 200);
  assert.ok(pubNotice.data.noticeVersion.purposes.length >= 2);

  const testContact = `adult.consent.${Date.now()}@example.invalid`;
  const [p1, p2] = pubNotice.data.noticeVersion.purposes;

  const submit = await apiJson<{
    receiptCode: string;
    recordedAt: string;
    noticeVersionNumber: number;
    decisions: { purposeCode: string; status: string }[];
  }>('/api/public/clinics/arogya-family-clinic/consents', {
    method: 'POST',
    body: {
      noticeVersionId: pubNotice.data.noticeVersion.id,
      displayName: 'Karthik Rao (Fake Test Adult)',
      contact: testContact,
      declaredAgeGroup: 'ADULT_18_PLUS',
      decisions: [
        { purposeCode: p1.purposeCode, purposeLabel: p1.dataType, status: 'GIVEN' },
        { purposeCode: p2.purposeCode, purposeLabel: p2.dataType, status: 'REFUSED' },
      ],
    },
  });
  assert.equal(submit.status, 201);
  assert.match(submit.data.receiptCode, /^RCPT-/);
  assert.ok(submit.data.recordedAt);
  assert.equal(submit.data.decisions.length, 2);

  // Track created principal for cleanup
  const [principalRow] = await db
    .select({ id: dataPrincipals.id })
    .from(consentRecords)
    .innerJoin(dataPrincipals, eq(consentRecords.dataPrincipalId, dataPrincipals.id))
    .where(eq(consentRecords.receiptCode, submit.data.receiptCode))
    .limit(1);
  if (principalRow) createdPrincipalIds.push(principalRow.id);

  // Easy lookup by contact (blind index) returns the receipt & purposes
  const lookupByContact = await apiJson<{
    receiptCode: string;
    purposes: { purposeCode: string; status: string }[];
  }>('/api/public/clinics/arogya-family-clinic/consents/lookup', {
    method: 'POST',
    body: { contact: testContact },
  });
  assert.equal(lookupByContact.status, 200);
  assert.equal(lookupByContact.data.receiptCode, submit.data.receiptCode);

  // 1-tap withdrawal appends WITHDRAWN status
  const withdraw = await apiJson<{
    receiptCode: string;
    withdrawnPurposes: { purposeCode: string; status: string }[];
  }>('/api/public/clinics/arogya-family-clinic/consents/withdraw', {
    method: 'POST',
    body: {
      receiptCode: submit.data.receiptCode,
      purposeCodes: [p1.purposeCode],
    },
  });
  assert.equal(withdraw.status, 200);
  assert.equal(withdraw.data.withdrawnPurposes[0].status, 'WITHDRAWN');

  // Re-lookup confirms latest status is WITHDRAWN
  const lookupAfter = await apiJson<{
    purposes: { purposeCode: string; status: string }[];
  }>('/api/public/clinics/arogya-family-clinic/consents/lookup', {
    method: 'POST',
    body: { receiptCode: submit.data.receiptCode },
  });
  assert.equal(lookupAfter.status, 200);
  const p1Status = lookupAfter.data.purposes.find((p) => p.purposeCode === p1.purposeCode);
  assert.equal(p1Status?.status, 'WITHDRAWN');

  // Cross-business: Narmada CANNOT see Arogya's consent receipt or query Arogya's businessId
  const narmadaConsents = await apiJson<{
    records: { receiptCode: string; businessId: string }[];
  }>('/api/consents', { token: narmadaOwner.token });
  assert.equal(narmadaConsents.status, 200);
  assert.ok(narmadaConsents.data.records.every((r) => r.businessId === narmadaOwner.businessId));
  assert.ok(!narmadaConsents.data.records.some((r) => r.receiptCode === submit.data.receiptCode));

  const crossConsentQuery = await apiJson(`/api/consents?businessId=${arogyaOwner.businessId}`, {
    token: narmadaOwner.token,
  });
  assert.equal(crossConsentQuery.status, 403);
});

test('Feature 7: Under-18 Child Consent is blocked until placeholder parent step is completed, and cross-clinic parent records are rejected', async () => {
  const arogyaPub = await apiJson<{
    noticeVersion: { id: string; purposes: { purposeCode: string; dataType: string }[] };
  }>('/api/public/clinics/arogya-family-clinic/notice');
  assert.equal(arogyaPub.status, 200);

  const childContact = `minor.test.${Date.now()}@example.invalid`;
  const purpose = arogyaPub.data.noticeVersion.purposes[0];

  // 1. Attempt to submit GIVEN consent for under-18 child without parent step -> BLOCKED (403)
  const blockedByAgeGroup = await apiJson<{ code: string }>(
    '/api/public/clinics/arogya-family-clinic/consents',
    {
      method: 'POST',
      body: {
        noticeVersionId: arogyaPub.data.noticeVersion.id,
        displayName: 'Riya Minor (Fake)',
        contact: childContact,
        declaredAgeGroup: 'CHILD_UNDER_18',
        decisions: [
          { purposeCode: purpose.purposeCode, purposeLabel: purpose.dataType, status: 'GIVEN' },
        ],
      },
    }
  );
  assert.equal(blockedByAgeGroup.status, 403);
  assert.equal(blockedByAgeGroup.data.code, 'PARENTAL_CONSENT_REQUIRED');

  // 2. Even if declared ADULT_18_PLUS, an under-18 DOB still blocks GIVEN consent (403)
  const blockedByDob = await apiJson<{ code: string }>(
    '/api/public/clinics/arogya-family-clinic/consents',
    {
      method: 'POST',
      body: {
        noticeVersionId: arogyaPub.data.noticeVersion.id,
        displayName: 'Riya Minor (Fake)',
        contact: childContact,
        declaredAgeGroup: 'ADULT_18_PLUS',
        dateOfBirth: '2016-05-10',
        decisions: [
          { purposeCode: purpose.purposeCode, purposeLabel: purpose.dataType, status: 'GIVEN' },
        ],
      },
    }
  );
  assert.equal(blockedByDob.status, 403);
  assert.equal(blockedByDob.data.code, 'PARENTAL_CONSENT_REQUIRED');

  // 3. Cross-clinic parental consent from Narmada must NOT unblock Arogya
  const narmadaParent = await apiJson<{ parentalConsent: { id: string } }>(
    '/api/public/clinics/narmada-dental-care/parental-consent',
    {
      method: 'POST',
      body: {
        childDisplayName: 'Riya Minor (Fake)',
        childContact,
        guardianName: 'Rajesh Parent (Fake)',
        guardianContact: '+91 90000 00999',
        relationship: 'PARENT',
        legalReviewDisclaimerAcknowledged: true,
      },
    }
  );
  assert.equal(narmadaParent.status, 201);
  const [narmadaChildPrincipal] = await db
    .select({ dataPrincipalId: childParentalConsents.dataPrincipalId })
    .from(childParentalConsents)
    .where(eq(childParentalConsents.id, narmadaParent.data.parentalConsent.id))
    .limit(1);
  if (narmadaChildPrincipal) createdPrincipalIds.push(narmadaChildPrincipal.dataPrincipalId);

  const crossClinicParentBlocked = await apiJson<{ code: string }>(
    '/api/public/clinics/arogya-family-clinic/consents',
    {
      method: 'POST',
      body: {
        noticeVersionId: arogyaPub.data.noticeVersion.id,
        displayName: 'Riya Minor (Fake)',
        contact: childContact,
        declaredAgeGroup: 'CHILD_UNDER_18',
        parentalConsentId: narmadaParent.data.parentalConsent.id,
        decisions: [
          { purposeCode: purpose.purposeCode, purposeLabel: purpose.dataType, status: 'GIVEN' },
        ],
      },
    }
  );
  assert.equal(crossClinicParentBlocked.status, 403);
  assert.equal(crossClinicParentBlocked.data.code, 'PARENTAL_CONSENT_REQUIRED');

  // 4. Complete placeholder parent step for Arogya -> explicitly marked PLACEHOLDER_UNVERIFIED_LEGAL_REVIEW
  const arogyaParent = await apiJson<{
    parentalConsent: {
      id: string;
      verificationStatus: string;
      verificationMethod: string;
      notice: string;
    };
  }>('/api/public/clinics/arogya-family-clinic/parental-consent', {
    method: 'POST',
    body: {
      childDisplayName: 'Riya Minor (Fake)',
      childContact,
      guardianName: 'Rajesh Parent (Fake)',
      guardianContact: '+91 90000 00999',
      relationship: 'PARENT',
      legalReviewDisclaimerAcknowledged: true,
    },
  });
  assert.equal(arogyaParent.status, 201);
  assert.equal(arogyaParent.data.parentalConsent.verificationStatus, 'PLACEHOLDER_COMPLETED');
  assert.equal(
    arogyaParent.data.parentalConsent.verificationMethod,
    'PLACEHOLDER_UNVERIFIED_LEGAL_REVIEW'
  );
  assert.match(arogyaParent.data.parentalConsent.notice, /PLACEHOLDER — LEGAL REVIEW/);

  const [arogyaChildPrincipal] = await db
    .select({ dataPrincipalId: childParentalConsents.dataPrincipalId })
    .from(childParentalConsents)
    .where(eq(childParentalConsents.id, arogyaParent.data.parentalConsent.id))
    .limit(1);
  if (arogyaChildPrincipal) createdPrincipalIds.push(arogyaChildPrincipal.dataPrincipalId);

  // 5. Now child consent succeeds and links parentalConsentId
  const allowedChildConsent = await apiJson<{
    receiptCode: string;
    isChildUnder18: boolean;
    parentalConsentLinked: boolean;
  }>('/api/public/clinics/arogya-family-clinic/consents', {
    method: 'POST',
    body: {
      noticeVersionId: arogyaPub.data.noticeVersion.id,
      displayName: 'Riya Minor (Fake)',
      contact: childContact,
      declaredAgeGroup: 'CHILD_UNDER_18',
      parentalConsentId: arogyaParent.data.parentalConsent.id,
      decisions: [
        { purposeCode: purpose.purposeCode, purposeLabel: purpose.dataType, status: 'GIVEN' },
      ],
    },
  });
  assert.equal(allowedChildConsent.status, 201);
  assert.equal(allowedChildConsent.data.isChildUnder18, true);
  assert.equal(allowedChildConsent.data.parentalConsentLinked, true);
});

test('Feature 5: Data Principal Request Tracker (90-day grievance cap, identity verification gate, cross-business isolation)', async () => {
  const arogyaOwner = await loginDemo('arogya-owner');
  const narmadaOwner = await loginDemo('narmada-owner');

  // Public grievance submission -> dueAt must be <= submittedAt + 90 days
  const pubGrievance = await apiJson<{
    referenceCode: string;
    requestType: string;
    submittedAt: string;
    dueAt: string;
    identityStatus: string;
  }>('/api/public/clinics/arogya-family-clinic/requests', {
    method: 'POST',
    body: {
      requestType: 'GRIEVANCE',
      requesterName: 'Neha Fake Requester',
      requesterContact: 'neha.test@example.invalid',
      details: 'Fake grievance test: Please review why promotional SMS was sent.',
      isForChildUnder18: false,
    },
  });
  assert.equal(pubGrievance.status, 201);
  assert.equal(pubGrievance.data.requestType, 'GRIEVANCE');
  assert.equal(pubGrievance.data.identityStatus, 'UNVERIFIED');

  const diffDays =
    (new Date(pubGrievance.data.dueAt).getTime() -
      new Date(pubGrievance.data.submittedAt).getTime()) /
    (24 * 60 * 60 * 1000);
  assert.ok(diffDays > 0 && diffDays <= 90.001, `Expected <= 90 days, got ${diffDays}`);

  // Locate request ID inside Arogya's authenticated list
  const arogyaReqs = await apiJson<{
    requests: { id: string; referenceCode: string; businessId: string }[];
  }>('/api/requests', { token: arogyaOwner.token });
  assert.equal(arogyaReqs.status, 200);
  const reqItem = arogyaReqs.data.requests.find(
    (r) => r.referenceCode === pubGrievance.data.referenceCode
  );
  assert.ok(reqItem);
  createdRequestIds.push(reqItem.id);

  // Attempting to mark RESOLVED before verifying identity -> 409 IDENTITY_VERIFICATION_REQUIRED
  const blockedResolve = await apiJson<{ code: string }>(`/api/requests/${reqItem.id}/status`, {
    method: 'PATCH',
    token: arogyaOwner.token,
    body: { status: 'RESOLVED', resolutionSummary: 'Trying to skip identity check' },
  });
  assert.equal(blockedResolve.status, 409);
  assert.equal(blockedResolve.data.code, 'IDENTITY_VERIFICATION_REQUIRED');

  // Cross-business: Narmada Owner CANNOT verify or update Arogya's request (403)
  const crossVerify = await apiJson(`/api/requests/${reqItem.id}/verify-identity`, {
    method: 'PATCH',
    token: narmadaOwner.token,
    body: {
      identityStatus: 'VERIFIED',
      identityMethodNote: 'Cross-tenant hijack attempt',
    },
  });
  assert.equal(crossVerify.status, 403);

  const crossList = await apiJson(`/api/requests?businessId=${arogyaOwner.businessId}`, {
    token: narmadaOwner.token,
  });
  assert.equal(crossList.status, 403);

  // Verify identity as Arogya Owner -> unblocks RESOLVED
  const verified = await apiJson<{ request: { identityStatus: string } }>(
    `/api/requests/${reqItem.id}/verify-identity`,
    {
      method: 'PATCH',
      token: arogyaOwner.token,
      body: {
        identityStatus: 'VERIFIED',
        identityMethodNote: 'Confirmed registered phone number at clinic desk',
      },
    }
  );
  assert.equal(verified.status, 200);
  assert.equal(verified.data.request.identityStatus, 'VERIFIED');

  const resolved = await apiJson<{ request: { status: string; resolvedAt: string } }>(
    `/api/requests/${reqItem.id}/status`,
    {
      method: 'PATCH',
      token: arogyaOwner.token,
      body: { status: 'RESOLVED', resolutionSummary: 'Opted out and confirmed with patient.' },
    }
  );
  assert.equal(resolved.status, 200);
  assert.equal(resolved.data.request.status, 'RESOLVED');
  assert.ok(resolved.data.request.resolvedAt);
});

test('Feature 6: Breach Log 72-hour Board timer, Staff vs Owner reporting RBAC, and cross-business isolation', async () => {
  const arogyaOwner = await loginDemo('arogya-owner');
  const arogyaStaff = await loginDemo('arogya-staff');
  const narmadaOwner = await loginDemo('narmada-owner');

  const discoveredAt = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(); // 2h ago

  // Staff CAN log a suspected breach incident
  const created = await apiJson<{
    incident: {
      id: string;
      discoveredAt: string;
      boardDetailedReportDueAt: string;
      countdown: { urgency: string; isOverdue: boolean };
    };
  }>('/api/breaches', {
    method: 'POST',
    token: arogyaStaff.token,
    body: {
      title: 'Fake Drill Test: Unauthorized access to reception spreadsheet',
      discoveredAt,
      affectedDataCategories: ['Patient Registration & Contact Details'],
      estimatedAffectedCount: 4,
      includesChildrenData: false,
      summaryNonPii:
        'Non-PII test drill summary verifying 72-hour Board detailed report countdown calculation.',
      containmentActions: 'Revoked shared link and rotated credentials.',
    },
  });
  assert.equal(created.status, 201);
  const breachId = created.data.incident.id;
  createdBreachIds.push(breachId);

  // Assert exact 72-hour deadline
  const diffHours =
    (new Date(created.data.incident.boardDetailedReportDueAt).getTime() -
      new Date(created.data.incident.discoveredAt).getTime()) /
    (60 * 60 * 1000);
  assert.equal(Math.round(diffHours), 72);
  assert.equal(created.data.incident.countdown.urgency, 'ACTIVE');

  // Staff CANNOT record official Board / affected-individual notifications (OWNER only -> 403)
  const staffUpdate = await apiJson(`/api/breaches/${breachId}`, {
    method: 'PATCH',
    token: arogyaStaff.token,
    body: { markBoardDetailedReportSubmitted: true },
  });
  assert.equal(staffUpdate.status, 403);

  // Cross-business: Narmada Owner CANNOT view Arogya's breach query or update Arogya's incident (403)
  const crossQuery = await apiJson(`/api/breaches?businessId=${arogyaOwner.businessId}`, {
    token: narmadaOwner.token,
  });
  assert.equal(crossQuery.status, 403);

  const crossPatch = await apiJson(`/api/breaches/${breachId}`, {
    method: 'PATCH',
    token: narmadaOwner.token,
    body: { markAffectedNotified: true },
  });
  assert.equal(crossPatch.status, 403);

  // Owner marks affected people notified, initial Board intimation, and 72-hour detailed report submitted
  const ownerUpdate = await apiJson<{
    incident: {
      status: string;
      affectedNotifiedAt: string;
      boardInitialIntimationAt: string;
      boardDetailedReportSubmittedAt: string;
      countdown: { urgency: string };
    };
  }>(`/api/breaches/${breachId}`, {
    method: 'PATCH',
    token: arogyaOwner.token,
    body: {
      markAffectedNotified: true,
      markBoardInitialIntimation: true,
      markBoardDetailedReportSubmitted: true,
    },
  });
  assert.equal(ownerUpdate.status, 200);
  assert.ok(ownerUpdate.data.incident.affectedNotifiedAt);
  assert.ok(ownerUpdate.data.incident.boardInitialIntimationAt);
  assert.ok(ownerUpdate.data.incident.boardDetailedReportSubmittedAt);
  assert.equal(ownerUpdate.data.incident.status, 'REPORTED');
  assert.equal(ownerUpdate.data.incident.countdown.urgency, 'SUBMITTED');
});
