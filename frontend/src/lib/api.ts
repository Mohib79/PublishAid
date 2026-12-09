import {
  User,
  Journal,
  Project,
  MatchRequest,
  MatchResponse,
  CreateProjectPayload,
  PatchProjectPayload,
  ProjectListResponse,
  ProjectActivityEvent,
  GuidelineExtractionJob,
  GuidelineRuleSet,
  CreateExtractionPayload,
  ConfirmExtractionPayload,
  CreateRuleSetPayload,
  PatchRuleSetPayload,
  EffectiveRulesResponse,
  JournalCompareResponse,
} from '../types';

// Storing auth token in localStorage.
// Security note: Acknowledged XSS tradeoff for this project environment.
const TOKEN_KEY = 'publishaid_auth_token';

const BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:8000').replace(/\/+$/, '');

export interface AuthResponse {
  accessToken: string;
  tokenType: string;
  user: User;
}

export interface RegisterPayload {
  fullName: string;
  email: string;
  password: string;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface BrowseJournalsParams {
  search?: string;
  category?: string;
  quartile?: string;
  publisher?: string;
  openAccessType?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

export interface BrowseJournalsResponse {
  items: Journal[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  categories: string[];
  publishers: string[];
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Ignore storage errors (e.g. private browsing restrictions)
  }
}

export function clearStoredToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Ignore storage errors
  }
}

export interface ApiError extends Error {
  status?: number;
  missingIds?: string[];
}

const VALIDATION_FIELD_LABELS: Record<string, string> = {
  'general.maxWords': 'Word Count Max',
  'general.minWords': 'Minimum Word Count',
  'general.maxAbstractWords': 'Abstract Limit (words)',
  'general.maxTitleChars': 'Max Title Length (chars)',
  'general.keywords.min': 'Min Keywords Count',
  'general.keywords.max': 'Max Keywords Count',
  'general.keywordSeparator': 'Keyword Separator',
  'layout.maxPages': 'Max Page Count',
  'layout.columns': 'Column Layout',
  'layout.lineSpacing': 'Line Spacing',
  'layout.fontSizePt': 'Body Font Size (pt)',
  'layout.fontSizeTitlePt': 'Title Font Size (pt)',
  'layout.fontSizeFigureCaptionPt': 'Figure Caption Size (pt)',
  'layout.fontSizeTableCaptionPt': 'Table Caption Size (pt)',
  'layout.marginsCm.top': 'Top Margin (cm)',
  'layout.marginsCm.bottom': 'Bottom Margin (cm)',
  'layout.marginsCm.left': 'Left Margin (cm)',
  'layout.marginsCm.right': 'Right Margin (cm)',
  'citation.maxReferences': 'Max References Limit',
  'figures.minDpi': 'Minimum DPI / Resolution',
  'figures.maxFigures': 'Max Figures',
  'figures.maxTables': 'Max Tables',
  'submission.highlightCount': 'Highlight Bullet Count',
  'submission.highlightLengthChars': 'Highlight Max Length (chars)',
  'submission.templateUrl': 'Template URL',
  'submission.reviewType': 'Peer Review Anonymity',
  'submission.fileFormats': 'Accepted File Formats',
};

function formatFieldLabelFromLoc(loc: unknown): string {
  if (!Array.isArray(loc) || loc.length === 0) return '';
  const parts = loc.map((p) => String(p));
  while (parts.length > 0 && ['body', 'query', 'path', 'rules'].includes(parts[0])) {
    parts.shift();
  }
  if (parts.length === 0) return '';
  const dotted = parts.join('.');
  if (VALIDATION_FIELD_LABELS[dotted]) {
    return VALIDATION_FIELD_LABELS[dotted];
  }
  const readable = parts
    .filter((p) => !/^\d+$/.test(p))
    .map((p) =>
      p
        .replace(/_/g, ' ')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/\b\w/g, (c) => c.toUpperCase())
    )
    .join(' › ');
  return readable;
}

function formatValidationItem(err: any): string {
  if (!err || typeof err !== 'object') return String(err ?? 'Invalid value');
  let msg = String(err.msg || JSON.stringify(err));
  msg = msg.replace(/^Value error,\s*/i, '');
  msg = msg
    .replace(/^Input should be greater than or equal to\s+/i, 'must be at least ')
    .replace(/^Input should be less than or equal to\s+/i, 'must be at most ')
    .replace(/^Input should be greater than\s+/i, 'must be greater than ')
    .replace(/^Input should be less than\s+/i, 'must be less than ');

  if (/non-integer float|valid integer/i.test(msg)) {
    msg = 'must be a whole number (no decimals)';
  }

  let inputNote = '';
  if (typeof err.input === 'number' && Number.isFinite(err.input)) {
    inputNote = ` (entered: ${err.input})`;
  } else if (typeof err.input === 'string' && err.input.trim().length > 0 && err.input.length <= 30) {
    inputNote = ` (entered: ${err.input.trim()})`;
  }

  const label = formatFieldLabelFromLoc(err.loc);
  return label ? `${label}: ${msg}${inputNote}` : `${msg}${inputNote}`;
}

