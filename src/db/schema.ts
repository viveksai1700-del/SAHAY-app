import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const membershipRoleEnum = pgEnum('membership_role', ['OWNER', 'STAFF']);
export const membershipStatusEnum = pgEnum('membership_status', ['ACTIVE', 'REVOKED']);
export const retentionUnitEnum = pgEnum('retention_unit', ['DAYS', 'MONTHS', 'YEARS']);
export const noticeStatusEnum = pgEnum('notice_status', ['DRAFT', 'PUBLISHED', 'ARCHIVED']);
export const declaredAgeGroupEnum = pgEnum('declared_age_group', [
  'ADULT_18_PLUS',
  'CHILD_UNDER_18',
]);
export const consentStatusEnum = pgEnum('consent_status', ['GIVEN', 'REFUSED', 'WITHDRAWN']);
export const consentChannelEnum = pgEnum('consent_channel', ['PUBLIC_WEB', 'CLINIC_DESK']);
export const guardianRelationshipEnum = pgEnum('guardian_relationship', [
  'PARENT',
  'LAWFUL_GUARDIAN',
]);
export const parentalVerificationStatusEnum = pgEnum('parental_verification_status', [
  'PENDING',
  'PLACEHOLDER_COMPLETED',
]);
export const requestTypeEnum = pgEnum('request_type', [
  'ACCESS',
  'CORRECTION',
  'ERASURE',
  'NOMINATION',
  'GRIEVANCE',
]);
export const identityStatusEnum = pgEnum('identity_status', [
  'UNVERIFIED',
  'PENDING_CHECK',
  'VERIFIED',
  'REJECTED',
]);
export const requestStatusEnum = pgEnum('request_status', [
  'OPEN',
  'IN_REVIEW',
  'RESOLVED',
  'REJECTED',
]);
export const breachStatusEnum = pgEnum('breach_status', [
  'OPEN',
  'CONTAINED',
  'REPORTED',
  'CLOSED',
]);
export const auditOutcomeEnum = pgEnum('audit_outcome', ['SUCCESS', 'DENIED', 'ERROR']);

// 1. Tenant Root: Businesses (e.g. small clinics)
export const businesses = pgTable('businesses', {
  id: uuid('id').defaultRandom().primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  businessType: text('business_type').notNull().default('clinic'),
  grievanceContactName: text('grievance_contact_name').notNull(),
  grievanceContactEmail: text('grievance_contact_email').notNull(),
  grievanceContactPhone: text('grievance_contact_phone'),
  addressLine: text('address_line'),
  isDemo: boolean('is_demo').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 2. Authenticated Users
export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  authUid: text('auth_uid').notNull().unique(),
  email: text('email').notNull().unique(),
  displayName: text('display_name').notNull(),
  passwordHash: text('password_hash'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 3. Multi-tenant Business Memberships & Owner/Staff Roles
export const businessMemberships = pgTable(
  'business_memberships',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: membershipRoleEnum('role').notNull(),
    status: membershipStatusEnum('status').notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('business_memberships_biz_user_uq').on(table.businessId, table.userId),
    index('business_memberships_biz_idx').on(table.businessId),
    index('business_memberships_user_idx').on(table.userId),
  ]
);

// 4. Feature 2: Data Inventory
export const dataInventoryItems = pgTable(
  'data_inventory_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    dataType: text('data_type').notNull(),
    purposeCode: text('purpose_code').notNull(),
    purposeSummary: text('purpose_summary').notNull(),
    storageLocation: text('storage_location').notNull(),
    sharedWith: text('shared_with').notNull(),
    retentionPeriodValue: integer('retention_period_value').notNull(),
    retentionPeriodUnit: retentionUnitEnum('retention_period_unit').notNull(),
    retentionBasis: text('retention_basis').notNull(),
    includesChildrenData: boolean('includes_children_data').notNull().default(false),
    needsLegalReview: boolean('needs_legal_review').notNull().default(false),
    legalReviewNote: text('legal_review_note'),
    isActive: boolean('is_active').notNull().default(true),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('data_inventory_items_biz_idx').on(table.businessId)]
);

// 5. Feature 3: Notices, Versions & Translations
export const notices = pgTable(
  'notices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    activeVersionId: uuid('active_version_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('notices_biz_uq').on(table.businessId)]
);

