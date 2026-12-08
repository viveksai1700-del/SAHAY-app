import type {
  AuditLogEntry,
  BreachIncidentRecord,
  BreachStatus,
  BusinessProfile,
  ConsentRegisterRecord,
  DataInventoryItem,
  DemoAccountOption,
  IdentityStatus,
  MembershipRole,
  MembershipStatus,
  NoticeBuilderPayload,
  NoticeTranslation,
  NoticeVersion,
  PrincipalRequestRecord,
  PublicClinicNoticePayload,
  RenderedNoticeSection,
  RequestStatus,
  RequestType,
  RetentionUnit,
  SessionInfo,
  TeamMember,
} from '../types/workspace';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    token?: string | null;
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(
      response.status,
      typeof data.error === 'string' ? data.error : 'Request failed',
      typeof data.code === 'string' ? data.code : undefined
    );
  }
  return data as T;
}

// Feature 1: Auth, Business, Members, Audit
export function fetchDemoAccounts(): Promise<{ accounts: DemoAccountOption[] }> {
  return apiRequest('/api/auth/demo-accounts');
}

export function loginWithDemoAccount(
  accountKey: DemoAccountOption['key']
): Promise<{ token: string; session: SessionInfo }> {
  return apiRequest('/api/auth/demo-login', { method: 'POST', body: { accountKey } });
}

export function fetchCurrentSession(
  token: string
): Promise<{ session: SessionInfo; business: BusinessProfile }> {
  return apiRequest('/api/auth/me', { token });
}

export function logoutSession(token: string): Promise<{ ok: boolean }> {
  return apiRequest('/api/auth/logout', { method: 'POST', token });
}

export function updateBusinessProfile(
  token: string,
  payload: Partial<
    Pick<
      BusinessProfile,
      | 'name'
      | 'grievanceContactName'
      | 'grievanceContactEmail'
      | 'grievanceContactPhone'
      | 'addressLine'
    >
  >
): Promise<{ business: BusinessProfile }> {
  return apiRequest('/api/business', { method: 'PATCH', token, body: payload });
}

export function fetchTeamMembers(token: string): Promise<{ members: TeamMember[] }> {
  return apiRequest('/api/members', { token });
}

export function addTeamMember(
  token: string,
  payload: { displayName: string; email: string; role: MembershipRole }
): Promise<{ member: TeamMember }> {
  return apiRequest('/api/members', { method: 'POST', token, body: payload });
}

export function updateTeamMember(
  token: string,
  memberId: string,
  payload: { role?: MembershipRole; status?: MembershipStatus }
): Promise<{ member: TeamMember }> {
  return apiRequest(`/api/members/${memberId}`, { method: 'PATCH', token, body: payload });
}

export function removeTeamMember(token: string, memberId: string): Promise<{ deleted: boolean }> {
  return apiRequest(`/api/members/${memberId}`, { method: 'DELETE', token });
}

export function fetchAuditLogs(
  token: string
): Promise<{ retentionPolicyDays: number; logs: AuditLogEntry[] }> {
  return apiRequest('/api/audit-logs', { token });
}

// Feature 2: Data Inventory
export function fetchInventory(token: string): Promise<{ items: DataInventoryItem[] }> {
  return apiRequest('/api/inventory', { token });
}

export function createInventoryItem(
  token: string,
  payload: {
    dataType: string;
    purposeCode: string;
    purposeSummary: string;
    storageLocation: string;
    sharedWith: string;
    retentionPeriodValue: number;
    retentionPeriodUnit: RetentionUnit;
    retentionBasis: string;
    includesChildrenData: boolean;
    needsLegalReview: boolean;
    legalReviewNote?: string | null;
  }
): Promise<{ item: DataInventoryItem }> {
  return apiRequest('/api/inventory', { method: 'POST', token, body: payload });
}

export function updateInventoryItem(
  token: string,
  itemId: string,
  payload: Partial<DataInventoryItem>
): Promise<{ item: DataInventoryItem }> {
  return apiRequest(`/api/inventory/${itemId}`, { method: 'PATCH', token, body: payload });
}

export function deleteInventoryItem(token: string, itemId: string): Promise<{ deleted: boolean }> {
  return apiRequest(`/api/inventory/${itemId}`, { method: 'DELETE', token });
}

// Feature 3: Notice Builder
export function fetchNoticeBuilder(token: string): Promise<NoticeBuilderPayload> {
  return apiRequest('/api/notice', { token });
}

export function generateNoticeDraft(token: string): Promise<{ version: NoticeVersion }> {
  return apiRequest('/api/notice/draft', { method: 'POST', token });
}

export function saveNoticeTranslation(
  token: string,
  versionId: string,
  payload: {
    locale: string;
    headline: string;
    introBody: string;
    renderedSections: RenderedNoticeSection[];
    legalReviewNotes: string[];
  }
): Promise<{ translation: NoticeTranslation }> {
  return apiRequest(`/api/notice/versions/${versionId}/translations`, {
    method: 'PUT',
    token,
    body: payload,
  });
}

export function publishNoticeVersion(
  token: string,
  versionId: string
): Promise<{ version: NoticeVersion }> {
  return apiRequest(`/api/notice/versions/${versionId}/publish`, { method: 'POST', token });
}

// Features 4 & 7: Public Consent & Children Under-18
export function fetchPublicClinicNotice(slug: string): Promise<PublicClinicNoticePayload> {
  return apiRequest(`/api/public/clinics/${encodeURIComponent(slug)}/notice`);
}

