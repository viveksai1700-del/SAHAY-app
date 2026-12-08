import { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Database,
  FileText,
  UserCheck,
  Inbox,
  ShieldAlert,
  Users,
  Building2,
  ClipboardList,
  LogOut,
  Menu,
  X,
  ExternalLink,
  Copy,
  Check,
  ChevronRight,
} from 'lucide-react';
import { BrandMark } from './BrandMark';
import {
  fetchAuditLogs,
  fetchBreaches,
  fetchConsentRegister,
  fetchInventory,
  fetchNoticeBuilder,
  fetchRequests,
  fetchTeamMembers,
} from '../lib/api';
import type {
  AuditLogEntry,
  BreachIncidentRecord,
  BusinessProfile,
  ConsentRegisterRecord,
  DataInventoryItem,
  NoticeBuilderPayload,
  PrincipalRequestRecord,
  SessionInfo,
  TeamMember,
} from '../types/workspace';
import { InventoryPanel } from './InventoryPanel';
import { NoticeBuilderPanel } from './NoticeBuilderPanel';
import { ConsentsChildrenPanel } from './ConsentsChildrenPanel';
import { RequestsPanel } from './RequestsPanel';
import { BreachLogPanel } from './BreachLogPanel';
import { TeamRolesPanel } from './TeamRolesPanel';
import { ClinicSettingsPanel } from './ClinicSettingsPanel';
import { AuditLogPanel } from './AuditLogPanel';

type WorkspaceTab =
  | 'overview'
  | 'inventory'
  | 'notices'
  | 'consents'
  | 'requests'
  | 'breaches'
  | 'team'
  | 'profile'
  | 'audit';

interface WorkspaceShellProps {
  token: string;
  session: SessionInfo;
  business: BusinessProfile;
  onBusinessUpdated: (updated: BusinessProfile) => void;
  onSignOut: () => Promise<void>;
  onNavigatePublic: (path: string) => void;
}

