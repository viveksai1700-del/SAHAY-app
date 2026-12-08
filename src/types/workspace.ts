export type MembershipRole = 'OWNER' | 'STAFF';
export type MembershipStatus = 'ACTIVE' | 'REVOKED';
export type RetentionUnit = 'DAYS' | 'MONTHS' | 'YEARS';
export type NoticeStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type ConsentStatus = 'GIVEN' | 'REFUSED' | 'WITHDRAWN';
export type RequestType = 'ACCESS' | 'CORRECTION' | 'ERASURE' | 'NOMINATION' | 'GRIEVANCE';
export type IdentityStatus = 'UNVERIFIED' | 'PENDING_CHECK' | 'VERIFIED' | 'REJECTED';
export type RequestStatus = 'OPEN' | 'IN_REVIEW' | 'RESOLVED' | 'REJECTED';
export type BreachStatus = 'OPEN' | 'CONTAINED' | 'REPORTED' | 'CLOSED';

export interface WorkspacePermissions {
  canUpdateBusiness: boolean;
  canManageMembers: boolean;
  canReadAuditLogs: boolean;
  canPublishNotices: boolean;
  canDeleteInventory: boolean;
  canManageBreaches: boolean;
}

export interface SessionInfo {
  userId: string;
  displayName: string;
  email: string;
  role: MembershipRole;
  businessId: string;
  businessSlug: string;
  businessName: string;
  isDemoBusiness: boolean;
  authMethod: 'firebase' | 'demo';
  permissions: WorkspacePermissions;
}

export interface BusinessProfile {
  id: string;
  slug: string;
  name: string;
  businessType: string;
  grievanceContactName: string;
  grievanceContactEmail: string;
  grievanceContactPhone: string | null;
  addressLine: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TeamMember {
  id: string;
  businessId: string;
  userId: string;
  displayName: string;
  email: string;
  role: MembershipRole;
  status: MembershipStatus;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  businessId: string;
  actorUserId: string | null;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  outcome: 'SUCCESS' | 'DENIED' | 'ERROR';
  metadataSafeJson: Record<string, unknown>;
  createdAt: string;
  retainUntil: string;
}

export interface DemoAccountOption {
  key: 'arogya-owner' | 'arogya-staff' | 'narmada-owner' | 'narmada-staff';
  displayName: string;
  role: MembershipRole;
  businessSlug: string;
  businessName: string;
  cityLabel: string;
}

export interface DataInventoryItem {
  id: string;
  businessId: string;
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
  isActive: boolean;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface RenderedNoticeSection {
  key: string;
  heading: string;
  body: string;
}

export interface NoticeTranslation {
  id: string;
  noticeVersionId: string;
  locale: string;
  headline: string;
  introBody: string;
  renderedSectionsJson: RenderedNoticeSection[];
  legalReviewNotesJson: string[];
  createdAt: string;
}

export interface NoticeVersion {
  id: string;
  businessId: string;
  noticeId: string;
  versionNumber: number;
  status: NoticeStatus;
  inventorySnapshotJson: DataInventoryItem[];
  withdrawUrlPath: string;
  rightsUrlPath: string;
  grievanceUrlPath: string;
  publishedAt: string | null;
  createdAt: string;
  translations: NoticeTranslation[];
}

export interface NoticeBuilderPayload {
  notice: { id: string; title: string; activeVersionId: string | null } | null;
  versions: NoticeVersion[];
  livePreview: {
    locale: string;
    headline: string;
    introBody: string;
    withdrawUrlPath: string;
    rightsUrlPath: string;
    grievanceUrlPath: string;
    renderedSections: RenderedNoticeSection[];
    legalReviewNotes: string[];
  } | null;
}

export interface PublicClinicNoticePayload {
  clinic: {
    slug: string;
    name: string;
    grievanceContactName: string;
    grievanceContactEmail: string;
    grievanceContactPhone: string | null;
    addressLine: string | null;
    isDemo: boolean;
  };
  noticeVersion: {
    id: string;
    versionNumber: number;
    publishedAt: string | null;
    withdrawUrlPath: string;
    rightsUrlPath: string;
    grievanceUrlPath: string;
    purposes: DataInventoryItem[];
    translations: NoticeTranslation[];
  };
}

export interface ConsentRegisterRecord {
  id: string;
  businessId: string;
  receiptCode: string;
  noticeVersionNumber: number;
  purposeCode: string;
  purposeLabel: string;
  status: ConsentStatus;
  channel: 'PUBLIC_WEB' | 'CLINIC_DESK';
  recordedAt: string;
  displayName: string;
  contact: string;
  isChildUnder18: boolean;
  parentalConsent: {
    id: string;
    guardianName: string | null;
    relationship: 'PARENT' | 'LAWFUL_GUARDIAN';
    verificationStatus: 'PENDING' | 'PLACEHOLDER_COMPLETED';
    verificationMethod: string;
    completedAt: string | null;
  } | null;
}

export interface RequestEventItem {
  id: string;
  eventType: string;
  note: string;
  createdAt: string;
}

export interface PrincipalRequestRecord {
  id: string;
  businessId: string;
  referenceCode: string;
  requestType: RequestType;
  requesterName: string;
  requesterContact: string;
  details: string;
  isForChildUnder18: boolean;
  identityStatus: IdentityStatus;
  identityVerifiedAt: string | null;
  identityMethodNote: string | null;
  status: RequestStatus;
  submittedAt: string;
  dueAt: string;
  daysRemaining: number;
  urgency: 'RESOLVED' | 'OVERDUE' | 'WARNING' | 'ON_TRACK';
  resolvedAt: string | null;
  resolutionSummary: string | null;
  legalReviewFlag: boolean;
  events: RequestEventItem[];
}

export interface BreachCountdownInfo {
  dueAt: string;
  remainingMs: number;
  isOverdue: boolean;
  urgency: 'SUBMITTED' | 'OVERDUE' | 'CRITICAL_UNDER_24H' | 'ACTIVE';
  formattedLabel: string;
}

export interface BreachIncidentRecord {
  id: string;
  businessId: string;
  incidentCode: string;
  title: string;
  discoveredAt: string;
  boardDetailedReportDueAt: string;
  affectedDataCategories: string[];
  estimatedAffectedCount: number;
  includesChildrenData: boolean;
  summaryNonPii: string;
  containmentActions: string | null;
  affectedNotifiedAt: string | null;
  boardInitialIntimationAt: string | null;
  boardDetailedReportSubmittedAt: string | null;
  status: BreachStatus;
  createdAt: string;
  countdown: BreachCountdownInfo;
}
