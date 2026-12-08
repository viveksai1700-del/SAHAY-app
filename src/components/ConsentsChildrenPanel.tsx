import { useState } from 'react';
import { ExternalLink, ShieldAlert } from 'lucide-react';
import type { ConsentRegisterRecord, SessionInfo } from '../types/workspace';

interface ConsentsChildrenPanelProps {
  session: SessionInfo;
  records: ConsentRegisterRecord[];
  loading: boolean;
  onNavigatePublic: (path: string) => void;
}

export function ConsentsChildrenPanel({
  session,
  records,
  loading,
  onNavigatePublic,
}: ConsentsChildrenPanelProps) {
  const [filter, setFilter] = useState<'ALL' | 'CHILDREN' | 'GIVEN' | 'WITHDRAWN'>('ALL');

  const filtered = records.filter((r) => {
    if (filter === 'CHILDREN') return r.isChildUnder18;
    if (filter === 'GIVEN') return r.status === 'GIVEN';
    if (filter === 'WITHDRAWN') return r.status === 'WITHDRAWN';
    return true;
  });

  const childCount = records.filter((r) => r.isChildUnder18).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Consent Register &amp; Under-18 Safeguards</h2>
          <p className="text-sm text-slate-600 mt-1">
            Versioned patient consent ledger for {session.businessName}. Under-18 records are
            flagged and require a completed parent/guardian step before consent is accepted.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => onNavigatePublic(`/c/${session.businessSlug}`)}
            className="min-h-[44px] px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <ExternalLink className="w-4 h-4" aria-hidden="true" />
            <span>Open Public Consent Page</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigatePublic(`/c/${session.businessSlug}?mode=withdraw`)}
            className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium cursor-pointer whitespace-nowrap"
          >
            Open Withdrawal Flow
          </button>
        </div>
      </div>

      {/* Children Under-18 Placeholder Legal Review Notice */}
      <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-4 text-xs text-amber-950 space-y-1 leading-relaxed">
        <div className="flex items-center gap-2 font-semibold text-amber-900">
          <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Children&apos;s Data (Under 18) — PLACEHOLDER VERIFICATION &amp; LEGAL REVIEW</span>
        </div>
        <p>
          Patients declared under 18 years old are automatically blocked from submitting consent
          until a Parent / Lawful Guardian consent step is recorded. Guardian identity verification
          in this MVP is explicitly marked as a <strong>placeholder</strong> (real verifiable
          parental consent via DigiLocker / Aadhaar / Digital Token per DPDP Rules is not
          connected). Tracking, behavioural monitoring, and targeted advertising for children are
          prohibited — verify clinical/healthcare exemptions with legal counsel.
        </p>
      </div>

      {/* Segmented Filter */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start w-fit flex-wrap">
        {(
          [
            { id: 'ALL', label: `All (${records.length})` },
            { id: 'CHILDREN', label: `Under-18 (${childCount})` },
            { id: 'GIVEN', label: 'Given' },
            { id: 'WITHDRAWN', label: 'Withdrawn' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
              filter === tab.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Consent Ledger */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3" aria-busy="true">
            <div className="h-14 bg-slate-100 rounded-lg animate-pulse" />
            <div className="h-14 bg-slate-100 rounded-lg animate-pulse" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-600">
            No consent records match this filter yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">Patient (Fake/Demo)</th>
                  <th className="py-3 px-4">Purpose &amp; Notice</th>
                  <th className="py-3 px-4">Decision</th>
                  <th className="py-3 px-4">Under-18 / Parent Step</th>
                  <th className="py-3 px-4">Recorded (UTC)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filtered.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50/50">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{rec.displayName}</div>
                      <div className="text-xs text-slate-500 font-mono">
                        {rec.receiptCode} · {rec.contact}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-slate-900">{rec.purposeLabel}</div>
                      <div className="text-xs text-slate-500 font-mono tabular-nums">
                        Notice v{rec.noticeVersionNumber} · {rec.purposeCode}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap">
                      <span
                        className={
                          rec.status === 'GIVEN'
                            ? 'text-emerald-700'
                            : rec.status === 'WITHDRAWN'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }
                      >
                        {rec.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {rec.isChildUnder18 ? (
                        <div>
                          <div className="font-semibold text-amber-800">
                            Under-18 Flagged
                          </div>
                          {rec.parentalConsent ? (
                            <div className="text-slate-600 mt-0.5">
                              {rec.parentalConsent.guardianName} ({rec.parentalConsent.relationship}) ·
                              Placeholder step completed (LEGAL REVIEW)
                            </div>
                          ) : (
                            <div className="text-red-700 mt-0.5">
                              No parent consent linked (refused/blocked)
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-500">Adult (18+)</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                      {new Date(rec.recordedAt).toLocaleString('en-IN', {
                        year: 'numeric',
                        month: 'short',
                        day: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