export function WorkspaceShell({
  token,
  session,
  business,
  onBusinessUpdated,
  onSignOut,
  onNavigatePublic,
}: WorkspaceShellProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const [inventory, setInventory] = useState<DataInventoryItem[]>([]);
  const [loadingInventory, setLoadingInventory] = useState(true);

  const [noticeData, setNoticeData] = useState<NoticeBuilderPayload | null>(null);
  const [loadingNotice, setLoadingNotice] = useState(true);

  const [consents, setConsents] = useState<ConsentRegisterRecord[]>([]);
  const [loadingConsents, setLoadingConsents] = useState(true);

  const [requests, setRequests] = useState<PrincipalRequestRecord[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(true);

  const [breaches, setBreaches] = useState<BreachIncidentRecord[]>([]);
  const [loadingBreaches, setLoadingBreaches] = useState(true);

  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(true);

  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [retentionDays, setRetentionDays] = useState(365);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  const loadInventory = useCallback(async () => {
    setLoadingInventory(true);
    try {
      const res = await fetchInventory(token);
      setInventory(res.items);
    } finally {
      setLoadingInventory(false);
    }
  }, [token]);

  const loadNotice = useCallback(async () => {
    setLoadingNotice(true);
    try {
      const res = await fetchNoticeBuilder(token);
      setNoticeData(res);
    } finally {
      setLoadingNotice(false);
    }
  }, [token]);

  const loadConsents = useCallback(async () => {
    setLoadingConsents(true);
    try {
      const res = await fetchConsentRegister(token);
      setConsents(res.records);
    } finally {
      setLoadingConsents(false);
    }
  }, [token]);

  const loadRequests = useCallback(async () => {
    setLoadingRequests(true);
    try {
      const res = await fetchRequests(token);
      setRequests(res.requests);
    } finally {
      setLoadingRequests(false);
    }
  }, [token]);

  const loadBreaches = useCallback(async () => {
    setLoadingBreaches(true);
    try {
      const res = await fetchBreaches(token);
      setBreaches(res.incidents);
    } finally {
      setLoadingBreaches(false);
    }
  }, [token]);

  const loadMembers = useCallback(async () => {
    setLoadingMembers(true);
    try {
      const res = await fetchTeamMembers(token);
      setMembers(res.members);
    } finally {
      setLoadingMembers(false);
    }
  }, [token]);

  const loadAudit = useCallback(async () => {
    if (!session.permissions.canReadAuditLogs) return;
    setLoadingAudit(true);
    setAuditError(null);
    try {
      const res = await fetchAuditLogs(token);
      setAuditLogs(res.logs);
      setRetentionDays(res.retentionPolicyDays);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Failed to load audit log');
    } finally {
      setLoadingAudit(false);
    }
  }, [token, session.permissions.canReadAuditLogs]);

  useEffect(() => {
    void loadInventory();
    void loadNotice();
    void loadConsents();
    void loadRequests();
    void loadBreaches();
    void loadMembers();
    void loadAudit();
  }, [
    loadInventory,
    loadNotice,
    loadConsents,
    loadRequests,
    loadBreaches,
    loadMembers,
    loadAudit,
  ]);

  const navItems: {
    id: WorkspaceTab;
    label: string;
    shortLabel: string;
    icon: typeof LayoutDashboard;
    section: 'core' | 'governance';
  }[] = [
    { id: 'overview', label: 'Overview', shortLabel: 'Home', icon: LayoutDashboard, section: 'core' },
    { id: 'inventory', label: 'Data Inventory', shortLabel: 'Inventory', icon: Database, section: 'core' },
    { id: 'notices', label: 'Notice Builder', shortLabel: 'Notices', icon: FileText, section: 'core' },
    { id: 'consents', label: 'Consent & Children', shortLabel: 'Consents', icon: UserCheck, section: 'core' },
    { id: 'requests', label: 'Request Tracker', shortLabel: 'Requests', icon: Inbox, section: 'core' },
    { id: 'breaches', label: 'Breach Log', shortLabel: 'Breaches', icon: ShieldAlert, section: 'core' },
    { id: 'team', label: 'Team & Roles', shortLabel: 'Team', icon: Users, section: 'governance' },
    { id: 'profile', label: 'Clinic Profile', shortLabel: 'Profile', icon: Building2, section: 'governance' },
    { id: 'audit', label: 'Audit Log', shortLabel: 'Audit', icon: ClipboardList, section: 'governance' },
  ];

  const activeNavTitle = navItems.find((n) => n.id === activeTab)?.label ?? 'Overview';
  const openRequestsCount = requests.filter((r) => r.status !== 'RESOLVED' && r.status !== 'REJECTED').length;
  const openBreachesCount = breaches.filter((b) => !b.boardDetailedReportSubmittedAt).length;
  const publishedNotice = noticeData?.versions.find((v) => v.status === 'PUBLISHED');

  function selectTab(tab: WorkspaceTab) {
    setActiveTab(tab);
    setMoreSheetOpen(false);
    window.scrollTo({ top: 0 });
  }

  async function handleCopyPublicPath(path: string) {
    const fullUrl = `${window.location.origin}${path}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedPath(path);
      window.setTimeout(() => {
        setCopiedPath((prev) => (prev === path ? null : prev));
      }, 2000);
    } catch {
      // Fallback if clipboard API is unavailable inside restricted iframe
      setCopiedPath(path);
      window.setTimeout(() => {
        setCopiedPath((prev) => (prev === path ? null : prev));
      }, 2000);
    }
  }

  const childConsentsCount = consents.filter((c) => c.isChildUnder18).length;

  return (
    <div className="min-h-screen bg-[#F4F7F6] text-[#0F172A] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200/90 min-h-screen">
        <div className="h-14 px-5 flex items-center gap-2.5 border-b border-slate-200/80">
          <BrandMark className="w-7 h-7 shrink-0" />
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Sahay DPDP
          </span>
        </div>

        <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/50">
          <p className="text-[11px] font-medium text-slate-500">Active workspace</p>
          <p className="text-sm font-semibold text-slate-900 truncate mt-0.5">{business.name}</p>
          <p className="text-xs text-slate-600 mt-1">
            {session.displayName} · {session.role === 'OWNER' ? 'Owner' : 'Staff'}
          </p>
        </div>

        <nav className="flex-1 p-3 space-y-5" aria-label="Workspace navigation">
          <div className="space-y-1">
            <p className="px-3 text-xs font-medium text-slate-400">Compliance workflows</p>
            {navItems
              .filter((n) => n.section === 'core')
              .map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                const count =
                  item.id === 'requests' && openRequestsCount > 0
                    ? openRequestsCount
                    : item.id === 'breaches' && openBreachesCount > 0
                      ? openBreachesCount
                      : null;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectTab(item.id)}
                    className={`w-full min-h-[42px] px-3 py-2 rounded-lg text-sm font-medium flex items-center justify-between gap-2 transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-teal-50 text-teal-800'
                        : 'text-slate-700 hover:bg-slate-100/80 hover:text-slate-900'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {count !== null && (
                      <span
                        className={`text-xs font-mono tabular-nums ${
                          item.id === 'breaches' ? 'text-amber-700 font-semibold' : 'text-slate-500'
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
          </div>

          <div className="space-y-1">
            <p className="px-3 text-xs font-medium text-slate-400">Workspace governance</p>
            {navItems
              .filter((n) => n.section === 'governance')
              .map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectTab(item.id)}
                    className={`w-full min-h-[42px] px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-3 transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-teal-50 text-teal-800'
                        : 'text-slate-700 hover:bg-slate-100/80 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
          </div>
        </nav>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Single-row top header (52px mobile, 56px desktop) */}
        <header className="sticky top-0 z-30 h-[52px] lg:h-14 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="min-w-0 flex items-center gap-2 text-sm">
            <span className="font-semibold text-slate-900 truncate lg:hidden">
              {activeNavTitle}
            </span>
            <span className="hidden lg:inline text-slate-500 truncate">{business.name}</span>
            <span className="hidden lg:inline text-slate-300" aria-hidden="true">
              /
            </span>
            <span className="hidden lg:inline font-semibold text-slate-900 whitespace-nowrap">
              {activeNavTitle}
            </span>
          </div>

          <button
            type="button"
            onClick={onSignOut}
            className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </header>

        {/* Scrollable Content */}
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-10">
          {activeTab === 'overview' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs text-slate-500">
                    {session.displayName} ·{' '}
                    {session.role === 'OWNER' ? 'Clinic Owner' : 'Front-Desk Staff'}
                  </p>
                  <h1 className="text-2xl font-bold text-slate-900">{business.name}</h1>
                  <p className="text-sm text-slate-600">
                    Public patient link:{' '}
                    <span className="font-mono text-slate-800">/c/{business.slug}</span>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onNavigatePublic(`/c/${business.slug}`)}
                  className="min-h-[44px] px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="w-4 h-4" aria-hidden="true" />
                  <span>Open Patient Consent Page</span>
                </button>
              </div>

              {/* Clean operational metrics (never compliance scoreboards!) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <button
                  type="button"
                  onClick={() => selectTab('inventory')}
                  className="text-left bg-white border border-slate-200 hover:border-teal-600 rounded-2xl p-5 transition-colors cursor-pointer"
                >
                  <p className="text-xs text-slate-500">Data Categories</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                    {loadingInventory ? '—' : inventory.length}
                  </p>
                  <p className="text-xs text-slate-600 mt-1.5">
                    {inventory.filter((i) => i.includesChildrenData).length} involve under-18 records
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => selectTab('notices')}
                  className="text-left bg-white border border-slate-200 hover:border-teal-600 rounded-2xl p-5 transition-colors cursor-pointer"
                >
                  <p className="text-xs text-slate-500">Published Notice</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                    {loadingNotice ? '—' : publishedNotice ? `v${publishedNotice.versionNumber}` : 'Draft'}
                  </p>
                  <p className="text-xs text-slate-600 mt-1.5">
                    {consents.length} consent events recorded
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => selectTab('requests')}
                  className="text-left bg-white border border-slate-200 hover:border-teal-600 rounded-2xl p-5 transition-colors cursor-pointer"
                >
                  <p className="text-xs text-slate-500">Open Requests</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                    {loadingRequests ? '—' : openRequestsCount}
                  </p>
                  <p className="text-xs text-slate-600 mt-1.5">
                    Grievances capped at ≤90 days
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => selectTab('breaches')}
                  className="text-left bg-white border border-slate-200 hover:border-teal-600 rounded-2xl p-5 transition-colors cursor-pointer"
                >
                  <p className="text-xs text-slate-500">Active 72h Breach Timers</p>
                  <p
                    className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
                      openBreachesCount > 0 ? 'text-amber-700' : 'text-slate-900'
                    }`}
                  >
                    {loadingBreaches ? '—' : openBreachesCount}
                  </p>
                  <p className="text-xs text-slate-600 mt-1.5">
                    Board detailed report window
                  </p>
                </button>
              </div>

              {/* Guided 5-Step Clinic Workflow */}
              <section className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
                <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      How to Run DPDP Workflows in Your Clinic
                    </h2>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Follow these 5 everyday steps in order. Click any step to open it directly.
                    </p>
                  </div>
                </div>
                <ul className="divide-y divide-slate-100">
                  {[
                    {
                      num: '01',
                      title: 'Map Patient Data Categories',
                      desc: 'List what patient records you collect, where they are stored, who you share them with, and retention periods.',
                      meta: loadingInventory
                        ? 'Loading...'
                        : `${inventory.length} categories · ${inventory.filter((i) => i.includesChildrenData).length} under-18`,
                      tab: 'inventory' as WorkspaceTab,
                    },
                    {
                      num: '02',
                      title: 'Publish Plain-Language Privacy Notice',
                      desc: 'Generate a patient-friendly notice straight from your inventory in English and add regional Indian languages.',
                      meta: loadingNotice
                        ? 'Loading...'
                        : publishedNotice
                          ? `Version v${publishedNotice.versionNumber} published`
                          : 'Draft pending',
                      tab: 'notices' as WorkspaceTab,
                    },
                    {
                      num: '03',
                      title: 'Capture Consent & Protect Under-18 Records',
                      desc: 'Record patient consent decisions with 1-tap withdrawal; under-18 records require the parent/guardian step.',
                      meta: loadingConsents
                        ? 'Loading...'
                        : `${consents.length} events · ${childConsentsCount} under-18`,
                      tab: 'consents' as WorkspaceTab,
                    },
                    {
                      num: '04',
                      title: 'Verify & Resolve Patient Requests',
                      desc: 'Verify identity before closing access, correction, erasure, nomination, or grievance requests (≤90 days).',
                      meta: loadingRequests ? 'Loading...' : `${openRequestsCount} open requests`,
                      tab: 'requests' as WorkspaceTab,
                    },
                    {
                      num: '05',
                      title: 'Log & Report Suspected Data Breaches',
                      desc: 'Promptly notify affected people and the Data Protection Board without delay, tracked by a live 72-hour timer.',
                      meta: loadingBreaches
                        ? 'Loading...'
                        : openBreachesCount > 0
                          ? `${openBreachesCount} active 72h timer`
                          : 'No open incidents',
                      tab: 'breaches' as WorkspaceTab,
                    },
                  ].map((step) => (
                    <li key={step.num}>
                      <button
                        type="button"
                        onClick={() => selectTab(step.tab)}
                        className="group w-full min-h-[68px] px-5 sm:px-6 py-4 text-left hover:bg-teal-50/40 transition-colors duration-150 flex items-center justify-between gap-4 cursor-pointer"
                      >
                        <div className="flex items-start gap-4 min-w-0">
                          <span className="font-mono text-xs font-semibold text-teal-800 pt-0.5 tabular-nums shrink-0">
                            {step.num}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 group-hover:text-teal-900">
                              {step.title}
                            </p>
                            <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                              {step.desc}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <span className="hidden md:inline text-xs font-mono text-slate-500 tabular-nums">
                            {step.meta}
                          </span>
                          <ChevronRight
                            className="w-4 h-4 text-slate-400 group-hover:text-teal-700 group-hover:translate-x-0.5 transition-all"
                            aria-hidden="true"
                          />
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>

              {/* Quick Patient Links & Security Baseline */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <section className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 space-y-4">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Shareable Reception &amp; Patient Links
                    </h2>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Copy or open these mobile-friendly links at reception, on WhatsApp, or via QR
                      code. No patient login required.
                    </p>
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-200/90 rounded-xl overflow-hidden">
                    {[
                      {
                        label: 'Public Consent Page',
                        desc: 'Give or refuse consent per purpose (with under-18 parent gate)',
                        path: `/c/${business.slug}`,
                      },
                      {
                        label: '1-Tap Consent Withdrawal',
                        desc: 'Withdraw consent as easily as giving it using receipt or contact',
                        path: `/c/${business.slug}?mode=withdraw`,
                      },
                      {
                        label: 'Rights & Grievance Form',
                        desc: 'Submit access, correction, erasure, nomination, or grievance',
                        path: `/rights/${business.slug}`,
                      },
                    ].map((link) => {
                      const isCopied = copiedPath === link.path;
                      return (
                        <div
                          key={link.path}
                          className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900">{link.label}</div>
                            <div className="text-xs text-slate-600 mt-0.5">{link.desc}</div>
                            <div className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
                              {link.path}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleCopyPublicPath(link.path)}
                              aria-label={`Copy link for ${link.label}`}
                              className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              {isCopied ? (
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
                            <button
                              type="button"
                              onClick={() => onNavigatePublic(link.path)}
                              aria-label={`Open ${link.label}`}
                              className="min-h-[40px] px-3 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-xs font-semibold text-teal-800 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <span>Open</span>
                              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                <section className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <h2 className="text-base font-bold text-slate-900">
                      Active Safeguards &amp; Legal Boundary
                    </h2>
                    <ul className="space-y-2.5 text-sm text-slate-700">
                      <li className="pt-2 border-t border-slate-100">
                        <strong className="text-slate-900">Tenant Isolation:</strong> Strictly
                        scoped to {business.name}; cross-business attempts are denied and audited.
                      </li>
                      <li className="pt-2 border-t border-slate-100">
                        <strong className="text-slate-900">Encryption &amp; Zero-PII Logs:</strong>{' '}
                        Patient &amp; guardian identifiers are encrypted with AES-256-GCM; app logs
                        redact personal data.
                      </li>
                      <li className="pt-2 border-t border-slate-100">
                        <strong className="text-slate-900">1-Year Audit Log &amp; Backups:</strong>{' '}
                        Append-only logs retained ≥{retentionDays} days on managed PostgreSQL with
                        automated backups.
                      </li>
                    </ul>
                  </div>

                  <div className="rounded-xl bg-amber-50/80 border border-amber-200 p-3.5 text-xs text-amber-950 leading-relaxed">
                    <strong>LEGAL REVIEW:</strong> This kit organizes records and workflows; it
                    does not make your clinic compliant with the DPDP Act, 2023. Review flagged
                    items with qualified Indian legal counsel.
                  </div>
                </section>
              </div>
            </div>
          )}

          {activeTab === 'inventory' && (
            <InventoryPanel
              token={token}
              session={session}
              items={inventory}
              loading={loadingInventory}
              onChanged={async () => {
                await Promise.all([loadInventory(), loadNotice(), loadAudit()]);
              }}
            />
          )}

          {activeTab === 'notices' && (
            <NoticeBuilderPanel
              token={token}
              session={session}
              data={noticeData}
              loading={loadingNotice}
              onChanged={async () => {
                await Promise.all([loadNotice(), loadAudit()]);
              }}
              onNavigatePublic={onNavigatePublic}
            />
          )}

          {activeTab === 'consents' && (
            <ConsentsChildrenPanel
              session={session}
              records={consents}
              loading={loadingConsents}
              onNavigatePublic={onNavigatePublic}
            />
          )}

          {activeTab === 'requests' && (
            <RequestsPanel
              token={token}
              session={session}
              requests={requests}
              loading={loadingRequests}
              onChanged={async () => {
                await Promise.all([loadRequests(), loadAudit()]);
              }}
              onNavigatePublic={onNavigatePublic}
            />
          )}

          {activeTab === 'breaches' && (
            <BreachLogPanel
              token={token}
              session={session}
              incidents={breaches}
              inventoryItems={inventory}
              loading={loadingBreaches}
              onChanged={async () => {
                await Promise.all([loadBreaches(), loadAudit()]);
              }}
            />
          )}

          {activeTab === 'team' && (
            <TeamRolesPanel
              token={token}
              session={session}
              members={members}
              loading={loadingMembers}
              onMembersChanged={async () => {
                await Promise.all([loadMembers(), loadAudit()]);
              }}
            />
          )}

          {activeTab === 'profile' && (
            <ClinicSettingsPanel
              token={token}
              session={session}
              business={business}
              onBusinessUpdated={(updated) => {
                onBusinessUpdated(updated);
                void loadNotice();
                void loadAudit();
              }}
            />
          )}

          {activeTab === 'audit' && (
            <AuditLogPanel
              session={session}
              logs={auditLogs}
              retentionDays={retentionDays}
              loading={loadingAudit}
              error={auditError}
            />
          )}

          <footer className="mt-10 pt-5 border-t border-slate-200 text-xs text-slate-500 leading-relaxed">
            Sahay DPDP helps organize DPDP workflows and records. It does not constitute legal
            advice and does not make a business compliant with the DPDP Act, 2023. Fake demo data
            only.
          </footer>
        </main>
      </div>

      {/* Mobile More Bottom Sheet */}
      {moreSheetOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex flex-col justify-end">
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMoreSheetOpen(false)}
            className="absolute inset-0 bg-black/40 backdrop-blur-[1px]"
          />
          <div className="relative bg-white rounded-t-3xl border-t border-slate-200 p-5 pb-8 space-y-3">
            <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto mb-2" />
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">More Modules</h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setMoreSheetOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-600"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {(
                [
                  { id: 'consents', label: 'Consent & Children', icon: UserCheck },
                  { id: 'breaches', label: 'Breach Log (72h Timer)', icon: ShieldAlert },
                  { id: 'team', label: 'Team & Roles', icon: Users },
                  { id: 'profile', label: 'Clinic Profile', icon: Building2 },
                  { id: 'audit', label: 'Audit Log (1-Year)', icon: ClipboardList },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectTab(item.id)}
                    className={`min-h-[48px] px-4 py-2 rounded-xl text-left text-sm font-medium flex items-center gap-3 ${
                      activeTab === item.id
                        ? 'bg-teal-50 text-teal-800'
                        : 'text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Mobile Fixed Bottom Navigation Bar (60px -> total sticky 112px <= 15% of 844px) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-[60px] bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-5"
      >
        {(
          [
            { id: 'overview', label: 'Home', icon: LayoutDashboard },
            { id: 'inventory', label: 'Inventory', icon: Database },
            { id: 'notices', label: 'Notices', icon: FileText },
            { id: 'requests', label: 'Requests', icon: Inbox },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectTab(item.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
                isActive ? 'text-teal-700' : 'text-slate-500'
              }`}
            >
              <Icon className="w-5 h-5" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setMoreSheetOpen(true)}
          className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
            ['consents', 'breaches', 'team', 'profile', 'audit'].includes(activeTab)
              ? 'text-teal-700'
              : 'text-slate-500'
          }`}
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
          <span>More</span>
        </button>
      </nav>
    </div>
  );
}
