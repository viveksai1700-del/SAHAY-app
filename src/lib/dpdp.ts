import crypto from 'node:crypto';

export const MAX_GRIEVANCE_DAYS = 90;
export const DEFAULT_RIGHTS_TARGET_DAYS = 30;
export const BREACH_DETAILED_REPORT_HOURS = 72;

export type RequestType = 'ACCESS' | 'CORRECTION' | 'ERASURE' | 'NOMINATION' | 'GRIEVANCE';
export type IdentityStatus = 'UNVERIFIED' | 'PENDING_CHECK' | 'VERIFIED' | 'REJECTED';
export type RequestStatus = 'OPEN' | 'IN_REVIEW' | 'RESOLVED' | 'REJECTED';
export type RetentionUnit = 'DAYS' | 'MONTHS' | 'YEARS';

export class ChildConsentBlockedError extends Error {
  public readonly statusCode = 403;
  public readonly code = 'PARENTAL_CONSENT_REQUIRED';
  constructor(
    message = 'Consent for an under-18 child is blocked until a parent or lawful guardian completes the parental consent step.'
  ) {
    super(message);
    this.name = 'ChildConsentBlockedError';
  }
}

export class IdentityVerificationRequiredError extends Error {
  public readonly statusCode = 409;
  public readonly code = 'IDENTITY_VERIFICATION_REQUIRED';
  constructor(
    message = 'Requester identity must be verified before marking this request as resolved.'
  ) {
    super(message);
    this.name = 'IdentityVerificationRequiredError';
  }
}

export function computeRequestDueDate(
  requestType: RequestType,
  submittedAt: Date = new Date(),
  requestedTargetDays?: number
): Date {
  const defaultDays =
    requestType === 'GRIEVANCE' ? MAX_GRIEVANCE_DAYS : DEFAULT_RIGHTS_TARGET_DAYS;

  let days =
    typeof requestedTargetDays === 'number' && Number.isFinite(requestedTargetDays)
      ? Math.floor(requestedTargetDays)
      : defaultDays;

  if (days < 1) {
    days = 1;
  }

  // Hard statutory cap: grievances must never exceed 90 days
  if (requestType === 'GRIEVANCE' && days > MAX_GRIEVANCE_DAYS) {
    days = MAX_GRIEVANCE_DAYS;
  }

  // Keep operational sanity ceiling for non-grievance targets too (flagged LEGAL REVIEW in UI)
  if (days > MAX_GRIEVANCE_DAYS) {
    days = MAX_GRIEVANCE_DAYS;
  }

  return new Date(submittedAt.getTime() + days * 24 * 60 * 60 * 1000);
}

export function computeDaysRemaining(dueAt: Date, now: Date = new Date()): number {
  const diffMs = dueAt.getTime() - now.getTime();
  return Math.ceil(diffMs / (24 * 60 * 60 * 1000));
}

export function getDueUrgency(
  dueAt: Date,
  status: RequestStatus,
  now: Date = new Date()
): 'RESOLVED' | 'OVERDUE' | 'WARNING' | 'ON_TRACK' {
  if (status === 'RESOLVED' || status === 'REJECTED') return 'RESOLVED';
  const days = computeDaysRemaining(dueAt, now);
  if (days < 0) return 'OVERDUE';
  if (days <= 14) return 'WARNING';
  return 'ON_TRACK';
}

export function computeBreachDetailedDueAt(discoveredAt: Date): Date {
  return new Date(discoveredAt.getTime() + BREACH_DETAILED_REPORT_HOURS * 60 * 60 * 1000);
}

export interface BreachCountdown {
  dueAt: Date;
  remainingMs: number;
  isOverdue: boolean;
  urgency: 'SUBMITTED' | 'OVERDUE' | 'CRITICAL_UNDER_24H' | 'ACTIVE';
  formattedLabel: string;
}

