import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Plus, X } from 'lucide-react';
import { createBreachIncident, updateBreachIncident } from '../lib/api';
import type {
  BreachIncidentRecord,
  DataInventoryItem,
  SessionInfo,
} from '../types/workspace';

interface BreachLogPanelProps {
  token: string;
  session: SessionInfo;
  incidents: BreachIncidentRecord[];
  inventoryItems: DataInventoryItem[];
  loading: boolean;
  onChanged: () => Promise<void>;
}

function formatLiveTimer(dueAtIso: string, submittedAt: string | null, nowMs: number) {
  if (submittedAt) {
    return {
      label: 'Detailed Board report submitted',
      tone: 'text-emerald-700',
    };
  }
  const dueMs = new Date(dueAtIso).getTime();
  const diff = dueMs - nowMs;
  const overdue = diff < 0;
  const absMin = Math.floor(Math.abs(diff) / 60000);
  const hrs = Math.floor(absMin / 60);
  const mins = absMin % 60;
  const pad = (n: number) => String(n).padStart(2, '0');

  if (overdue) {
    return {
      label: `OVERDUE by ${hrs}h ${pad(mins)}m`,
      tone: 'text-red-700',
    };
  }
  if (diff <= 24 * 60 * 60 * 1000) {
    return {
      label: `${hrs}h ${pad(mins)}m remaining (under 24h)`,
      tone: 'text-amber-700',
    };
  }
  return {
    label: `${hrs}h ${pad(mins)}m remaining`,
    tone: 'text-slate-900',
  };
}

