import type {
  AdminOrg,
  AdminOverview,
  AuthResponse,
  CreateLessonInput,
  JoinSessionInput,
  JoinSessionResponse,
  PairProjectorResponse,
  PreClassSummary,
  SessionCreationResponse,
  SessionGroupInput,
  SessionGroupsResponse,
  WhiteboardDocumentsResponse,
  MediaAsset,
  MediaUploadTicket,
} from '@comclass/contracts';

const TOKEN_KEY = 'comclass.token';

export function setToken(token: string): void {
  sessionStorage.setItem(TOKEN_KEY, token);
}

export function getToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function clearToken(): void {
  sessionStorage.removeItem(TOKEN_KEY);
}

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string;

  constructor(status: number, code: string, message: string, requestId: string) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  authToken: string | null = getToken(),
): Promise<T> {
  const token = authToken;
  const response = await fetch(`/api/v1${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });

  if (response.status === 204) return undefined as T;
  const payload = (await response.json()) as
    | T
    | { error: { code: string; message: string; requestId: string } };
  if (!response.ok) {
    const error = 'error' in (payload as object) ? (payload as { error: { code: string; message: string; requestId: string } }).error : null;
    throw new ApiRequestError(
      response.status,
      error?.code ?? 'INTERNAL_ERROR',
      error?.message ?? `請求失敗（${response.status}）`,
      error?.requestId ?? 'unknown',
    );
  }
  return payload as T;
}

export const apiClient = {
  register(input: {
    orgName: string;
    orgSlug: string;
    email: string;
    password: string;
    displayName: string;
  }) {
    return request<AuthResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  login(input: { email: string; password: string }) {
    return request<AuthResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  createLesson(input: CreateLessonInput) {
    return request<{ id: string; title: string }>('/lessons', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  createSession(lessonId: string) {
    return request<SessionCreationResponse>('/sessions', {
      method: 'POST',
      body: JSON.stringify({ lessonId }),
    });
  },

  pairProjector(pairingCode: string) {
    return request<PairProjectorResponse>('/sessions/pair-projector', {
      method: 'POST',
      body: JSON.stringify({ pairingCode }),
    });
  },

  joinSession(input: JoinSessionInput) {
    return request<JoinSessionResponse>('/sessions/join', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  getAdminOverview(authToken?: string | null) {
    return request<AdminOverview>('/admin/overview', {}, authToken);
  },

  getAdminOrgs(authToken?: string | null) {
    return request<{ orgs: AdminOrg[] }>('/admin/orgs', {}, authToken);
  },

  updateUserRole(userId: string, role: string, authToken?: string | null) {
    return request<{ id: string; role: string }>(`/admin/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }, authToken);
  },

  getPreClassSummary(sessionId: string, authToken?: string | null) {
    return request<PreClassSummary>(
      `/sessions/${sessionId}/pre-class-summary`,
      {},
      authToken,
    );
  },

  getWhiteboardDocuments(sessionId: string, authToken?: string | null) {
    return request<WhiteboardDocumentsResponse>(
      `/sessions/${sessionId}/whiteboards`,
      {},
      authToken,
    );
  },

  replaceSessionGroups(
    sessionId: string,
    groups: SessionGroupInput[],
    authToken?: string | null,
  ) {
    return request<SessionGroupsResponse>(
      `/sessions/${sessionId}/groups`,
      {
        method: 'PUT',
        body: JSON.stringify({ groups }),
      },
      authToken,
    );
  },

  createMediaUpload(
    input: {
      sessionId: string;
      fileName: string;
      mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
      sizeBytes: number;
    },
    authToken?: string | null,
  ) {
    return request<MediaUploadTicket>(
      '/media/uploads',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  finalizeMedia(assetId: string, authToken?: string | null) {
    return request<{ id: string; status: string }>(
      `/media/${assetId}/finalize`,
      { method: 'POST' },
      authToken,
    );
  },

  getMediaAsset(assetId: string, authToken?: string | null) {
    return request<MediaAsset>(`/media/${assetId}`, {}, authToken);
  },
};

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) return error.message;
  if (error instanceof Error) return error.message;
  return '發生未知錯誤';
}
