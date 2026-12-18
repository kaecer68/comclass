import type {
  BridgeInvite,
  BridgeStateResponse,
  HubAuthLoginInput,
  HubAuthRegisterInput,
  HubCollectionCreateInput,
  HubPartnerApplicationInput,
  HubReviewCreateInput,
  HubTakedownNoticeInput,
} from '@comclass/contracts';
import { getToken as getSchoolToken } from './api-client.js';

export const HUB_TOKEN_KEY = 'comclass.hub.token';

export interface HubUser {
  id: string;
  email: string;
  displayName: string;
  role: 'creator' | 'learner' | 'moderator' | 'admin';
  countyCode?: string | null;
  schoolTier?: string | null;
  infringementStrikes?: number;
  publishingSuspended?: boolean;
}

export interface HubResourceRecord {
  id: string;
  authorId: string;
  slug: string;
  resourceType: string;
  title: string;
  summary: string;
  subject: string;
  gradeBand: string;
  durationBucket: string;
  hardwareTier: string;
  trustTier: string;
  aiProvenance: string;
  licenseType: string;
  visibility: 'private' | 'public';
  commerceEligible: boolean;
  latestVersionId: string | null;
  forkCount: number;
  adoptedSchoolsCount: number;
  adoptedCountiesCount: number;
  status: string;
  embedProvider?: string;
  embedUrl?: string | null;
  linkStatus?: string;
  snapshot?: Record<string, unknown>;
}

export interface HubResourceDetail {
  resource: HubResourceRecord;
  versions: Array<Record<string, unknown>>;
  latestVersion: Record<string, unknown> | null;
  checkpoints: Array<{
    id: string;
    triggerType: 'timestamp_sec' | 'slide_index';
    triggerValue: number;
    promptType: 'single_choice' | 'reflection' | 'checkpoint_note';
    payload: Record<string, unknown>;
  }>;
  taxonomy: Array<Record<string, unknown>>;
  author?: { id: string; displayName: string; avatarUrl?: string | null; plcBadge?: string | null } | null;
  forkCount?: number;
  adoptedSchoolsCount?: number;
  adoptedCountiesCount?: number;
}

export class HubApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'HubApiError';
  }
}

