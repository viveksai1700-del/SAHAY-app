import { useEffect, useState, type FormEvent } from 'react';
import { updateBusinessProfile } from '../lib/api';
import type { BusinessProfile, SessionInfo } from '../types/workspace';

interface ClinicSettingsPanelProps {
  token: string;
  session: SessionInfo;
  business: BusinessProfile;
  onBusinessUpdated: (updated: BusinessProfile) => void;
}

export function ClinicSettingsPanel({
  token,
  session,
  business,
  onBusinessUpdated,
}: ClinicSettingsPanelProps) {
  const [name, setName] = useState(business.name);
  const [grievanceContactName, setGrievanceContactName] = useState(business.grievanceContactName);
  const [grievanceContactEmail, setGrievanceContactEmail] = useState(
    business.grievanceContactEmail
  );
  const [grievanceContactPhone, setGrievanceContactPhone] = useState(
    business.grievanceContactPhone ?? ''
  );
  const [addressLine, setAddressLine] = useState(business.addressLine ?? '');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    setName(business.name);
    setGrievanceContactName(business.grievanceContactName);
    setGrievanceContactEmail(business.grievanceContactEmail);
    setGrievanceContactPhone(business.grievanceContactPhone ?? '');
    setAddressLine(business.addressLine ?? '');
  }, [business]);

  const canEdit = session.permissions.canUpdateBusiness;

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (!name.trim() || !grievanceContactName.trim() || !grievanceContactEmail.trim()) {
      setFeedback({
        type: 'error',
        text: 'Clinic name, grievance contact person, and contact email are required.',
      });
      return;
    }

    setSaving(true);
    try {
      const res = await updateBusinessProfile(token, {
        name: name.trim(),
        grievanceContactName: grievanceContactName.trim(),
        grievanceContactEmail: grievanceContactEmail.trim(),
        grievanceContactPhone: grievanceContactPhone.trim() || null,
        addressLine: addressLine.trim() || null,
      });
      onBusinessUpdated(res.business);
      setFeedback({ type: 'success', text: 'Clinic profile updated and recorded in audit log.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save clinic profile',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Clinic Profile &amp; Contact Details</h2>
        <p className="text-sm text-slate-600 mt-1">
          These details identify your business on patient notices and grievance channels.
        </p>
      </div>

      {!canEdit && (
        <div className="rounded-xl bg-slate-100/80 border border-slate-200 p-4 text-sm text-slate-700">
          You are signed in as <strong>Staff</strong>. Clinic profile and grievance contact
          settings can only be modified by a Clinic Owner.
        </div>
      )}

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

      <form
        onSubmit={handleSave}
        className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="clinic-name" className="block text-xs font-medium text-slate-700 mb-1">
              Clinic / business name
            </label>
            <input
              id="clinic-name"
              type="text"
              disabled={!canEdit}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 text-sm bg-white disabled:bg-slate-50 disabled:text-slate-600 border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
            />
          </div>

          <div>
            <label htmlFor="grievance-name" className="block text-xs font-medium text-slate-700 mb-1">
              Privacy / Grievance contact person
            </label>
            <input
              id="grievance-name"
              type="text"
              disabled={!canEdit}
              value={grievanceContactName}
              onChange={(e) => setGrievanceContactName(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 text-sm bg-white disabled:bg-slate-50 disabled:text-slate-600 border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
            />
          </div>

          <div>
            <label htmlFor="grievance-email" className="block text-xs font-medium text-slate-700 mb-1">
              Grievance contact email
            </label>
            <input
              id="grievance-email"
              type="email"
              disabled={!canEdit}
              value={grievanceContactEmail}
              onChange={(e) => setGrievanceContactEmail(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 text-sm bg-white disabled:bg-slate-50 disabled:text-slate-600 border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
            />
          </div>

          <div>
            <label htmlFor="grievance-phone" className="block text-xs font-medium text-slate-700 mb-1">
              Clinic contact phone (optional)
            </label>
            <input
              id="grievance-phone"
              type="text"
              disabled={!canEdit}
              value={grievanceContactPhone}
              onChange={(e) => setGrievanceContactPhone(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 text-sm bg-white disabled:bg-slate-50 disabled:text-slate-600 border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 mb-1">
              Workspace public slug
            </span>
            <div className="min-h-[44px] px-3 py-2.5 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-700 truncate">
              /c/{business.slug}
            </div>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="clinic-address" className="block text-xs font-medium text-slate-700 mb-1">
              Clinic address (fake demo address)
            </label>
            <input
              id="clinic-address"
              type="text"
              disabled={!canEdit}
              value={addressLine}
              onChange={(e) => setAddressLine(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 text-sm bg-white disabled:bg-slate-50 disabled:text-slate-600 border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
            />
          </div>
        </div>

        <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-4 text-xs text-amber-950 leading-relaxed">
          <strong>LEGAL REVIEW:</strong> Confirm with Indian legal counsel whether your business
          only needs a designated contact person for grievance queries or qualifies as a
          Significant Data Fiduciary requiring a formal Data Protection Officer (DPO).
        </div>

        {canEdit && (
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              {saving ? 'Saving...' : 'Save Clinic Profile'}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