export function computeBreachCountdown(
  discoveredAt: Date,
  detailedReportSubmittedAt?: Date | null,
  now: Date = new Date()
): BreachCountdown {
  const dueAt = computeBreachDetailedDueAt(discoveredAt);
  if (detailedReportSubmittedAt) {
    return {
      dueAt,
      remainingMs: 0,
      isOverdue: false,
      urgency: 'SUBMITTED',
      formattedLabel: 'Detailed Board report submitted',
    };
  }

  const remainingMs = dueAt.getTime() - now.getTime();
  const isOverdue = remainingMs < 0;
  const absMs = Math.abs(remainingMs);
  const totalMinutes = Math.floor(absMs / (60 * 1000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const pad = (n: number) => String(n).padStart(2, '0');

  if (isOverdue) {
    return {
      dueAt,
      remainingMs,
      isOverdue: true,
      urgency: 'OVERDUE',
      formattedLabel: `Overdue by ${hours}h ${pad(minutes)}m`,
    };
  }

  const urgency = remainingMs <= 24 * 60 * 60 * 1000 ? 'CRITICAL_UNDER_24H' : 'ACTIVE';
  return {
    dueAt,
    remainingMs,
    isOverdue: false,
    urgency,
    formattedLabel: `${hours}h ${pad(minutes)}m left`,
  };
}

export function isUnder18FromDob(dobIso: string, now: Date = new Date()): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dobIso.trim());
  if (!match) {
    throw new Error('Date of birth must be in YYYY-MM-DD format');
  }
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const dob = new Date(Date.UTC(year, month, day));
  if (
    dob.getUTCFullYear() !== year ||
    dob.getUTCMonth() !== month ||
    dob.getUTCDate() !== day
  ) {
    throw new Error('Invalid calendar date of birth');
  }

  let age = now.getUTCFullYear() - year;
  const monthDiff = now.getUTCMonth() - month;
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < day)) {
    age -= 1;
  }
  return age < 18;
}

export function assertChildConsentAllowed(
  isChildUnder18: boolean,
  hasAnyGivenConsent: boolean,
  parentalVerificationStatus?: 'PENDING' | 'PLACEHOLDER_COMPLETED' | null
): void {
  if (!isChildUnder18 || !hasAnyGivenConsent) {
    return;
  }
  if (parentalVerificationStatus !== 'PLACEHOLDER_COMPLETED') {
    throw new ChildConsentBlockedError();
  }
}

export function assertRequestResolvable(identityStatus: IdentityStatus): void {
  if (identityStatus !== 'VERIFIED') {
    throw new IdentityVerificationRequiredError();
  }
}

export interface InventoryNoticeItem {
  id: string;
  dataType: string;
  purposeCode: string;
  purposeSummary: string;
  storageLocation: string;
  sharedWith: string;
  retentionPeriodValue: number;
  retentionPeriodUnit: RetentionUnit;
  retentionBasis: string;
  includesChildrenData: boolean;
  needsLegalReview: boolean;
  legalReviewNote: string | null;
}

export interface NoticeBusinessInfo {
  name: string;
  slug: string;
  grievanceContactName: string;
  grievanceContactEmail: string;
  grievanceContactPhone: string | null;
  addressLine: string | null;
}

export interface RenderedNoticeSection {
  key: string;
  heading: string;
  body: string;
}

export interface GeneratedNoticeContent {
  locale: string;
  headline: string;
  introBody: string;
  withdrawUrlPath: string;
  rightsUrlPath: string;
  grievanceUrlPath: string;
  renderedSections: RenderedNoticeSection[];
  legalReviewNotes: string[];
}

function formatRetention(value: number, unit: RetentionUnit): string {
  const lower = unit.toLowerCase();
  const singular = lower.endsWith('s') ? lower.slice(0, -1) : lower;
  return `${value} ${value === 1 ? singular : lower}`;
}