export function recordPublicParentalConsent(
  slug: string,
  payload: {
    childDisplayName: string;
    childContact: string;
    guardianName: string;
    guardianContact: string;
    relationship: 'PARENT' | 'LAWFUL_GUARDIAN';
    legalReviewDisclaimerAcknowledged: true;
  }
): Promise<{
  parentalConsent: {
    id: string;
    relationship: 'PARENT' | 'LAWFUL_GUARDIAN';
    verificationStatus: string;
    verificationMethod: string;
    completedAt: string;
    notice: string;
  };
}> {
  return apiRequest(`/api/public/clinics/${encodeURIComponent(slug)}/parental-consent`, {
    method: 'POST',
    body: payload,
  });
}

export function submitPublicConsent(
  slug: string,
  payload: {
    noticeVersionId: string;
    displayName: string;
    contact: string;
    declaredAgeGroup: 'ADULT_18_PLUS' | 'CHILD_UNDER_18';
    dateOfBirth?: string;
    parentalConsentId?: string | null;
    decisions: { purposeCode: string; purposeLabel: string; status: 'GIVEN' | 'REFUSED' }[];
  }
): Promise<{
  receiptCode: string;
  recordedAt: string;
  noticeVersionNumber: number;
  isChildUnder18: boolean;
  parentalConsentLinked: boolean;
  decisions: {
    id: string;
    purposeCode: string;
    purposeLabel: string;
    status: string;
    recordedAt: string;
  }[];
}> {
  return apiRequest(`/api/public/clinics/${encodeURIComponent(slug)}/consents`, {
    method: 'POST',
    body: payload,
  });
}

export function lookupPublicConsents(
  slug: string,
  payload: { receiptCode?: string; contact?: string }
): Promise<{
  receiptCode: string;
  maskedName: string;
  isChildUnder18: boolean;
  purposes: {
    receiptCode: string;
    purposeCode: string;
    purposeLabel: string;
    status: 'GIVEN' | 'REFUSED' | 'WITHDRAWN';
    recordedAt: string;
    noticeVersionId: string;
  }[];
}> {
  return apiRequest(`/api/public/clinics/${encodeURIComponent(slug)}/consents/lookup`, {
    method: 'POST',
    body: payload,
  });
}

export function withdrawPublicConsents(
  slug: string,
  payload: { receiptCode: string; purposeCodes: string[] }
): Promise<{
  receiptCode: string;
  withdrawnAt: string;
  withdrawnPurposes: {
    id: string;
    purposeCode: string;
    purposeLabel: string;
    status: string;
    recordedAt: string;
  }[];
}> {
  return apiRequest(`/api/public/clinics/${encodeURIComponent(slug)}/consents/withdraw`, {
    method: 'POST',
    body: payload,
  });
}

export function fetchConsentRegister(token: string): Promise<{ records: ConsentRegisterRecord[] }> {
  return apiRequest('/api/consents', { token });
}

// Feature 5: Request Tracker
export function submitPublicRequest(
  slug: string,
  payload: {
    requestType: RequestType;
    requesterName: string;
    requesterContact: string;
    details: string;
    isForChildUnder18: boolean;
  }
): Promise<{
  referenceCode: string;
  requestType: RequestType;
  submittedAt: string;
  dueAt: string;
  identityStatus: IdentityStatus;
}> {
  return apiRequest(`/api/public/clinics/${encodeURIComponent(slug)}/requests`, {
    method: 'POST',
    body: payload,
  });
}

export function fetchRequests(token: string): Promise<{ requests: PrincipalRequestRecord[] }> {
  return apiRequest('/api/requests', { token });
}

export function createClinicRequest(
  token: string,
  payload: {
    requestType: RequestType;
    requesterName: string;
    requesterContact: string;
    details: string;
    isForChildUnder18: boolean;
    targetDays?: number;
  }
): Promise<{ request: { id: string; referenceCode: string } }> {
  return apiRequest('/api/requests', { method: 'POST', token, body: payload });
}

export function verifyRequestIdentity(
  token: string,
  requestId: string,
  payload: { identityStatus: 'PENDING_CHECK' | 'VERIFIED' | 'REJECTED'; identityMethodNote: string }
): Promise<{ request: PrincipalRequestRecord }> {
  return apiRequest(`/api/requests/${requestId}/verify-identity`, {
    method: 'PATCH',
    token,
    body: payload,
  });
}

export function updateRequestStatus(
  token: string,
  requestId: string,
  payload: { status: RequestStatus; resolutionSummary?: string }
): Promise<{ request: PrincipalRequestRecord }> {
  return apiRequest(`/api/requests/${requestId}/status`, {
    method: 'PATCH',
    token,
    body: payload,
  });
}

// Feature 6: Breach Log
export function fetchBreaches(token: string): Promise<{ incidents: BreachIncidentRecord[] }> {
  return apiRequest('/api/breaches', { token });
}

export function createBreachIncident(
  token: string,
  payload: {
    title: string;
    discoveredAt: string;
    affectedDataCategories: string[];
    estimatedAffectedCount: number;
    includesChildrenData: boolean;
    summaryNonPii: string;
    containmentActions?: string | null;
  }
): Promise<{ incident: BreachIncidentRecord }> {
  return apiRequest('/api/breaches', { method: 'POST', token, body: payload });
}

export function updateBreachIncident(
  token: string,
  breachId: string,
  payload: {
    containmentActions?: string | null;
    markAffectedNotified?: boolean;
    markBoardInitialIntimation?: boolean;
    markBoardDetailedReportSubmitted?: boolean;
    status?: BreachStatus;
  }
): Promise<{ incident: BreachIncidentRecord }> {
  return apiRequest(`/api/breaches/${breachId}`, { method: 'PATCH', token, body: payload });
}
