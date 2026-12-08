import { Router, type Response } from 'express';
import { and, desc, eq, max } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  breachIncidents,
  businesses,
  childParentalConsents,
  consentRecords,
  dataInventoryItems,
  dataPrincipals,
  notices,
  noticeTranslations,
  noticeVersions,
  principalRequests,
  requestEvents,
} from '../db/schema.ts';
import { recordAuditLog } from '../db/audit.ts';
import { ensureDemoClinicsSeeded } from '../db/seed.ts';
import { computeBlindIndex, decryptField, encryptField } from '../lib/crypto.ts';
import {
  assertChildConsentAllowed,
  assertRequestResolvable,
  ChildConsentBlockedError,
  computeBreachCountdown,
  computeBreachDetailedDueAt,
  computeDaysRemaining,
  computeRequestDueDate,
  generatePlainLanguageNotice,
  generateReceiptCode,
  generateReferenceCode,
  getDueUrgency,
  IdentityVerificationRequiredError,
  isUnder18FromDob,
  MAX_GRIEVANCE_DAYS,
} from '../lib/dpdp.ts';
import { appLogger } from '../lib/logger.ts';
import { requireAction, requireAuth, type AuthRequest } from '../middleware/auth.ts';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const inventoryCreateSchema = z.object({
  dataType: z.string().trim().min(2).max(160),
  purposeCode: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9_]+$/i, 'Purpose code should use letters, numbers, and underscores'),
  purposeSummary: z.string().trim().min(5).max(400),
  storageLocation: z.string().trim().min(2).max(200),
  sharedWith: z.string().trim().min(2).max(240),
  retentionPeriodValue: z.coerce.number().int().min(1).max(100),
  retentionPeriodUnit: z.enum(['DAYS', 'MONTHS', 'YEARS']),
  retentionBasis: z.string().trim().min(3).max(240),
  includesChildrenData: z.boolean().default(false),
  needsLegalReview: z.boolean().default(false),
  legalReviewNote: z.string().trim().max(400).nullable().optional(),
  isActive: z.boolean().default(true),
});

const inventoryUpdateSchema = inventoryCreateSchema.partial();

const translationUpsertSchema = z.object({
  locale: z
    .string()
    .trim()
    .min(2)
    .max(10)
    .regex(/^[a-z]{2}(-[A-Z]{2})?$/, 'Use standard language code like en, hi, kn, mr, ta'),
  headline: z.string().trim().min(3).max(200),
  introBody: z.string().trim().min(10).max(2000),
  renderedSections: z
    .array(
      z.object({
        key: z.string().trim().min(1).max(60),
        heading: z.string().trim().min(2).max(160),
        body: z.string().trim().min(2).max(4000),
      })
    )
    .min(1),
  legalReviewNotes: z.array(z.string().trim().max(500)).default([]),
});

const parentalConsentSchema = z.object({
  childDisplayName: z.string().trim().min(2).max(120),
  childContact: z.string().trim().min(4).max(160),
  guardianName: z.string().trim().min(2).max(120),
  guardianContact: z.string().trim().min(4).max(160),
  relationship: z.enum(['PARENT', 'LAWFUL_GUARDIAN']),
  legalReviewDisclaimerAcknowledged: z.literal(true),
});

const publicConsentSubmitSchema = z.object({
  noticeVersionId: z.string().uuid(),
  displayName: z.string().trim().min(2).max(120),
  contact: z.string().trim().min(4).max(160),
  declaredAgeGroup: z.enum(['ADULT_18_PLUS', 'CHILD_UNDER_18']),
  dateOfBirth: z.string().trim().optional(),
  parentalConsentId: z.string().uuid().nullable().optional(),
  channel: z.enum(['PUBLIC_WEB', 'CLINIC_DESK']).default('PUBLIC_WEB'),
  decisions: z
    .array(
      z.object({
        purposeCode: z.string().trim().min(1).max(64),
        purposeLabel: z.string().trim().min(1).max(160),
        status: z.enum(['GIVEN', 'REFUSED']),
      })
    )
    .min(1),
});

const consentLookupSchema = z.object({
  receiptCode: z.string().trim().max(40).optional(),
  contact: z.string().trim().max(160).optional(),
});

const consentWithdrawSchema = z.object({
  receiptCode: z.string().trim().min(4).max(40),
  purposeCodes: z.array(z.string().trim().min(1).max(64)).min(1),
});

const requestCreateSchema = z.object({
  requestType: z.enum(['ACCESS', 'CORRECTION', 'ERASURE', 'NOMINATION', 'GRIEVANCE']),
  requesterName: z.string().trim().min(2).max(120),
  requesterContact: z.string().trim().min(4).max(160),
  details: z.string().trim().min(5).max(1500),
  isForChildUnder18: z.boolean().default(false),
  targetDays: z.coerce.number().int().min(1).max(MAX_GRIEVANCE_DAYS).optional(),
});

const requestVerifyIdentitySchema = z.object({
  identityStatus: z.enum(['PENDING_CHECK', 'VERIFIED', 'REJECTED']),
  identityMethodNote: z.string().trim().min(3).max(200),
});

const requestStatusSchema = z.object({
  status: z.enum(['OPEN', 'IN_REVIEW', 'RESOLVED', 'REJECTED']),
  resolutionSummary: z.string().trim().max(400).optional(),
});

const breachCreateSchema = z.object({
  title: z.string().trim().min(3).max(160),
  discoveredAt: z.string().datetime(),
  affectedDataCategories: z.array(z.string().trim().min(1).max(160)).min(1),
  estimatedAffectedCount: z.coerce.number().int().min(0).max(1000000),
  includesChildrenData: z.boolean().default(false),
  summaryNonPii: z.string().trim().min(10).max(2000),
  containmentActions: z.string().trim().max(1500).nullable().optional(),
});

const breachUpdateSchema = z.object({
  containmentActions: z.string().trim().max(1500).nullable().optional(),
  markAffectedNotified: z.boolean().optional(),
  markBoardInitialIntimation: z.boolean().optional(),
  markBoardDetailedReportSubmitted: z.boolean().optional(),
  status: z.enum(['OPEN', 'CONTAINED', 'REPORTED', 'CLOSED']).optional(),
});

async function denyCrossTenant(
  req: AuthRequest,
  res: Response,
  resourceType: string,
  resourceId: string
): Promise<void> {
  if (req.tenant) {
    await recordAuditLog({
      businessId: req.tenant.businessId,
      actorUserId: req.tenant.userId,
      actorRole: req.tenant.role,
      action: 'CROSS_TENANT_ACCESS_DENIED',
      resourceType,
      resourceId,
      outcome: 'DENIED',
      metadata: { path: req.path, method: req.method },
    }).catch(() => {});

    appLogger.warn('cross_tenant_access_denied', {
      actorBusinessId: req.tenant.businessId,
      resourceType,
      resourceId,
    });
  }
  res.status(403).json({ error: 'Forbidden: resource belongs to another business' });
}

function maskLabel(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 2) return '**';
  return `${trimmed[0]}***${trimmed[trimmed.length - 1]}`;
}

