import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertChildConsentAllowed,
  assertRequestResolvable,
  BREACH_DETAILED_REPORT_HOURS,
  ChildConsentBlockedError,
  computeBreachCountdown,
  computeBreachDetailedDueAt,
  computeDaysRemaining,
  computeRequestDueDate,
  DEFAULT_RIGHTS_TARGET_DAYS,
  generatePlainLanguageNotice,
  generateReceiptCode,
  generateReferenceCode,
  getDueUrgency,
  IdentityVerificationRequiredError,
  isUnder18FromDob,
  MAX_GRIEVANCE_DAYS,
} from './dpdp';

test('computeRequestDueDate enforces 90-day hard cap for grievances and 30-day default for rights', () => {
  const submitted = new Date('2026-06-01T00:00:00.000Z');

  // Default grievance due date is 90 days
  const grievanceDefault = computeRequestDueDate('GRIEVANCE', submitted);
  assert.equal(
    grievanceDefault.getTime() - submitted.getTime(),
    MAX_GRIEVANCE_DAYS * 24 * 60 * 60 * 1000
  );

  // Attempting to set 150 days for a grievance is hard-capped at 90 days
  const grievanceCapped = computeRequestDueDate('GRIEVANCE', submitted, 150);
  assert.equal(
    grievanceCapped.getTime() - submitted.getTime(),
    MAX_GRIEVANCE_DAYS * 24 * 60 * 60 * 1000
  );

  // Default access request target is 30 days
  const accessDefault = computeRequestDueDate('ACCESS', submitted);
  assert.equal(
    accessDefault.getTime() - submitted.getTime(),
    DEFAULT_RIGHTS_TARGET_DAYS * 24 * 60 * 60 * 1000
  );

  // Zero or negative days clamp to 1 day
  const minClamped = computeRequestDueDate('CORRECTION', submitted, 0);
  assert.equal(minClamped.getTime() - submitted.getTime(), 24 * 60 * 60 * 1000);
});

test('computeDaysRemaining and getDueUrgency accurately classify overdue, warning, on-track, and resolved', () => {
  const now = new Date('2026-06-15T12:00:00.000Z');
  const overdueDate = new Date('2026-06-10T12:00:00.000Z');
  const warningDate = new Date('2026-06-25T12:00:00.000Z');
  const onTrackDate = new Date('2026-08-15T12:00:00.000Z');

  assert.equal(computeDaysRemaining(overdueDate, now), -5);
  assert.equal(getDueUrgency(overdueDate, 'OPEN', now), 'OVERDUE');
  assert.equal(getDueUrgency(warningDate, 'IN_REVIEW', now), 'WARNING');
  assert.equal(getDueUrgency(onTrackDate, 'OPEN', now), 'ON_TRACK');
  assert.equal(getDueUrgency(overdueDate, 'RESOLVED', now), 'RESOLVED');
});

test('computeBreachDetailedDueAt and computeBreachCountdown calculate 72-hour Board timer', () => {
  const discovered = new Date('2026-06-01T10:00:00.000Z');
  const dueAt = computeBreachDetailedDueAt(discovered);
  assert.equal(
    dueAt.getTime() - discovered.getTime(),
    BREACH_DETAILED_REPORT_HOURS * 60 * 60 * 1000
  );

  // 20 hours elapsed -> 52h 00m left (ACTIVE)
  const active = computeBreachCountdown(
    discovered,
    null,
    new Date('2026-06-02T06:00:00.000Z')
  );
  assert.equal(active.urgency, 'ACTIVE');
  assert.equal(active.isOverdue, false);
  assert.equal(active.formattedLabel, '52h 00m left');

  // 60 hours elapsed -> 12h 00m left (CRITICAL_UNDER_24H)
  const critical = computeBreachCountdown(
    discovered,
    null,
    new Date('2026-06-03T22:00:00.000Z')
  );
  assert.equal(critical.urgency, 'CRITICAL_UNDER_24H');
  assert.equal(critical.formattedLabel, '12h 00m left');

  // 75 hours 30 minutes elapsed -> Overdue by 3h 30m
  const overdue = computeBreachCountdown(
    discovered,
    null,
    new Date('2026-06-04T13:30:00.000Z')
  );
  assert.equal(overdue.urgency, 'OVERDUE');
  assert.equal(overdue.isOverdue, true);
  assert.equal(overdue.formattedLabel, 'Overdue by 3h 30m');

  // Once submitted, countdown stops
  const submitted = computeBreachCountdown(
    discovered,
    new Date('2026-06-02T12:00:00.000Z'),
    new Date('2026-06-10T12:00:00.000Z')
  );
  assert.equal(submitted.urgency, 'SUBMITTED');
  assert.equal(submitted.isOverdue, false);
});

