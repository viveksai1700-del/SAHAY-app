import { useState, type FormEvent } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import {
  createInventoryItem,
  deleteInventoryItem,
  updateInventoryItem,
} from '../lib/api';
import type { DataInventoryItem, RetentionUnit, SessionInfo } from '../types/workspace';

interface InventoryPanelProps {
  token: string;
  session: SessionInfo;
  items: DataInventoryItem[];
  loading: boolean;
  onChanged: () => Promise<void>;
}

const CLINIC_TEMPLATES = [
  {
    label: 'WhatsApp Reminders',
    dataType: 'Patient WhatsApp Appointment Reminders',
    purposeSummary: 'Sending appointment confirmations, slot changes, and follow-up visit reminders',
    storageLocation: 'Clinic reception EHR & clinic WhatsApp Business phone',
    sharedWith: 'WhatsApp Business messaging provider',
    retentionPeriodValue: 1,
    retentionPeriodUnit: 'YEARS' as RetentionUnit,
    retentionBasis: 'Follow-up scheduling & reminder opt-out history',
    includesChildrenData: false,
    needsLegalReview: true,
    legalReviewNote: 'Confirm whether messaging platform acts as a Data Processor and review cross-border rules.',
  },
  {
    label: 'Insurance / TPA Claims',
    dataType: 'Health Insurance & TPA Claim Documents',
    purposeSummary: 'Submitting cashless or reimbursement medical claim paperwork requested by the patient',
    storageLocation: 'Clinic billing desk computer & TPA portal',
    sharedWith: 'Patient health insurer / TPA',
    retentionPeriodValue: 5,
    retentionPeriodUnit: 'YEARS' as RetentionUnit,
    retentionBasis: 'Insurance audit & billing dispute reconciliation — LEGAL REVIEW',
    includesChildrenData: true,
    needsLegalReview: true,
    legalReviewNote: 'Verify statutory retention requirements for insured clinical claims.',
  },
  {
    label: 'Pharmacy Home Delivery',
    dataType: 'Medicine Delivery Address & Phone',
    purposeSummary: 'Coordinating home delivery of prescribed medicines when requested by the patient',
    storageLocation: 'Clinic reception dispatch register',
    sharedWith: 'Partner neighbourhood pharmacy',
    retentionPeriodValue: 6,
    retentionPeriodUnit: 'MONTHS' as RetentionUnit,
    retentionBasis: 'Delivery confirmation & prescription query follow-up',
    includesChildrenData: false,
    needsLegalReview: true,
    legalReviewNote: 'Ensure written processor terms with external pharmacy partner.',
  },
];

function slugifyPurposeCode(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
}