export function BreachLogPanel({
  token,
  session,
  incidents,
  inventoryItems,
  loading,
  onChanged,
}: BreachLogPanelProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [showForm, setShowForm] = useState(false);

  const [title, setTitle] = useState('');
  const [discoveredAtLocal, setDiscoveredAtLocal] = useState(() => {
    const d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
  });
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [estimatedAffectedCount, setEstimatedAffectedCount] = useState(1);
  const [includesChildrenData, setIncludesChildrenData] = useState(false);
  const [summaryNonPii, setSummaryNonPii] = useState('');
  const [containmentActions, setContainmentActions] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Live 30-second tick for 72-hour countdown timers
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const canManage = session.permissions.canManageBreaches;

  function toggleCategory(cat: string) {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  }

  async function handleCreateBreach(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const categories =
      selectedCategories.length > 0 ? selectedCategories : ['General Clinic Personal Data'];

    if (!title.trim() || !summaryNonPii.trim()) {
      setFeedback({
        type: 'error',
        text: 'Enter a non-PII incident title and summary.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const iso = new Date(discoveredAtLocal).toISOString();
      const res = await createBreachIncident(token, {
        title: title.trim(),
        discoveredAt: iso,
        affectedDataCategories: categories,
        estimatedAffectedCount: Number(estimatedAffectedCount) || 0,
        includesChildrenData,
        summaryNonPii: summaryNonPii.trim(),
        containmentActions: containmentActions.trim() || null,
      });
      setTitle('');
      setSelectedCategories([]);
      setEstimatedAffectedCount(1);
      setIncludesChildrenData(false);
      setSummaryNonPii('');
      setContainmentActions('');
      setShowForm(false);
      setFeedback({
        type: 'success',
        text: `Logged incident ${res.incident.incidentCode}. 72-hour Board report timer started.`,
      });
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to log breach incident',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAction(
    breachId: string,
    payload: {
      markAffectedNotified?: boolean;
      markBoardInitialIntimation?: boolean;
      markBoardDetailedReportSubmitted?: boolean;
    }
  ) {
    setBusyId(breachId);
    setFeedback(null);
    try {
      await updateBreachIncident(token, breachId, payload);
      setFeedback({ type: 'success', text: 'Updated breach notification record and audit log.' });
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update breach record',
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Personal Data Breach Log</h2>
          <p className="text-sm text-slate-600 mt-1">
            Promptly notify affected individuals and send initial intimation to the Data Protection
            Board without delay, with a 72-hour timer for the detailed Board report.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="min-h-[44px] px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
        >
          {showForm ? <X className="w-4 h-4" aria-hidden="true" /> : <Plus className="w-4 h-4" aria-hidden="true" />}
          <span>{showForm ? 'Close Form' : 'Log Suspected Breach'}</span>
        </button>
      </div>

      <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-4 text-xs text-amber-950 leading-relaxed">
        <strong>LEGAL REVIEW:</strong> DPDP requires notifying affected individuals and the Data
        Protection Board of India without delay, with a detailed report to the Board within 72 hours
        of becoming aware. Separately, confirm with legal/cyber counsel whether CERT-In&apos;s
        6-hour cybersecurity incident reporting rules also apply to your clinic.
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

      {showForm && (
        <form
          onSubmit={handleCreateBreach}
          className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4"
        >
          <div>
            <h3 className="text-base font-bold text-slate-900">Log Suspected Breach (Fake Drill Data Only)</h3>
            <p className="text-xs text-red-700 mt-0.5">
              Do NOT enter patient names, phone numbers, emails, or diagnoses in the breach log.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="br-title" className="block text-xs font-medium text-slate-700 mb-1">
                Incident title (no personal data)
              </label>
              <input
                id="br-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Fake Drill: Misdirected OPD appointment export"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="br-discovered" className="block text-xs font-medium text-slate-700 mb-1">
                When clinic became aware (starts 72h timer)
              </label>
              <input
                id="br-discovered"
                type="datetime-local"
                value={discoveredAtLocal}
                onChange={(e) => setDiscoveredAtLocal(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="br-count" className="block text-xs font-medium text-slate-700 mb-1">
                Estimated affected individuals
              </label>
              <input
                id="br-count"
                type="number"
                min={0}
                value={estimatedAffectedCount}
                onChange={(e) => setEstimatedAffectedCount(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
              />
            </div>

            {inventoryItems.length > 0 && (
              <div className="sm:col-span-2 space-y-2">
                <span className="block text-xs font-medium text-slate-700">
                  Affected data categories
                </span>
                <div className="flex flex-wrap gap-2">
                  {inventoryItems.map((inv) => {
                    const checked = selectedCategories.includes(inv.dataType);
                    return (
                      <button
                        key={inv.id}
                        type="button"
                        onClick={() => toggleCategory(inv.dataType)}
                        className={`min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                          checked
                            ? 'bg-teal-50 border-teal-600 text-teal-900'
                            : 'bg-white border-slate-300 text-slate-700'
                        }`}
                      >
                        {inv.dataType}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="sm:col-span-2">
              <label htmlFor="br-summary" className="block text-xs font-medium text-slate-700 mb-1">
                Non-PII incident summary
              </label>
              <textarea
                id="br-summary"
                rows={2}
                value={summaryNonPii}
                onChange={(e) => setSummaryNonPii(e.target.value)}
                placeholder="Describe what happened operationally without naming any patient..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="br-contain" className="block text-xs font-medium text-slate-700 mb-1">
                Immediate containment steps taken
              </label>
              <input
                id="br-contain"
                type="text"
                value={containmentActions}
                onChange={(e) => setContainmentActions(e.target.value)}
                placeholder="e.g. Revoked compromised login and locked shared workstation"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer min-h-[44px]">
                <input
                  type="checkbox"
                  checked={includesChildrenData}
                  onChange={(e) => setIncludesChildrenData(e.target.checked)}
                  className="w-4 h-4 accent-red-700"
                />
                <span>Incident may involve under-18 children&apos;s records</span>
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 text-sm text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] px-5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium cursor-pointer"
            >
              {submitting ? 'Logging...' : 'Log Incident & Start 72h Timer'}
            </button>
          </div>
        </form>
      )}

      {/* Breach Incident List */}
      <div className="space-y-4">
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3" aria-busy="true">
            <div className="h-28 bg-slate-100 rounded-lg animate-pulse" />
          </div>
        ) : incidents.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-600">
            No personal data breaches logged for this workspace.
          </div>
        ) : (
          incidents.map((inc) => {
            const live = formatLiveTimer(
              inc.boardDetailedReportDueAt,
              inc.boardDetailedReportSubmittedAt,
              nowMs
            );
            const isBusy = busyId === inc.id;
            return (
              <article
                key={inc.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-500 flex-wrap">
                      <span className="font-mono font-semibold text-slate-900">
                        {inc.incidentCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Status: {inc.status}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Est. {inc.estimatedAffectedCount} affected
                      </span>
                      {inc.includesChildrenData && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-red-700 font-semibold">Includes under-18 data</span>
                        </>
                      )}
                    </div>
                    <h3 className="text-base font-bold text-slate-900 mt-1">{inc.title}</h3>
                  </div>

                  {/* 72-Hour Detailed Board Report Timer */}
                  <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 shrink-0">
                    <div className="flex items-center gap-1.5 text-xs text-slate-500">
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>72-Hour Board Detailed Report</span>
                    </div>
                    <div className={`font-mono text-sm font-bold tabular-nums mt-0.5 ${live.tone}`}>
                      {live.label}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                      Due {new Date(inc.boardDetailedReportDueAt).toLocaleString('en-IN')}
                    </div>
                  </div>
                </div>

                <p className="text-sm text-slate-700">{inc.summaryNonPii}</p>

                <div className="text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
                  <span>
                    <strong>Discovered:</strong>{' '}
                    <span className="font-mono tabular-nums">
                      {new Date(inc.discoveredAt).toLocaleString('en-IN')}
                    </span>
                  </span>
                  <span>
                    <strong>Categories:</strong> {inc.affectedDataCategories.join(', ')}
                  </span>
                  {inc.containmentActions && (
                    <span>
                      <strong>Containment:</strong> {inc.containmentActions}
                    </span>
                  )}
                </div>

                {/* Mandatory Notification Checklist */}
                <div className="pt-4 border-t border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                      {inc.affectedNotifiedAt ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                      )}
                      <span>1. Inform Affected People</span>
                    </div>
                    <p className="text-xs text-slate-600">
                      {inc.affectedNotifiedAt
                        ? `Sent ${new Date(inc.affectedNotifiedAt).toLocaleString('en-IN')}`
                        : 'Notify affected Data Principals without delay in plain language.'}
                    </p>
                    {!inc.affectedNotifiedAt && canManage && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleAction(inc.id, { markAffectedNotified: true })}
                        className="w-full min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg border border-teal-700 text-teal-800 hover:bg-teal-50 cursor-pointer"
                      >
                        Mark Individuals Notified
                      </button>
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                      {inc.boardInitialIntimationAt ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                      )}
                      <span>2. Board Initial Intimation</span>
                    </div>
                    <p className="text-xs text-slate-600">
                      {inc.boardInitialIntimationAt
                        ? `Sent ${new Date(inc.boardInitialIntimationAt).toLocaleString('en-IN')}`
                        : 'Send immediate initial intimation to Data Protection Board without delay.'}
                    </p>
                    {!inc.boardInitialIntimationAt && canManage && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleAction(inc.id, { markBoardInitialIntimation: true })}
                        className="w-full min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg border border-teal-700 text-teal-800 hover:bg-teal-50 cursor-pointer"
                      >
                        Mark Initial Intimation Sent
                      </button>
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                      {inc.boardDetailedReportSubmittedAt ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                      ) : (
                        <Clock className="w-4 h-4 text-red-700 shrink-0" aria-hidden="true" />
                      )}
                      <span>3. Board 72-Hour Detailed Report</span>
                    </div>
                    <p className="text-xs text-slate-600">
                      {inc.boardDetailedReportSubmittedAt
                        ? `Submitted ${new Date(inc.boardDetailedReportSubmittedAt).toLocaleString('en-IN')}`
                        : 'Submit updated facts, impact, and mitigation to Board within 72 hours.'}
                    </p>
                    {!inc.boardDetailedReportSubmittedAt && canManage && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleAction(inc.id, { markBoardDetailedReportSubmitted: true })
                        }
                        className="w-full min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg bg-teal-700 hover:bg-teal-800 text-white cursor-pointer"
                      >
                        Mark 72h Report Submitted
                      </button>
                    )}
                  </div>
                </div>

                {!canManage && (
                  <p className="text-xs text-slate-500">
                    Staff can log suspected breaches immediately. Only a Clinic Owner can record
                    official Board submissions.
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