export const noticeVersions = pgTable(
  'notice_versions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    noticeId: uuid('notice_id')
      .notNull()
      .references(() => notices.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    status: noticeStatusEnum('status').notNull().default('DRAFT'),
    inventorySnapshotJson: jsonb('inventory_snapshot_json').notNull().default([]),
    withdrawUrlPath: text('withdraw_url_path').notNull(),
    rightsUrlPath: text('rights_url_path').notNull(),
    grievanceUrlPath: text('grievance_url_path').notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    publishedByUserId: uuid('published_by_user_id').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('notice_versions_notice_ver_uq').on(table.noticeId, table.versionNumber),
    index('notice_versions_biz_idx').on(table.businessId),
  ]
);

export const noticeTranslations = pgTable(
  'notice_translations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    noticeVersionId: uuid('notice_version_id')
      .notNull()
      .references(() => noticeVersions.id, { onDelete: 'cascade' }),
    locale: text('locale').notNull().default('en'),
    headline: text('headline').notNull(),
    introBody: text('intro_body').notNull(),
    renderedSectionsJson: jsonb('rendered_sections_json').notNull().default([]),
    legalReviewNotesJson: jsonb('legal_review_notes_json').notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('notice_translations_ver_locale_uq').on(table.noticeVersionId, table.locale),
    index('notice_translations_biz_idx').on(table.businessId),
  ]
);

// 6. Features 4 & 7: Data Principals, Consent Records, and Under-18 Parental Consent
export const dataPrincipals = pgTable(
  'data_principals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    displayNameEnc: text('display_name_enc').notNull(),
    contactValueEnc: text('contact_value_enc').notNull(),
    contactHash: text('contact_hash').notNull(),
    isChildUnder18: boolean('is_child_under_18').notNull().default(false),
    declaredAgeGroup: declaredAgeGroupEnum('declared_age_group').notNull().default('ADULT_18_PLUS'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('data_principals_biz_contact_hash_uq').on(table.businessId, table.contactHash),
    index('data_principals_biz_idx').on(table.businessId),
  ]
);

export const childParentalConsents = pgTable(
  'child_parental_consents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    dataPrincipalId: uuid('data_principal_id')
      .notNull()
      .references(() => dataPrincipals.id, { onDelete: 'cascade' }),
    guardianNameEnc: text('guardian_name_enc').notNull(),
    guardianContactEnc: text('guardian_contact_enc').notNull(),
    relationship: guardianRelationshipEnum('relationship').notNull(),
    verificationStatus: parentalVerificationStatusEnum('verification_status')
      .notNull()
      .default('PENDING'),
    verificationMethod: text('verification_method')
      .notNull()
      .default('PLACEHOLDER_UNVERIFIED_LEGAL_REVIEW'),
    legalReviewDisclaimerAcknowledged: boolean('legal_review_disclaimer_acknowledged')
      .notNull()
      .default(true),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('child_parental_consents_biz_idx').on(table.businessId)]
);

export const consentRecords = pgTable(
  'consent_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    dataPrincipalId: uuid('data_principal_id')
      .notNull()
      .references(() => dataPrincipals.id, { onDelete: 'cascade' }),
    noticeVersionId: uuid('notice_version_id')
      .notNull()
      .references(() => noticeVersions.id),
    purposeCode: text('purpose_code').notNull(),
    purposeLabel: text('purpose_label').notNull(),
    status: consentStatusEnum('status').notNull(),
    receiptCode: text('receipt_code').notNull(),
    channel: consentChannelEnum('channel').notNull().default('PUBLIC_WEB'),
    parentalConsentId: uuid('parental_consent_id').references(() => childParentalConsents.id),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('consent_records_biz_idx').on(table.businessId),
    index('consent_records_receipt_idx').on(table.businessId, table.receiptCode),
  ]
);