async function parseErrorData(res: Response): Promise<{ message: string; missingIds?: string[] }> {
  try {
    const data = await res.json();
    let message = '';
    if (data && data.detail) {
      if (typeof data.detail === 'string') {
        message = data.detail;
      } else if (Array.isArray(data.detail) && data.detail.length > 0) {
        message = data.detail.map(formatValidationItem).join('; ');
      } else if (typeof data.detail === 'object') {
        if (typeof data.detail.message === 'string' && data.detail.message.trim()) {
          message = data.detail.message.trim();
          if (Array.isArray(data.detail.unreviewedFields) && data.detail.unreviewedFields.length > 0) {
            const labels = data.detail.unreviewedFields.map(
              (f: any) => VALIDATION_FIELD_LABELS[String(f)] || String(f)
            );
            message += ` (${labels.join(', ')})`;
          }
        } else {
          message = JSON.stringify(data.detail);
        }
      }
    }
    const missingIds = Array.isArray(data?.missingIds)
      ? data.missingIds.map((id: any) => String(id))
      : undefined;
    return {
      message: message || `Request failed with status ${res.status} (${res.statusText || 'Error'})`,
      missingIds,
    };
  } catch {
    // Response was not JSON
  }
  return {
    message: `Request failed with status ${res.status} (${res.statusText || 'Error'})`,
  };
}

async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {},
  isProtected = false
): Promise<T> {
  const token = getStoredToken();
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;

  const headers: Record<string, string> = {
    ...(!isFormData ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${BASE_URL}${endpoint}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    if (response.status === 401 && isProtected) {
      clearStoredToken();
    }
    const { message, missingIds } = await parseErrorData(response);
    const err = new Error(message) as ApiError;
    err.status = response.status;
    if (missingIds) {
      err.missingIds = missingIds;
    }
    throw err;
  }

  if (response.status === 204) {
    return undefined as unknown as T;
  }

  return response.json();
}

export async function register(payload: RegisterPayload): Promise<AuthResponse> {
  const res = await apiRequest<AuthResponse>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.accessToken) {
    setStoredToken(res.accessToken);
  }
  return res;
}

export async function login(payload: LoginPayload): Promise<AuthResponse> {
  const res = await apiRequest<AuthResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.accessToken) {
    setStoredToken(res.accessToken);
  }
  return res;
}

export async function getMe(): Promise<User> {
  return apiRequest<User>('/auth/me', { method: 'GET' }, true);
}

export async function browseJournals(params: BrowseJournalsParams = {}): Promise<BrowseJournalsResponse> {
  const query = new URLSearchParams();
  if (params.search && params.search.trim()) query.set('search', params.search.trim());
  if (params.category && params.category !== 'all') query.set('category', params.category);
  if (params.quartile && params.quartile !== 'all') query.set('quartile', params.quartile);
  if (params.publisher && params.publisher !== 'all') query.set('publisher', params.publisher);
  if (params.openAccessType && params.openAccessType !== 'all') query.set('open_access_type', params.openAccessType);
  if (params.sortBy) query.set('sort_by', params.sortBy);
  if (params.sortOrder) query.set('sort_order', params.sortOrder);
  if (params.page) query.set('page', String(params.page));
  if (params.limit) query.set('limit', String(params.limit));

  const qs = query.toString();
  const endpoint = `/journals/browse${qs ? `?${qs}` : ''}`;
  return apiRequest<BrowseJournalsResponse>(endpoint, { method: 'GET' }, true);
}

export async function getJournalById(journalId: string | number): Promise<Journal> {
  return apiRequest<Journal>(`/journals/${journalId}`, { method: 'GET' }, true);
}

export async function compareJournals(
  ids: (string | number)[],
  projectId?: string | number | null,
  includeRequirements = false
): Promise<JournalCompareResponse> {
  const query = new URLSearchParams();
  query.set(
    'ids',
    ids
      .map((id) => String(id).trim())
      .filter(Boolean)
      .join(',')
  );
  if (projectId !== undefined && projectId !== null && String(projectId).trim() !== '') {
    query.set('projectId', String(projectId).trim());
  }
  if (includeRequirements) {
    query.set('include', 'requirements');
  }
  return apiRequest<JournalCompareResponse>(`/journals/compare?${query.toString()}`, { method: 'GET' }, true);
}

export async function matchJournals(payload: MatchRequest): Promise<MatchResponse> {
  return apiRequest<MatchResponse>('/journals/match', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, true);
}

