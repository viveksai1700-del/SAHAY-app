import { and, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  breachIncidents,
  businesses,
  businessMemberships,
  childParentalConsents,
  consentRecords,
  dataInventoryItems,
  dataPrincipals,
  notices,
  noticeTranslations,
  noticeVersions,
  principalRequests,
  requestEvents,
  users,
  type MembershipRole,
} from './schema.ts';
import { recordAuditLog } from './audit.ts';
import { appLogger } from '../lib/logger.ts';
import { computeBlindIndex, decryptField, encryptField } from '../lib/crypto.ts';
import {
  computeBreachDetailedDueAt,
  computeRequestDueDate,
  generatePlainLanguageNotice,
} from '../lib/dpdp.ts';

export interface DemoAccountSpec {
  key: 'arogya-owner' | 'arogya-staff' | 'narmada-owner' | 'narmada-staff';
  authUid: string;
  email: string;
  displayName: string;
  role: MembershipRole;
  businessSlug: string;
  businessName: string;
  cityLabel: string;
}

export const DEMO_ACCOUNTS: readonly DemoAccountSpec[] = [
  {
    key: 'arogya-owner',
    authUid: 'demo:arogya-owner',
    email: 'meera.owner@arogya-demo.invalid',
    displayName: 'Dr. Meera Kulkarni',
    role: 'OWNER',
    businessSlug: 'arogya-family-clinic',
    businessName: 'Arogya Family Clinic (Demo)',
    cityLabel: 'Bengaluru · Primary clinic',
  },
  {
    key: 'arogya-staff',
    authUid: 'demo:arogya-staff',
    email: 'rohan.staff@arogya-demo.invalid',
    displayName: 'Rohan Nair',
    role: 'STAFF',
    businessSlug: 'arogya-family-clinic',
    businessName: 'Arogya Family Clinic (Demo)',
    cityLabel: 'Bengaluru · Front-desk staff',
  },
  {
    key: 'narmada-owner',
    authUid: 'demo:narmada-owner',
    email: 'siddharth.owner@narmada-demo.invalid',
    displayName: 'Dr. Siddharth Joshi',
    role: 'OWNER',
    businessSlug: 'narmada-dental-care',
    businessName: 'Narmada Dental Care (Demo)',
    cityLabel: 'Pune · Separate business',
  },
  {
    key: 'narmada-staff',
    authUid: 'demo:narmada-staff',
    email: 'ananya.staff@narmada-demo.invalid',
    displayName: 'Ananya Deshmukh',
    role: 'STAFF',
    businessSlug: 'narmada-dental-care',
    businessName: 'Narmada Dental Care (Demo)',
    cityLabel: 'Pune · Front-desk staff',
  },
];

let seededOnce = false;
let seedInFlight: Promise<void> | null = null;

export async function ensureDemoClinicsSeeded() {
  if (seededOnce) return;
  if (seedInFlight) return seedInFlight;
  seedInFlight = runDemoClinicsSeed().finally(() => {
    seedInFlight = null;
  });
  return seedInFlight;
}