export function generatePlainLanguageNotice(
  business: NoticeBusinessInfo,
  items: InventoryNoticeItem[],
  locale = 'en'
): GeneratedNoticeContent {
  const withdrawUrlPath = `/c/${business.slug}?mode=withdraw`;
  const rightsUrlPath = `/rights/${business.slug}?tab=rights`;
  const grievanceUrlPath = `/rights/${business.slug}?tab=grievance`;

  const hasChildData = items.some((i) => i.includesChildrenData);

  const dataSummaryLines =
    items.length > 0
      ? items.map(
          (item) =>
            `• ${item.dataType}: Used for ${item.purposeSummary}. Stored in ${item.storageLocation}. Shared with: ${item.sharedWith}. Kept for ${formatRetention(item.retentionPeriodValue, item.retentionPeriodUnit)} (${item.retentionBasis}).${item.includesChildrenData ? ' [Includes under-18 child records]' : ''}`
        )
      : ['• No active personal data categories have been published yet.'];

  const contactParts = [
    business.grievanceContactName,
    business.grievanceContactEmail,
    business.grievanceContactPhone,
  ].filter(Boolean);

  const renderedSections: RenderedNoticeSection[] = [
    {
      key: 'what_we_collect',
      heading: '1. What personal data we collect and why',
      body: dataSummaryLines.join('\n'),
    },
    {
      key: 'withdraw_consent',
      heading: '2. How to withdraw your consent',
      body: `Giving consent is voluntary, and withdrawing it is just as easy as giving it. You can withdraw consent for any purpose at any time at ${withdrawUrlPath} using your consent receipt code or contact details. Withdrawing consent does not affect processing already carried out before withdrawal.`,
    },
    {
      key: 'your_rights',
      heading: '3. Your rights (access, correction, erasure, and nomination)',
      body: `You may request access to a summary of your personal data, ask for corrections or updates, request erasure (subject to applicable legal retention rules), or nominate another person to exercise your rights in case of death or incapacity via ${rightsUrlPath}.`,
    },
    {
      key: 'grievance',
      heading: '4. How to raise a complaint or grievance',
      body: `If you have any concern about how ${business.name} handles your personal data, please contact ${contactParts.join(' · ')} or submit a grievance online at ${grievanceUrlPath}. We track grievances with a maximum response window of 90 days. If your grievance is not resolved, you may escalate a complaint to the Data Protection Board of India (DPBI).`,
    },
  ];

  if (hasChildData) {
    renderedSections.push({
      key: 'children',
      heading: '5. Personal data of children (under 18 years)',
      body: `Where a patient or individual is under 18 years old, consent must be provided by a parent or lawful guardian before processing begins. ${business.name} does not use children's data for tracking, behavioural monitoring, or targeted advertising.`,
    });
  }

  const legalReviewNotes: string[] = [
    'LEGAL REVIEW: Confirm with Indian legal counsel whether additional Eighth Schedule regional language versions of this notice are required for your clinic patients.',
    'LEGAL REVIEW: Verify statutory clinical/medical record retention periods (e.g., Clinical Establishments Act / IMC regulations) where legal retention obligations may override DPDP erasure requests.',
    'LEGAL REVIEW: Confirm whether your clinic requires only a Grievance Contact Person or qualifies as a Significant Data Fiduciary requiring a formal Data Protection Officer (DPO).',
  ];

  if (hasChildData) {
    legalReviewNotes.push(
      'LEGAL REVIEW: Verifiable parental consent mechanism (e.g., DigiLocker / Aadhaar / Digital Token per DPDP Rules) is currently a placeholder in this kit; confirm approved methods and any healthcare exemptions with legal counsel.'
    );
  }

  for (const item of items) {
    if (item.needsLegalReview && item.legalReviewNote) {
      legalReviewNotes.push(`LEGAL REVIEW (${item.dataType}): ${item.legalReviewNote}`);
    }
  }

  return {
    locale,
    headline: `Privacy & Consent Notice — ${business.name}`,
    introBody: `This plain-language notice explains what personal data ${business.name} collects, why we use it, who we share it with, how long we keep it, and how you can withdraw consent, exercise your rights, or lodge a complaint.`,
    withdrawUrlPath,
    rightsUrlPath,
    grievanceUrlPath,
    renderedSections,
    legalReviewNotes,
  };
}

export function generateReceiptCode(): string {
  const part = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `RCPT-${part}`;
}

export function generateReferenceCode(prefix: 'REQ' | 'BRCH'): string {
  const part = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${part}`;
}