export function InventoryPanel({
  token,
  session,
  items,
  loading,
  onChanged,
}: InventoryPanelProps) {
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState('');
  const [filterChildrenOnly, setFilterChildrenOnly] = useState(false);

  const [dataType, setDataType] = useState('');
  const [purposeCode, setPurposeCode] = useState('');
  const [purposeSummary, setPurposeSummary] = useState('');
  const [storageLocation, setStorageLocation] = useState('');
  const [sharedWith, setSharedWith] = useState('Not shared externally');
  const [retentionPeriodValue, setRetentionPeriodValue] = useState(3);
  const [retentionPeriodUnit, setRetentionPeriodUnit] = useState<RetentionUnit>('YEARS');
  const [retentionBasis, setRetentionBasis] = useState('');
  const [includesChildrenData, setIncludesChildrenData] = useState(false);
  const [needsLegalReview, setNeedsLegalReview] = useState(true);
  const [legalReviewNote, setLegalReviewNote] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const filtered = items.filter((item) => {
    if (filterChildrenOnly && !item.includesChildrenData) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      item.dataType.toLowerCase().includes(q) ||
      item.purposeSummary.toLowerCase().includes(q) ||
      item.storageLocation.toLowerCase().includes(q) ||
      item.sharedWith.toLowerCase().includes(q)
    );
  });

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const derivedCode = slugifyPurposeCode(purposeCode || dataType);
    if (
      !dataType.trim() ||
      !derivedCode ||
      !purposeSummary.trim() ||
      !storageLocation.trim() ||
      !sharedWith.trim() ||
      !retentionBasis.trim()
    ) {
      setFeedback({ type: 'error', text: 'Please fill in every required inventory field.' });
      return;
    }

    setSubmitting(true);
    try {
      await createInventoryItem(token, {
        dataType: dataType.trim(),
        purposeCode: derivedCode,
        purposeSummary: purposeSummary.trim(),
        storageLocation: storageLocation.trim(),
        sharedWith: sharedWith.trim(),
        retentionPeriodValue: Number(retentionPeriodValue) || 1,
        retentionPeriodUnit,
        retentionBasis: retentionBasis.trim(),
        includesChildrenData,
        needsLegalReview,
        legalReviewNote: legalReviewNote.trim() || null,
      });
      setDataType('');
      setPurposeCode('');
      setPurposeSummary('');
      setStorageLocation('');
      setSharedWith('Not shared externally');
      setRetentionPeriodValue(3);
      setRetentionPeriodUnit('YEARS');
      setRetentionBasis('');
      setIncludesChildrenData(false);
      setNeedsLegalReview(true);
      setLegalReviewNote('');
      setShowForm(false);
      setFeedback({
        type: 'success',
        text: 'Added data category. Regenerate your notice draft in Notice Builder to include it.',
      });
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save inventory item',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleActive(item: DataInventoryItem) {
    setBusyId(item.id);
    setFeedback(null);
    try {
      await updateInventoryItem(token, item.id, { isActive: !item.isActive });
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update item',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(item: DataInventoryItem) {
    setBusyId(item.id);
    setFeedback(null);
    try {
      await deleteInventoryItem(token, item.id);
      setFeedback({ type: 'success', text: `Deleted "${item.dataType}" from inventory.` });
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete item',
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Data Inventory</h2>
          <p className="text-sm text-slate-600 mt-1">
            Map what personal data {session.businessName} collects, why, where it is stored, who it
            is shared with, and how long it is kept.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="min-h-[44px] px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
        >
          {showForm ? <X className="w-4 h-4" aria-hidden="true" /> : <Plus className="w-4 h-4" aria-hidden="true" />}
          <span>{showForm ? 'Close Form' : 'Add Data Category'}</span>
        </button>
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
          onSubmit={handleCreate}
          className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">New Personal Data Category</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Start from a common clinic template or type your own details below.
              </p>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {CLINIC_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.label}
                  type="button"
                  onClick={() => {
                    setDataType(tpl.dataType);
                    setPurposeCode(slugifyPurposeCode(tpl.dataType));
                    setPurposeSummary(tpl.purposeSummary);
                    setStorageLocation(tpl.storageLocation);
                    setSharedWith(tpl.sharedWith);
                    setRetentionPeriodValue(tpl.retentionPeriodValue);
                    setRetentionPeriodUnit(tpl.retentionPeriodUnit);
                    setRetentionBasis(tpl.retentionBasis);
                    setIncludesChildrenData(tpl.includesChildrenData);
                    setNeedsLegalReview(tpl.needsLegalReview);
                    setLegalReviewNote(tpl.legalReviewNote);
                  }}
                  className="min-h-[36px] px-3 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:border-teal-600 hover:bg-teal-50/50 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap"
                >
                  Use: {tpl.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="inv-data-type" className="block text-xs font-medium text-slate-700 mb-1">
                What patient data do you collect?
              </label>
              <input
                id="inv-data-type"
                type="text"
                value={dataType}
                onChange={(e) => {
                  const val = e.target.value;
                  setDataType(val);
                  setPurposeCode(slugifyPurposeCode(val));
                }}
                placeholder="e.g. Patient WhatsApp Follow-Up Number"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
              />
              {dataType.trim() && (
                <p className="text-[11px] text-slate-500 mt-1">
                  Auto-generated internal ID:{' '}
                  <span className="font-mono text-slate-700">
                    {slugifyPurposeCode(purposeCode || dataType)}
                  </span>
                </p>
              )}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="inv-purpose-summary" className="block text-xs font-medium text-slate-700 mb-1">
                Plain-language purpose (shown to patients in notice)
              </label>
              <textarea
                id="inv-purpose-summary"
                rows={2}
                value={purposeSummary}
                onChange={(e) => setPurposeSummary(e.target.value)}
                placeholder="e.g. Sending appointment confirmation and follow-up visit reminders"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
              />
            </div>

            <div>
              <label htmlFor="inv-storage" className="block text-xs font-medium text-slate-700 mb-1">
                Storage location &amp; medium
              </label>
              <input
                id="inv-storage"
                type="text"
                value={storageLocation}
                onChange={(e) => setStorageLocation(e.target.value)}
                placeholder="e.g. Clinic EHR (India region) & locked register"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
              />
            </div>

            <div>
              <label htmlFor="inv-shared" className="block text-xs font-medium text-slate-700 mb-1">
                Who it is shared with
              </label>
              <input
                id="inv-shared"
                type="text"
                value={sharedWith}
                onChange={(e) => setSharedWith(e.target.value)}
                placeholder="e.g. External lab / Billing CA / Not shared externally"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="inv-ret-val" className="block text-xs font-medium text-slate-700 mb-1">
                  Retention period
                </label>
                <input
                  id="inv-ret-val"
                  type="number"
                  min={1}
                  max={100}
                  value={retentionPeriodValue}
                  onChange={(e) => setRetentionPeriodValue(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                />
              </div>
              <div>
                <label htmlFor="inv-ret-unit" className="block text-xs font-medium text-slate-700 mb-1">
                  Unit
                </label>
                <select
                  id="inv-ret-unit"
                  value={retentionPeriodUnit}
                  onChange={(e) => setRetentionPeriodUnit(e.target.value as RetentionUnit)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-teal-700"
                >
                  <option value="DAYS">Days</option>
                  <option value="MONTHS">Months</option>
                  <option value="YEARS">Years</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="inv-ret-basis" className="block text-xs font-medium text-slate-700 mb-1">
                Retention basis
              </label>
              <input
                id="inv-ret-basis"
                type="text"
                value={retentionBasis}
                onChange={(e) => setRetentionBasis(e.target.value)}
                placeholder="e.g. Clinical record rule — LEGAL REVIEW"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
              />
            </div>

            <div className="sm:col-span-2 flex flex-wrap gap-6 pt-1">
              <label className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer min-h-[44px]">
                <input
                  type="checkbox"
                  checked={includesChildrenData}
                  onChange={(e) => setIncludesChildrenData(e.target.checked)}
                  className="w-4 h-4 accent-teal-700"
                />
                <span>Includes children&apos;s data (under 18)</span>
              </label>

              <label className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer min-h-[44px]">
                <input
                  type="checkbox"
                  checked={needsLegalReview}
                  onChange={(e) => setNeedsLegalReview(e.target.checked)}
                  className="w-4 h-4 accent-amber-700"
                />
                <span>Flag for LEGAL REVIEW</span>
              </label>
            </div>

            {needsLegalReview && (
              <div className="sm:col-span-2">
                <label htmlFor="inv-legal-note" className="block text-xs font-medium text-slate-700 mb-1">
                  LEGAL REVIEW note (optional)
                </label>
                <input
                  id="inv-legal-note"
                  type="text"
                  value={legalReviewNote}
                  onChange={(e) => setLegalReviewNote(e.target.value)}
                  placeholder="e.g. Confirm statutory retention vs. DPDP erasure with counsel"
                  className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                />
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] px-5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-medium cursor-pointer"
            >
              {submitting ? 'Saving...' : 'Save Category'}
            </button>
          </div>
        </form>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <input
          type="search"
          aria-label="Search data inventory"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search data type, purpose, storage, or third party..."
          className="w-full sm:max-w-sm min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
        />
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setFilterChildrenOnly(false)}
            className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
              !filterChildrenOnly ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            All ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterChildrenOnly(true)}
            className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
              filterChildrenOnly ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Under-18 ({items.filter((i) => i.includesChildrenData).length})
          </button>
        </div>
      </div>

      {/* Inventory List */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3" aria-busy="true">
            <div className="h-16 bg-slate-100 rounded-lg animate-pulse" />
            <div className="h-16 bg-slate-100 rounded-lg animate-pulse" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-600">
            No matching data inventory entries found.
          </div>
        ) : (
          <ul className="divide-y divide-slate-200">
            {filtered.map((item) => {
              const isBusy = busyId === item.id;
              return (
                <li key={item.id} className="p-4 sm:p-6 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-base font-semibold text-slate-900">{item.dataType}</h3>
                      <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                        <span className="font-mono">{item.purposeCode}</span>
                        <span aria-hidden="true">·</span>
                        <span className={item.isActive ? 'text-emerald-700 font-medium' : 'text-slate-500'}>
                          {item.isActive ? 'Included in notices' : 'Paused'}
                        </span>
                        {item.includesChildrenData && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-800 font-medium">Includes under-18 records</span>
                          </>
                        )}
                        {item.needsLegalReview && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-800 font-semibold">LEGAL REVIEW</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleToggleActive(item)}
                        className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                      >
                        {item.isActive ? 'Pause' : 'Activate'}
                      </button>
                      {session.permissions.canDeleteInventory && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDelete(item)}
                          aria-label={`Delete ${item.dataType}`}
                          className="min-h-[40px] min-w-[40px] px-2.5 py-1.5 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50 inline-flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-sm text-slate-700">{item.purposeSummary}</p>

                  <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 text-xs">
                    <div>
                      <dt className="text-slate-500">Storage</dt>
                      <dd className="text-slate-800 mt-0.5">{item.storageLocation}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Shared with</dt>
                      <dd className="text-slate-800 mt-0.5">{item.sharedWith}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Retention</dt>
                      <dd className="text-slate-800 mt-0.5 font-mono tabular-nums">
                        {item.retentionPeriodValue} {item.retentionPeriodUnit.toLowerCase()}
                        <span className="font-sans text-slate-600 block">{item.retentionBasis}</span>
                      </dd>
                    </div>
                  </dl>

                  {item.needsLegalReview && item.legalReviewNote && (
                    <p className="text-xs text-amber-900 bg-amber-50/70 border border-amber-200 rounded-lg px-3 py-2">
                      <strong>LEGAL REVIEW:</strong> {item.legalReviewNote}
                    </p>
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