async function runDemoClinicsSeed() {

  const clinicDefinitions = [
    {
      slug: 'arogya-family-clinic',
      name: 'Arogya Family Clinic (Demo)',
      businessType: 'clinic',
      grievanceContactName: 'Dr. Meera Kulkarni (Demo Contact)',
      grievanceContactEmail: 'grievance@arogya-demo.invalid',
      grievanceContactPhone: '+91 90000 00001',
      addressLine: '12th Main, Indiranagar, Bengaluru 560038 (Fake Demo Address)',
      isDemo: true,
    },
    {
      slug: 'narmada-dental-care',
      name: 'Narmada Dental Care (Demo)',
      businessType: 'clinic',
      grievanceContactName: 'Dr. Siddharth Joshi (Demo Contact)',
      grievanceContactEmail: 'grievance@narmada-demo.invalid',
      grievanceContactPhone: '+91 90000 00002',
      addressLine: 'Paud Road, Kothrud, Pune 411038 (Fake Demo Address)',
      isDemo: true,
    },
  ];

  const businessBySlug = new Map<string, typeof businesses.$inferSelect>();
  const ownerUserIdBySlug = new Map<string, string>();

  for (const clinic of clinicDefinitions) {
    const [existing] = await db
      .select()
      .from(businesses)
      .where(eq(businesses.slug, clinic.slug))
      .limit(1);

    if (existing) {
      businessBySlug.set(clinic.slug, existing);
    } else {
      const [created] = await db.insert(businesses).values(clinic).returning();
      businessBySlug.set(clinic.slug, created);
      await recordAuditLog({
        businessId: created.id,
        actorUserId: null,
        actorRole: 'SYSTEM',
        action: 'BUSINESS_WORKSPACE_SEEDED',
        resourceType: 'business',
        resourceId: created.id,
        outcome: 'SUCCESS',
        metadata: { businessType: clinic.businessType, isDemo: true },
      });
    }
  }

  for (const acct of DEMO_ACCOUNTS) {
    const biz = businessBySlug.get(acct.businessSlug);
    if (!biz) continue;

    const [userRow] = await db
      .insert(users)
      .values({
        authUid: acct.authUid,
        email: acct.email,
        displayName: acct.displayName,
      })
      .onConflictDoUpdate({
        target: users.authUid,
        set: { displayName: acct.displayName },
      })
      .returning();

    if (acct.role === 'OWNER') {
      ownerUserIdBySlug.set(acct.businessSlug, userRow.id);
    }

    const [existingMembership] = await db
      .select()
      .from(businessMemberships)
      .where(
        and(
          eq(businessMemberships.businessId, biz.id),
          eq(businessMemberships.userId, userRow.id)
        )
      )
      .limit(1);

    if (!existingMembership) {
      await db.insert(businessMemberships).values({
        businessId: biz.id,
        userId: userRow.id,
        role: acct.role,
        status: 'ACTIVE',
      });
    }
  }

  // Seed Features 2-7 fake clinic datasets (idempotent per business)
  for (const [slug, biz] of businessBySlug.entries()) {
    const ownerId = ownerUserIdBySlug.get(slug);
    if (!ownerId) continue;

    const existingInventory = await db
      .select()
      .from(dataInventoryItems)
      .where(eq(dataInventoryItems.businessId, biz.id));

    let seededItems = existingInventory;

    if (existingInventory.length === 0) {
      const itemsToInsert =
        slug === 'arogya-family-clinic'
          ? [
              {
                businessId: biz.id,
                dataType: 'Patient Registration & Contact Details',
                purposeCode: 'appointment_booking',
                purposeSummary:
                  'Booking OPD appointments, sending visit reminders, and reaching you for follow-up care',
                storageLocation: 'Clinic reception EHR (India cloud region) & locked OPD register',
                sharedWith: 'Not shared externally',
                retentionPeriodValue: 3,
                retentionPeriodUnit: 'YEARS' as const,
                retentionBasis:
                  'Operational follow-up & clinic record retention — LEGAL REVIEW',
                includesChildrenData: true,
                needsLegalReview: true,
                legalReviewNote:
                  'Confirm minimum OPD retention period under Karnataka Private Medical Establishments rules.',
                isActive: true,
                createdByUserId: ownerId,
              },
              {
                businessId: biz.id,
                dataType: 'Clinical Consultation Notes & Prescriptions',
                purposeCode: 'clinical_care',
                purposeSummary:
                  'Providing medical diagnosis, prescribing medicines, and tracking treatment history',
                storageLocation: 'Encrypted clinic EHR database',
                sharedWith: 'Specialist doctor only when you request a referral',
                retentionPeriodValue: 3,
                retentionPeriodUnit: 'YEARS' as const,
                retentionBasis: 'Medical record preservation norms — LEGAL REVIEW',
                includesChildrenData: true,
                needsLegalReview: true,
                legalReviewNote:
                  'Verify how clinical record retention interacts with DPDP erasure requests.',
                isActive: true,
                createdByUserId: ownerId,
              },
              {
                businessId: biz.id,
                dataType: 'Diagnostic Lab Sample & Report Details',
                purposeCode: 'lab_referrals',
                purposeSummary:
                  'Coordinating blood tests and receiving diagnostic reports for your consultation',
                storageLocation: 'Clinic EHR & partner lab portal',
                sharedWith: 'Kaveri Diagnostics (Demo Partner Lab)',
                retentionPeriodValue: 1,
                retentionPeriodUnit: 'YEARS' as const,
                retentionBasis: 'Follow-up care & report verification',
                includesChildrenData: false,
                needsLegalReview: true,
                legalReviewNote:
                  'Ensure a written Data Processor agreement is in place with the external lab.',
                isActive: true,
                createdByUserId: ownerId,
              },
              {
                businessId: biz.id,
                dataType: 'Billing & UPI Payment Receipts',
                purposeCode: 'billing_accounting',
                purposeSummary: 'Issuing consultation receipts and maintaining statutory tax books',
                storageLocation: 'Clinic billing software & CA accounting ledger',
                sharedWith: 'External Chartered Accountant (Demo Tax Filing)',
                retentionPeriodValue: 8,
                retentionPeriodUnit: 'YEARS' as const,
                retentionBasis: 'Indian tax & accounting record retention — LEGAL REVIEW',
                includesChildrenData: false,
                needsLegalReview: true,
                legalReviewNote: 'Confirm exact Income Tax / GST retention period with CA.',
                isActive: true,
                createdByUserId: ownerId,
              },
              {
                businessId: biz.id,
                dataType: 'Pediatric Vaccination & Growth Charts (Under-18)',
                purposeCode: 'pediatric_immunization',
                purposeSummary:
                  'Recording childhood vaccination dates and sending parent reminders (requires parent consent)',
                storageLocation: 'Encrypted pediatric EHR module',
                sharedWith: 'Not shared externally',
                retentionPeriodValue: 5,
                retentionPeriodUnit: 'YEARS' as const,
                retentionBasis: 'Child immunization continuity — LEGAL REVIEW',
                includesChildrenData: true,
                needsLegalReview: true,
                legalReviewNote:
                  'Confirm DPDP verifiable parental consent requirements and clinical exemptions for minors.',
                isActive: true,
                createdByUserId: ownerId,
              },
            ]
          : [
              {
                businessId: biz.id,
                dataType: 'Dental Patient Intake & Contact Info',
                purposeCode: 'dental_appointments',
                purposeSummary: 'Scheduling dental consultations and post-procedure check-ins',
                storageLocation: 'Dental practice management desktop (encrypted backup)',
                sharedWith: 'Not shared externally',
                retentionPeriodValue: 3,
                retentionPeriodUnit: 'YEARS' as const,
                retentionBasis: 'Clinical care continuity — LEGAL REVIEW',
                includesChildrenData: true,
                needsLegalReview: true,
                legalReviewNote: 'Verify Maharashtra clinical record retention rules.',
                isActive: true,
                createdByUserId: ownerId,
              },
              {
                businessId: biz.id,
                dataType: 'Dental X-Rays & Prosthetic Lab Orders',
                purposeCode: 'dental_lab_work',
                purposeSummary: 'Preparing crowns, aligners, and dental imaging assessments',
                storageLocation: 'Clinic imaging server',
                sharedWith: 'Sahyadri Dental Lab (Demo Processor)',
                retentionPeriodValue: 3,
                retentionPeriodUnit: 'YEARS' as const,
                retentionBasis: 'Dental treatment history',
                includesChildrenData: false,
                needsLegalReview: true,
                legalReviewNote: 'Verify data processor contract with dental lab.',
                isActive: true,
                createdByUserId: ownerId,
              },
            ];

      seededItems = await db.insert(dataInventoryItems).values(itemsToInsert).returning();
    }

    // Seed published v1 English Notice if missing
    const [existingNotice] = await db
      .select()
      .from(notices)
      .where(eq(notices.businessId, biz.id))
      .limit(1);

    let activeVersionId = existingNotice?.activeVersionId ?? null;

    if (!existingNotice) {
      const generated = generatePlainLanguageNotice(biz, seededItems, 'en');
      const [createdNotice] = await db
        .insert(notices)
        .values({
          businessId: biz.id,
          title: generated.headline,
        })
        .returning();

      const [version1] = await db
        .insert(noticeVersions)
        .values({
          businessId: biz.id,
          noticeId: createdNotice.id,
          versionNumber: 1,
          status: 'PUBLISHED',
          inventorySnapshotJson: seededItems.map((i) => ({
            id: i.id,
            dataType: i.dataType,
            purposeCode: i.purposeCode,
            purposeSummary: i.purposeSummary,
            storageLocation: i.storageLocation,
            sharedWith: i.sharedWith,
            retentionPeriodValue: i.retentionPeriodValue,
            retentionPeriodUnit: i.retentionPeriodUnit,
            retentionBasis: i.retentionBasis,
            includesChildrenData: i.includesChildrenData,
            needsLegalReview: i.needsLegalReview,
            legalReviewNote: i.legalReviewNote,
          })),
          withdrawUrlPath: generated.withdrawUrlPath,
          rightsUrlPath: generated.rightsUrlPath,
          grievanceUrlPath: generated.grievanceUrlPath,
          publishedAt: new Date(),
          publishedByUserId: ownerId,
        })
        .returning();

      await db.insert(noticeTranslations).values({
        businessId: biz.id,
        noticeVersionId: version1.id,
        locale: 'en',
        headline: generated.headline,
        introBody: generated.introBody,
        renderedSectionsJson: generated.renderedSections,
        legalReviewNotesJson: generated.legalReviewNotes,
      });

      await db
        .update(notices)
        .set({ activeVersionId: version1.id, updatedAt: new Date() })
        .where(eq(notices.id, createdNotice.id));

      activeVersionId = version1.id;
    }

    // Seed sample fake consent records (1 adult + 1 child with placeholder parent step for Arogya)
    if (activeVersionId) {
      const existingConsents = await db
        .select({ id: consentRecords.id })
        .from(consentRecords)
        .where(eq(consentRecords.businessId, biz.id))
        .limit(1);

      if (existingConsents.length === 0) {
        const adultContact =
          slug === 'arogya-family-clinic'
            ? 'priya.demo@example.invalid'
            : 'vikram.demo@example.invalid';
        const adultName =
          slug === 'arogya-family-clinic' ? 'Priya Menon (Fake Patient)' : 'Vikram Patil (Fake Patient)';

        const [adultPrincipal] = await db
          .insert(dataPrincipals)
          .values({
            businessId: biz.id,
            displayNameEnc: encryptField(adultName),
            contactValueEnc: encryptField(adultContact),
            contactHash: computeBlindIndex(biz.id, adultContact),
            isChildUnder18: false,
            declaredAgeGroup: 'ADULT_18_PLUS',
          })
          .onConflictDoNothing()
          .returning();

        if (adultPrincipal && seededItems[0]) {
          await db.insert(consentRecords).values({
            businessId: biz.id,
            dataPrincipalId: adultPrincipal.id,
            noticeVersionId: activeVersionId,
            purposeCode: seededItems[0].purposeCode,
            purposeLabel: seededItems[0].dataType,
            status: 'GIVEN',
            receiptCode: slug === 'arogya-family-clinic' ? 'RCPT-DEMO1001' : 'RCPT-DEMO2001',
            channel: 'PUBLIC_WEB',
          });
        }

        if (slug === 'arogya-family-clinic') {
          const childContact = 'aarav.child.demo@example.invalid';
          const [childPrincipal] = await db
            .insert(dataPrincipals)
            .values({
              businessId: biz.id,
              displayNameEnc: encryptField('Aarav Rao (Fake Minor, Age 9)'),
              contactValueEnc: encryptField(childContact),
              contactHash: computeBlindIndex(biz.id, childContact),
              isChildUnder18: true,
              declaredAgeGroup: 'CHILD_UNDER_18',
            })
            .onConflictDoNothing()
            .returning();

          if (childPrincipal) {
            const [parentStep] = await db
              .insert(childParentalConsents)
              .values({
                businessId: biz.id,
                dataPrincipalId: childPrincipal.id,
                guardianNameEnc: encryptField('Sunita Rao (Fake Parent)'),
                guardianContactEnc: encryptField('+91 90000 00109'),
                relationship: 'PARENT',
                verificationStatus: 'PLACEHOLDER_COMPLETED',
                verificationMethod: 'PLACEHOLDER_UNVERIFIED_LEGAL_REVIEW',
                legalReviewDisclaimerAcknowledged: true,
                completedAt: new Date(),
              })
              .returning();

            const pedItem =
              seededItems.find((i) => i.purposeCode === 'pediatric_immunization') ??
              seededItems[0];

            if (pedItem && parentStep) {
              await db.insert(consentRecords).values({
                businessId: biz.id,
                dataPrincipalId: childPrincipal.id,
                noticeVersionId: activeVersionId,
                purposeCode: pedItem.purposeCode,
                purposeLabel: pedItem.dataType,
                status: 'GIVEN',
                receiptCode: 'RCPT-CHILD001',
                channel: 'CLINIC_DESK',
                parentalConsentId: parentStep.id,
              });
            }
          }
        }
      }
    }

    // Seed sample fake Data Principal requests
    const existingReqs = await db
      .select({ id: principalRequests.id })
      .from(principalRequests)
      .where(eq(principalRequests.businessId, biz.id))
      .limit(1);

    if (existingReqs.length === 0) {
      const now = new Date();
      if (slug === 'arogya-family-clinic') {
        const sub1 = new Date(now.getTime() - 12 * 24 * 60 * 60 * 1000);
        const [req1] = await db
          .insert(principalRequests)
          .values({
            businessId: biz.id,
            referenceCode: 'REQ-AROGYA01',
            requestType: 'ACCESS',
            requesterNameEnc: encryptField('Priya Menon (Fake Patient)'),
            requesterContactEnc: encryptField('priya.demo@example.invalid'),
            requesterContactHash: computeBlindIndex(biz.id, 'priya.demo@example.invalid'),
            detailsEnc: encryptField(
              'Fake request: Please share a summary of my clinic personal data and external lab sharing.'
            ),
            isForChildUnder18: false,
            identityStatus: 'UNVERIFIED',
            status: 'OPEN',
            submittedAt: sub1,
            dueAt: computeRequestDueDate('ACCESS', sub1, 30),
            legalReviewFlag: true,
          })
          .returning();

        await db.insert(requestEvents).values({
          businessId: biz.id,
          requestId: req1.id,
          actorUserId: null,
          eventType: 'REQUEST_SUBMITTED',
          note: 'Submitted via public rights form (identity verification pending)',
        });

        const sub2 = new Date(now.getTime() - 78 * 24 * 60 * 60 * 1000);
        const [req2] = await db
          .insert(principalRequests)
          .values({
            businessId: biz.id,
            referenceCode: 'REQ-AROGYA02',
            requestType: 'GRIEVANCE',
            requesterNameEnc: encryptField('Deepak Verma (Fake Patient)'),
            requesterContactEnc: encryptField('+91 90000 00122'),
            requesterContactHash: computeBlindIndex(biz.id, '+91 90000 00122'),
            detailsEnc: encryptField(
              'Fake grievance: Received appointment SMS after asking reception to stop reminders.'
            ),
            isForChildUnder18: false,
            identityStatus: 'VERIFIED',
            identityVerifiedAt: new Date(now.getTime() - 75 * 24 * 60 * 60 * 1000),
            identityVerifiedByUserId: ownerId,
            identityMethodNote: 'Verified registered phone number at clinic desk',
            status: 'IN_REVIEW',
            submittedAt: sub2,
            dueAt: computeRequestDueDate('GRIEVANCE', sub2, 90),
            legalReviewFlag: false,
          })
          .returning();

        await db.insert(requestEvents).values({
          businessId: biz.id,
          requestId: req2.id,
          actorUserId: ownerId,
          eventType: 'IDENTITY_VERIFIED',
          note: 'Identity verified via registered phone check at reception',
        });
      } else {
        const sub3 = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000);
        const [req3] = await db
          .insert(principalRequests)
          .values({
            businessId: biz.id,
            referenceCode: 'REQ-NARMADA1',
            requestType: 'CORRECTION',
            requesterNameEnc: encryptField('Vikram Patil (Fake Patient)'),
            requesterContactEnc: encryptField('vikram.demo@example.invalid'),
            requesterContactHash: computeBlindIndex(biz.id, 'vikram.demo@example.invalid'),
            detailsEnc: encryptField('Fake request: Please update my phone number in clinic records.'),
            isForChildUnder18: false,
            identityStatus: 'UNVERIFIED',
            status: 'OPEN',
            submittedAt: sub3,
            dueAt: computeRequestDueDate('CORRECTION', sub3, 30),
            legalReviewFlag: false,
          })
          .returning();

        await db.insert(requestEvents).values({
          businessId: biz.id,
          requestId: req3.id,
          actorUserId: null,
          eventType: 'REQUEST_SUBMITTED',
          note: 'Submitted via Narmada Dental public rights form',
        });
      }
    }

    // Seed 1 fake tabletop breach drill per clinic so the 72-hour countdown is visible
    const existingBreaches = await db
      .select({ id: breachIncidents.id })
      .from(breachIncidents)
      .where(eq(breachIncidents.businessId, biz.id))
      .limit(1);

    if (existingBreaches.length === 0) {
      const discovered = new Date(Date.now() - 18 * 60 * 60 * 1000); // 18h ago -> ~54h left
      await db.insert(breachIncidents).values({
        businessId: biz.id,
        incidentCode: slug === 'arogya-family-clinic' ? 'BRCH-AROGYA01' : 'BRCH-NARMADA1',
        title:
          slug === 'arogya-family-clinic'
            ? 'Fake Drill: Misaddressed lab report email to wrong recipient'
            : 'Fake Drill: Reception tablet left unlocked briefly',
        discoveredAt: discovered,
        boardDetailedReportDueAt: computeBreachDetailedDueAt(discovered),
        affectedDataCategories:
          slug === 'arogya-family-clinic'
            ? ['Diagnostic Lab Sample & Report Details', 'Patient Registration & Contact Details']
            : ['Dental Patient Intake & Contact Info'],
        estimatedAffectedCount: slug === 'arogya-family-clinic' ? 3 : 2,
        includesChildrenData: false,
        summaryNonPii:
          'Fake tabletop exercise record (zero personal data entered). Simulated unauthorized disclosure to test without-delay notices and 72-hour Board reporting workflow.',
        containmentActions: 'Revoked outbound mail draft and rotated reception email password.',
        status: 'CONTAINED',
        createdByUserId: ownerId,
      });
    }

    // If running locally without a persistent ENCRYPTION_KEY env var, re-encrypt ONLY synthetic
    // demo records (never real clinics) when the ephemeral process key has rotated.
    if (biz.isDemo) {
      const demoReceiptMap: Record<
        string,
        { name: string; contact: string; guardianName?: string; guardianContact?: string }
      > = {
        'RCPT-DEMO1001': {
          name: 'Priya Menon (Fake Patient)',
          contact: 'priya.demo@example.invalid',
        },
        'RCPT-CHILD001': {
          name: 'Aarav Rao (Fake Minor, Age 9)',
          contact: 'aarav.child.demo@example.invalid',
          guardianName: 'Sunita Rao (Fake Parent)',
          guardianContact: '+91 90000 00109',
        },
        'RCPT-DEMO2001': {
          name: 'Vikram Patil (Fake Patient)',
          contact: 'vikram.demo@example.invalid',
        },
      };

      const demoConsents = await db
        .select({
          receiptCode: consentRecords.receiptCode,
          dataPrincipalId: consentRecords.dataPrincipalId,
          parentalConsentId: consentRecords.parentalConsentId,
        })
        .from(consentRecords)
        .where(eq(consentRecords.businessId, biz.id));

      for (const row of demoConsents) {
        const spec = demoReceiptMap[row.receiptCode];
        if (!spec) continue;

        const [principal] = await db
          .select()
          .from(dataPrincipals)
          .where(eq(dataPrincipals.id, row.dataPrincipalId))
          .limit(1);

        if (principal) {
          let readable = false;
          try {
            decryptField(principal.displayNameEnc);
            readable = true;
          } catch {
            readable = false;
          }
          if (!readable) {
            await db
              .update(dataPrincipals)
              .set({
                displayNameEnc: encryptField(spec.name),
                contactValueEnc: encryptField(spec.contact),
                contactHash: computeBlindIndex(biz.id, spec.contact),
              })
              .where(eq(dataPrincipals.id, principal.id));
          }
        }

        if (row.parentalConsentId && spec.guardianName && spec.guardianContact) {
          const [parentRow] = await db
            .select()
            .from(childParentalConsents)
            .where(eq(childParentalConsents.id, row.parentalConsentId))
            .limit(1);
          if (parentRow) {
            let readable = false;
            try {
              decryptField(parentRow.guardianNameEnc);
              readable = true;
            } catch {
              readable = false;
            }
            if (!readable) {
              await db
                .update(childParentalConsents)
                .set({
                  guardianNameEnc: encryptField(spec.guardianName),
                  guardianContactEnc: encryptField(spec.guardianContact),
                })
                .where(eq(childParentalConsents.id, parentRow.id));
            }
          }
        }
      }

      const demoReqMap: Record<string, { name: string; contact: string; details: string }> = {
        'REQ-AROGYA01': {
          name: 'Priya Menon (Fake Patient)',
          contact: 'priya.demo@example.invalid',
          details:
            'Fake request: Please share a summary of my clinic personal data and external lab sharing.',
        },
        'REQ-AROGYA02': {
          name: 'Deepak Verma (Fake Patient)',
          contact: '+91 90000 00122',
          details:
            'Fake grievance: Received appointment SMS after asking reception to stop reminders.',
        },
        'REQ-NARMADA1': {
          name: 'Vikram Patil (Fake Patient)',
          contact: 'vikram.demo@example.invalid',
          details: 'Fake request: Please update my phone number in clinic records.',
        },
      };

      const demoReqs = await db
        .select()
        .from(principalRequests)
        .where(eq(principalRequests.businessId, biz.id));

      for (const reqRow of demoReqs) {
        const spec = demoReqMap[reqRow.referenceCode];
        if (!spec) continue;
        let readable = false;
        try {
          decryptField(reqRow.requesterNameEnc);
          readable = true;
        } catch {
          readable = false;
        }
        if (!readable) {
          await db
            .update(principalRequests)
            .set({
              requesterNameEnc: encryptField(spec.name),
              requesterContactEnc: encryptField(spec.contact),
              requesterContactHash: computeBlindIndex(biz.id, spec.contact),
              detailsEnc: encryptField(spec.details),
            })
            .where(eq(principalRequests.id, reqRow.id));
        }
      }
    }
  }

  seededOnce = true;
  appLogger.info('demo_clinics_seeded', { count: clinicDefinitions.length });
}
