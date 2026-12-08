import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { fetchPublicClinicNotice, submitPublicRequest } from '../lib/api';
import type { PublicClinicNoticePayload, RequestType } from '../types/workspace';

interface PublicRightsPageProps {
  slug: string;
  initialTab: 'rights' | 'grievance';
  onNavigate: (path: string) => void;
  hasClinicSession: boolean;
}

export function PublicRightsPage({
  slug,
  initialTab,
  onNavigate,
  hasClinicSession,
}: PublicRightsPageProps) {
  const [clinicData, setClinicData] = useState<PublicClinicNoticePayload | null>(null);
  const [requestType, setRequestType] = useState<RequestType>(
    initialTab === 'grievance' ? 'GRIEVANCE' : 'ACCESS'
  );
  const [requesterName, setRequesterName] = useState('');
  const [requesterContact, setRequesterContact] = useState('');
  const [details, setDetails] = useState('');
  const [isForChildUnder18, setIsForChildUnder18] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{
    referenceCode: string;
    requestType: RequestType;
    dueAt: string;
  } | null>(null);

  useEffect(() => {
    setRequestType(initialTab === 'grievance' ? 'GRIEVANCE' : 'ACCESS');
  }, [initialTab]);

  useEffect(() => {
    fetchPublicClinicNotice(slug)
      .then((res) => setClinicData(res))
      .catch(() => {});
  }, [slug]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!requesterName.trim() || !requesterContact.trim() || !details.trim()) {
      setError('Please enter fake name, contact details, and your request.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitPublicRequest(slug, {
        requestType,
        requesterName: requesterName.trim(),
        requesterContact: requesterContact.trim(),
        details: details.trim(),
        isForChildUnder18,
      });
      setConfirmation({
        referenceCode: res.referenceCode,
        requestType: res.requestType,
        dueAt: res.dueAt,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit request');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F4F7F6] text-[#0F172A] flex flex-col">
      <header className="sticky top-0 z-30 h-[52px] bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="min-h-[40px] text-xs font-medium text-slate-700 hover:text-slate-900 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>{hasClinicSession ? 'Back to Clinic Workspace' : 'Clinic Sign In'}</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate(`/c/${slug}?mode=withdraw`)}
          className="min-h-[40px] text-xs font-medium text-teal-800 hover:underline cursor-pointer"
        >
          Withdraw Consent
        </button>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        <div>
          <p className="text-xs font-medium text-teal-800">Data Principal Rights &amp; Grievance</p>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">
            {clinicData?.clinic.name ?? 'Clinic Privacy Request'}
          </h1>
          {clinicData && (
            <p className="text-xs text-slate-600 mt-1">
              Grievance contact: {clinicData.clinic.grievanceContactName} ·{' '}
              {clinicData.clinic.grievanceContactEmail}
            </p>
          )}
        </div>

        {confirmation ? (
          <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h2 className="text-lg font-bold text-slate-900">Request Received</h2>
                <p className="text-sm text-slate-600 mt-1">
                  The clinic will verify your identity before completing this request.
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-1">
              <p className="text-xs text-slate-500">Reference Code</p>
              <p className="font-mono text-xl font-bold text-slate-900">
                {confirmation.referenceCode}
              </p>
              <p className="text-xs text-slate-600 font-mono tabular-nums pt-1">
                Type: {confirmation.requestType} · Target due date:{' '}
                {new Date(confirmation.dueAt).toLocaleDateString('en-IN')}
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setConfirmation(null);
                setDetails('');
              }}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-medium cursor-pointer"
            >
              Submit Another Request
            </button>
          </section>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4"
          >
            {error && (
              <div
                role="alert"
                className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800"
              >
                {error}
              </div>
            )}

            <div>
              <label htmlFor="pub-req-type" className="block text-xs font-medium text-slate-700 mb-1">
                What would you like to request?
              </label>
              <select
                id="pub-req-type"
                value={requestType}
                onChange={(e) => setRequestType(e.target.value as RequestType)}
                className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="ACCESS">Access summary of my personal data</option>
                <option value="CORRECTION">Correct or update my personal data</option>
                <option value="ERASURE">Erase my personal data (subject to medical retention law)</option>
                <option value="NOMINATION">Nominate someone to act on my behalf</option>
                <option value="GRIEVANCE">Lodge a complaint / grievance (max 90-day resolution)</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="pub-req-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Your name (fake demo data)
                </label>
                <input
                  id="pub-req-name"
                  type="text"
                  value={requesterName}
                  onChange={(e) => setRequesterName(e.target.value)}
                  placeholder="e.g. Priya Menon (Fake)"
                  className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="pub-req-contact" className="block text-xs font-medium text-slate-700 mb-1">
                  Phone or email (fake, encrypted at rest)
                </label>
                <input
                  id="pub-req-contact"
                  type="text"
                  value={requesterContact}
                  onChange={(e) => setRequesterContact(e.target.value)}
                  placeholder="priya.demo@example.invalid"
                  className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label htmlFor="pub-req-details" className="block text-xs font-medium text-slate-700 mb-1">
                Details of your request or complaint
              </label>
              <textarea
                id="pub-req-details"
                rows={3}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Explain your request clearly..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <label className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer min-h-[44px]">
              <input
                type="checkbox"
                checked={isForChildUnder18}
                onChange={(e) => setIsForChildUnder18(e.target.checked)}
                className="w-4 h-4 accent-amber-700"
              />
              <span>This request is for a child under 18 (parent / lawful guardian)</span>
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold cursor-pointer"
            >
              {submitting ? 'Submitting...' : 'Submit Request'}
            </button>
          </form>
        )}

        <footer className="pt-4 border-t border-slate-200 text-xs text-slate-500">
          Grievances are tracked with a maximum 90-day due date. If unresolved, you may escalate to
          the Data Protection Board of India (DPBI). Fake demo data only.
        </footer>
      </main>
    </div>
  );
}
