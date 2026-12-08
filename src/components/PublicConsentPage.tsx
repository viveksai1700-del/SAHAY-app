import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Check, CheckCircle2, Copy, ShieldAlert, Undo2 } from 'lucide-react';
import {
  fetchPublicClinicNotice,
  lookupPublicConsents,
  recordPublicParentalConsent,
  submitPublicConsent,
  withdrawPublicConsents,
} from '../lib/api';
import type { PublicClinicNoticePayload } from '../types/workspace';

interface PublicConsentPageProps {
  slug: string;
  initialMode: 'give' | 'withdraw';
  onNavigate: (path: string) => void;
  hasClinicSession: boolean;
}

function checkDobUnder18(dob: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob);
  if (!m) return false;
  const now = new Date();
  let age = now.getFullYear() - Number(m[1]);
  const monthDiff = now.getMonth() + 1 - Number(m[2]);
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < Number(m[3]))) {
    age -= 1;
  }
  return age < 18;
}

export function PublicConsentPage({
  slug,
  initialMode,
  onNavigate,
  hasClinicSession,
}: PublicConsentPageProps) {
  const [mode, setMode] = useState<'give' | 'withdraw'>(initialMode);
  const [payload, setPayload] = useState<PublicClinicNoticePayload | null>(null);
  const [locale, setLocale] = useState('en');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Give consent state
  const [displayName, setDisplayName] = useState('');
  const [contact, setContact] = useState('');
  const [declaredAgeGroup, setDeclaredAgeGroup] = useState<'ADULT_18_PLUS' | 'CHILD_UNDER_18'>(
    'ADULT_18_PLUS'
  );
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [decisions, setDecisions] = useState<Record<string, 'GIVEN' | 'REFUSED'>>({});

  // Feature 7: Parent / Guardian Placeholder Step state
  const [guardianName, setGuardianName] = useState('');
  const [guardianContact, setGuardianContact] = useState('');
  const [relationship, setRelationship] = useState<'PARENT' | 'LAWFUL_GUARDIAN'>('PARENT');
  const [ackPlaceholder, setAckPlaceholder] = useState(false);
  const [parentalConsentId, setParentalConsentId] = useState<string | null>(null);
  const [parentalNotice, setParentalNotice] = useState<string | null>(null);
  const [parentBusy, setParentBusy] = useState(false);

  // Submit & receipt state
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{
    receiptCode: string;
    recordedAt: string;
    noticeVersionNumber: number;
    isChildUnder18: boolean;
    decisions: { purposeCode: string; purposeLabel: string; status: string }[];
  } | null>(null);

  // Withdraw consent state
  const [lookupInput, setLookupInput] = useState('');
  const [lookupMode, setLookupMode] = useState<'receipt' | 'contact'>('receipt');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [foundRecord, setFoundRecord] = useState<{
    receiptCode: string;
    maskedName: string;
    isChildUnder18: boolean;
    purposes: {
      receiptCode: string;
      purposeCode: string;
      purposeLabel: string;
      status: 'GIVEN' | 'REFUSED' | 'WITHDRAWN';
      recordedAt: string;
    }[];
  } | null>(null);
  const [withdrawSuccess, setWithdrawSuccess] = useState<string | null>(null);
  const [copiedReceipt, setCopiedReceipt] = useState(false);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    fetchPublicClinicNotice(slug)
      .then((res) => {
        if (!active) return;
        setPayload(res);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to load clinic notice');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  const dobIsUnder18 = dateOfBirth ? checkDobUnder18(dateOfBirth) : false;
  const isChildUnder18 = declaredAgeGroup === 'CHILD_UNDER_18' || dobIsUnder18;
  const hasAnyGiven = Object.values(decisions).some((v) => v === 'GIVEN');
  const isBlockedByChildGate = isChildUnder18 && hasAnyGiven && !parentalConsentId;

  const activeTranslation =
    payload?.noticeVersion.translations.find((t) => t.locale === locale) ??
    payload?.noticeVersion.translations.find((t) => t.locale === 'en') ??
    payload?.noticeVersion.translations[0] ??
    null;

  async function handleCompleteParentStep(e: FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    if (!displayName.trim() || !contact.trim()) {
      setSubmitError('Enter the child patient name and contact details above first.');
      return;
    }
    if (!guardianName.trim() || !guardianContact.trim() || !ackPlaceholder) {
      setSubmitError(
        'Enter parent/guardian name, contact, and acknowledge the placeholder verification disclaimer.'
      );
      return;
    }

    setParentBusy(true);
    try {
      const res = await recordPublicParentalConsent(slug, {
        childDisplayName: displayName.trim(),
        childContact: contact.trim(),
        guardianName: guardianName.trim(),
        guardianContact: guardianContact.trim(),
        relationship,
        legalReviewDisclaimerAcknowledged: true,
      });
      setParentalConsentId(res.parentalConsent.id);
      setParentalNotice(res.parentalConsent.notice);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to record parental consent step'
      );
    } finally {
      setParentBusy(false);
    }
  }

  async function handleSubmitConsent(e: FormEvent) {
    e.preventDefault();
    if (!payload) return;
    setSubmitError(null);

    if (!displayName.trim() || !contact.trim()) {
      setSubmitError('Please enter fake patient name and phone/email.');
      return;
    }

    const decisionList = payload.noticeVersion.purposes
      .filter((p) => decisions[p.purposeCode])
      .map((p) => ({
        purposeCode: p.purposeCode,
        purposeLabel: p.dataType,
        status: decisions[p.purposeCode],
      }));

    if (decisionList.length === 0) {
      setSubmitError('Please choose Give Consent or Refuse for at least one purpose.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitPublicConsent(slug, {
        noticeVersionId: payload.noticeVersion.id,
        displayName: displayName.trim(),
        contact: contact.trim(),
        declaredAgeGroup: isChildUnder18 ? 'CHILD_UNDER_18' : 'ADULT_18_PLUS',
        dateOfBirth: dateOfBirth || undefined,
        parentalConsentId,
        decisions: decisionList,
      });
      setReceipt(res);
      setLookupInput(res.receiptCode);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to record consent');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLookup(e: FormEvent) {
    e.preventDefault();
    setLookupError(null);
    setWithdrawSuccess(null);
    setFoundRecord(null);
    if (!lookupInput.trim()) {
      setLookupError('Enter your receipt code or contact details.');
      return;
    }
    setLookupBusy(true);
    try {
      const res = await lookupPublicConsents(
        slug,
        lookupMode === 'receipt'
          ? { receiptCode: lookupInput.trim() }
          : { contact: lookupInput.trim() }
      );
      setFoundRecord(res);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'No consent records found');
    } finally {
      setLookupBusy(false);
    }
  }

  async function handleWithdrawPurposes(receiptCode: string, purposeCodes: string[]) {
    setLookupError(null);
    setWithdrawSuccess(null);
    setLookupBusy(true);
    try {
      const res = await withdrawPublicConsents(slug, { receiptCode, purposeCodes });
      setWithdrawSuccess(
        `Consent withdrawn at ${new Date(res.withdrawnAt).toLocaleString('en-IN')} for ${res.withdrawnPurposes.length} purpose(s).`
      );
      // Refresh lookup view
      const refreshed = await lookupPublicConsents(slug, { receiptCode });
      setFoundRecord(refreshed);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Unable to withdraw consent');
    } finally {
      setLookupBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F4F7F6] text-[#0F172A] flex flex-col">
      <header className="sticky top-0 z-30 h-[52px] bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="min-h-[40px] text-xs font-medium text-slate-700 hover:text-slate-900 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>{hasClinicSession ? 'Back to Clinic Workspace' : 'Clinic Sign In'}</span>
        </button>

        <span className="text-xs font-mono text-slate-500 truncate">
          {payload ? `Notice v${payload.noticeVersion.versionNumber}` : 'Public Consent Page'}
        </span>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3" aria-busy="true">
            <div className="h-8 bg-slate-100 rounded-lg animate-pulse" />
            <div className="h-32 bg-slate-100 rounded-lg animate-pulse" />
          </div>
        ) : loadError || !payload ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
            <h1 className="text-lg font-bold text-slate-900">Notice Unavailable</h1>
            <p className="text-sm text-slate-600">{loadError || 'Clinic not found'}</p>
          </div>
        ) : (
          <>
            {/* Clinic Heading & Mode Switcher (Withdraw as easy as Give) */}
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div>
                  <p className="text-xs text-teal-800 font-medium">
                    Plain-Language Patient Consent · Notice v{payload.noticeVersion.versionNumber}
                  </p>
                  <h1 className="text-2xl font-bold text-slate-900 mt-1">{payload.clinic.name}</h1>
                </div>

                {payload.noticeVersion.translations.length > 1 && (
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
                    {payload.noticeVersion.translations.map((t) => (
                      <button
                        key={t.locale}
                        type="button"
                        onClick={() => setLocale(t.locale)}
                        className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                          locale === t.locale ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                        }`}
                      >
                        {t.locale.toUpperCase()}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Equal prominence tabs: Give Consent | Withdraw Consent */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-xl">
                <button
                  type="button"
                  onClick={() => setMode('give')}
                  className={`min-h-[44px] px-4 py-2 text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                    mode === 'give'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Give / Refuse Consent
                </button>
                <button
                  type="button"
                  onClick={() => setMode('withdraw')}
                  className={`min-h-[44px] px-4 py-2 text-sm font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    mode === 'withdraw'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Undo2 className="w-4 h-4" aria-hidden="true" />
                  <span>Withdraw Consent</span>
                </button>
              </div>
            </div>

            {mode === 'give' ? (
              receipt ? (
                <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <h2 className="text-lg font-bold text-slate-900">Consent Decision Recorded</h2>
                      <p className="text-sm text-slate-600 mt-1">
                        Save your receipt code below. You can withdraw consent in one tap at any
                        time.
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <p className="text-xs text-slate-500">Consent Receipt Code</p>
                      <div className="flex items-center gap-2.5 mt-0.5">
                        <p className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                          {receipt.receiptCode}
                        </p>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(receipt.receiptCode);
                            } catch {
                              // Ignore if clipboard blocked
                            }
                            setCopiedReceipt(true);
                            window.setTimeout(() => setCopiedReceipt(false), 2000);
                          }}
                          className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                        >
                          {copiedReceipt ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                              <span className="text-emerald-700">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                    <div className="text-xs text-slate-600 font-mono tabular-nums">
                      Notice v{receipt.noticeVersionNumber} ·{' '}
                      {new Date(receipt.recordedAt).toLocaleString('en-IN')}
                    </div>
                  </div>

                  <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
                    {receipt.decisions.map((d) => (
                      <li
                        key={d.purposeCode}
                        className="px-4 py-3 flex items-center justify-between gap-3 text-sm"
                      >
                        <span className="text-slate-900">{d.purposeLabel}</span>
                        <span
                          className={`text-xs font-semibold ${
                            d.status === 'GIVEN' ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {d.status}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setLookupMode('receipt');
                        setLookupInput(receipt.receiptCode);
                        setMode('withdraw');
                      }}
                      className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
                    >
                      Withdraw This Consent
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReceipt(null);
                        setDecisions({});
                        setParentalConsentId(null);
                      }}
                      className="min-h-[44px] px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-medium cursor-pointer"
                    >
                      Record Another Patient
                    </button>
                  </div>
                </section>
              ) : (
                <div className="space-y-6">
                  {/* Plain-language notice summary */}
                  {activeTranslation && (
                    <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
                      <h2 className="text-base font-bold text-slate-900">
                        {activeTranslation.headline}
                      </h2>
                      <p className="text-sm text-slate-700 leading-relaxed">
                        {activeTranslation.introBody}
                      </p>
                      <details className="pt-2 border-t border-slate-100">
                        <summary className="text-xs font-semibold text-teal-800 cursor-pointer py-1">
                          Read full plain-language notice details
                        </summary>
                        <div className="mt-3 space-y-3 text-sm text-slate-700">
                          {activeTranslation.renderedSectionsJson.map((sec) => (
                            <div key={sec.key}>
                              <h3 className="font-semibold text-slate-900 text-xs">{sec.heading}</h3>
                              <p className="whitespace-pre-line text-xs mt-1 leading-relaxed">
                                {sec.body}
                              </p>
                            </div>
                          ))}
                        </div>
                      </details>
                      <div className="pt-3 border-t border-slate-100 flex flex-wrap gap-3 text-xs">
                        <button
                          type="button"
                          onClick={() => onNavigate(payload.noticeVersion.rightsUrlPath)}
                          className="text-teal-800 font-medium hover:underline cursor-pointer"
                        >
                          Exercise your rights
                        </button>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <button
                          type="button"
                          onClick={() => onNavigate(payload.noticeVersion.grievanceUrlPath)}
                          className="text-teal-800 font-medium hover:underline cursor-pointer"
                        >
                          Lodge a complaint / grievance
                        </button>
                      </div>
                    </section>
                  )}

                  {submitError && (
                    <div
                      role="alert"
                      className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800"
                    >
                      {submitError}
                    </div>
                  )}

                  {/* Patient Details & Age Check */}
                  <form onSubmit={handleSubmitConsent} className="space-y-6">
                    <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
                      <h2 className="text-base font-bold text-slate-900">
                        1. Patient Details (Use Fake Demo Data Only)
                      </h2>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label
                            htmlFor="consent-name"
                            className="block text-xs font-medium text-slate-700 mb-1"
                          >
                            Patient name (fake)
                          </label>
                          <input
                            id="consent-name"
                            type="text"
                            value={displayName}
                            onChange={(e) => setDisplayName(e.target.value)}
                            placeholder="e.g. Meena Demo Patient"
                            className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="consent-contact"
                            className="block text-xs font-medium text-slate-700 mb-1"
                          >
                            Phone or email (fake, encrypted at rest)
                          </label>
                          <input
                            id="consent-contact"
                            type="text"
                            value={contact}
                            onChange={(e) => setContact(e.target.value)}
                            placeholder="meena.patient@example.invalid"
                            className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="consent-age-group"
                            className="block text-xs font-medium text-slate-700 mb-1"
                          >
                            Age declaration (under-18 check)
                          </label>
                          <select
                            id="consent-age-group"
                            value={declaredAgeGroup}
                            onChange={(e) => {
                              setDeclaredAgeGroup(
                                e.target.value as 'ADULT_18_PLUS' | 'CHILD_UNDER_18'
                              );
                              setParentalConsentId(null);
                            }}
                            className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                          >
                            <option value="ADULT_18_PLUS">18 years or older (Adult)</option>
                            <option value="CHILD_UNDER_18">Under 18 years (Child)</option>
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor="consent-dob"
                            className="block text-xs font-medium text-slate-700 mb-1"
                          >
                            Date of birth (optional auto-check)
                          </label>
                          <input
                            id="consent-dob"
                            type="date"
                            value={dateOfBirth}
                            onChange={(e) => {
                              setDateOfBirth(e.target.value);
                              setParentalConsentId(null);
                            }}
                            className="w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                          />
                        </div>
                      </div>
                    </section>

                    {/* Feature 7: Under-18 Parent / Guardian Gate */}
                    {isChildUnder18 && (
                      <section className="bg-amber-50/70 border border-amber-300 rounded-2xl p-5 sm:p-6 space-y-4">
                        <div className="flex items-start gap-2.5">
                          <ShieldAlert
                            className="w-5 h-5 text-amber-800 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <div>
                            <h2 className="text-base font-bold text-amber-950">
                              Under-18 Record Flagged — Parent / Guardian Step Required
                            </h2>
                            <p className="text-xs text-amber-900 mt-1 leading-relaxed">
                              Consent for a child under 18 is <strong>blocked</strong> until a
                              parent or lawful guardian completes this step.{' '}
                              <strong>PLACEHOLDER — LEGAL REVIEW:</strong> Real verifiable parental
                              consent (e.g., DigiLocker / Aadhaar / Digital Token per DPDP Rules)
                              is not connected in this MVP.
                            </p>
                          </div>
                        </div>

                        {parentalConsentId ? (
                          <div className="rounded-xl bg-white border border-emerald-300 p-4 text-sm text-emerald-900 space-y-1">
                            <p className="font-semibold">
                              Parent / Guardian Placeholder Step Completed
                            </p>
                            <p className="text-xs text-slate-700">{parentalNotice}</p>
                          </div>
                        ) : (
                          <div className="bg-white border border-amber-200 rounded-xl p-4 space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div>
                                <label
                                  htmlFor="parent-name"
                                  className="block text-xs font-medium text-slate-700 mb-1"
                                >
                                  Parent / Guardian name (fake)
                                </label>
                                <input
                                  id="parent-name"
                                  type="text"
                                  value={guardianName}
                                  onChange={(e) => setGuardianName(e.target.value)}
                                  placeholder="e.g. Sunita Rao (Fake Parent)"
                                  className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                                />
                              </div>
                              <div>
                                <label
                                  htmlFor="parent-contact"
                                  className="block text-xs font-medium text-slate-700 mb-1"
                                >
                                  Parent / Guardian contact (fake)
                                </label>
                                <input
                                  id="parent-contact"
                                  type="text"
                                  value={guardianContact}
                                  onChange={(e) => setGuardianContact(e.target.value)}
                                  placeholder="+91 90000 00199"
                                  className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                                />
                              </div>
                              <div>
                                <label
                                  htmlFor="parent-rel"
                                  className="block text-xs font-medium text-slate-700 mb-1"
                                >
                                  Relationship
                                </label>
                                <select
                                  id="parent-rel"
                                  value={relationship}
                                  onChange={(e) =>
                                    setRelationship(
                                      e.target.value as 'PARENT' | 'LAWFUL_GUARDIAN'
                                    )
                                  }
                                  className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                                >
                                  <option value="PARENT">Parent</option>
                                  <option value="LAWFUL_GUARDIAN">Lawful Guardian</option>
                                </select>
                              </div>
                            </div>

                            <label className="flex items-start gap-2.5 text-xs text-slate-800 cursor-pointer pt-1">
                              <input
                                type="checkbox"
                                checked={ackPlaceholder}
                                onChange={(e) => setAckPlaceholder(e.target.checked)}
                                className="w-4 h-4 mt-0.5 accent-amber-700"
                              />
                              <span>
                                I confirm I am the parent or lawful guardian and understand that
                                this verification step is a <strong>placeholder (LEGAL REVIEW)</strong>{' '}
                                pending approved DPDP verifiable parental consent integration.
                              </span>
                            </label>

                            <button
                              type="button"
                              disabled={parentBusy}
                              onClick={handleCompleteParentStep}
                              className="min-h-[44px] px-4 py-2 rounded-lg bg-amber-800 hover:bg-amber-900 text-white text-sm font-medium cursor-pointer"
                            >
                              {parentBusy
                                ? 'Recording...'
                                : 'Complete Parent Step (Placeholder)'}
                            </button>
                          </div>
                        )}
                      </section>
                    )}

                    {/* Itemized Purposes */}
                    <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div>
                          <h2 className="text-base font-bold text-slate-900">
                            2. Choose Consent Per Purpose
                          </h2>
                          <p className="text-xs text-slate-600 mt-0.5">
                            Choose Give Consent or Refuse individually ({Object.keys(decisions).length}{' '}
                            of {payload.noticeVersion.purposes.length} selected).
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              const allGiven: Record<string, 'GIVEN' | 'REFUSED'> = {};
                              for (const p of payload.noticeVersion.purposes) {
                                allGiven[p.purposeCode] = 'GIVEN';
                              }
                              setDecisions(allGiven);
                            }}
                            className="min-h-[36px] px-3 py-1 rounded-lg border border-teal-200 bg-teal-50/70 hover:bg-teal-100 text-teal-800 text-xs font-medium cursor-pointer whitespace-nowrap"
                          >
                            Give All
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const allRefused: Record<string, 'GIVEN' | 'REFUSED'> = {};
                              for (const p of payload.noticeVersion.purposes) {
                                allRefused[p.purposeCode] = 'REFUSED';
                              }
                              setDecisions(allRefused);
                            }}
                            className="min-h-[36px] px-3 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium cursor-pointer whitespace-nowrap"
                          >
                            Refuse All
                          </button>
                        </div>
                      </div>

                      <ul className="divide-y divide-slate-200">
                        {payload.noticeVersion.purposes.map((item) => {
                          const choice = decisions[item.purposeCode];
                          return (
                            <li key={item.purposeCode} className="py-4 space-y-2.5">
                              <div>
                                <h3 className="text-sm font-semibold text-slate-900">
                                  {item.dataType}
                                </h3>
                                <p className="text-xs text-slate-600 mt-0.5">
                                  {item.purposeSummary}
                                </p>
                                <p className="text-[11px] text-slate-500 mt-1">
                                  Shared with: {item.sharedWith} · Kept for{' '}
                                  {item.retentionPeriodValue}{' '}
                                  {item.retentionPeriodValue === 1
                                    ? item.retentionPeriodUnit.toLowerCase().replace(/s$/, '')
                                    : item.retentionPeriodUnit.toLowerCase()}
                                </p>
                              </div>

                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  aria-pressed={choice === 'GIVEN'}
                                  onClick={() =>
                                    setDecisions((prev) => ({
                                      ...prev,
                                      [item.purposeCode]: 'GIVEN',
                                    }))
                                  }
                                  className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                                    choice === 'GIVEN'
                                      ? 'bg-teal-700 border-teal-700 text-white'
                                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                                  }`}
                                >
                                  Give Consent
                                </button>
                                <button
                                  type="button"
                                  aria-pressed={choice === 'REFUSED'}
                                  onClick={() =>
                                    setDecisions((prev) => ({
                                      ...prev,
                                      [item.purposeCode]: 'REFUSED',
                                    }))
                                  }
                                  className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                                    choice === 'REFUSED'
                                      ? 'bg-red-700 border-red-700 text-white'
                                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                                  }`}
                                >
                                  Refuse
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>

                      <div className="pt-3 border-t border-slate-200 space-y-2">
                        {isBlockedByChildGate && (
                          <p className="text-xs font-medium text-amber-900">
                            Submit is blocked until the Parent / Lawful Guardian step above is
                            completed (or select Refuse).
                          </p>
                        )}
                        <button
                          type="submit"
                          disabled={submitting || isBlockedByChildGate}
                          className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 disabled:text-slate-600 text-white text-sm font-semibold cursor-pointer disabled:cursor-not-allowed"
                        >
                          {submitting
                            ? 'Recording Consent...'
                            : isBlockedByChildGate
                              ? 'Blocked — Complete Parent Step Above'
                              : `Record My Consent Decisions (Notice v${payload.noticeVersion.versionNumber})`}
                        </button>
                      </div>
                    </section>
                  </form>
                </div>
              )
            ) : (
              /* Withdraw Consent Tab — equally easy 1-tap revocation */
              <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Withdraw Consent Easily</h2>
                  <p className="text-sm text-slate-600 mt-1">
                    Withdrawing consent is as quick as giving it. Look up your consent using your
                    receipt code or the phone/email you provided.
                  </p>
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
                  <button
                    type="button"
                    onClick={() => setLookupMode('receipt')}
                    className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                      lookupMode === 'receipt' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    By Receipt Code
                  </button>
                  <button
                    type="button"
                    onClick={() => setLookupMode('contact')}
                    className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                      lookupMode === 'contact' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    By Phone / Email
                  </button>
                </div>

                <form onSubmit={handleLookup} className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    aria-label={
                      lookupMode === 'receipt' ? 'Consent receipt code' : 'Phone or email'
                    }
                    value={lookupInput}
                    onChange={(e) => setLookupInput(e.target.value)}
                    placeholder={
                      lookupMode === 'receipt'
                        ? 'e.g. RCPT-DEMO1001'
                        : 'e.g. priya.demo@example.invalid'
                    }
                    className="flex-1 min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <button
                    type="submit"
                    disabled={lookupBusy}
                    className="min-h-[44px] px-5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium cursor-pointer whitespace-nowrap"
                  >
                    {lookupBusy ? 'Finding...' : 'Find My Consent'}
                  </button>
                </form>

                {payload.clinic.isDemo && !foundRecord && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>Demo helper:</span>
                    <button
                      type="button"
                      onClick={() => {
                        setLookupMode('receipt');
                        setLookupInput(
                          slug === 'narmada-dental-care' ? 'RCPT-DEMO2001' : 'RCPT-DEMO1001'
                        );
                      }}
                      className="font-mono text-teal-800 hover:underline cursor-pointer"
                    >
                      Use {slug === 'narmada-dental-care' ? 'RCPT-DEMO2001' : 'RCPT-DEMO1001'}
                    </button>
                  </div>
                )}

                {lookupError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800"
                  >
                    {lookupError}
                  </div>
                )}

                {withdrawSuccess && (
                  <div
                    role="status"
                    className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-900"
                  >
                    {withdrawSuccess}
                  </div>
                )}

                {foundRecord && (
                  <div className="space-y-4 pt-2 border-t border-slate-200">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="text-sm">
                        <span className="font-mono font-semibold text-slate-900">
                          {foundRecord.receiptCode}
                        </span>
                        <span className="text-slate-500"> · Patient {foundRecord.maskedName}</span>
                      </div>

                      {foundRecord.purposes.some((p) => p.status === 'GIVEN') && (
                        <button
                          type="button"
                          disabled={lookupBusy}
                          onClick={() =>
                            handleWithdrawPurposes(
                              foundRecord.receiptCode,
                              foundRecord.purposes
                                .filter((p) => p.status === 'GIVEN')
                                .map((p) => p.purposeCode)
                            )
                          }
                          className="min-h-[40px] px-4 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold cursor-pointer"
                        >
                          Withdraw All Active Consents
                        </button>
                      )}
                    </div>

                    <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
                      {foundRecord.purposes.map((p) => (
                        <li
                          key={`${p.receiptCode}-${p.purposeCode}`}
                          className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                        >
                          <div>
                            <div className="text-sm font-medium text-slate-900">
                              {p.purposeLabel}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">
                              Current status:{' '}
                              <span
                                className={
                                  p.status === 'GIVEN'
                                    ? 'font-semibold text-emerald-700'
                                    : 'font-semibold text-amber-800'
                                }
                              >
                                {p.status}
                              </span>{' '}
                              · {new Date(p.recordedAt).toLocaleString('en-IN')}
                            </div>
                          </div>

                          {p.status === 'GIVEN' && (
                            <button
                              type="button"
                              disabled={lookupBusy}
                              onClick={() =>
                                handleWithdrawPurposes(p.receiptCode, [p.purposeCode])
                              }
                              className="min-h-[40px] px-3.5 py-1.5 rounded-lg border border-red-300 text-red-700 hover:bg-red-50 text-xs font-semibold cursor-pointer whitespace-nowrap"
                            >
                              Withdraw Consent
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            )}
          </>
        )}

        <footer className="pt-4 border-t border-slate-200 text-xs text-slate-500">
          Sahay DPDP workflow tool · Not legal advice or compliance certification · Fake demo data
          only.
        </footer>
      </main>
    </div>
  );
}
