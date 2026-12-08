import { useState, type FormEvent } from 'react';
import { ExternalLink, Plus, X, ShieldCheck } from 'lucide-react';
import {
  createClinicRequest,
  updateRequestStatus,
  verifyRequestIdentity,
} from '../lib/api';
import type {
  PrincipalRequestRecord,
  RequestType,
  SessionInfo,
} from '../types/workspace';

interface RequestsPanelProps {
  token: string;
  session: SessionInfo;
  requests: PrincipalRequestRecord[];
  loading: boolean;
  onChanged: () => Promise<void>;
  onNavigatePublic: (path: string) => void;
}

const REQUEST_TYPE_LABELS: Record<RequestType, string> = {
  ACCESS: 'Access Data',
  CORRECTION: 'Correction',
  ERASURE: 'Erasure',
  NOMINATION: 'Nomination',
  GRIEVANCE: 'Grievance',
};

export function RequestsPanel({
  token,
  session,
  requests,
  loading,
  onChanged,
  onNavigatePublic,
}: RequestsPanelProps) {
  const [filterType, setFilterType] = useState<'ALL' | RequestType>('ALL');
  const [showNewForm, setShowNewForm] = useState(false);

  const [requestType, setRequestType] = useState<RequestType>('ACCESS');
  const [requesterName, setRequesterName] = useState('');
  const [requesterContact, setRequesterContact] = useState('');
  const [details, setDetails] = useState('');
  const [isForChildUnder18, setIsForChildUnder18] = useState(false);

  const [verifyTargetId, setVerifyTargetId] = useState<string | null>(null);
  const [verifyMethodNote, setVerifyMethodNote] = useState('Checked photo ID & phone at clinic desk');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const filtered = requests.filter((r) => (filterType === 'ALL' ? true : r.requestType === filterType));

  async function handleCreateWalkIn(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (!requesterName.trim() || !requesterContact.trim() || !details.trim()) {
      setFeedback({ type: 'error', text: 'Enter fake requester name, contact, and request details.' });
      return;
    }

    setSubmitting(true);
    try {
      const res = await createClinicRequest(token, {
        requestType,
        requesterName: requesterName.trim(),
        requesterContact: requesterContact.trim(),
        details: details.trim(),
        isForChildUnder18,
      });
      setRequesterName('');
      setRequesterContact('');
      setDetails('');
      setIsForChildUnder18(false);
      setShowNewForm(false);
      setFeedback({
        type: 'success',
        text: `Logged request ${res.request.referenceCode}. Verify requester identity before resolving.`,
      });
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to log request',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyIdentity(reqId: string) {
    setFeedback(null);
    if (!verifyMethodNote.trim()) {
      setFeedback({ type: 'error', text: 'Enter a non-PII verification method note.' });
      return;
    }
    setBusyId(reqId);
    try {
      await verifyRequestIdentity(token, reqId, {
        identityStatus: 'VERIFIED',
        identityMethodNote: verifyMethodNote.trim(),
      });
      setVerifyTargetId(null);
      setFeedback({ type: 'success', text: 'Requester identity verified. Request is now ready to resolve.' });
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to verify identity',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleResolve(reqItem: PrincipalRequestRecord) {
    setFeedback(null);
    setBusyId(reqItem.id);
    try {
      await updateRequestStatus(token, reqItem.id, {
        status: 'RESOLVED',
        resolutionSummary: `Completed ${REQUEST_TYPE_LABELS[reqItem.requestType]} response`,
      });
      setFeedback({ type: 'success', text: `Marked ${reqItem.referenceCode} as resolved.` });
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update request status',
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Data Principal Request Tracker</h2>
          <p className="text-sm text-slate-600 mt-1">
            Track Access, Correction, Erasure, Nomination, and Grievance requests. Verify identity
            before fulfillment; grievances are capped at max 90 days.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => onNavigatePublic(`/rights/${session.businessSlug}`)}
            className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <ExternalLink className="w-4 h-4" aria-hidden="true" />
            <span>Public Rights Form</span>
          </button>

          <button
            type="button"
            onClick={() => setShowNewForm((v) => !v)}
            className="min-h-[44px] px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            {showNewForm ? <X className="w-4 h-4" aria-hidden="true" /> : <Plus className="w-4 h-4" aria-hidden="true" />}
            <span>{showNewForm ? 'Close Form' : 'Log Walk-In Request'}</span>
          </button>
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

      {showNewForm && (
        <form
          onSubmit={handleCreateWalkIn}
          className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4"
        >
          <h3 className="text-base font-bold text-slate-900">Log Walk-In Request (Fake Demo Data)</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="req-type" className="block text-xs font-medium text-slate-700 mb-1">
                Request type
              </label>
              <select
                id="req-type"
                value={requestType}
                onChange={(e) => setRequestType(e.target.value as RequestType)}
                className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="ACCESS">Access Data</option>
                <option value="CORRECTION">Correction</option>
                <option value="ERASURE">Erasure</option>
                <option value="NOMINATION">Nomination</option>
                <option value="GRIEVANCE">Grievance (max 90 days)</option>
              </select>
            </div>
            <div>
              <label htmlFor="req-name" className="block text-xs font-medium text-slate-700 mb-1">
                Requester name (fake)
              </label>
              <input
                id="req-name"
                type="text"
                value={requesterName}
                onChange={(e) => setRequesterName(e.target.value)}
                placeholder="e.g. Suresh Nair (Fake)"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="req-contact" className="block text-xs font-medium text-slate-700 mb-1">
                Contact (phone or email)
              </label>
              <input
                id="req-contact"
                type="text"
                value={requesterContact}
                onChange={(e) => setRequesterContact(e.target.value)}
                placeholder="suresh.demo@example.invalid"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="req-details" className="block text-xs font-medium text-slate-700 mb-1">
                Request details (encrypted at rest)
              </label>
              <textarea
                id="req-details"
                rows={2}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Describe the access, correction, erasure, nomination, or grievance request..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer min-h-[44px]">
                <input
                  type="checkbox"
                  checked={isForChildUnder18}
                  onChange={(e) => setIsForChildUnder18(e.target.checked)}
                  className="w-4 h-4 accent-amber-700"
                />
                <span>Request relates to an under-18 child record</span>
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewForm(false)}
              className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 text-sm text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] px-5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium cursor-pointer"
            >
              {submitting ? 'Logging...' : 'Log Request'}
            </button>
          </div>
        </form>
      )}

      {/* Filter Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start w-fit flex-wrap">
        {(['ALL', 'ACCESS', 'CORRECTION', 'ERASURE', 'NOMINATION', 'GRIEVANCE'] as const).map(
          (t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilterType(t)}
              className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                filterType === t ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              {t === 'ALL' ? `All (${requests.length})` : REQUEST_TYPE_LABELS[t]}
            </button>
          )
        )}
      </div>

      {/* Request Cards */}
      <div className="space-y-4">
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3" aria-busy="true">
            <div className="h-20 bg-slate-100 rounded-lg animate-pulse" />
            <div className="h-20 bg-slate-100 rounded-lg animate-pulse" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-600">
            No requests recorded in this category.
          </div>
        ) : (
          filtered.map((item) => {
            const isBusy = busyId === item.id;
            const isVerifyingThis = verifyTargetId === item.id;
            return (
              <article
                key={item.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500">
                      <span className="font-mono font-semibold text-slate-900">
                        {item.referenceCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-teal-800">
                        {REQUEST_TYPE_LABELS[item.requestType]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          item.status === 'RESOLVED'
                            ? 'text-emerald-700 font-medium'
                            : 'text-slate-700 font-medium'
                        }
                      >
                        Status: {item.status}
                      </span>
                      {item.isForChildUnder18 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-800 font-semibold">Under-18 Record</span>
                        </>
                      )}
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 mt-1">
                      {item.requesterName}{' '}
                      <span className="text-xs font-normal text-slate-500">
                        ({item.requesterContact})
                      </span>
                    </h3>
                  </div>

                  {/* Due Date Countdown */}
                  <div className="text-left sm:text-right shrink-0">
                    <div className="text-xs text-slate-500">
                      Due {new Date(item.dueAt).toLocaleDateString('en-IN')}
                    </div>
                    <div
                      className={`font-mono text-sm font-semibold tabular-nums mt-0.5 ${
                        item.urgency === 'OVERDUE'
                          ? 'text-red-700'
                          : item.urgency === 'WARNING'
                            ? 'text-amber-700'
                            : item.urgency === 'RESOLVED'
                              ? 'text-emerald-700'
                              : 'text-slate-900'
                      }`}
                    >
                      {item.status === 'RESOLVED'
                        ? 'Resolved'
                        : item.daysRemaining < 0
                          ? `Overdue by ${Math.abs(item.daysRemaining)}d`
                          : `${item.daysRemaining}d remaining`}
                    </div>
                  </div>
                </div>

                <p className="text-sm text-slate-700">{item.details}</p>

                {/* Identity Verification & Action Bar */}
                <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="text-xs">
                    <span className="text-slate-500">Identity check: </span>
                    <span
                      className={
                        item.identityStatus === 'VERIFIED'
                          ? 'font-semibold text-emerald-700'
                          : item.identityStatus === 'REJECTED'
                            ? 'font-semibold text-red-700'
                            : 'font-semibold text-amber-800'
                      }
                    >
                      {item.identityStatus}
                    </span>
                    {item.identityMethodNote && (
                      <span className="text-slate-500"> · {item.identityMethodNote}</span>
                    )}
                  </div>

                  {item.status !== 'RESOLVED' && item.status !== 'REJECTED' && (
                    <div className="flex items-center gap-2 flex-wrap">
                      {item.identityStatus !== 'VERIFIED' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            setVerifyTargetId(isVerifyingThis ? null : item.id)
                          }
                          className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-teal-800 border border-teal-300 bg-teal-50/40 rounded-lg hover:bg-teal-50 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Verify Identity</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isBusy || item.identityStatus !== 'VERIFIED'}
                        onClick={() => handleResolve(item)}
                        title={
                          item.identityStatus !== 'VERIFIED'
                            ? 'Verify requester identity before marking resolved'
                            : undefined
                        }
                        className="min-h-[40px] px-3 py-1.5 text-xs font-medium rounded-lg bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-500 text-white cursor-pointer disabled:cursor-not-allowed"
                      >
                        Mark Resolved
                      </button>
                    </div>
                  )}
                </div>

                {isVerifyingThis && (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
                    <label
                      htmlFor={`verify-note-${item.id}`}
                      className="block text-xs font-medium text-slate-700"
                    >
                      How did you verify this requester&apos;s identity? (No ID numbers or PII)
                    </label>
                    <input
                      id={`verify-note-${item.id}`}
                      type="text"
                      value={verifyMethodNote}
                      onChange={(e) => setVerifyMethodNote(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setVerifyTargetId(null)}
                        className="min-h-[38px] px-3 py-1 text-xs text-slate-600 border border-slate-300 rounded-lg cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleVerifyIdentity(item.id)}
                        className="min-h-[38px] px-4 py-1 text-xs font-medium bg-teal-700 text-white rounded-lg cursor-pointer"
                      >
                        Confirm Identity Verified
                      </button>
                    </div>
                  </div>
                )}

                {item.legalReviewFlag && (
                  <p className="text-xs text-amber-900 bg-amber-50/70 border border-amber-200 rounded-lg px-3 py-2">
                    <strong>LEGAL REVIEW:</strong> Confirm statutory response window and whether
                    clinical/medical record retention laws limit erasure or require guardian proof.
                  </p>
                )}
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
