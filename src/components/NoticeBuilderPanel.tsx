import { useState, type FormEvent } from 'react';
import { ExternalLink, FilePlus2, Globe, CheckCircle2 } from 'lucide-react';
import {
  generateNoticeDraft,
  publishNoticeVersion,
  saveNoticeTranslation,
} from '../lib/api';
import type { NoticeBuilderPayload, SessionInfo } from '../types/workspace';

interface NoticeBuilderPanelProps {
  token: string;
  session: SessionInfo;
  data: NoticeBuilderPayload | null;
  loading: boolean;
  onChanged: () => Promise<void>;
  onNavigatePublic: (path: string) => void;
}

const LANGUAGE_PRESETS = [
  { code: 'hi', label: 'Hindi (हिन्दी)' },
  { code: 'kn', label: 'Kannada (ಕನ್ನಡ)' },
  { code: 'mr', label: 'Marathi (मराठी)' },
  { code: 'ta', label: 'Tamil (தமிழ்)' },
];

export function NoticeBuilderPanel({
  token,
  session,
  data,
  loading,
  onChanged,
  onNavigatePublic,
}: NoticeBuilderPanelProps) {
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [selectedLocale, setSelectedLocale] = useState('en');
  const [showAddLocale, setShowAddLocale] = useState(false);
  const [newLocaleCode, setNewLocaleCode] = useState('hi');
  const [newHeadline, setNewHeadline] = useState('');
  const [newIntro, setNewIntro] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const versions = data?.versions ?? [];
  const activeVersion =
    versions.find((v) => v.id === selectedVersionId) ??
    versions.find((v) => v.status === 'PUBLISHED') ??
    versions[0] ??
    null;

  const currentTranslation =
    activeVersion?.translations.find((t) => t.locale === selectedLocale) ??
    activeVersion?.translations.find((t) => t.locale === 'en') ??
    activeVersion?.translations[0] ??
    null;

  const canManage = session.permissions.canPublishNotices;

  async function handleGenerateDraft() {
    setFeedback(null);
    setBusy(true);
    try {
      const res = await generateNoticeDraft(token);
      setSelectedVersionId(res.version.id);
      setSelectedLocale('en');
      setFeedback({
        type: 'success',
        text: `Generated draft v${res.version.versionNumber} from your current active Data Inventory.`,
      });
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to generate notice draft',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handlePublish(versionId: string, versionNumber: number) {
    setFeedback(null);
    setBusy(true);
    try {
      await publishNoticeVersion(token, versionId);
      setFeedback({
        type: 'success',
        text: `Published notice v${versionNumber}. Patients opening your public consent page now see v${versionNumber}.`,
      });
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to publish notice version',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleAddTranslation(e: FormEvent) {
    e.preventDefault();
    if (!activeVersion) return;
    setFeedback(null);

    const englishBase = activeVersion.translations.find((t) => t.locale === 'en');
    if (!newHeadline.trim() || !newIntro.trim()) {
      setFeedback({ type: 'error', text: 'Enter translated headline and intro paragraph.' });
      return;
    }

    setBusy(true);
    try {
      await saveNoticeTranslation(token, activeVersion.id, {
        locale: newLocaleCode,
        headline: newHeadline.trim(),
        introBody: newIntro.trim(),
        renderedSections: englishBase?.renderedSectionsJson ?? [
          { key: 'summary', heading: 'Notice Summary', body: newIntro.trim() },
        ],
        legalReviewNotes: englishBase?.legalReviewNotesJson ?? [],
      });
      setSelectedLocale(newLocaleCode);
      setShowAddLocale(false);
      setNewHeadline('');
      setNewIntro('');
      setFeedback({
        type: 'success',
        text: `Saved "${newLocaleCode}" translation slot on notice v${activeVersion.versionNumber}.`,
      });
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save translation',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Plain-Language Notice Builder</h2>
          <p className="text-sm text-slate-600 mt-1">
            Generated directly from your clinic&apos;s active Data Inventory. English first, structured
            for Indian regional languages.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => onNavigatePublic(`/c/${session.businessSlug}`)}
            className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <ExternalLink className="w-4 h-4" aria-hidden="true" />
            <span>Open Public Consent Page</span>
          </button>

          {canManage && (
            <button
              type="button"
              disabled={busy}
              onClick={handleGenerateDraft}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <FilePlus2 className="w-4 h-4" aria-hidden="true" />
              <span>Generate New Draft</span>
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`rounded-xl px-4 py-3 text-sm border ${
            feedback.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {!canManage && (
        <div className="rounded-xl bg-slate-100/80 border border-slate-200 p-4 text-sm text-slate-700">
          You are signed in as <strong>Staff</strong>. Only a Clinic Owner can generate new drafts
          or publish notice versions.
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3" aria-busy="true">
          <div className="h-10 bg-slate-100 rounded-lg animate-pulse" />
          <div className="h-40 bg-slate-100 rounded-lg animate-pulse" />
        </div>
      ) : !activeVersion ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
          <p className="text-sm text-slate-600">No notice versions created yet.</p>
          {canManage && (
            <button
              type="button"
              onClick={handleGenerateDraft}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-medium cursor-pointer"
            >
              Generate v1 Notice from Inventory
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Version list */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70">
              <h3 className="text-xs font-semibold text-slate-700">Notice Versions</h3>
            </div>
            <ul className="divide-y divide-slate-200">
              {versions.map((v) => {
                const selected = v.id === activeVersion.id;
                return (
                  <li key={v.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedVersionId(v.id);
                        setSelectedLocale('en');
                      }}
                      className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                        selected ? 'bg-teal-50/60' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                          Version v{v.versionNumber}
                        </span>
                        <span
                          className={`text-xs font-medium ${
                            v.status === 'PUBLISHED'
                              ? 'text-emerald-700'
                              : v.status === 'DRAFT'
                                ? 'text-amber-700'
                                : 'text-slate-500'
                          }`}
                        >
                          {v.status === 'PUBLISHED'
                            ? 'Published'
                            : v.status === 'DRAFT'
                              ? 'Draft'
                              : 'Archived'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        {v.translations.map((t) => t.locale.toUpperCase()).join(', ')} ·{' '}
                        {v.inventorySnapshotJson.length} data categories
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Selected Version Preview & Actions */}
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-200">
              <div>
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    v{activeVersion.versionNumber}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{activeVersion.status}</span>
                  {activeVersion.publishedAt && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Published {new Date(activeVersion.publishedAt).toLocaleDateString('en-IN')}
                      </span>
                    </>
                  )}
                </div>
                <h3 className="text-lg font-bold text-slate-900 mt-1">
                  {currentTranslation?.headline}
                </h3>
              </div>

              {canManage && activeVersion.status === 'DRAFT' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handlePublish(activeVersion.id, activeVersion.versionNumber)}
                  className="min-h-[44px] px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>Publish v{activeVersion.versionNumber}</span>
                </button>
              )}
            </div>

            {/* Language Selector (English first, ready for Indian languages) */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {activeVersion.translations.map((t) => (
                  <button
                    key={t.locale}
                    type="button"
                    onClick={() => setSelectedLocale(t.locale)}
                    className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                      selectedLocale === t.locale
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600'
                    }`}
                  >
                    {t.locale.toUpperCase()}
                  </button>
                ))}
              </div>

              {canManage && (
                <button
                  type="button"
                  onClick={() => setShowAddLocale((v) => !v)}
                  className="min-h-[36px] px-3 py-1 text-xs font-medium text-teal-800 border border-teal-200 rounded-lg hover:bg-teal-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{showAddLocale ? 'Close Language Form' : 'Add Language Slot'}</span>
                </button>
              )}
            </div>

            {showAddLocale && canManage && (
              <form
                onSubmit={handleAddTranslation}
                className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="notice-locale" className="block text-xs font-medium text-slate-700 mb-1">
                      Language
                    </label>
                    <select
                      id="notice-locale"
                      value={newLocaleCode}
                      onChange={(e) => setNewLocaleCode(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      {LANGUAGE_PRESETS.map((p) => (
                        <option key={p.code} value={p.code}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="notice-headline-i18n" className="block text-xs font-medium text-slate-700 mb-1">
                      Translated headline
                    </label>
                    <input
                      id="notice-headline-i18n"
                      type="text"
                      value={newHeadline}
                      onChange={(e) => setNewHeadline(e.target.value)}
                      placeholder="e.g. गोपनीयता और सहमति सूचना"
                      className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="notice-intro-i18n" className="block text-xs font-medium text-slate-700 mb-1">
                    Translated plain-language introduction
                  </label>
                  <textarea
                    id="notice-intro-i18n"
                    rows={2}
                    value={newIntro}
                    onChange={(e) => setNewIntro(e.target.value)}
                    placeholder="Enter verified regional language notice introduction..."
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={busy}
                    className="min-h-[40px] px-4 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-medium cursor-pointer"
                  >
                    Save Language Translation
                  </button>
                </div>
              </form>
            )}

            {/* Rendered Plain-Language Notice Body */}
            {currentTranslation && (
              <div className="space-y-4">
                <p className="text-sm text-slate-700 leading-relaxed">
                  {currentTranslation.introBody}
                </p>

                <div className="space-y-4 pt-2">
                  {currentTranslation.renderedSectionsJson.map((sec) => (
                    <div key={sec.key} className="pt-3 border-t border-slate-100">
                      <h4 className="text-sm font-semibold text-slate-900">{sec.heading}</h4>
                      <p className="text-sm text-slate-700 mt-1 whitespace-pre-line leading-relaxed">
                        {sec.body}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Required Patient Action Links */}
                <div className="pt-4 border-t border-slate-200 space-y-2">
                  <p className="text-xs font-semibold text-slate-700">
                    Direct Links Embedded in Notice
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onNavigatePublic(activeVersion.withdrawUrlPath)}
                      className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-teal-800 border border-teal-200 bg-teal-50/40 rounded-lg hover:bg-teal-50 cursor-pointer"
                    >
                      Withdraw Consent ({activeVersion.withdrawUrlPath})
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigatePublic(activeVersion.rightsUrlPath)}
                      className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-800 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      Exercise Rights ({activeVersion.rightsUrlPath})
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigatePublic(activeVersion.grievanceUrlPath)}
                      className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-800 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      Lodge Grievance ({activeVersion.grievanceUrlPath})
                    </button>
                  </div>
                </div>

                {/* LEGAL REVIEW checklist */}
                {currentTranslation.legalReviewNotesJson.length > 0 && (
                  <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-4 space-y-1.5 text-xs text-amber-950">
                    <p className="font-semibold text-amber-900">
                      Items Marked for Legal Review
                    </p>
                    <ul className="list-disc pl-4 space-y-1">
                      {currentTranslation.legalReviewNotesJson.map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