export function createFeature2to7Router(): Router {
  const router = Router();

  // =========================================================================
  // FEATURE 2: DATA INVENTORY
  // =========================================================================

  router.get(
    '/inventory',
    requireAuth,
    requireAction('inventory:read'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      if (typeof req.query.businessId === 'string' && req.query.businessId !== tenant.businessId) {
        await denyCrossTenant(req, res, 'data_inventory_items', req.query.businessId);
        return;
      }

      try {
        const items = await db
          .select()
          .from(dataInventoryItems)
          .where(eq(dataInventoryItems.businessId, tenant.businessId))
          .orderBy(desc(dataInventoryItems.createdAt));

        res.json({ items });
      } catch (error) {
        appLogger.error('inventory_list_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to load data inventory' });
      }
    }
  );

  router.post(
    '/inventory',
    requireAuth,
    requireAction('inventory:write'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      if (typeof req.body?.businessId === 'string' && req.body.businessId !== tenant.businessId) {
        await denyCrossTenant(req, res, 'data_inventory_items', req.body.businessId);
        return;
      }

      const parsed = inventoryCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Please fill in all required data inventory fields.',
          issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        });
        return;
      }

      try {
        const [created] = await db
          .insert(dataInventoryItems)
          .values({
            businessId: tenant.businessId,
            dataType: parsed.data.dataType,
            purposeCode: parsed.data.purposeCode.toLowerCase(),
            purposeSummary: parsed.data.purposeSummary,
            storageLocation: parsed.data.storageLocation,
            sharedWith: parsed.data.sharedWith,
            retentionPeriodValue: parsed.data.retentionPeriodValue,
            retentionPeriodUnit: parsed.data.retentionPeriodUnit,
            retentionBasis: parsed.data.retentionBasis,
            includesChildrenData: parsed.data.includesChildrenData,
            needsLegalReview: parsed.data.needsLegalReview,
            legalReviewNote: parsed.data.legalReviewNote ?? null,
            isActive: parsed.data.isActive,
            createdByUserId: tenant.userId,
          })
          .returning();

        await recordAuditLog({
          businessId: tenant.businessId,
          actorUserId: tenant.userId,
          actorRole: tenant.role,
          action: 'INVENTORY_ITEM_CREATED',
          resourceType: 'data_inventory_item',
          resourceId: created.id,
          outcome: 'SUCCESS',
          metadata: {
            purposeCode: created.purposeCode,
            includesChildrenData: created.includesChildrenData,
          },
        });

        res.status(201).json({ item: created });
      } catch (error) {
        appLogger.error('inventory_create_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to save data inventory item' });
      }
    }
  );

  router.patch(
    '/inventory/:itemId',
    requireAuth,
    requireAction('inventory:write'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      const itemId = req.params.itemId;
      if (!UUID_REGEX.test(itemId)) {
        res.status(400).json({ error: 'Invalid inventory item ID' });
        return;
      }

      const parsed = inventoryUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid inventory update fields' });
        return;
      }

      try {
        const [target] = await db
          .select()
          .from(dataInventoryItems)
          .where(eq(dataInventoryItems.id, itemId))
          .limit(1);

        if (!target) {
          res.status(404).json({ error: 'Data inventory item not found' });
          return;
        }
        if (target.businessId !== tenant.businessId) {
          await denyCrossTenant(req, res, 'data_inventory_item', itemId);
          return;
        }

        const [updated] = await db
          .update(dataInventoryItems)
          .set({
            ...parsed.data,
            ...(parsed.data.purposeCode
              ? { purposeCode: parsed.data.purposeCode.toLowerCase() }
              : {}),
            updatedAt: new Date(),
          })
          .where(
            and(eq(dataInventoryItems.id, itemId), eq(dataInventoryItems.businessId, tenant.businessId))
          )
          .returning();

        await recordAuditLog({
          businessId: tenant.businessId,
          actorUserId: tenant.userId,
          actorRole: tenant.role,
          action: 'INVENTORY_ITEM_UPDATED',
          resourceType: 'data_inventory_item',
          resourceId: updated.id,
          outcome: 'SUCCESS',
          metadata: { updatedFields: Object.keys(parsed.data) },
        });

        res.json({ item: updated });
      } catch (error) {
        appLogger.error('inventory_update_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to update data inventory item' });
      }
    }
  );

  router.delete(
    '/inventory/:itemId',
    requireAuth,
    requireAction('inventory:delete'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      const itemId = req.params.itemId;
      if (!UUID_REGEX.test(itemId)) {
        res.status(400).json({ error: 'Invalid inventory item ID' });
        return;
      }

      try {
        const [target] = await db
          .select()
          .from(dataInventoryItems)
          .where(eq(dataInventoryItems.id, itemId))
          .limit(1);

        if (!target) {
          res.status(404).json({ error: 'Data inventory item not found' });
          return;
        }
        if (target.businessId !== tenant.businessId) {
          await denyCrossTenant(req, res, 'data_inventory_item', itemId);
          return;
        }

        await db
          .delete(dataInventoryItems)
          .where(
            and(eq(dataInventoryItems.id, itemId), eq(dataInventoryItems.businessId, tenant.businessId))
          );

        await recordAuditLog({
          businessId: tenant.businessId,
          actorUserId: tenant.userId,
          actorRole: tenant.role,
          action: 'INVENTORY_ITEM_DELETED',
          resourceType: 'data_inventory_item',
          resourceId: itemId,
          outcome: 'SUCCESS',
          metadata: { purposeCode: target.purposeCode },
        });

        res.json({ deleted: true });
      } catch (error) {
        appLogger.error('inventory_delete_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to delete inventory item' });
      }
    }
  );

  // =========================================================================
  // FEATURE 3: PLAIN-LANGUAGE NOTICE BUILDER (VERSIONED + I18N-READY)
  // =========================================================================

  router.get(
    '/notice',
    requireAuth,
    requireAction('notice:read'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      try {
        const [business] = await db
          .select()
          .from(businesses)
          .where(eq(businesses.id, tenant.businessId))
          .limit(1);

        const [notice] = await db
          .select()
          .from(notices)
          .where(eq(notices.businessId, tenant.businessId))
          .limit(1);

        const versions = notice
          ? await db
              .select()
              .from(noticeVersions)
              .where(
                and(
                  eq(noticeVersions.noticeId, notice.id),
                  eq(noticeVersions.businessId, tenant.businessId)
                )
              )
              .orderBy(desc(noticeVersions.versionNumber))
          : [];

        const translations = await db
          .select()
          .from(noticeTranslations)
          .where(eq(noticeTranslations.businessId, tenant.businessId));

        const translationsByVersion = new Map<string, typeof translations>();
        for (const t of translations) {
          const arr = translationsByVersion.get(t.noticeVersionId) ?? [];
          arr.push(t);
          translationsByVersion.set(t.noticeVersionId, arr);
        }

        const activeInventory = await db
          .select()
          .from(dataInventoryItems)
          .where(
            and(
              eq(dataInventoryItems.businessId, tenant.businessId),
              eq(dataInventoryItems.isActive, true)
            )
          );

        const livePreview = business
          ? generatePlainLanguageNotice(business, activeInventory, 'en')
          : null;

        res.json({
          notice: notice ?? null,
          versions: versions.map((v) => ({
            ...v,
            translations: translationsByVersion.get(v.id) ?? [],
          })),
          livePreview,
        });
      } catch (error) {
        appLogger.error('notice_fetch_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to load notice builder' });
      }
    }
  );

  // Generate a new DRAFT notice version from current active Data Inventory (OWNER only)
  router.post(
    '/notice/draft',
    requireAuth,
    requireAction('notice:draft'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      try {
        const [business] = await db
          .select()
          .from(businesses)
          .where(eq(businesses.id, tenant.businessId))
          .limit(1);

        if (!business) {
          res.status(404).json({ error: 'Business not found' });
          return;
        }

        const activeInventory = await db
          .select()
          .from(dataInventoryItems)
          .where(
            and(
              eq(dataInventoryItems.businessId, tenant.businessId),
              eq(dataInventoryItems.isActive, true)
            )
          );

        if (activeInventory.length === 0) {
          res.status(400).json({
            error: 'Add at least one active Data Inventory item before generating a notice.',
          });
          return;
        }

        const generated = generatePlainLanguageNotice(business, activeInventory, 'en');

        let [notice] = await db
          .select()
          .from(notices)
          .where(eq(notices.businessId, tenant.businessId))
          .limit(1);

        if (!notice) {
          const [createdNotice] = await db
            .insert(notices)
            .values({
              businessId: tenant.businessId,
              title: generated.headline,
            })
            .returning();
          notice = createdNotice;
        }

        const [{ maxVer }] = await db
          .select({ maxVer: max(noticeVersions.versionNumber) })
          .from(noticeVersions)
          .where(eq(noticeVersions.noticeId, notice.id));

        const nextVersionNumber = (maxVer ?? 0) + 1;

        const [version] = await db
          .insert(noticeVersions)
          .values({
            businessId: tenant.businessId,
            noticeId: notice.id,
            versionNumber: nextVersionNumber,
            status: 'DRAFT',
            inventorySnapshotJson: activeInventory.map((i) => ({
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
          })
          .returning();

        const [translation] = await db
          .insert(noticeTranslations)
          .values({
            businessId: tenant.businessId,
            noticeVersionId: version.id,
            locale: 'en',
            headline: generated.headline,
            introBody: generated.introBody,
            renderedSectionsJson: generated.renderedSections,
            legalReviewNotesJson: generated.legalReviewNotes,
          })
          .returning();

        await recordAuditLog({
          businessId: tenant.businessId,
          actorUserId: tenant.userId,
          actorRole: tenant.role,
          action: 'NOTICE_DRAFT_GENERATED',
          resourceType: 'notice_version',
          resourceId: version.id,
          outcome: 'SUCCESS',
          metadata: { versionNumber: version.versionNumber, itemCount: activeInventory.length },
        });

        res.status(201).json({ version: { ...version, translations: [translation] } });
      } catch (error) {
        appLogger.error('notice_draft_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to generate notice draft' });
      }
    }
  );

  // Add or update a language translation on a notice version (i18n-ready for Indian languages)
  router.put(
    '/notice/versions/:versionId/translations',
    requireAuth,
    requireAction('notice:draft'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      const versionId = req.params.versionId;
      if (!UUID_REGEX.test(versionId)) {
        res.status(400).json({ error: 'Invalid notice version ID' });
        return;
      }

      const parsed = translationUpsertSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid translation payload' });
        return;
      }

      try {
        const [version] = await db
          .select()
          .from(noticeVersions)
          .where(eq(noticeVersions.id, versionId))
          .limit(1);

        if (!version) {
          res.status(404).json({ error: 'Notice version not found' });
          return;
        }
        if (version.businessId !== tenant.businessId) {
          await denyCrossTenant(req, res, 'notice_version', versionId);
          return;
        }

        // Prevent overwriting already-published English text; allow adding new languages or editing DRAFT
        if (version.status === 'PUBLISHED' && parsed.data.locale === 'en') {
          res.status(409).json({
            error: 'Published English notice versions are immutable. Generate a new draft version instead.',
          });
          return;
        }

        const [existing] = await db
          .select()
          .from(noticeTranslations)
          .where(
            and(
              eq(noticeTranslations.noticeVersionId, versionId),
              eq(noticeTranslations.locale, parsed.data.locale)
            )
          )
          .limit(1);

        let saved;
        if (existing) {
          const [updated] = await db
            .update(noticeTranslations)
            .set({
              headline: parsed.data.headline,
              introBody: parsed.data.introBody,
              renderedSectionsJson: parsed.data.renderedSections,
              legalReviewNotesJson: parsed.data.legalReviewNotes,
            })
            .where(eq(noticeTranslations.id, existing.id))
            .returning();
          saved = updated;
        } else {
          const [inserted] = await db
            .insert(noticeTranslations)
            .values({
              businessId: tenant.businessId,
              noticeVersionId: versionId,
              locale: parsed.data.locale,
              headline: parsed.data.headline,
              introBody: parsed.data.introBody,
              renderedSectionsJson: parsed.data.renderedSections,
              legalReviewNotesJson: parsed.data.legalReviewNotes,
            })
            .returning();
          saved = inserted;
        }

        await recordAuditLog({
          businessId: tenant.businessId,
          actorUserId: tenant.userId,
          actorRole: tenant.role,
          action: 'NOTICE_TRANSLATION_SAVED',
          resourceType: 'notice_translation',
          resourceId: saved.id,
          outcome: 'SUCCESS',
          metadata: { locale: saved.locale, versionNumber: version.versionNumber },
        });

        res.json({ translation: saved });
      } catch (error) {
        appLogger.error('notice_translation_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to save notice translation' });
      }
    }
  );

  // Publish a DRAFT notice version (OWNER only; freezes version and archives previous active)
  router.post(
    '/notice/versions/:versionId/publish',
    requireAuth,
    requireAction('notice:publish'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      const versionId = req.params.versionId;
      if (!UUID_REGEX.test(versionId)) {
        res.status(400).json({ error: 'Invalid notice version ID' });
        return;
      }

      try {
        const [version] = await db
          .select()
          .from(noticeVersions)
          .where(eq(noticeVersions.id, versionId))
          .limit(1);

        if (!version) {
          res.status(404).json({ error: 'Notice version not found' });
          return;
        }
        if (version.businessId !== tenant.businessId) {
          await denyCrossTenant(req, res, 'notice_version', versionId);
          return;
        }
        if (version.status === 'PUBLISHED') {
          res.status(409).json({ error: 'Notice version is already published' });
          return;
        }

        // Archive previously published version(s) for this business
        await db
          .update(noticeVersions)
          .set({ status: 'ARCHIVED' })
          .where(
            and(
              eq(noticeVersions.businessId, tenant.businessId),
              eq(noticeVersions.status, 'PUBLISHED')
            )
          );

        const [published] = await db
          .update(noticeVersions)
          .set({
            status: 'PUBLISHED',
            publishedAt: new Date(),
            publishedByUserId: tenant.userId,
          })
          .where(
            and(
              eq(noticeVersions.id, versionId),
              eq(noticeVersions.businessId, tenant.businessId)
            )
          )
          .returning();

        await db
          .update(notices)
          .set({ activeVersionId: published.id, updatedAt: new Date() })
          .where(
            and(eq(notices.id, published.noticeId), eq(notices.businessId, tenant.businessId))
          );

        await recordAuditLog({
          businessId: tenant.businessId,
          actorUserId: tenant.userId,
          actorRole: tenant.role,
          action: 'NOTICE_VERSION_PUBLISHED',
          resourceType: 'notice_version',
          resourceId: published.id,
          outcome: 'SUCCESS',
          metadata: { versionNumber: published.versionNumber },
        });

        res.json({ version: published });
      } catch (error) {
        appLogger.error('notice_publish_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to publish notice version' });
      }
    }
  );

  // =========================================================================
  // FEATURES 4 & 7: PUBLIC CONSENT PAGE & UNDER-18 PARENTAL CONSENT GATE
  // =========================================================================

  router.get('/public/clinics/:slug/notice', async (req, res) => {
    try {
      await ensureDemoClinicsSeeded();
      const [business] = await db
        .select()
        .from(businesses)
        .where(eq(businesses.slug, req.params.slug))
        .limit(1);

      if (!business) {
        res.status(404).json({ error: 'Clinic notice not found' });
        return;
      }

      const [notice] = await db
        .select()
        .from(notices)
        .where(eq(notices.businessId, business.id))
        .limit(1);

      if (!notice || !notice.activeVersionId) {
        res.status(404).json({ error: 'No published notice available for this clinic yet' });
        return;
      }

      const [activeVersion] = await db
        .select()
        .from(noticeVersions)
        .where(eq(noticeVersions.id, notice.activeVersionId))
        .limit(1);

      if (!activeVersion) {
        res.status(404).json({ error: 'Published notice version not found' });
        return;
      }

      const translations = await db
        .select()
        .from(noticeTranslations)
        .where(eq(noticeTranslations.noticeVersionId, activeVersion.id));

      res.json({
        clinic: {
          slug: business.slug,
          name: business.name,
          grievanceContactName: business.grievanceContactName,
          grievanceContactEmail: business.grievanceContactEmail,
          grievanceContactPhone: business.grievanceContactPhone,
          addressLine: business.addressLine,
          isDemo: business.isDemo,
        },
        noticeVersion: {
          id: activeVersion.id,
          versionNumber: activeVersion.versionNumber,
          publishedAt: activeVersion.publishedAt,
          withdrawUrlPath: activeVersion.withdrawUrlPath,
          rightsUrlPath: activeVersion.rightsUrlPath,
          grievanceUrlPath: activeVersion.grievanceUrlPath,
          purposes: activeVersion.inventorySnapshotJson,
          translations,
        },
      });
    } catch (error) {
      appLogger.error('public_notice_load_failed', {
        reason: error instanceof Error ? error.name : 'UnknownError',
      });
      res.status(500).json({ error: 'Failed to load public clinic notice' });
    }
  });

  // Feature 7: Placeholder Parent / Lawful Guardian consent step for under-18 records
  router.post('/public/clinics/:slug/parental-consent', async (req, res) => {
    const parsed = parentalConsentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Complete all parent/guardian fields and acknowledge the placeholder legal notice.',
      });
      return;
    }

    try {
      await ensureDemoClinicsSeeded();
      const [business] = await db
        .select()
        .from(businesses)
        .where(eq(businesses.slug, req.params.slug))
        .limit(1);

      if (!business) {
        res.status(404).json({ error: 'Clinic not found' });
        return;
      }

      const contactHash = computeBlindIndex(business.id, parsed.data.childContact);

      let [principal] = await db
        .select()
        .from(dataPrincipals)
        .where(
          and(
            eq(dataPrincipals.businessId, business.id),
            eq(dataPrincipals.contactHash, contactHash)
          )
        )
        .limit(1);

      if (!principal) {
        const [inserted] = await db
          .insert(dataPrincipals)
          .values({
            businessId: business.id,
            displayNameEnc: encryptField(parsed.data.childDisplayName),
            contactValueEnc: encryptField(parsed.data.childContact),
            contactHash,
            isChildUnder18: true,
            declaredAgeGroup: 'CHILD_UNDER_18',
          })
          .returning();
        principal = inserted;
      } else if (!principal.isChildUnder18) {
        const [updated] = await db
          .update(dataPrincipals)
          .set({ isChildUnder18: true, declaredAgeGroup: 'CHILD_UNDER_18' })
          .where(eq(dataPrincipals.id, principal.id))
          .returning();
        principal = updated;
      }

      const [parentRecord] = await db
        .insert(childParentalConsents)
        .values({
          businessId: business.id,
          dataPrincipalId: principal.id,
          guardianNameEnc: encryptField(parsed.data.guardianName),
          guardianContactEnc: encryptField(parsed.data.guardianContact),
          relationship: parsed.data.relationship,
          verificationStatus: 'PLACEHOLDER_COMPLETED',
          verificationMethod: 'PLACEHOLDER_UNVERIFIED_LEGAL_REVIEW',
          legalReviewDisclaimerAcknowledged: true,
          completedAt: new Date(),
        })
        .returning();

      await recordAuditLog({
        businessId: business.id,
        actorUserId: null,
        actorRole: 'DATA_PRINCIPAL',
        action: 'PARENTAL_CONSENT_PLACEHOLDER_RECORDED',
        resourceType: 'child_parental_consent',
        resourceId: parentRecord.id,
        outcome: 'SUCCESS',
        metadata: {
          relationship: parentRecord.relationship,
          verificationMethod: parentRecord.verificationMethod,
        },
      });

      res.status(201).json({
        parentalConsent: {
          id: parentRecord.id,
          relationship: parentRecord.relationship,
          verificationStatus: parentRecord.verificationStatus,
          verificationMethod: parentRecord.verificationMethod,
          completedAt: parentRecord.completedAt,
          notice:
            'PLACEHOLDER — LEGAL REVIEW: Verifiable parental consent (e.g., DigiLocker/Aadhaar/Digital Token) is not connected in this MVP.',
        },
      });
    } catch (error) {
      appLogger.error('parental_consent_record_failed', {
        reason: error instanceof Error ? error.name : 'UnknownError',
      });
      res.status(500).json({ error: 'Failed to record parental consent step' });
    }
  });

  // Feature 4 + Feature 7 Gate: Submit itemized consent decisions (GIVEN / REFUSED)
  router.post('/public/clinics/:slug/consents', async (req, res) => {
    const parsed = publicConsentSubmitSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Please enter name, contact details, age declaration, and at least one consent choice.',
      });
      return;
    }

    try {
      await ensureDemoClinicsSeeded();
      const [business] = await db
        .select()
        .from(businesses)
        .where(eq(businesses.slug, req.params.slug))
        .limit(1);

      if (!business) {
        res.status(404).json({ error: 'Clinic not found' });
        return;
      }

      // Verify notice version belongs strictly to this clinic
      const [version] = await db
        .select()
        .from(noticeVersions)
        .where(
          and(
            eq(noticeVersions.id, parsed.data.noticeVersionId),
            eq(noticeVersions.businessId, business.id),
            eq(noticeVersions.status, 'PUBLISHED')
          )
        )
        .limit(1);

      if (!version) {
        res.status(400).json({ error: 'Notice version is not active for this clinic' });
        return;
      }

      // Determine under-18 status from either explicit declaration or DOB
      let isChildUnder18 = parsed.data.declaredAgeGroup === 'CHILD_UNDER_18';
      if (parsed.data.dateOfBirth && parsed.data.dateOfBirth.trim() !== '') {
        try {
          if (isUnder18FromDob(parsed.data.dateOfBirth)) {
            isChildUnder18 = true;
          }
        } catch (dobErr) {
          res.status(400).json({
            error: dobErr instanceof Error ? dobErr.message : 'Invalid date of birth',
          });
          return;
        }
      }

      const contactHash = computeBlindIndex(business.id, parsed.data.contact);
      let [principal] = await db
        .select()
        .from(dataPrincipals)
        .where(
          and(
            eq(dataPrincipals.businessId, business.id),
            eq(dataPrincipals.contactHash, contactHash)
          )
        )
        .limit(1);

      if (principal?.isChildUnder18) {
        isChildUnder18 = true;
      }

      const hasAnyGiven = parsed.data.decisions.some((d) => d.status === 'GIVEN');

      // Validate parental consent strictly if under-18 and giving consent
      let verifiedParentConsentId: string | null = null;
      let parentVerificationStatus: 'PENDING' | 'PLACEHOLDER_COMPLETED' | null = null;

      if (isChildUnder18 && parsed.data.parentalConsentId) {
        const [parentRow] = await db
          .select()
          .from(childParentalConsents)
          .where(
            and(
              eq(childParentalConsents.id, parsed.data.parentalConsentId),
              eq(childParentalConsents.businessId, business.id)
            )
          )
          .limit(1);

        if (parentRow && (!principal || parentRow.dataPrincipalId === principal.id)) {
          verifiedParentConsentId = parentRow.id;
          parentVerificationStatus = parentRow.verificationStatus;
        }
      }

      try {
        assertChildConsentAllowed(isChildUnder18, hasAnyGiven, parentVerificationStatus);
      } catch (err) {
        if (err instanceof ChildConsentBlockedError) {
          await recordAuditLog({
            businessId: business.id,
            actorUserId: null,
            actorRole: 'DATA_PRINCIPAL',
            action: 'CHILD_CONSENT_BLOCKED_NO_PARENT',
            resourceType: 'consent_record',
            resourceId: version.id,
            outcome: 'DENIED',
            metadata: { noticeVersion: version.versionNumber },
          }).catch(() => {});

          res.status(403).json({
            code: err.code,
            error: err.message,
          });
          return;
        }
        throw err;
      }

      if (!principal) {
        const [inserted] = await db
          .insert(dataPrincipals)
          .values({
            businessId: business.id,
            displayNameEnc: encryptField(parsed.data.displayName),
            contactValueEnc: encryptField(parsed.data.contact),
            contactHash,
            isChildUnder18,
            declaredAgeGroup: isChildUnder18 ? 'CHILD_UNDER_18' : 'ADULT_18_PLUS',
          })
          .returning();
        principal = inserted;
      } else if (isChildUnder18 && !principal.isChildUnder18) {
        const [updated] = await db
          .update(dataPrincipals)
          .set({ isChildUnder18: true, declaredAgeGroup: 'CHILD_UNDER_18' })
          .where(eq(dataPrincipals.id, principal.id))
          .returning();
        principal = updated;
      }

      const receiptCode = generateReceiptCode();
      const now = new Date();

      const insertedRecords = await db
        .insert(consentRecords)
        .values(
          parsed.data.decisions.map((d) => ({
            businessId: business.id,
            dataPrincipalId: principal!.id,
            noticeVersionId: version.id,
            purposeCode: d.purposeCode,
            purposeLabel: d.purposeLabel,
            status: d.status,
            receiptCode,
            channel: parsed.data.channel,
            parentalConsentId: isChildUnder18 ? verifiedParentConsentId : null,
            recordedAt: now,
          }))
        )
        .returning();

      await recordAuditLog({
        businessId: business.id,
        actorUserId: null,
        actorRole: 'DATA_PRINCIPAL',
        action: 'CONSENT_DECISIONS_RECORDED',
        resourceType: 'consent_record',
        resourceId: receiptCode,
        outcome: 'SUCCESS',
        metadata: {
          noticeVersion: version.versionNumber,
          isChildUnder18,
          givenCount: parsed.data.decisions.filter((d) => d.status === 'GIVEN').length,
          refusedCount: parsed.data.decisions.filter((d) => d.status === 'REFUSED').length,
        },
      });

      res.status(201).json({
        receiptCode,
        recordedAt: now.toISOString(),
        noticeVersionNumber: version.versionNumber,
        isChildUnder18,
        parentalConsentLinked: Boolean(verifiedParentConsentId),
        decisions: insertedRecords.map((r) => ({
          id: r.id,
          purposeCode: r.purposeCode,
          purposeLabel: r.purposeLabel,
          status: r.status,
          recordedAt: r.recordedAt,
        })),
      });
    } catch (error) {
      appLogger.error('public_consent_submit_failed', {
        reason: error instanceof Error ? error.name : 'UnknownError',
      });
      res.status(500).json({ error: 'Failed to record consent decision' });
    }
  });

  // Feature 4: Easy Lookup for 1-Tap Consent Withdrawal
  router.post('/public/clinics/:slug/consents/lookup', async (req, res) => {
    const parsed = consentLookupSchema.safeParse(req.body);
    if (!parsed.success || (!parsed.data.receiptCode && !parsed.data.contact)) {
      res.status(400).json({ error: 'Enter your consent receipt code or contact details' });
      return;
    }

    try {
      await ensureDemoClinicsSeeded();
      const [business] = await db
        .select()
        .from(businesses)
        .where(eq(businesses.slug, req.params.slug))
        .limit(1);

      if (!business) {
        res.status(404).json({ error: 'Clinic not found' });
        return;
      }

      let rows: (typeof consentRecords.$inferSelect)[] = [];

      if (parsed.data.receiptCode) {
        rows = await db
          .select()
          .from(consentRecords)
          .where(
            and(
              eq(consentRecords.businessId, business.id),
              eq(consentRecords.receiptCode, parsed.data.receiptCode.trim().toUpperCase())
            )
          )
          .orderBy(desc(consentRecords.recordedAt));
      } else if (parsed.data.contact) {
        const contactHash = computeBlindIndex(business.id, parsed.data.contact);
        const [principal] = await db
          .select()
          .from(dataPrincipals)
          .where(
            and(
              eq(dataPrincipals.businessId, business.id),
              eq(dataPrincipals.contactHash, contactHash)
            )
          )
          .limit(1);

        if (principal) {
          rows = await db
            .select()
            .from(consentRecords)
            .where(
              and(
                eq(consentRecords.businessId, business.id),
                eq(consentRecords.dataPrincipalId, principal.id)
              )
            )
            .orderBy(desc(consentRecords.recordedAt));
        }
      }

      if (rows.length === 0) {
        res.status(404).json({ error: 'No consent records found for this clinic' });
        return;
      }

      // Compute latest status per (receiptCode + purposeCode)
      const latestByPurpose = new Map<string, typeof consentRecords.$inferSelect>();
      for (const row of rows) {
        const key = `${row.receiptCode}::${row.purposeCode}`;
        if (!latestByPurpose.has(key)) {
          latestByPurpose.set(key, row);
        }
      }

      const [principal] = await db
        .select()
        .from(dataPrincipals)
        .where(eq(dataPrincipals.id, rows[0].dataPrincipalId))
        .limit(1);

      let maskedName = 'Patient';
      if (principal) {
        try {
          maskedName = maskLabel(decryptField(principal.displayNameEnc));
        } catch {
          maskedName = 'Patient';
        }
      }

      res.json({
        receiptCode: rows[0].receiptCode,
        maskedName,
        isChildUnder18: principal?.isChildUnder18 ?? false,
        purposes: Array.from(latestByPurpose.values()).map((r) => ({
          receiptCode: r.receiptCode,
          purposeCode: r.purposeCode,
          purposeLabel: r.purposeLabel,
          status: r.status,
          recordedAt: r.recordedAt,
          noticeVersionId: r.noticeVersionId,
        })),
      });
    } catch (error) {
      appLogger.error('consent_lookup_failed', {
        reason: error instanceof Error ? error.name : 'UnknownError',
      });
      res.status(500).json({ error: 'Failed to look up consent records' });
    }
  });

  // Feature 4: 1-Tap Withdrawal (appends WITHDRAWN record preserving full immutable history)
  router.post('/public/clinics/:slug/consents/withdraw', async (req, res) => {
    const parsed = consentWithdrawSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide receipt code and at least one purpose to withdraw' });
      return;
    }

    try {
      await ensureDemoClinicsSeeded();
      const [business] = await db
        .select()
        .from(businesses)
        .where(eq(businesses.slug, req.params.slug))
        .limit(1);

      if (!business) {
        res.status(404).json({ error: 'Clinic not found' });
        return;
      }

      const receiptCode = parsed.data.receiptCode.trim().toUpperCase();
      const existing = await db
        .select()
        .from(consentRecords)
        .where(
          and(
            eq(consentRecords.businessId, business.id),
            eq(consentRecords.receiptCode, receiptCode)
          )
        )
        .orderBy(desc(consentRecords.recordedAt));

      if (existing.length === 0) {
        res.status(404).json({ error: 'Consent receipt not found for this clinic' });
        return;
      }

      const byPurpose = new Map<string, typeof consentRecords.$inferSelect>();
      for (const row of existing) {
        if (!byPurpose.has(row.purposeCode)) {
          byPurpose.set(row.purposeCode, row);
        }
      }

      const now = new Date();
      const toInsert: (typeof consentRecords.$inferInsert)[] = [];

      for (const code of parsed.data.purposeCodes) {
        const match = byPurpose.get(code);
        if (match) {
          toInsert.push({
            businessId: business.id,
            dataPrincipalId: match.dataPrincipalId,
            noticeVersionId: match.noticeVersionId,
            purposeCode: match.purposeCode,
            purposeLabel: match.purposeLabel,
            status: 'WITHDRAWN',
            receiptCode,
            channel: 'PUBLIC_WEB',
            parentalConsentId: match.parentalConsentId,
            recordedAt: now,
          });
        }
      }

      if (toInsert.length === 0) {
        res.status(400).json({ error: 'No matching purposes found on this receipt' });
        return;
      }

      const withdrawn = await db.insert(consentRecords).values(toInsert).returning();

      await recordAuditLog({
        businessId: business.id,
        actorUserId: null,
        actorRole: 'DATA_PRINCIPAL',
        action: 'CONSENT_WITHDRAWN',
        resourceType: 'consent_record',
        resourceId: receiptCode,
        outcome: 'SUCCESS',
        metadata: { withdrawnPurposes: withdrawn.map((w) => w.purposeCode) },
      });

      res.json({
        receiptCode,
        withdrawnAt: now.toISOString(),
        withdrawnPurposes: withdrawn.map((w) => ({
          id: w.id,
          purposeCode: w.purposeCode,
          purposeLabel: w.purposeLabel,
          status: w.status,
          recordedAt: w.recordedAt,
        })),
      });
    } catch (error) {
      appLogger.error('consent_withdraw_failed', {
        reason: error instanceof Error ? error.name : 'UnknownError',
      });
      res.status(500).json({ error: 'Failed to withdraw consent' });
    }
  });

  // Authenticated Clinic Consent Register & Under-18 Children View (Features 4 & 7)
  router.get(
    '/consents',
    requireAuth,
    requireAction('consent:read'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      if (typeof req.query.businessId === 'string' && req.query.businessId !== tenant.businessId) {
        await denyCrossTenant(req, res, 'consent_records', req.query.businessId);
        return;
      }

      try {
        const rows = await db
          .select({
            id: consentRecords.id,
            businessId: consentRecords.businessId,
            purposeCode: consentRecords.purposeCode,
            purposeLabel: consentRecords.purposeLabel,
            status: consentRecords.status,
            receiptCode: consentRecords.receiptCode,
            channel: consentRecords.channel,
            recordedAt: consentRecords.recordedAt,
            parentalConsentId: consentRecords.parentalConsentId,
            noticeVersionNumber: noticeVersions.versionNumber,
            principalId: dataPrincipals.id,
            displayNameEnc: dataPrincipals.displayNameEnc,
            contactValueEnc: dataPrincipals.contactValueEnc,
            isChildUnder18: dataPrincipals.isChildUnder18,
          })
          .from(consentRecords)
          .innerJoin(dataPrincipals, eq(consentRecords.dataPrincipalId, dataPrincipals.id))
          .innerJoin(noticeVersions, eq(consentRecords.noticeVersionId, noticeVersions.id))
          .where(eq(consentRecords.businessId, tenant.businessId))
          .orderBy(desc(consentRecords.recordedAt))
          .limit(100);

        const parentalRows = await db
          .select()
          .from(childParentalConsents)
          .where(eq(childParentalConsents.businessId, tenant.businessId));

        const parentMap = new Map(parentalRows.map((p) => [p.id, p]));

        const records = rows.map((r) => {
          const parent = r.parentalConsentId ? parentMap.get(r.parentalConsentId) : null;
          let displayName = '[Encrypted]';
          let contact = '[Encrypted]';
          let guardianName: string | null = null;
          try {
            displayName = decryptField(r.displayNameEnc);
            contact = decryptField(r.contactValueEnc);
            if (parent) {
              guardianName = decryptField(parent.guardianNameEnc);
            }
          } catch {
            // Keep safe fallback if key rotated across ephemeral test runs
          }

          return {
            id: r.id,
            businessId: r.businessId,
            receiptCode: r.receiptCode,
            noticeVersionNumber: r.noticeVersionNumber,
            purposeCode: r.purposeCode,
            purposeLabel: r.purposeLabel,
            status: r.status,
            channel: r.channel,
            recordedAt: r.recordedAt,
            displayName,
            contact,
            isChildUnder18: r.isChildUnder18,
            parentalConsent: parent
              ? {
                  id: parent.id,
                  guardianName,
                  relationship: parent.relationship,
                  verificationStatus: parent.verificationStatus,
                  verificationMethod: parent.verificationMethod,
                  completedAt: parent.completedAt,
                }
              : null,
          };
        });

        res.json({ records });
      } catch (error) {
        appLogger.error('consents_list_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to load consent records' });
      }
    }
  );

  // =========================================================================
  // FEATURE 5: DATA PRINCIPAL REQUEST TRACKER
  // =========================================================================

  router.post('/public/clinics/:slug/requests', async (req, res) => {
    const parsed = requestCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Please fill in request type, name, contact details, and request details.',
      });
      return;
    }

    try {
      await ensureDemoClinicsSeeded();
      const [business] = await db
        .select()
        .from(businesses)
        .where(eq(businesses.slug, req.params.slug))
        .limit(1);

      if (!business) {
        res.status(404).json({ error: 'Clinic not found' });
        return;
      }

      const now = new Date();
      const dueAt = computeRequestDueDate(parsed.data.requestType, now, parsed.data.targetDays);
      const referenceCode = generateReferenceCode('REQ');

      const [created] = await db
        .insert(principalRequests)
        .values({
          businessId: business.id,
          referenceCode,
          requestType: parsed.data.requestType,
          requesterNameEnc: encryptField(parsed.data.requesterName),
          requesterContactEnc: encryptField(parsed.data.requesterContact),
          requesterContactHash: computeBlindIndex(business.id, parsed.data.requesterContact),
          detailsEnc: encryptField(parsed.data.details),
          isForChildUnder18: parsed.data.isForChildUnder18,
          identityStatus: 'UNVERIFIED',
          status: 'OPEN',
          submittedAt: now,
          dueAt,
          legalReviewFlag:
            parsed.data.requestType === 'ERASURE' || parsed.data.isForChildUnder18,
        })
        .returning();

      await db.insert(requestEvents).values({
        businessId: business.id,
        requestId: created.id,
        actorUserId: null,
        eventType: 'REQUEST_SUBMITTED',
        note: `Submitted via public rights page (${created.requestType})`,
      });

      await recordAuditLog({
        businessId: business.id,
        actorUserId: null,
        actorRole: 'DATA_PRINCIPAL',
        action: 'PRINCIPAL_REQUEST_SUBMITTED',
        resourceType: 'principal_request',
        resourceId: created.id,
        outcome: 'SUCCESS',
        metadata: {
          requestType: created.requestType,
          isForChildUnder18: created.isForChildUnder18,
        },
      });

      res.status(201).json({
        referenceCode: created.referenceCode,
        requestType: created.requestType,
        submittedAt: created.submittedAt,
        dueAt: created.dueAt,
        identityStatus: created.identityStatus,
      });
    } catch (error) {
      appLogger.error('public_request_create_failed', {
        reason: error instanceof Error ? error.name : 'UnknownError',
      });
      res.status(500).json({ error: 'Failed to submit request' });
    }
  });

  router.get(
    '/requests',
    requireAuth,
    requireAction('request:read'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      if (typeof req.query.businessId === 'string' && req.query.businessId !== tenant.businessId) {
        await denyCrossTenant(req, res, 'principal_requests', req.query.businessId);
        return;
      }

      try {
        const rows = await db
          .select()
          .from(principalRequests)
          .where(eq(principalRequests.businessId, tenant.businessId))
          .orderBy(desc(principalRequests.submittedAt));

        const events = await db
          .select()
          .from(requestEvents)
          .where(eq(requestEvents.businessId, tenant.businessId))
          .orderBy(desc(requestEvents.createdAt));

        const eventsByRequest = new Map<string, typeof events>();
        for (const ev of events) {
          const list = eventsByRequest.get(ev.requestId) ?? [];
          list.push(ev);
          eventsByRequest.set(ev.requestId, list);
        }

        const now = new Date();
        const requests = rows.map((r) => {
          let requesterName = '[Encrypted]';
          let requesterContact = '[Encrypted]';
          let details = '[Encrypted]';
          try {
            requesterName = decryptField(r.requesterNameEnc);
            requesterContact = decryptField(r.requesterContactEnc);
            details = decryptField(r.detailsEnc);
          } catch {
            // Safe fallback
          }

          return {
            id: r.id,
            businessId: r.businessId,
            referenceCode: r.referenceCode,
            requestType: r.requestType,
            requesterName,
            requesterContact,
            details,
            isForChildUnder18: r.isForChildUnder18,
            identityStatus: r.identityStatus,
            identityVerifiedAt: r.identityVerifiedAt,
            identityMethodNote: r.identityMethodNote,
            status: r.status,
            submittedAt: r.submittedAt,
            dueAt: r.dueAt,
            daysRemaining: computeDaysRemaining(r.dueAt, now),
            urgency: getDueUrgency(r.dueAt, r.status, now),
            resolvedAt: r.resolvedAt,
            resolutionSummary: r.resolutionSummary,
            legalReviewFlag: r.legalReviewFlag,
            events: eventsByRequest.get(r.id) ?? [],
          };
        });

        res.json({ requests });
      } catch (error) {
        appLogger.error('requests_list_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to load Data Principal requests' });
      }
    }
  );

  // Staff / Owner walk-in request intake
  router.post(
    '/requests',
    requireAuth,
    requireAction('request:manage'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      if (typeof req.body?.businessId === 'string' && req.body.businessId !== tenant.businessId) {
        await denyCrossTenant(req, res, 'principal_requests', req.body.businessId);
        return;
      }

      const parsed = requestCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Please complete all required request fields.' });
        return;
      }

      try {
        const now = new Date();
        const dueAt = computeRequestDueDate(parsed.data.requestType, now, parsed.data.targetDays);
        const referenceCode = generateReferenceCode('REQ');

        const [created] = await db
          .insert(principalRequests)
          .values({
            businessId: tenant.businessId,
            referenceCode,
            requestType: parsed.data.requestType,
            requesterNameEnc: encryptField(parsed.data.requesterName),
            requesterContactEnc: encryptField(parsed.data.requesterContact),
            requesterContactHash: computeBlindIndex(tenant.businessId, parsed.data.requesterContact),
            detailsEnc: encryptField(parsed.data.details),
            isForChildUnder18: parsed.data.isForChildUnder18,
            identityStatus: 'UNVERIFIED',
            status: 'OPEN',
            submittedAt: now,
            dueAt,
            legalReviewFlag:
              parsed.data.requestType === 'ERASURE' || parsed.data.isForChildUnder18,
          })
          .returning();

        await db.insert(requestEvents).values({
          businessId: tenant.businessId,
          requestId: created.id,
          actorUserId: tenant.userId,
          eventType: 'REQUEST_LOGGED_IN_CLINIC',
          note: `Logged at clinic desk (${created.requestType})`,
        });

        await recordAuditLog({
          businessId: tenant.businessId,
          actorUserId: tenant.userId,
          actorRole: tenant.role,
          action: 'PRINCIPAL_REQUEST_LOGGED',
          resourceType: 'principal_request',
          resourceId: created.id,
          outcome: 'SUCCESS',
          metadata: { requestType: created.requestType },
        });

        res.status(201).json({
          request: {
            id: created.id,
            businessId: created.businessId,
            referenceCode: created.referenceCode,
            requestType: created.requestType,
            identityStatus: created.identityStatus,
            status: created.status,
            submittedAt: created.submittedAt,
            dueAt: created.dueAt,
          },
        });
      } catch (error) {
        appLogger.error('request_create_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to log request' });
      }
    }
  );

  // Verify requester identity step
  router.patch(
    '/requests/:requestId/verify-identity',
    requireAuth,
    requireAction('request:manage'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      const requestId = req.params.requestId;
      if (!UUID_REGEX.test(requestId)) {
        res.status(400).json({ error: 'Invalid request ID' });
        return;
      }

      const parsed = requestVerifyIdentitySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Provide identity status and non-PII verification method note' });
        return;
      }

      try {
        const [target] = await db
          .select()
          .from(principalRequests)
          .where(eq(principalRequests.id, requestId))
          .limit(1);

        if (!target) {
          res.status(404).json({ error: 'Request not found' });
          return;
        }
        if (target.businessId !== tenant.businessId) {
          await denyCrossTenant(req, res, 'principal_request', requestId);
          return;
        }

        const isVerified = parsed.data.identityStatus === 'VERIFIED';
        const [updated] = await db
          .update(principalRequests)
          .set({
            identityStatus: parsed.data.identityStatus,
            identityVerifiedAt: isVerified ? new Date() : null,
            identityVerifiedByUserId: isVerified ? tenant.userId : null,
            identityMethodNote: parsed.data.identityMethodNote,
            status: target.status === 'OPEN' && isVerified ? 'IN_REVIEW' : target.status,
          })
          .where(
            and(
              eq(principalRequests.id, requestId),
              eq(principalRequests.businessId, tenant.businessId)
            )
          )
          .returning();

        await db.insert(requestEvents).values({
          businessId: tenant.businessId,
          requestId,
          actorUserId: tenant.userId,
          eventType: `IDENTITY_${parsed.data.identityStatus}`,
          note: parsed.data.identityMethodNote,
        });

        await recordAuditLog({
          businessId: tenant.businessId,
          actorUserId: tenant.userId,
          actorRole: tenant.role,
          action: 'REQUEST_IDENTITY_UPDATED',
          resourceType: 'principal_request',
          resourceId: requestId,
          outcome: 'SUCCESS',
          metadata: { identityStatus: updated.identityStatus },
        });

        res.json({ request: updated });
      } catch (error) {
        appLogger.error('request_verify_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to update identity verification status' });
      }
    }
  );

  // Update request status (blocks RESOLVED unless identity is VERIFIED)
  router.patch(
    '/requests/:requestId/status',
    requireAuth,
    requireAction('request:manage'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      const requestId = req.params.requestId;
      if (!UUID_REGEX.test(requestId)) {
        res.status(400).json({ error: 'Invalid request ID' });
        return;
      }

      const parsed = requestStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid request status update' });
        return;
      }

      try {
        const [target] = await db
          .select()
          .from(principalRequests)
          .where(eq(principalRequests.id, requestId))
          .limit(1);

        if (!target) {
          res.status(404).json({ error: 'Request not found' });
          return;
        }
        if (target.businessId !== tenant.businessId) {
          await denyCrossTenant(req, res, 'principal_request', requestId);
          return;
        }

        if (parsed.data.status === 'RESOLVED') {
          try {
            assertRequestResolvable(target.identityStatus);
          } catch (err) {
            if (err instanceof IdentityVerificationRequiredError) {
              res.status(409).json({ code: err.code, error: err.message });
              return;
            }
            throw err;
          }
        }

        const [updated] = await db
          .update(principalRequests)
          .set({
            status: parsed.data.status,
            resolvedAt: parsed.data.status === 'RESOLVED' ? new Date() : target.resolvedAt,
            resolutionSummary: parsed.data.resolutionSummary ?? target.resolutionSummary,
          })
          .where(
            and(
              eq(principalRequests.id, requestId),
              eq(principalRequests.businessId, tenant.businessId)
            )
          )
          .returning();

        await db.insert(requestEvents).values({
          businessId: tenant.businessId,
          requestId,
          actorUserId: tenant.userId,
          eventType: `STATUS_${parsed.data.status}`,
          note: parsed.data.resolutionSummary || `Marked ${parsed.data.status}`,
        });

        await recordAuditLog({
          businessId: tenant.businessId,
          actorUserId: tenant.userId,
          actorRole: tenant.role,
          action: 'REQUEST_STATUS_UPDATED',
          resourceType: 'principal_request',
          resourceId: requestId,
          outcome: 'SUCCESS',
          metadata: { status: updated.status },
        });

        res.json({ request: updated });
      } catch (error) {
        appLogger.error('request_status_update_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to update request status' });
      }
    }
  );

  // =========================================================================
  // FEATURE 6: PERSONAL DATA BREACH LOG & 72-HOUR BOARD REPORT TIMER
  // =========================================================================

  router.get(
    '/breaches',
    requireAuth,
    requireAction('breach:read'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      if (typeof req.query.businessId === 'string' && req.query.businessId !== tenant.businessId) {
        await denyCrossTenant(req, res, 'breach_incidents', req.query.businessId);
        return;
      }

      try {
        const rows = await db
          .select()
          .from(breachIncidents)
          .where(eq(breachIncidents.businessId, tenant.businessId))
          .orderBy(desc(breachIncidents.discoveredAt));

        const now = new Date();
        const incidents = rows.map((row) => ({
          ...row,
          countdown: computeBreachCountdown(
            row.discoveredAt,
            row.boardDetailedReportSubmittedAt,
            now
          ),
        }));

        res.json({ incidents });
      } catch (error) {
        appLogger.error('breaches_list_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to load breach log' });
      }
    }
  );

  router.post(
    '/breaches',
    requireAuth,
    requireAction('breach:create'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      if (typeof req.body?.businessId === 'string' && req.body.businessId !== tenant.businessId) {
        await denyCrossTenant(req, res, 'breach_incidents', req.body.businessId);
        return;
      }

      const parsed = breachCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Please fill in title, discovery timestamp, affected categories, and non-PII summary.',
        });
        return;
      }

      try {
        const discoveredAt = new Date(parsed.data.discoveredAt);
        const dueAt = computeBreachDetailedDueAt(discoveredAt);
        const incidentCode = generateReferenceCode('BRCH');

        const [created] = await db
          .insert(breachIncidents)
          .values({
            businessId: tenant.businessId,
            incidentCode,
            title: parsed.data.title,
            discoveredAt,
            boardDetailedReportDueAt: dueAt,
            affectedDataCategories: parsed.data.affectedDataCategories,
            estimatedAffectedCount: parsed.data.estimatedAffectedCount,
            includesChildrenData: parsed.data.includesChildrenData,
            summaryNonPii: parsed.data.summaryNonPii,
            containmentActions: parsed.data.containmentActions ?? null,
            status: 'OPEN',
            createdByUserId: tenant.userId,
          })
          .returning();

        await recordAuditLog({
          businessId: tenant.businessId,
          actorUserId: tenant.userId,
          actorRole: tenant.role,
          action: 'BREACH_INCIDENT_LOGGED',
          resourceType: 'breach_incident',
          resourceId: created.id,
          outcome: 'SUCCESS',
          metadata: {
            incidentCode: created.incidentCode,
            estimatedAffectedCount: created.estimatedAffectedCount,
            includesChildrenData: created.includesChildrenData,
          },
        });

        res.status(201).json({
          incident: {
            ...created,
            countdown: computeBreachCountdown(
              created.discoveredAt,
              created.boardDetailedReportSubmittedAt
            ),
          },
        });
      } catch (error) {
        appLogger.error('breach_create_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to log breach incident' });
      }
    }
  );

  // Update breach notifications & 72-hour Board report status (OWNER only)
  router.patch(
    '/breaches/:breachId',
    requireAuth,
    requireAction('breach:manage'),
    async (req: AuthRequest, res) => {
      const tenant = req.tenant!;
      const breachId = req.params.breachId;
      if (!UUID_REGEX.test(breachId)) {
        res.status(400).json({ error: 'Invalid breach incident ID' });
        return;
      }

      const parsed = breachUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid breach update payload' });
        return;
      }

      try {
        const [target] = await db
          .select()
          .from(breachIncidents)
          .where(eq(breachIncidents.id, breachId))
          .limit(1);

        if (!target) {
          res.status(404).json({ error: 'Breach incident not found' });
          return;
        }
        if (target.businessId !== tenant.businessId) {
          await denyCrossTenant(req, res, 'breach_incident', breachId);
          return;
        }

        const now = new Date();
        const nextAffectedNotifiedAt = parsed.data.markAffectedNotified
          ? target.affectedNotifiedAt ?? now
          : target.affectedNotifiedAt;
        const nextBoardInitialAt = parsed.data.markBoardInitialIntimation
          ? target.boardInitialIntimationAt ?? now
          : target.boardInitialIntimationAt;
        const nextBoardDetailedAt = parsed.data.markBoardDetailedReportSubmitted
          ? target.boardDetailedReportSubmittedAt ?? now
          : target.boardDetailedReportSubmittedAt;

        const nextStatus =
          parsed.data.status ??
          (nextBoardDetailedAt && nextAffectedNotifiedAt ? 'REPORTED' : target.status);

        const [updated] = await db
          .update(breachIncidents)
          .set({
            containmentActions:
              parsed.data.containmentActions !== undefined
                ? parsed.data.containmentActions
                : target.containmentActions,
            affectedNotifiedAt: nextAffectedNotifiedAt,
            boardInitialIntimationAt: nextBoardInitialAt,
            boardDetailedReportSubmittedAt: nextBoardDetailedAt,
            status: nextStatus,
            updatedAt: now,
          })
          .where(
            and(
              eq(breachIncidents.id, breachId),
              eq(breachIncidents.businessId, tenant.businessId)
            )
          )
          .returning();

        await recordAuditLog({
          businessId: tenant.businessId,
          actorUserId: tenant.userId,
          actorRole: tenant.role,
          action: 'BREACH_INCIDENT_UPDATED',
          resourceType: 'breach_incident',
          resourceId: updated.id,
          outcome: 'SUCCESS',
          metadata: {
            status: updated.status,
            affectedNotified: Boolean(updated.affectedNotifiedAt),
            boardInitialSent: Boolean(updated.boardInitialIntimationAt),
            boardDetailedSubmitted: Boolean(updated.boardDetailedReportSubmittedAt),
          },
        });

        res.json({
          incident: {
            ...updated,
            countdown: computeBreachCountdown(
              updated.discoveredAt,
              updated.boardDetailedReportSubmittedAt,
              now
            ),
          },
        });
      } catch (error) {
        appLogger.error('breach_update_failed', {
          businessId: tenant.businessId,
          reason: error instanceof Error ? error.name : 'UnknownError',
        });
        res.status(500).json({ error: 'Failed to update breach incident' });
      }
    }
  );

  return router;
}