// 7. Feature 5: Data Principal Requests & Events
export const principalRequests = pgTable(
  'principal_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    referenceCode: text('reference_code').notNull().unique(),
    requestType: requestTypeEnum('request_type').notNull(),
    requesterNameEnc: text('requester_name_enc').notNull(),
    requesterContactEnc: text('requester_contact_enc').notNull(),
    requesterContactHash: text('requester_contact_hash').notNull(),
    detailsEnc: text('details_enc').notNull(),
    isForChildUnder18: boolean('is_for_child_under_18').notNull().default(false),
    identityStatus: identityStatusEnum('identity_status').notNull().default('UNVERIFIED'),
    identityVerifiedAt: timestamp('identity_verified_at', { withTimezone: true }),
    identityVerifiedByUserId: uuid('identity_verified_by_user_id').references(() => users.id),
    identityMethodNote: text('identity_method_note'),
    status: requestStatusEnum('status').notNull().default('OPEN'),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
    dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    resolutionSummary: text('resolution_summary'),
    legalReviewFlag: boolean('legal_review_flag').notNull().default(false),
  },
  (table) => [index('principal_requests_biz_idx').on(table.businessId)]
);

export const requestEvents = pgTable(
  'request_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    requestId: uuid('request_id')
      .notNull()
      .references(() => principalRequests.id, { onDelete: 'cascade' }),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    eventType: text('event_type').notNull(),
    note: text('note').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('request_events_biz_idx').on(table.businessId)]
);

// 8. Feature 6: Personal Data Breach Log (72-hour detailed Board report timer)
export const breachIncidents = pgTable(
  'breach_incidents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    incidentCode: text('incident_code').notNull().unique(),
    title: text('title').notNull(),
    discoveredAt: timestamp('discovered_at', { withTimezone: true }).notNull(),
    boardDetailedReportDueAt: timestamp('board_detailed_report_due_at', {
      withTimezone: true,
    }).notNull(),
    affectedDataCategories: jsonb('affected_data_categories').notNull().default([]),
    estimatedAffectedCount: integer('estimated_affected_count').notNull().default(0),
    includesChildrenData: boolean('includes_children_data').notNull().default(false),
    summaryNonPii: text('summary_non_pii').notNull(),
    containmentActions: text('containment_actions'),
    affectedNotifiedAt: timestamp('affected_notified_at', { withTimezone: true }),
    boardInitialIntimationAt: timestamp('board_initial_intimation_at', { withTimezone: true }),
    boardDetailedReportSubmittedAt: timestamp('board_detailed_report_submitted_at', {
      withTimezone: true,
    }),
    status: breachStatusEnum('status').notNull().default('OPEN'),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('breach_incidents_biz_idx').on(table.businessId)]
);

// 9. Immutable Audit Logs (Retained minimum 1 year / 365 days; zero PII)
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id').notNull(),
    outcome: auditOutcomeEnum('outcome').notNull(),
    metadataSafeJson: jsonb('metadata_safe_json').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    retainUntil: timestamp('retain_until', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('audit_logs_biz_created_idx').on(table.businessId, table.createdAt),
    index('audit_logs_retain_until_idx').on(table.retainUntil),
  ]
);

// Drizzle Relations
export const businessesRelations = relations(businesses, ({ many }) => ({
  memberships: many(businessMemberships),
  inventoryItems: many(dataInventoryItems),
  notices: many(notices),
  auditLogs: many(auditLogs),
}));

export const usersRelations = relations(users, ({ many }) => ({
  memberships: many(businessMemberships),
}));

export const businessMembershipsRelations = relations(businessMemberships, ({ one }) => ({
  business: one(businesses, {
    fields: [businessMemberships.businessId],
    references: [businesses.id],
  }),
  user: one(users, {
    fields: [businessMemberships.userId],
    references: [users.id],
  }),
}));

export type MembershipRole = 'OWNER' | 'STAFF';
export type MembershipStatus = 'ACTIVE' | 'REVOKED';
export type AuditOutcome = 'SUCCESS' | 'DENIED' | 'ERROR';
