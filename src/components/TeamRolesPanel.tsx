import { useState, type FormEvent } from 'react';
import { UserPlus } from 'lucide-react';
import { addTeamMember, removeTeamMember, updateTeamMember } from '../lib/api';
import type { MembershipRole, SessionInfo, TeamMember } from '../types/workspace';

interface TeamRolesPanelProps {
  token: string;
  session: SessionInfo;
  members: TeamMember[];
  loading: boolean;
  onMembersChanged: () => Promise<void>;
}

export function TeamRolesPanel({
  token,
  session,
  members,
  loading,
  onMembersChanged,
}: TeamRolesPanelProps) {
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<MembershipRole>('STAFF');
  const [submitting, setSubmitting] = useState(false);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const canManage = session.permissions.canManageMembers;

  async function handleAddMember(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);

    if (!displayName.trim() || !email.trim()) {
      setFeedback({ type: 'error', text: 'Please enter both name and email address.' });
      return;
    }

    setSubmitting(true);
    try {
      await addTeamMember(token, {
        displayName: displayName.trim(),
        email: email.trim(),
        role,
      });
      setDisplayName('');
      setEmail('');
      setRole('STAFF');
      setFeedback({ type: 'success', text: 'Team member added to this clinic workspace.' });
      await onMembersChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to add team member',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRoleToggle(member: TeamMember) {
    setFeedback(null);
    setBusyMemberId(member.id);
    const nextRole: MembershipRole = member.role === 'OWNER' ? 'STAFF' : 'OWNER';
    try {
      await updateTeamMember(token, member.id, { role: nextRole });
      setFeedback({
        type: 'success',
        text: `Updated ${member.displayName} to ${nextRole === 'OWNER' ? 'Owner' : 'Staff'}.`,
      });
      await onMembersChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update role',
      });
    } finally {
      setBusyMemberId(null);
    }
  }

  async function handleStatusToggle(member: TeamMember) {
    setFeedback(null);
    setBusyMemberId(member.id);
    const nextStatus = member.status === 'ACTIVE' ? 'REVOKED' : 'ACTIVE';
    try {
      await updateTeamMember(token, member.id, { status: nextStatus });
      setFeedback({
        type: 'success',
        text:
          nextStatus === 'REVOKED'
            ? `Revoked access for ${member.displayName}.`
            : `Restored access for ${member.displayName}.`,
      });
      await onMembersChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update status',
      });
    } finally {
      setBusyMemberId(null);
    }
  }

  async function handleRemove(member: TeamMember) {
    setFeedback(null);
    setBusyMemberId(member.id);
    try {
      await removeTeamMember(token, member.id);
      setFeedback({ type: 'success', text: `Removed ${member.displayName} from this clinic.` });
      await onMembersChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to remove member',
      });
    } finally {
      setBusyMemberId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Team &amp; Roles</h2>
          <p className="text-sm text-slate-600 mt-1">
            Access is isolated to {session.businessName}. Owners control governance; Staff handle
            daily clinic intake.
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-slate-500">
          {members.length} {members.length === 1 ? 'member' : 'members'}
        </span>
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

      {!canManage ? (
        <div className="rounded-xl bg-slate-100/80 border border-slate-200 p-4 text-sm text-slate-700">
          You are signed in as <strong>Staff</strong>. Only a Clinic Owner can invite members,
          change Owner/Staff roles, or revoke access.
        </div>
      ) : (
        <form
          onSubmit={handleAddMember}
          className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-teal-700" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-slate-900">
              Add team member (fake/test accounts only)
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="member-name" className="block text-xs font-medium text-slate-700 mb-1">
                Full name
              </label>
              <input
                id="member-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Kavita Rao (Demo)"
                className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
              />
            </div>

            <div>
              <label htmlFor="member-email" className="block text-xs font-medium text-slate-700 mb-1">
                Work email
              </label>
              <input
                id="member-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="kavita.staff@arogya-demo.invalid"
                className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
              />
            </div>

            <div>
              <label htmlFor="member-role" className="block text-xs font-medium text-slate-700 mb-1">
                Role
              </label>
              <select
                id="member-role"
                value={role}
                onChange={(e) => setRole(e.target.value as MembershipRole)}
                className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
              >
                <option value="STAFF">Staff (Operational)</option>
                <option value="OWNER">Owner (Full Admin)</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] px-5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              {submitting ? 'Adding...' : 'Add Team Member'}
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3" aria-busy="true">
            <div className="h-12 bg-slate-100 rounded-lg animate-pulse" />
            <div className="h-12 bg-slate-100 rounded-lg animate-pulse" />
          </div>
        ) : members.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-600">
            No team members found for this workspace yet.
          </div>
        ) : (
          <ul className="divide-y divide-slate-200">
            {members.map((member) => {
              const isSelf = member.userId === session.userId;
              const isBusy = busyMemberId === member.id;
              return (
                <li
                  key={member.id}
                  className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-slate-900 truncate">
                        {member.displayName}
                      </span>
                      {isSelf && <span className="text-xs text-slate-500">(You)</span>}
                    </div>
                    <div className="text-xs text-slate-600 mt-1 flex items-center gap-2 flex-wrap">
                      <span className="truncate">{member.email}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-slate-800">
                        {member.role === 'OWNER' ? 'Owner' : 'Staff'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          member.status === 'ACTIVE'
                            ? 'text-emerald-700 font-medium'
                            : 'text-red-700 font-medium'
                        }
                      >
                        {member.status === 'ACTIVE' ? 'Active' : 'Revoked'}
                      </span>
                    </div>
                  </div>

                  {canManage && (
                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRoleToggle(member)}
                        aria-label={`Change role for ${member.displayName}`}
                        className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        Make {member.role === 'OWNER' ? 'Staff' : 'Owner'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleStatusToggle(member)}
                        aria-label={`${member.status === 'ACTIVE' ? 'Revoke' : 'Restore'} ${member.displayName}`}
                        className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        {member.status === 'ACTIVE' ? 'Revoke' : 'Restore'}
                      </button>
                      {!isSelf && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRemove(member)}
                          aria-label={`Remove ${member.displayName}`}
                          className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