export interface ListProjectsParams {
  search?: string;
  status?: string;
  sort?: 'updatedAt' | 'createdAt' | 'title' | string;
  order?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

export async function listProjects(params: ListProjectsParams = {}): Promise<ProjectListResponse> {
  const query = new URLSearchParams();
  if (params.search && params.search.trim()) query.set('search', params.search.trim());
  if (params.status && params.status !== 'All' && params.status !== 'all') query.set('status', params.status);
  if (params.sort) query.set('sort', params.sort);
  if (params.order) query.set('order', params.order);
  if (params.page) query.set('page', String(params.page));
  if (params.pageSize) query.set('pageSize', String(params.pageSize));

  const qs = query.toString();
  const endpoint = `/projects${qs ? `?${qs}` : ''}`;
  return apiRequest<ProjectListResponse>(endpoint, { method: 'GET' }, true);
}

export async function createProject(payload: CreateProjectPayload): Promise<Project> {
  return apiRequest<Project>('/projects', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, true);
}

export async function getProjects(): Promise<Project[]> {
  const res = await listProjects({ pageSize: 100 });
  return res.items || [];
}

export async function getProjectById(projectId: string | number): Promise<Project> {
  return apiRequest<Project>(`/projects/${projectId}`, { method: 'GET' }, true);
}

export async function updateProject(projectId: string | number, payload: PatchProjectPayload): Promise<Project> {
  return apiRequest<Project>(`/projects/${projectId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  }, true);
}

export async function deleteProject(projectId: string | number): Promise<void> {
  return apiRequest<void>(`/projects/${projectId}`, { method: 'DELETE' }, true);
}

export async function setTargetJournal(projectId: string | number, journalId: string | number): Promise<Project> {
  return apiRequest<Project>(`/projects/${projectId}/target-journal/${journalId}`, { method: 'PUT' }, true);
}

export async function clearTargetJournal(projectId: string | number): Promise<Project> {
  return apiRequest<Project>(`/projects/${projectId}/target-journal`, { method: 'DELETE' }, true);
}

export async function uploadManuscript(projectId: string | number, file: File): Promise<any> {
  const formData = new FormData();
  formData.append('file', file);
  return apiRequest<any>(`/projects/${projectId}/manuscript`, {
    method: 'POST',
    body: formData,
  }, true);
}

export async function deleteManuscript(projectId: string | number): Promise<void> {
  return apiRequest<void>(`/projects/${projectId}/manuscript`, { method: 'DELETE' }, true);
}

export async function getProjectActivity(
  projectId: string | number,
  limit = 20,
  before?: number
): Promise<ProjectActivityEvent[]> {
  const qs = before ? `?limit=${limit}&before=${before}` : `?limit=${limit}`;
  return apiRequest<ProjectActivityEvent[]>(`/projects/${projectId}/activity${qs}`, { method: 'GET' }, true);
}

export async function getRecentActivity(limit = 20, before?: number): Promise<ProjectActivityEvent[]> {
  const qs = before ? `?limit=${limit}&before=${before}` : `?limit=${limit}`;
  return apiRequest<ProjectActivityEvent[]>(`/activity/recent${qs}`, { method: 'GET' }, true);
}

export async function shortlistJournal(
  projectId: string | number,
  journalId: string | number,
  similarityScore?: number
): Promise<Journal> {
  return apiRequest<Journal>(`/projects/${projectId}/shortlist/${journalId}`, {
    method: 'PUT',
    body: JSON.stringify(similarityScore != null ? { similarityScore } : {}),
  }, true);
}

export async function unshortlistJournal(
  projectId: string | number,
  journalId: string | number
): Promise<{ success: boolean; projectId: string; journalId: string; isShortlisted: boolean }> {
  return apiRequest<{ success: boolean; projectId: string; journalId: string; isShortlisted: boolean }>(
    `/projects/${projectId}/shortlist/${journalId}`,
    { method: 'DELETE' },
    true
  );
}

export async function getProjectShortlist(projectId: string | number): Promise<Journal[]> {
  return apiRequest<Journal[]>(`/projects/${projectId}/shortlist`, { method: 'GET' }, true);
}

// ===========================================================================
// Guideline Extraction & Rule Sets
// ===========================================================================

export async function getGuidelinesSchema(): Promise<any> {
  return apiRequest<any>('/guidelines/schema', { method: 'GET' }, true);
}

export async function createGuidelineExtraction(payload: CreateExtractionPayload): Promise<GuidelineExtractionJob> {
  return apiRequest<GuidelineExtractionJob>('/guidelines/extractions', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, true);
}

export async function getGuidelineExtractions(page = 1, pageSize = 20): Promise<{ items: GuidelineExtractionJob[]; total: number; page: number; pageSize: number }> {
  return apiRequest<{ items: GuidelineExtractionJob[]; total: number; page: number; pageSize: number }>(
    `/guidelines/extractions?page=${page}&pageSize=${pageSize}`,
    { method: 'GET' },
    true
  );
}

export async function getGuidelineExtraction(id: string | number): Promise<GuidelineExtractionJob> {
  return apiRequest<GuidelineExtractionJob>(`/guidelines/extractions/${id}`, { method: 'GET' }, true);
}

export async function cancelGuidelineExtraction(id: string | number): Promise<GuidelineExtractionJob> {
  return apiRequest<GuidelineExtractionJob>(`/guidelines/extractions/${id}/cancel`, { method: 'POST' }, true);
}

export async function retryGuidelineExtraction(id: string | number): Promise<GuidelineExtractionJob> {
  return apiRequest<GuidelineExtractionJob>(`/guidelines/extractions/${id}/retry`, { method: 'POST' }, true);
}

export async function deleteGuidelineExtraction(id: string | number): Promise<void> {
  return apiRequest<void>(`/guidelines/extractions/${id}`, { method: 'DELETE' }, true);
}

export async function confirmGuidelineExtraction(
  id: string | number,
  payload: ConfirmExtractionPayload
): Promise<GuidelineRuleSet> {
  return apiRequest<GuidelineRuleSet>(`/guidelines/extractions/${id}/confirm`, {
    method: 'POST',
    body: JSON.stringify(payload),
  }, true);
}

export async function createGuidelineRuleSet(payload: CreateRuleSetPayload): Promise<GuidelineRuleSet> {
  return apiRequest<GuidelineRuleSet>('/guidelines/rule-sets', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, true);
}

export async function getGuidelineRuleSets(params?: {
  journalId?: string;
  isActive?: boolean;
  origin?: string;
  scope?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}): Promise<{ items: GuidelineRuleSet[]; total: number; page: number; pageSize: number }> {
  const query = new URLSearchParams();
  if (params?.journalId) query.set('journalId', params.journalId);
  if (params?.isActive !== undefined) query.set('isActive', String(params.isActive));
  if (params?.origin) query.set('origin', params.origin);
  if (params?.scope) query.set('scope', params.scope);
  if (params?.search) query.set('search', params.search);
  if (params?.page) query.set('page', String(params.page));
  if (params?.pageSize) query.set('pageSize', String(params.pageSize));

  const qs = query.toString();
  return apiRequest<{ items: GuidelineRuleSet[]; total: number; page: number; pageSize: number }>(
    `/guidelines/rule-sets${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true
  );
}

export async function getGuidelineRuleSet(id: string | number): Promise<GuidelineRuleSet> {
  return apiRequest<GuidelineRuleSet>(`/guidelines/rule-sets/${id}`, { method: 'GET' }, true);
}

export async function patchGuidelineRuleSet(
  id: string | number,
  payload: PatchRuleSetPayload
): Promise<GuidelineRuleSet> {
  return apiRequest<GuidelineRuleSet>(`/guidelines/rule-sets/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  }, true);
}

export async function getGuidelineRuleSetVersions(id: string | number): Promise<GuidelineRuleSet[]> {
  return apiRequest<GuidelineRuleSet[]>(`/guidelines/rule-sets/${id}/versions`, { method: 'GET' }, true);
}

export async function activateGuidelineRuleSet(id: string | number): Promise<GuidelineRuleSet> {
  return apiRequest<GuidelineRuleSet>(`/guidelines/rule-sets/${id}/activate`, { method: 'POST' }, true);
}

export async function copyGuidelineRuleSet(id: string | number): Promise<GuidelineRuleSet> {
  return apiRequest<GuidelineRuleSet>(`/guidelines/rule-sets/${id}/copy`, { method: 'POST' }, true);
}

export async function deleteGuidelineRuleSet(id: string | number): Promise<void> {
  return apiRequest<void>(`/guidelines/rule-sets/${id}`, { method: 'DELETE' }, true);
}

export async function getJournalEffectiveGuidelines(journalId: string | number): Promise<EffectiveRulesResponse> {
  return apiRequest<EffectiveRulesResponse>(`/journals/${journalId}/guidelines`, { method: 'GET' }, true);
}

export async function linkProjectGuidelineRule(
  projectId: string | number,
  ruleSetId: string | number
): Promise<GuidelineRuleSet> {
  return apiRequest<GuidelineRuleSet>(`/projects/${projectId}/guidelines/${ruleSetId}`, { method: 'PUT' }, true);
}

export async function unlinkProjectGuidelineRule(projectId: string | number): Promise<void> {
  return apiRequest<void>(`/projects/${projectId}/guidelines`, { method: 'DELETE' }, true);
}

export async function getProjectEffectiveGuidelines(projectId: string | number): Promise<EffectiveRulesResponse> {
  return apiRequest<EffectiveRulesResponse>(`/projects/${projectId}/guidelines`, { method: 'GET' }, true);
}