test('isUnder18FromDob handles minor, exact 18th birthday, and invalid dates', () => {
  const refNow = new Date('2026-06-15T00:00:00.000Z');
  assert.equal(isUnder18FromDob('2008-06-16', refNow), true); // 17y 11m 30d
  assert.equal(isUnder18FromDob('2008-06-15', refNow), false); // exact 18th birthday
  assert.equal(isUnder18FromDob('2015-01-05', refNow), true); // 11 years old
  assert.equal(isUnder18FromDob('1990-08-20', refNow), false); // adult

  assert.throws(() => isUnder18FromDob('15-06-2010', refNow));
  assert.throws(() => isUnder18FromDob('2010-02-31', refNow));
});

test('assertChildConsentAllowed blocks under-18 GIVEN consent without parent step, allows REFUSED and adults', () => {
  // Blocked: under-18 giving consent with no parent record
  assert.throws(
    () => assertChildConsentAllowed(true, true, null),
    (err: unknown) => err instanceof ChildConsentBlockedError && err.statusCode === 403
  );

  // Blocked: under-18 giving consent with PENDING parent record
  assert.throws(
    () => assertChildConsentAllowed(true, true, 'PENDING'),
    (err: unknown) => err instanceof ChildConsentBlockedError
  );

  // Allowed: under-18 giving consent AFTER placeholder parent step completed
  assert.doesNotThrow(() => assertChildConsentAllowed(true, true, 'PLACEHOLDER_COMPLETED'));

  // Allowed: under-18 refusing all consent (no GIVEN consent)
  assert.doesNotThrow(() => assertChildConsentAllowed(true, false, null));

  // Allowed: adult giving consent
  assert.doesNotThrow(() => assertChildConsentAllowed(false, true, null));
});

test('assertRequestResolvable blocks resolving requests unless identity is VERIFIED', () => {
  assert.throws(
    () => assertRequestResolvable('UNVERIFIED'),
    (err: unknown) => err instanceof IdentityVerificationRequiredError && err.statusCode === 409
  );
  assert.throws(
    () => assertRequestResolvable('PENDING_CHECK'),
    (err: unknown) => err instanceof IdentityVerificationRequiredError
  );
  assert.throws(
    () => assertRequestResolvable('REJECTED'),
    (err: unknown) => err instanceof IdentityVerificationRequiredError
  );
  assert.doesNotThrow(() => assertRequestResolvable('VERIFIED'));
});

test('generatePlainLanguageNotice synthesizes inventory items, action links, children section, and LEGAL REVIEW notes', () => {
  const notice = generatePlainLanguageNotice(
    {
      name: 'Arogya Family Clinic (Demo)',
      slug: 'arogya-family-clinic',
      grievanceContactName: 'Dr. Meera Kulkarni',
      grievanceContactEmail: 'grievance@arogya-demo.invalid',
      grievanceContactPhone: '+91 90000 00001',
      addressLine: 'Bengaluru',
    },
    [
      {
        id: '1',
        dataType: 'Pediatric Vaccination Charts',
        purposeCode: 'pediatric_immunization',
        purposeSummary: 'tracking childhood vaccines',
        storageLocation: 'Encrypted clinic EHR',
        sharedWith: 'Not shared externally',
        retentionPeriodValue: 5,
        retentionPeriodUnit: 'YEARS',
        retentionBasis: 'Child care continuity',
        includesChildrenData: true,
        needsLegalReview: true,
        legalReviewNote: 'Confirm state medical record rules.',
      },
    ],
    'en'
  );

  assert.equal(notice.locale, 'en');
  assert.equal(notice.withdrawUrlPath, '/c/arogya-family-clinic?mode=withdraw');
  assert.equal(notice.rightsUrlPath, '/rights/arogya-family-clinic?tab=rights');
  assert.equal(notice.grievanceUrlPath, '/rights/arogya-family-clinic?tab=grievance');

  const combinedText = notice.renderedSections.map((s) => `${s.heading}\n${s.body}`).join('\n');
  assert.match(combinedText, /Pediatric Vaccination Charts/);
  assert.match(combinedText, /5 years/);
  assert.match(combinedText, /\/c\/arogya-family-clinic\?mode=withdraw/);
  assert.match(combinedText, /\/rights\/arogya-family-clinic\?tab=rights/);
  assert.match(combinedText, /\/rights\/arogya-family-clinic\?tab=grievance/);
  assert.match(combinedText, /under 18 years/i);
  assert.ok(notice.legalReviewNotes.some((n) => n.includes('LEGAL REVIEW')));
  assert.ok(notice.legalReviewNotes.some((n) => n.includes('Confirm state medical record rules.')));

  // Verify code generators produce expected format
  assert.match(generateReceiptCode(), /^RCPT-[0-9A-F]{8}$/);
  assert.match(generateReferenceCode('REQ'), /^REQ-[0-9A-F]{6}$/);
  assert.match(generateReferenceCode('BRCH'), /^BRCH-[0-9A-F]{6}$/);
});
