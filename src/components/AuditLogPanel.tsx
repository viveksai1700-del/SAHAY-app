import type { AuditLogEntry, SessionInfo } from '../types/workspace';

interface AuditLogPanelProps {
  session: SessionInfo;
  logs: AuditLogEntry[];
  retentionDays: number;
  loading: boolean;
  error: string | null;
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDateOnly(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

export function AuditLogPanel({
  session,
  logs,
  retentionDays,
  loading,
  error,
}: AuditLogPanelProps) {
  if (!session.permissions.canReadAuditLogs) {
    return (
      <div className="space-y-4">
        <h2 className="text-xl font-bold text-slate-900">Audit Log</h2>
        <div className="rounded-xl bg-slate-100/80 border border-slate-200 p-5 text-sm text-slate-700">
          Governance audit logs are restricted to <strong>Clinic Owners</strong>. Your actions are
          still automatically recorded without personal data and retained for at least 1 year.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Audit Log</h2>
          <p className="text-sm text-slate-600 mt-1">
            Append-only activity log for {session.businessName}. Retained at least{' '}
            <span className="font-mono tabular-nums">{retentionDays}</span> days with personal data
            redacted.
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-slate-500">
          {logs.length} recent {logs.length === 1 ? 'entry' : 'entries'}
        </span>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3" aria-busy="true">
            <div className="h-10 bg-slate-100 rounded-lg animate-pulse" />
            <div className="h-10 bg-slate-100 rounded-lg animate-pulse" />
            <div className="h-10 bg-slate-100 rounded-lg animate-pulse" />
          </div>
        ) : logs.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-600">
            No audit events recorded yet for this workspace.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Outcome</th>
                  <th className="py-3 px-4">Actor Role</th>
                  <th className="py-3 px-4">Retain Until</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {logs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                      {formatDateTime(entry.createdAt)}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900">
                      <div>{entry.action}</div>
                      <div className="text-xs text-slate-500 font-normal">
                        {entry.resourceType}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                      <span
                        className={
                          entry.outcome === 'SUCCESS'
                            ? 'text-emerald-700'
                            : entry.outcome === 'DENIED'
                              ? 'text-red-700'
                              : 'text-amber-700'
                        }
                      >
                        {entry.outcome}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {entry.actorRole}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                      {formatDateOnly(entry.retainUntil)}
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