export function getHubToken(): string | null {
  try {
    return sessionStorage.getItem(HUB_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setHubToken(token: string): void {
  try {
    sessionStorage.setItem(HUB_TOKEN_KEY, token);
  } catch {
    // 忽略 storage 不可用
  }
}

export function clearHubToken(): void {
  try {
    sessionStorage.removeItem(HUB_TOKEN_KEY);
  } catch {
    // 忽略 storage 不可用
  }
}

async function hubRequest<T>(
  path: string,
  init: RequestInit = {},
  token: string | null = getHubToken(),
): Promise<T> {
  const response = await fetch(`/hub-api/v1${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (response.status === 204) return undefined as T;
  const payload = (await response.json().catch(() => ({}))) as
    | T
    | { error?: { code?: string; message?: string } };
  if (!response.ok) {
    const error = 'error' in (payload as object) ? (payload as { error?: { code?: string; message?: string } }).error : null;
    throw new HubApiError(
      response.status,
      error?.code ?? 'HUB_REQUEST_FAILED',
      error?.message ?? `請求失敗（${response.status}）`,
    );
  }
  return payload as T;
}

async function schoolBridgeRequest<T>(path: string, body: unknown): Promise<T> {
  const token = getSchoolToken();
  const response = await fetch(`/api/v1${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as
    | T
    | { error?: { code?: string; message?: string } };
  if (!response.ok) {
    const error = 'error' in (payload as object) ? (payload as { error?: { code?: string; message?: string } }).error : null;
    throw new HubApiError(
      response.status,
      error?.code ?? 'HUB_BRIDGE_FAILED',
      error?.message ?? `請求失敗（${response.status}）`,
    );
  }
  return payload as T;
}

export const hubApi = {
  auth: {
    register: (input: HubAuthRegisterInput & { role?: string }) =>
      hubRequest<{ token: string; user: HubUser }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify(input),
      }, null),
    login: (input: HubAuthLoginInput) =>
      hubRequest<{ token: string; user: HubUser }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(input),
      }, null),
    me: () => hubRequest<{ user: HubUser }>('/auth/me'),
  },
  listResources: (query: Record<string, string | number | undefined> = {}) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== '') params.set(key, String(value));
    }
    const suffix = params.toString() ? `?${params.toString()}` : '';
    return hubRequest<{ items: HubResourceRecord[]; total: number }>(`/resources${suffix}`);
  },
  getResource: (id: string) => hubRequest<HubResourceDetail>(`/resources/${id}`),
  createResource: (input: Record<string, unknown>) =>
    hubRequest<{ resourceId: string; versionId: string; provenanceSignature?: string | null }>('/resources', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  getCheckpoints: (id: string) =>
    hubRequest<{ checkpoints: HubResourceDetail['checkpoints'] }>(`/resources/${id}/checkpoints`),
  saveProgress: (id: string, input: unknown) =>
    hubRequest<{ progress: Record<string, unknown> }>(`/resources/${id}/progress`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  createReview: (id: string, input: HubReviewCreateInput) =>
    hubRequest<{ review: Record<string, unknown>; trustTier: string }>(`/resources/${id}/reviews`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  notebooklmExport: (id: string) =>
    hubRequest<{ markdown: string; lessonSourcesMarkdown?: string; referenceLinks: string[]; referenceLinksText?: string }>(
      `/resources/${id}/notebooklm-export`,
    ),
  importFlashcards: (csv: string) =>
    hubRequest<{ cards: Array<{ front: string; back: string }>; blocks: Array<Record<string, unknown>> }>(
      '/notebooklm/import-flashcards',
      { method: 'POST', body: JSON.stringify({ csv }) },
    ),
  parseText: (text: string, title?: string) =>
    hubRequest<{ blocks: Array<Record<string, unknown>>; source: string }>('/notebooklm/parse-text', {
      method: 'POST',
      body: JSON.stringify({ text, title }),
    }),
  mediaInit: (input: unknown) =>
    hubRequest<{ assetId: string; originalKey: string; uploadKey: string; scanStatus: string; uploadUrl?: string }>('/media/init', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  mediaUpload: async (assetId: string, file: Blob, contentType?: string) => {
    const token = getHubToken();
    const response = await fetch(`/hub-api/v1/media/${assetId}/upload`, {
      method: 'PUT',
      headers: {
        'content-type': contentType || file.type || 'application/octet-stream',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: file,
    });
    const payload = (await response.json().catch(() => ({}))) as
      | { assetId: string; originalKey: string; uploaded: boolean; sizeBytes: number }
      | { error?: { code?: string; message?: string } };
    if (!response.ok) {
      const error = 'error' in payload ? payload.error : null;
      throw new HubApiError(
        response.status,
        error?.code ?? 'HUB_UPLOAD_FAILED',
        error?.message ?? `媒體上傳失敗（${response.status}）`,
      );
    }
    return payload as { assetId: string; originalKey: string; uploaded: boolean; sizeBytes: number };
  },
  mediaFinalize: (input: { assetId: string; originalKey?: string }) =>
    hubRequest<{ asset: Record<string, unknown> }>('/media/finalize', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  listBookmarks: () => hubRequest<{ bookmarks: Array<Record<string, unknown>> }>('/bookmarks'),
  saveBookmark: (input: Record<string, unknown>) =>
    hubRequest<{ bookmark: Record<string, unknown> }>('/bookmarks', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateBookmark: (id: string, input: Record<string, unknown>) =>
    hubRequest<{ bookmark: Record<string, unknown> }>(`/bookmarks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  deleteBookmark: (id: string) => hubRequest<{ deleted: boolean }>(`/bookmarks/${id}`, { method: 'DELETE' }),
  listCollections: () => hubRequest<{ collections: Array<Record<string, unknown>> }>('/collections'),
  createCollection: (input: HubCollectionCreateInput) =>
    hubRequest<{ collection: Record<string, unknown> }>('/collections', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  getCollection: (id: string) =>
    hubRequest<{ collection: Record<string, unknown>; items: Array<Record<string, unknown>> }>(`/collections/${id}`),
  addCollectionItem: (id: string, input: { resourceId: string; sortOrder?: number; curatorNote?: string }) =>
    hubRequest<{ item: Record<string, unknown> }>(`/collections/${id}/items`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  deleteCollectionItem: (id: string, itemId: string) =>
    hubRequest<{ deleted: boolean }>(`/collections/${id}/items/${itemId}`, { method: 'DELETE' }),
  evidenceReport: () => hubRequest<Record<string, unknown>>('/creators/me/evidence-report'),
  credits: () => hubRequest<{ total: number; entries: Array<Record<string, unknown>> }>('/contributor-credits'),
  submitTakedownNotice: (input: HubTakedownNoticeInput) =>
    hubRequest<{ case: Record<string, unknown> }>('/takedown-notices', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  listTakedownCases: () => hubRequest<{ cases: Array<Record<string, unknown>> }>('/admin/takedown-cases'),
  takeDownCase: (id: string) =>
    hubRequest<Record<string, unknown>>(`/admin/takedown-cases/${id}/take-down`, { method: 'POST' }),
  counterNotice: (id: string, input: { counterDetail: string }) =>
    hubRequest<Record<string, unknown>>(`/takedown-cases/${id}/counter-notice`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  submitPartnerApplication: (input: HubPartnerApplicationInput) =>
    hubRequest<{ application: Record<string, unknown> }>('/partner-applications', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  listPartnerApplications: () =>
    hubRequest<{ applications: Array<Record<string, unknown>> }>('/admin/partner-applications'),
  bridgePublish: (input: Record<string, unknown>) =>
    schoolBridgeRequest<{ hubResourceId: string; hubVersionId: string; versionNum: number; provenanceSignature: string }>(
      '/hub-bridge/publish',
      input,
    ),
  listSchoolLessons: async () => {
    const token = getSchoolToken();
    if (!token) return [] as Array<{ id: string; title: string; subject?: string; gradeBand?: string }>;
    const response = await fetch('/api/v1/lessons', {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!response.ok) return [] as Array<{ id: string; title: string; subject?: string; gradeBand?: string }>;
    const data = (await response.json()) as Array<{ id: string; title: string; subject?: string; gradeBand?: string }>;
    return Array.isArray(data) ? data : [];
  },
  bridgeFork: (input: { hubVersionId: string; licenseType?: string; countyCode?: string }) =>
    schoolBridgeRequest<{ lessonId: string; title: string; licenseType: string; forkedFromHubVersionId: string }>(
      '/hub-bridge/fork',
      input,
    ),
};

export type { BridgeInvite, BridgeStateResponse };
