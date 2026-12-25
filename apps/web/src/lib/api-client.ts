import type {
  LessonImportStatus,
  ImpactAttestationStatus,
  AiAuditResponse,
  AiByokList,
  AiByokMetadata,
  AiTaskRegistryEntry,
  AiTaskRegistryList,
  AiTutorResponse,
  AiTutorSettings,
  AdminOrg,
  AdminOverview,
  AuthMeResponse,
  AuthResponse,
  Course,
  CourseDetail,
  CourseMember,
  CreateCourseInput,
  CreateLessonInput,
  CreateParentLinkInput,
  CreateSessionInput,
  EnrollCourseResponse,
  EnterSessionResponse,
  FieldAssetItem,
  CreateFieldGuestInviteInput,
  CreateFieldGuestInviteResponse,
  FieldGuestJoinInput,
  FieldGuestJoinResponse,
  FieldGuestStateResponse,
  FieldGuestStreamItem,
  FieldGuestInvite,
  InitFieldUploadInput,
  InitFieldUploadResponse,
  JoinSessionInput,
  JoinSessionResponse,
  Lesson,
  ParentLink,
  ParentOverview,
  PairProjectorResponse,
  PreClassSummary,
  AttendanceList,
  AttendanceMode,
  AttendanceUpdateResponse,
  RemoteInviteList,
  RemoteJoinResponse,
  RemoteRoster,
  RemoteWaitingDetail,
  RemoteWaitingList,
  SpeakingList,
  SpeakingRequestResponse,
  SpeakingSetResponse,
  ReviewParentLinkInput,
  SessionCreationResponse,
  SessionGroupInput,
  SessionGroupsResponse,
  SessionListItem,
  UpdateCourseInput,
  UpdateLessonInput,
  WhiteboardDocumentsResponse,
  MediaAsset,
  MediaUploadTicket,
  VideoRecording,
  VideoCaption,
  CaptionSource,
  PlaybackSession,
  MakeupAssignment,
  OrgVideoPolicy,
  DeletionReceipt,
  LiveKitToken,
  BridgeInvite,
  BridgeStateResponse,
  CreateBridgeInviteInput,
  CreateBridgeInviteResponse,
  JoinBridgeInput,
  JoinBridgeResponse,
  LeaveBridgeResponse,
  PublicLesson,
  PublicLiveSession,
  PublicCalendarEvent,
  SchoolCalendarEvent,
  TodayScheduleResponse,
  ModuleFlagsResponse,
  AuditSessionResponse,
  RecommendedLessonsResponse,
  WhiteboardExportsResponse,
  ArtifactDetail,
  ArtifactExport,
  ArtifactExportFormat,
  ArtifactExportsResponse,
  ParentReportDto,
  ParentReportsResponse,
  PatchArtifactInput,
  SchoolPortfolioOverview,
  SessionArtifactsResponse,
  StudentPortfolioResponse,
  CommunityAttachmentDownloadResponse,
  CommunityAttachmentMetadataResponse,
  CommunityAttachmentUploadResponse,
  CommunityContactsResponse,
  CommunityFilesResponse,
  CommunityGroup,
  CommunityGroupDetail,
  CommunityGroupListResponse,
  CommunityGroupPref,
  CommunityMessage,
  CommunityMessagesResponse,
  CommunityPinResponse,
  CommunityStartClassResponse,
  CommunityWsTokenResponse,
  CreateCommunityAnnouncementInput,
  CreateCommunityAttachmentInput,
  CreateCommunityGroupInput,
  CreateCommunityMessageInput,
  CreateCommunityPinInput,
  EditCommunityMessageInput,
  UpdateCommunityGroupInput,
  UpdateCommunityPrefsInput,
  CourseSchedule,
  CreateCourseScheduleInput,
  UpdateCourseScheduleInput,
  CourseVisualPref,
  CourseVisualPrefsResponse,
  UpdateCourseVisualPrefInput,
  WeekScheduleQuery,
  WeekScheduleResponse,
  CreateCalendarEventInput,
  UpdateCalendarEventInput,
  UpdateOrgModuleFlagsInput,
  UpdateCourseModuleFlagsInput,
  AiDraftAssignmentInput,
  AssignmentAttachmentDownloadResponse,
  AssignmentAttachmentInitInput,
  AssignmentAttachmentInitResponse,
  AiDraftAssignmentResponse,
  AiPregradeRequest,
  AiPregradeResponse,
  Assignment,
  CourseGradebookResponse,
  CreateAssignmentInput,
  ExcludePeerReviewInput,
  ExcludePeerReviewResponse,
  ExportAssignmentPortfolioResponse,
  FinalizeSubmissionVersionResponse,
  OverrideGradeResponse,
  OverrideScoreWithAuditInput,
  ParentAssignmentsResponse,
  PeerReviewAllocateResponse,
  PublishGradesResponse,
  RemindMissingResponse,
  ReturnSubmissionResponse,
  SaveGradeDraftInput,
  SaveGradeDraftResponse,
  StudentAssignmentDetail,
  StudentAssignmentsResponse,
  StudentPeerReviewsResponse,
  SubmissionVersion,
  SubmissionVersionInitInput,
  SubmissionVersionInitResponse,
  SubmitPeerReviewInput,
  SubmitPeerReviewResponse,
  TeacherAssignmentsResponse,
  TeacherDistributionDetail,
  TeacherPeerReviewSummary,
  UpdatePreviewMarkupInput,
  LearningBlockUploadInitInput,
  LearningBlockUploadInitResponse,
  LearningBlockDownloadResponse,
  SelfDirectedPlan,
  SelfDirectedPlansResponse,
  CreateSelfDirectedPlanInput,
  AiSplitPlanInput,
  AiSplitPlanResponse,
  CreatePlanRevisionInput,
  CreatePlanRevisionResponse,
  CreateWeeklyLogInput,
  CreateWeeklyLogResponse,
  CreateSelfDirectedExportInput,
  CreateSelfDirectedExportResponse,
  SelfDirectedExport,
  TeacherSelfDirectedPlansResponse,
  TeacherApprovePlanInput,
  TeacherGuidanceInput,
  TeacherSelfDirectedPlan,
  ErrorNotebookEntriesResponse,
  ErrorNotebookEntry,
  CreateErrorEntryInput,
  UpdateErrorEntryInput,
  ErrorNotebookReviewResponse,
  ErrorReviewOutcome,
  SocraticErrorHintInput,
  SocraticErrorHintOutput,
  VariantQuestionResponse,
  CreateErrorPrintExportInput,
  ErrorNotebookPrintExport,
  CreateSelfAssessmentInput,
  TeacherSelfAssessment,
  TeacherSelfAssessmentsResponse,
  TeacherCourseConceptStats,
  SelfAssessmentsResponse,
  SelfAssessmentAttemptResult,
  ImportAssessmentErrorsResponse,
  ParentLearningBlocksDigest,
  IntegrationEndpoint,
  IntegrationEndpointListResponse,
  CreateIntegrationEndpointInput,
  UpdateIntegrationEndpointInput,
  IntegrationDeliveryLogListResponse,
  OidcStatusResponse,
  RosterImportRequest,
  RosterPreviewResponse,
  RosterApplyResponse,
  XapiPushRequest,
  ByosArchiveRequest,
  ByosArchiveResponse,
  LtiPlatform,
  CreateLtiPlatformInput,
  UpdateLtiPlatformInput,
  LtiToolKey,
  LtiDeepLinkingResponseRequest,
  LtiAgsSyncInput,
  LtiNrpsRequest,
  OneRosterImportInput,
  OneRosterPreviewResponse,
  OneRosterApplyResponse,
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

  getMe(authToken?: string | null) {
    return request<AuthMeResponse>('/auth/me', {}, authToken);
  },

  listLessons(authToken?: string | null) {
    return request<Lesson[]>('/lessons', {}, authToken);
  },

  getLesson(id: string, authToken?: string | null) {
    return request<Lesson>(`/lessons/${id}`, {}, authToken);
  },

  updateLesson(id: string, input: UpdateLessonInput, authToken?: string | null) {
    return request<Lesson>(
      `/lessons/${id}`,
      { method: 'PATCH', body: JSON.stringify(input) },
      authToken,
    );
  },

  duplicateLesson(id: string, authToken?: string | null) {
    return request<Lesson>(`/lessons/${id}/duplicate`, { method: 'POST' }, authToken);
  },

  listCourses(authToken?: string | null) {
    return request<Course[]>('/courses', {}, authToken);
  },

  createCourse(input: CreateCourseInput, authToken?: string | null) {
    return request<Course>(
      '/courses',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  getCourse(id: string, authToken?: string | null) {
    return request<CourseDetail>(`/courses/${id}`, {}, authToken);
  },

  updateCourse(id: string, input: UpdateCourseInput, authToken?: string | null) {
    return request<Course>(
      `/courses/${id}`,
      { method: 'PATCH', body: JSON.stringify(input) },
      authToken,
    );
  },

  enrollCourseByCode(enrollCode: string, authToken?: string | null) {
    return request<EnrollCourseResponse>(
      '/courses/enroll-by-code',
      { method: 'POST', body: JSON.stringify({ enrollCode }) },
      authToken,
    );
  },

  lookupCourseMember(courseId: string, email: string, authToken?: string | null) {
    return request<{ id: string; displayName: string; role: string }>(
      `/courses/${courseId}/member-lookup?email=${encodeURIComponent(email)}`,
      {},
      authToken,
    );
  },

  addCourseMember(
    courseId: string,
    input: { userId: string; courseRole?: 'teacher' | 'co_teacher' | 'student' },
    authToken?: string | null,
  ) {
    return request<CourseMember>(
      `/courses/${courseId}/members`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  removeCourseMember(courseId: string, userId: string, authToken?: string | null) {
    return request<void>(
      `/courses/${courseId}/members/${userId}`,
      { method: 'DELETE' },
      authToken,
    );
  },

  listSessions(
    filters: { courseId?: string; status?: string } = {},
    authToken?: string | null,
  ) {
    const query = new URLSearchParams();
    if (filters.courseId) query.set('courseId', filters.courseId);
    if (filters.status) query.set('status', filters.status);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return request<SessionListItem[]>(`/sessions${suffix}`, {}, authToken);
  },

  enterSession(sessionId: string, authToken?: string | null) {
    return request<EnterSessionResponse>(
      `/sessions/${sessionId}/enter`,
      { method: 'POST' },
      authToken,
    );
  },

  enterSessionAsField(sessionId: string, authToken?: string | null) {
    return request<EnterSessionResponse>(
      `/sessions/${sessionId}/enter`,
      { method: 'POST', body: JSON.stringify({ as: 'field' }) },
      authToken,
    );
  },

  initFieldUpload(input: InitFieldUploadInput, authToken: string) {
    return request<InitFieldUploadResponse>(
      '/field-uploads',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  async sendFieldChunk(
    assetId: string,
    offset: number,
    chunk: Blob,
    authToken: string,
  ): Promise<{ receivedBytes: number }> {
    const response = await fetch(`/api/v1/field-uploads/${assetId}/chunks/${offset}`, {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${authToken}`,
        'content-type': 'application/octet-stream',
      },
      body: chunk,
    });
    const body = (await response.json().catch(() => ({}))) as {
      receivedBytes?: number;
      error?: { message?: string };
    };
    if (!response.ok) {
      throw new Error(body.error?.message ?? '分片上傳失敗');
    }
    return { receivedBytes: body.receivedBytes ?? offset + chunk.size };
  },

  getFieldUploadStatus(assetId: string, authToken: string) {
    return request<{ assetId: string; receivedBytes: number; totalBytes: number; complete: boolean }>(
      `/field-uploads/${assetId}`,
      {},
      authToken,
    );
  },

  finalizeFieldUpload(assetId: string, authToken: string) {
    return request(`/field-uploads/${assetId}/finalize`, { method: 'POST' }, authToken);
  },

  searchCurriculum(
    input: { q: string; subject?: string; stage?: string; limit?: number },
    authToken?: string | null,
  ) {
    const query = new URLSearchParams({ q: input.q });
    if (input.subject) query.set('subject', input.subject);
    if (input.stage) query.set('stage', input.stage);
    if (input.limit) query.set('limit', String(input.limit));
    return request<{
      query: string;
      mode: 'vector' | 'lexical';
      results: Array<{
        id: string;
        code: string;
        subject: string;
        stage: string;
        domain: string | null;
        text: string;
        score: number;
      }>;
    }>(`/curriculum/search?${query.toString()}`, {}, authToken);
  },

  listPublicLessons(
    input: { q?: string; limit?: number } = {},
    authToken?: string | null,
  ) {
    const query = new URLSearchParams();
    if (input.q) query.set('q', input.q);
    if (input.limit) query.set('limit', String(input.limit));
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return request<
      Array<{
        id: string;
        title: string;
        subject: string;
        gradeBand: string;
        contentLicense: 'cc_by' | 'cc_by_sa' | 'cc_by_nc_sa' | 'all_rights_reserved';
        forkedFromId: string | null;
        version: number;
        updatedAt: string;
      }>
    >(`/lessons/public${suffix}`, {}, authToken);
  },

  forkLesson(
    lessonId: string,
    input: { title?: string; contentLicense?: string } = {},
    authToken?: string | null,
  ) {
    return request<Lesson>(
      `/lessons/${lessonId}/fork`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  initLessonImport(
    input: { filename: string; mimeType: string; sizeBytes: number },
    authToken?: string | null,
  ) {
    return request<{ id: string; chunkSize: number; maxBytes: number }>(
      '/lessons/imports',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  uploadLessonImportChunk(id: string, offset: number, chunk: Blob, authToken: string) {
    return request<{ receivedBytes: number }>(
      `/lessons/imports/${id}/chunks/${offset}`,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/octet-stream' },
        body: chunk,
      },
      authToken,
    );
  },

  finalizeLessonImport(id: string, authToken?: string | null) {
    return request<LessonImportStatus>(`/lessons/imports/${id}/finalize`, { method: 'POST' }, authToken);
  },

  getLessonImport(id: string, authToken?: string | null) {
    return request<LessonImportStatus>(`/lessons/imports/${id}`, {}, authToken);
  },

  applyLessonImport(id: string, authToken?: string | null) {
    return request<{ lessonId: string }>(`/lessons/imports/${id}/apply`, { method: 'POST' }, authToken);
  },

  generateScaffold(
    input: { topic: string; subject?: string; stage?: string; curriculumCodes?: string[] },
    authToken?: string | null,
  ) {
    return request<{
      topic: string;
      tiers: { scaffold: string; standard: string; challenge: string };
      mode: 'ai' | 'template';
      rationale: string;
    }>('/ai/scaffold', { method: 'POST', body: JSON.stringify(input) }, authToken);
  },

  createImpactAttestation(
    input: { periodStart: string; periodEnd: string },
    authToken?: string | null,
  ) {
    return request<ImpactAttestationStatus>(
      '/impact/attestations',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  getAiTutorSettings(sessionId: string, authToken?: string | null) {
    return request<AiTutorSettings>(`/sessions/${sessionId}/ai-settings`, {}, authToken);
  },

  updateAiTutorSettings(
    sessionId: string,
    input: { enabled?: boolean; maxHintLevel?: number },
    authToken?: string | null,
  ) {
    return request<AiTutorSettings>(
      `/sessions/${sessionId}/ai-settings`,
      { method: 'PATCH', body: JSON.stringify(input) },
      authToken,
    );
  },

  askAiTutor(
    input: { sessionId: string; message: string; hintLevel: number },
    authToken?: string | null,
  ) {
    return request<AiTutorResponse>('/ai/tutor', { method: 'POST', body: JSON.stringify(input) }, authToken);
  },

  getByokKeys(authToken?: string | null) {
    return request<AiByokList>('/ai/byok', {}, authToken);
  },

  createByokKey(
    input: { label: string; apiKey: string; provider?: string },
    authToken?: string | null,
  ) {
    return request<AiByokMetadata>(
      '/ai/byok',
      { method: 'PUT', body: JSON.stringify(input) },
      authToken,
    );
  },

  revokeByokKey(id: string, authToken?: string | null) {
    return request<AiByokMetadata>(`/ai/byok/${id}`, { method: 'DELETE' }, authToken);
  },

  getAiRegistry(authToken?: string | null) {
    return request<AiTaskRegistryList>('/admin/ai/registry', {}, authToken);
  },

  patchAiRegistry(
    id: string,
    input: {
      enabled?: boolean;
      approvalStatus?: 'approved' | 'pending' | 'blocked';
      costTier?: 'low' | 'medium' | 'high';
      notes?: string | null;
    },
    authToken?: string | null,
  ) {
    return request<AiTaskRegistryEntry>(
      `/admin/ai/registry/${id}`,
      { method: 'PATCH', body: JSON.stringify(input) },
      authToken,
    );
  },

  getAiAudit(limit?: number, authToken?: string | null) {
    const query = typeof limit === 'number' ? `?limit=${encodeURIComponent(String(limit))}` : '';
    return request<AiAuditResponse>(`/admin/ai/audit${query}`, {}, authToken);
  },

  listImpactAttestations(authToken?: string | null) {
    return request<ImpactAttestationStatus[]>('/impact/attestations', {}, authToken);
  },

  getImpactAttestation(id: string, authToken?: string | null) {
    return request<ImpactAttestationStatus>(`/impact/attestations/${id}`, {}, authToken);
  },

  listLessonForks(lessonId: string, authToken?: string | null) {
    return request<
      Array<{
        id: string;
        title: string;
        contentLicense: 'cc_by' | 'cc_by_sa' | 'cc_by_nc_sa' | 'all_rights_reserved';
        forkedFromId: string | null;
        updatedAt: string;
      }>
    >(`/lessons/${lessonId}/forks`, {}, authToken);
  },

  listFieldAssets(sessionId: string, authToken: string) {
    return request<FieldAssetItem[]>(`/sessions/${sessionId}/field-assets`, {}, authToken);
  },

  createFieldGuestInvite(
    sessionId: string,
    input: CreateFieldGuestInviteInput = {},
    authToken?: string | null,
  ) {
    return request<CreateFieldGuestInviteResponse>(
      `/sessions/${sessionId}/field-guest/invites`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  listFieldGuestState(sessionId: string, authToken?: string | null) {
    return request<FieldGuestStateResponse>(
      `/sessions/${sessionId}/field-guest`,
      {},
      authToken,
    );
  },

  revokeFieldGuestInvite(
    sessionId: string,
    inviteId: string,
    authToken?: string | null,
  ) {
    return request<FieldGuestInvite>(
      `/sessions/${sessionId}/field-guest/invites/${inviteId}`,
      { method: 'DELETE' },
      authToken,
    );
  },

  approveFieldGuest(sessionId: string, guestId: string, authToken?: string | null) {
    return request<FieldGuestStreamItem>(
      `/sessions/${sessionId}/field-guest/${guestId}/approve`,
      { method: 'POST' },
      authToken,
    );
  },

  disconnectFieldGuest(sessionId: string, guestId: string, authToken?: string | null) {
    return request<FieldGuestStreamItem>(
      `/sessions/${sessionId}/field-guest/${guestId}/disconnect`,
      { method: 'POST' },
      authToken,
    );
  },

  joinFieldGuest(input: FieldGuestJoinInput) {
    return request<FieldGuestJoinResponse>(
      '/public/field-guest/join',
      { method: 'POST', body: JSON.stringify(input) },
      null,
    );
  },

  endSession(sessionId: string, authToken?: string | null) {
    return request<{ id: string; status: string }>(
      `/sessions/${sessionId}/end`,
      { method: 'POST' },
      authToken,
    );
  },

  updateSessionStatus(sessionId: string, status: string, authToken?: string | null) {
    return request<{
      id: string;
      status: string;
      activeBlockId: string | null;
      startedAt: string | null;
      endedAt: string | null;
    }>(
      `/sessions/${sessionId}/status`,
      { method: 'PATCH', body: JSON.stringify({ status }) },
      authToken,
    );
  },

  listParentLinks(authToken?: string | null) {
    return request<ParentLink[]>('/parent-links', {}, authToken);
  },

  createParentLink(input: CreateParentLinkInput, authToken?: string | null) {
    return request<ParentLink>(
      '/parent-links',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  reviewParentLink(id: string, input: ReviewParentLinkInput, authToken?: string | null) {
    return request<ParentLink>(
      `/parent-links/${id}`,
      { method: 'PATCH', body: JSON.stringify(input) },
      authToken,
    );
  },

  getParentOverview(authToken?: string | null) {
    return request<ParentOverview>('/parent/overview', {}, authToken);
  },

  createLesson(input: CreateLessonInput) {
    return request<{ id: string; title: string }>('/lessons', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  createSession(input: string | CreateSessionInput) {
    const payload = typeof input === 'string' ? { lessonId: input } : input;
    return request<SessionCreationResponse>('/sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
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

  getBridgeState(sessionId: string, authToken?: string | null) {
    return request<BridgeStateResponse>(`/sessions/${sessionId}/bridge`, {}, authToken);
  },

  createBridgeInvite(
    sessionId: string,
    input: CreateBridgeInviteInput,
    authToken?: string | null,
  ) {
    return request<CreateBridgeInviteResponse>(`/sessions/${sessionId}/bridge/invites`, {
      method: 'POST',
      body: JSON.stringify(input),
    }, authToken);
  },

  joinBridge(input: JoinBridgeInput, authToken?: string | null) {
    return request<JoinBridgeResponse>('/sessions/bridge/join', {
      method: 'POST',
      body: JSON.stringify(input),
    }, authToken);
  },

  leaveBridge(sessionId: string, classGroupId?: string, authToken?: string | null) {
    return request<LeaveBridgeResponse>(`/sessions/${sessionId}/bridge/leave`, {
      method: 'POST',
      body: JSON.stringify(classGroupId ? { classGroupId } : {}),
    }, authToken);
  },

  revokeBridgeInvite(sessionId: string, inviteId: string, authToken?: string | null) {
    return request<BridgeInvite>(`/sessions/${sessionId}/bridge/invites/${inviteId}`, {
      method: 'DELETE',
    }, authToken);
  },

  getAdminOverview(authToken?: string | null) {
    return request<AdminOverview>('/admin/overview', {}, authToken);
  },

  getAdminOrgs(authToken?: string | null) {
    return request<{ orgs: AdminOrg[] }>('/admin/orgs', {}, authToken);
  },

  createUserByAdmin(
    input: { email: string; displayName: string; role: string; password: string },
    authToken?: string | null,
  ) {
    return request<{ id: string; email: string; displayName: string; role: string }>(
      '/admin/users',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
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
      mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
      sizeBytes: number;
      purpose?: 'attachment' | 'whiteboard_export';
      caption?: string;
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

  getRemoteRoster(sessionId: string, authToken?: string | null) {
    return request<RemoteRoster>(`/sessions/${sessionId}/remote-roster`, {}, authToken);
  },

  createRemoteInvites(
    sessionId: string,
    userIds: string[],
    authToken?: string | null,
  ) {
    return request<RemoteInviteList>(
      `/sessions/${sessionId}/remote-invites`,
      { method: 'POST', body: JSON.stringify({ userIds }) },
      authToken,
    );
  },

  listRemoteWaiting(sessionId: string, authToken?: string | null) {
    return request<RemoteWaitingList>(`/sessions/${sessionId}/remote/waiting`, {}, authToken);
  },

  admitRemoteWaiting(sessionId: string, waitingId: string, authToken?: string | null) {
    return request<RemoteWaitingDetail>(
      `/sessions/${sessionId}/remote/waiting/${waitingId}/admit`,
      { method: 'POST' },
      authToken,
    );
  },

  rejectRemoteWaiting(sessionId: string, waitingId: string, authToken?: string | null) {
    return request<RemoteWaitingDetail>(
      `/sessions/${sessionId}/remote/waiting/${waitingId}/reject`,
      { method: 'POST' },
      authToken,
    );
  },

  getRemoteWaiting(waitingId: string, authToken?: string | null) {
    return request<RemoteWaitingDetail>(`/remote/waiting/${waitingId}`, {}, authToken);
  },

  joinRemote(token: string, authToken?: string | null) {
    return request<RemoteJoinResponse>(
      '/remote/join',
      { method: 'POST', body: JSON.stringify({ token }) },
      authToken,
    );
  },

  listAttendance(sessionId: string, authToken?: string | null) {
    return request<AttendanceList>(`/sessions/${sessionId}/attendance`, {}, authToken);
  },

  updateAttendance(
    sessionId: string,
    userId: string,
    input: { mode: AttendanceMode; reason?: string },
    authToken?: string | null,
  ) {
    return request<AttendanceUpdateResponse>(
      `/sessions/${sessionId}/attendance/${userId}`,
      { method: 'PATCH', body: JSON.stringify(input) },
      authToken,
    );
  },

  listSpeaking(sessionId: string, authToken?: string | null) {
    return request<SpeakingList>(`/sessions/${sessionId}/speaking`, {}, authToken);
  },

  setSpeaking(
    sessionId: string,
    participantId: string,
    allowed: boolean,
    authToken?: string | null,
  ) {
    return request<SpeakingSetResponse>(
      `/sessions/${sessionId}/speaking/${participantId}`,
      { method: 'POST', body: JSON.stringify({ allowed }) },
      authToken,
    );
  },

  leaveRemote(sessionId: string, authToken?: string | null) {
    return request<{ closed: boolean; minutes: number }>(
      '/remote/leave',
      { method: 'POST', body: JSON.stringify({ sessionId }) },
      authToken,
    );
  },

  /** 頁面卸載時盡力送出離場；keepalive 不保證送達，伺服器 WS 斷線仍會關閉區間。 */
  leaveRemoteBeacon(sessionId: string) {
    const token = getToken();
    if (!token) return;
    void fetch('/api/v1/remote/leave', {
      method: 'POST',
      keepalive: true,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ sessionId }),
    }).catch(() => undefined);
  },

  requestSpeaking(sessionId: string, authToken?: string | null) {
    return request<SpeakingRequestResponse>(
      '/remote/speaking/request',
      { method: 'POST', body: JSON.stringify({ sessionId }) },
      authToken,
    );
  },

  getLiveKitToken(sessionId: string, authToken?: string | null, sessionToken?: string) {
    return request<LiveKitToken>(
      `/sessions/${sessionId}/livekit-token`,
      {
        method: 'POST',
        body: JSON.stringify(sessionToken ? { sessionToken } : {}),
      },
      authToken,
    );
  },

  listSessionRecordings(sessionId: string, authToken?: string | null) {
    return request<{ recordings: VideoRecording[] }>(
      `/sessions/${sessionId}/recordings`,
      {},
      authToken,
    );
  },

  startSessionRecording(sessionId: string, title: string | undefined, authToken?: string | null) {
    return request<VideoRecording>(
      `/sessions/${sessionId}/recordings`,
      { method: 'POST', body: JSON.stringify(title ? { title } : {}) },
      authToken,
    );
  },

  stopRecording(recordingId: string, authToken?: string | null) {
    return request<VideoRecording>(
      `/videos/${recordingId}/stop`,
      { method: 'POST' },
      authToken,
    );
  },

  updateRecording(
    recordingId: string,
    input: { title?: string; publishedSchool?: boolean },
    authToken?: string | null,
  ) {
    return request<VideoRecording>(
      `/videos/${recordingId}`,
      { method: 'PATCH', body: JSON.stringify(input) },
      authToken,
    );
  },

  withdrawRecording(recordingId: string, authToken?: string | null) {
    return request<DeletionReceipt>(
      `/videos/${recordingId}/withdraw`,
      { method: 'POST' },
      authToken,
    );
  },

  getRecordingReceipt(recordingId: string, authToken?: string | null) {
    return request<DeletionReceipt>(
      `/videos/${recordingId}/delete-receipt`,
      {},
      authToken,
    );
  },

  retryRecordingDeletion(recordingId: string, authToken?: string | null) {
    return request<DeletionReceipt>(
      `/videos/${recordingId}/delete-retry`,
      { method: 'POST' },
      authToken,
    );
  },

  getRecordingCaptionSource(
    recordingId: string,
    language = 'zh-TW',
    authToken?: string | null,
  ) {
    return request<CaptionSource>(
      `/videos/${recordingId}/captions/${encodeURIComponent(language)}/source`,
      {},
      authToken,
    );
  },

  updateRecordingCaption(
    recordingId: string,
    language: string,
    vtt: string,
    authToken?: string | null,
  ) {
    return request<{ caption: VideoCaption }>(
      `/videos/${recordingId}/captions/${encodeURIComponent(language)}`,
      { method: 'PATCH', body: JSON.stringify({ vtt }) },
      authToken,
    );
  },

  listMyRecordings(authToken?: string | null) {
    return request<{ recordings: VideoRecording[] }>('/me/recordings', {}, authToken);
  },

  listMyMakeup(authToken?: string | null) {
    return request<{ assignments: MakeupAssignment[] }>('/me/makeup', {}, authToken);
  },

  createPlaybackSession(recordingId: string, authToken?: string | null) {
    return request<PlaybackSession>(
      `/videos/${recordingId}/playback-session`,
      { method: 'POST' },
      authToken,
    );
  },

  updateVideoProgress(recordingId: string, watchedSeconds: number, authToken?: string | null) {
    return request<MakeupAssignment>(
      `/videos/${recordingId}/progress`,
      { method: 'POST', body: JSON.stringify({ watchedSeconds }) },
      authToken,
    );
  },

  /* ── M7.8-A（R1）新增端點 ─────────────────────────────────────────── */

  /** 免登入公開教案櫥窗（GET /api/v1/public/lessons） */
  listPublicLessonShelf(
    input: { q?: string; limit?: number } = {},
    authToken?: string | null,
  ) {
    const query = new URLSearchParams();
    if (input.q) query.set('q', input.q);
    if (input.limit) query.set('limit', String(input.limit));
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return request<PublicLesson[]>(`/public/lessons${suffix}`, {}, authToken);
  },

  /** 免登入公開線上課堂清單（GET /api/v1/public/live-sessions） */
  listPublicLiveSessions(authToken?: string | null) {
    return request<PublicLiveSession[]>('/public/live-sessions', {}, authToken);
  },

  /** 免登入學校行事曆（GET /api/v1/public/calendar） */
  listPublicCalendarEvents(
    input: { from?: string; to?: string } = {},
    authToken?: string | null,
  ) {
    const query = new URLSearchParams();
    if (input.from) query.set('from', input.from);
    if (input.to) query.set('to', input.to);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return request<PublicCalendarEvent[]>(`/public/calendar${suffix}`, {}, authToken);
  },

  /** 登入後學校行事曆（GET /api/v1/calendar/events） */
  listCalendarEvents(
    input: { from?: string; to?: string } = {},
    authToken?: string | null,
  ) {
    const query = new URLSearchParams();
    if (input.from) query.set('from', input.from);
    if (input.to) query.set('to', input.to);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return request<SchoolCalendarEvent[]>(`/calendar/events${suffix}`, {}, authToken);
  },

  /** 今日課表（GET /api/v1/schedules/today） */
  getTodaySchedule(authToken?: string | null) {
    return request<TodayScheduleResponse>('/schedules/today', {}, authToken);
  },

  /**
   * 未來課表（GET /api/v1/schedules/upcoming）。
   * 後端尚未提供此端點時（404）視為沒有資料，避免整頁變成錯誤狀態。
   */
  async listUpcomingSchedules(days = 30, authToken?: string | null) {
    try {
      return await request<{
        from: string;
        to: string;
        items: Array<{
          id: string;
          date: string;
          weekday: number;
          courseName: string;
          lessonTitle: string | null;
          startTime: string;
          endTime: string;
          periodNo: number;
          roomLabel: string | null;
          sessionId: string | null;
          status: string | null;
        }>;
      }>(`/schedules/upcoming?days=${encodeURIComponent(String(days))}`, {}, authToken);
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 404) {
        return { from: '', to: '', items: [] };
      }
      throw error;
    }
  },

  /** 目前登入者的模組開關（GET /api/v1/me/module-flags） */
  getMyModuleFlags(courseId?: string, authToken?: string | null) {
    const query = courseId ? `?courseId=${encodeURIComponent(courseId)}` : '';
    return request<ModuleFlagsResponse>(`/me/module-flags${query}`, {}, authToken);
  },

  /** 班級層級的有效模組開關（GET /api/v1/module-flags/effective） */
  getEffectiveModuleFlags(courseId?: string, authToken?: string | null) {
    const query = courseId ? `?courseId=${encodeURIComponent(courseId)}` : '';
    return request<ModuleFlagsResponse>(`/module-flags/effective${query}`, {}, authToken);
  },

  /** 學生推薦公開課（GET /api/v1/me/recommended-lessons） */
  listRecommendedLessons(limit = 6, authToken?: string | null) {
    return request<RecommendedLessonsResponse>(
      `/me/recommended-lessons?limit=${encodeURIComponent(String(limit))}`,
      {},
      authToken,
    );
  },

  /** 課堂白板匯出紀錄（GET /api/v1/sessions/:id/whiteboard-exports） */
  listWhiteboardExports(sessionId: string, authToken?: string | null) {
    return request<WhiteboardExportsResponse>(
      `/sessions/${sessionId}/whiteboard-exports`,
      {},
      authToken,
    );
  },

  /** 受限線上課旁聽（POST /api/v1/sessions/:id/audit） */
  joinAuditSession(
    sessionId: string,
    input: { code?: string; displayName?: string } = {},
    authToken?: string | null,
  ) {
    return request<AuditSessionResponse>(
      `/sessions/${sessionId}/audit`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  getVideoPolicy(authToken?: string | null) {
    return request<{ policy: OrgVideoPolicy }>('/admin/video-policy', {}, authToken);
  },

  updateVideoPolicy(policy: Partial<OrgVideoPolicy>, authToken?: string | null) {
    return request<{ policy: OrgVideoPolicy }>(
      '/admin/video-policy',
      { method: 'PATCH', body: JSON.stringify(policy) },
      authToken,
    );
  },

  /* ── M8.2 學習交流社群 ───────────────────────────────────────────── */

  /** 我的交流群組（GET /api/v1/community/groups） */
  listCommunityGroups(authToken?: string | null) {
    return request<CommunityGroupListResponse>('/community/groups', {}, authToken);
  },

  /** 建群：教師以通訊錄選員，學生以同班同學（student_group_start 開啟時） */
  createCommunityGroup(input: CreateCommunityGroupInput, authToken?: string | null) {
    return request<CommunityGroup>(
      '/community/groups',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 群組詳情（含 pins 與 members） */
  getCommunityGroup(id: string, authToken?: string | null) {
    return request<CommunityGroupDetail>(`/community/groups/${id}`, {}, authToken);
  },

  /** 教師更新群組名稱／關閉期限／模式 */
  updateCommunityGroup(
    id: string,
    input: UpdateCommunityGroupInput,
    authToken?: string | null,
  ) {
    return request<CommunityGroup>(
      `/community/groups/${id}`,
      { method: 'PATCH', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 社群 WS 短效專用 Token（10 分鐘、scope=community、綁 groupId） */
  createCommunityWsToken(id: string, authToken?: string | null) {
    return request<CommunityWsTokenResponse>(
      `/community/groups/${id}/ws-token`,
      { method: 'POST' },
      authToken,
    );
  },

  /** 歷史訊息（before 為 ISO 時間或訊息 id） */
  listCommunityMessages(
    id: string,
    input: { before?: string; limit?: number } = {},
    authToken?: string | null,
  ) {
    const query = new URLSearchParams();
    if (input.before) query.set('before', input.before);
    if (input.limit) query.set('limit', String(input.limit));
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return request<CommunityMessagesResponse>(
      `/community/groups/${id}/messages${suffix}`,
      {},
      authToken,
    );
  },

  /** 發訊（clientMutationId 冪等） */
  createCommunityMessage(
    id: string,
    input: CreateCommunityMessageInput,
    authToken?: string | null,
  ) {
    return request<CommunityMessage>(
      `/community/groups/${id}/messages`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 編輯自己已發出的訊息 */
  editCommunityMessage(
    messageId: string,
    input: EditCommunityMessageInput,
    authToken?: string | null,
  ) {
    return request<CommunityMessage>(
      `/community/messages/${messageId}`,
      { method: 'PATCH', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 撤回（本人 5 分鐘內）或教師移除（留稽核） */
  deleteCommunityMessage(messageId: string, authToken?: string | null) {
    return request<void>(`/community/messages/${messageId}`, { method: 'DELETE' }, authToken);
  },

  /** 置頂留言或檔案 */
  createCommunityPin(
    groupId: string,
    input: CreateCommunityPinInput,
    authToken?: string | null,
  ) {
    return request<CommunityPinResponse>(
      `/community/groups/${groupId}/pins`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 撤銷置頂（教師可撤銷任何人；學生可自撤） */
  deleteCommunityPin(groupId: string, pinId: string, authToken?: string | null) {
    return request<void>(`/community/groups/${groupId}/pins/${pinId}`, { method: 'DELETE' }, authToken);
  },

  /** 建立附件（取得短效上傳網址） */
  createCommunityAttachment(
    groupId: string,
    input: CreateCommunityAttachmentInput,
    authToken?: string | null,
  ) {
    return request<CommunityAttachmentUploadResponse>(
      `/community/groups/${groupId}/attachments`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 上傳完成：進入安全掃描 */
  finalizeCommunityAttachment(
    groupId: string,
    attachmentId: string,
    authToken?: string | null,
  ) {
    return request<{ id: string; status: string }>(
      `/community/groups/${groupId}/attachments/${attachmentId}/finalize`,
      { method: 'POST' },
      authToken,
    );
  },

  /** 附件 metadata（ready 前 url 為 null） */
  getCommunityAttachment(id: string, authToken?: string | null) {
    return request<CommunityAttachmentMetadataResponse>(
      `/community/attachments/${id}`,
      {},
      authToken,
    );
  },

  /** 取得短效簽名下載網址（只有 ready 才會回 200） */
  getCommunityAttachmentDownload(id: string, authToken?: string | null) {
    return request<CommunityAttachmentDownloadResponse>(
      `/community/attachments/${id}/download`,
      {},
      authToken,
    );
  },

  /** 群組檔案庫（ready 附件） */
  listCommunityFiles(
    groupId: string,
    input: { before?: string; limit?: number } = {},
    authToken?: string | null,
  ) {
    const query = new URLSearchParams();
    if (input.before) query.set('before', input.before);
    if (input.limit) query.set('limit', String(input.limit));
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return request<CommunityFilesResponse>(
      `/community/groups/${groupId}/files${suffix}`,
      {},
      authToken,
    );
  },

  /** 個人排序與便利貼標籤 */
  updateCommunityPrefs(
    groupId: string,
    input: UpdateCommunityPrefsInput,
    authToken?: string | null,
  ) {
    return request<CommunityGroupPref>(
      `/community/groups/${groupId}/prefs`,
      { method: 'PATCH', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 標記已讀（回傳剩餘未讀數） */
  markCommunityRead(groupId: string, authToken?: string | null) {
    return request<{ unreadCount: number }>(
      `/community/groups/${groupId}/read`,
      { method: 'POST' },
      authToken,
    );
  },

  /** 教師通訊錄（只有姓名與角色，沒有 email／電話） */
  listCommunityContacts(q?: string, authToken?: string | null) {
    const query = q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
    return request<CommunityContactsResponse>(`/community/contacts${query}`, {}, authToken);
  },

  /** 學生：同班同學清單（student_group_start 開啟時才有） */
  listCommunityClassmates(courseId: string, authToken?: string | null) {
    return request<CommunityContactsResponse>(
      `/community/classmates?courseId=${encodeURIComponent(courseId)}`,
      {},
      authToken,
    );
  },

  /** 教師發布置頂公告 */
  createCommunityAnnouncement(
    groupId: string,
    input: CreateCommunityAnnouncementInput,
    authToken?: string | null,
  ) {
    return request<CommunityMessage>(
      `/community/groups/${groupId}/announcements`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 群組立即開課（線上教室、免教案快開） */
  startCommunityClass(groupId: string, authToken?: string | null) {
    return request<CommunityStartClassResponse>(
      `/community/groups/${groupId}/start-class`,
      { method: 'POST' },
      authToken,
    );
  },

  /* ── M7.8 R3 週課表／課表外觀／行事曆／兩層模組開關 ──────────────── */

  /** 每週課表（weekday／courseId 篩選） */
  getWeekSchedule(
    input: WeekScheduleQuery = {},
    authToken?: string | null,
  ) {
    const query = new URLSearchParams();
    if (input.weekday) query.set('weekday', String(input.weekday));
    if (input.courseId) query.set('courseId', input.courseId);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return request<WeekScheduleResponse>(`/schedules/week${suffix}`, {}, authToken);
  },

  /** 單一課程的排課 */
  listCourseSchedules(courseId: string, authToken?: string | null) {
    return request<CourseSchedule[]>(`/courses/${courseId}/schedules`, {}, authToken);
  },

  /** 新增排課（allowConflict 放行撞堂） */
  createCourseSchedule(
    courseId: string,
    input: CreateCourseScheduleInput,
    authToken?: string | null,
  ) {
    return request<CourseSchedule>(
      `/courses/${courseId}/schedules`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 編輯排課 */
  updateCourseSchedule(
    courseId: string,
    scheduleId: string,
    input: UpdateCourseScheduleInput,
    authToken?: string | null,
  ) {
    return request<CourseSchedule>(
      `/courses/${courseId}/schedules/${scheduleId}`,
      { method: 'PATCH', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 刪除排課 */
  deleteCourseSchedule(
    courseId: string,
    scheduleId: string,
    authToken?: string | null,
  ) {
    return request<void>(`/courses/${courseId}/schedules/${scheduleId}`, { method: 'DELETE' }, authToken);
  },

  /** 我的課表個人配色與備忘 */
  getMyCourseVisualPrefs(authToken?: string | null) {
    return request<CourseVisualPrefsResponse>('/me/course-visual-prefs', {}, authToken);
  },

  /** 設定某課程的個人配色與備忘 */
  updateCourseVisualPref(
    courseId: string,
    input: UpdateCourseVisualPrefInput,
    authToken?: string | null,
  ) {
    return request<CourseVisualPref>(
      `/courses/${courseId}/visual-prefs`,
      { method: 'PUT', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 新增校務活動（行政） */
  createCalendarEvent(
    input: CreateCalendarEventInput,
    authToken?: string | null,
  ) {
    return request<SchoolCalendarEvent>(
      '/calendar/events',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 編輯校務活動（行政） */
  updateCalendarEvent(
    id: string,
    input: UpdateCalendarEventInput,
    authToken?: string | null,
  ) {
    return request<SchoolCalendarEvent>(
      `/calendar/events/${id}`,
      { method: 'PATCH', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 刪除校務活動（行政） */
  deleteCalendarEvent(id: string, authToken?: string | null) {
    return request<void>(`/calendar/events/${id}`, { method: 'DELETE' }, authToken);
  },

  /**
   * 下載行事曆訂閱檔（.ics）。
   * - public=true：公開活動訂閱（webcal／Google 日曆可用）
   * - public=false：校內活動訂閱（需登入）
   * 內容一律由後端產生，前端不自行組字串。
   */
  async downloadCalendarFeed(publicFeed: boolean, authToken?: string | null): Promise<Blob> {
    const path = publicFeed ? '/public/calendar/feed.ics' : '/calendar/feed.ics';
    const token = authToken ?? getToken();
    const response = await fetch(`/api/v1${path}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) {
      throw new ApiRequestError(response.status, 'INTERNAL_ERROR', '行事曆訂閱下載失敗', 'unknown');
    }
    return response.blob();
  },

  /** 學校端模組開關（org 預設） */
  getAdminModuleFlags(authToken?: string | null) {
    return request<{ defaultModuleFlags: ModuleFlagsResponse['defaultModuleFlags'] }>(
      '/admin/module-flags',
      {},
      authToken,
    );
  },

  /** 儲存學校端模組開關預設 */
  updateAdminModuleFlags(
    input: UpdateOrgModuleFlagsInput,
    authToken?: string | null,
  ) {
    return request<{ defaultModuleFlags: ModuleFlagsResponse['defaultModuleFlags'] }>(
      '/admin/module-flags',
      { method: 'PATCH', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 班級層級模組開關（預設＋覆寫＋有效值） */
  getCourseModuleFlags(courseId: string, authToken?: string | null) {
    return request<ModuleFlagsResponse>(`/courses/${courseId}/module-flags`, {}, authToken);
  },

  /** 班級層級模組開關（覆寫或恢復繼承） */
  updateCourseModuleFlags(
    courseId: string,
    input: UpdateCourseModuleFlagsInput,
    authToken?: string | null,
  ) {
    return request<ModuleFlagsResponse>(
      `/courses/${courseId}/module-flags`,
      { method: 'PATCH', body: JSON.stringify(input) },
      authToken,
    );
  },

  /* ── M8A 學習歷程、教師審核與家長白話報告 ───────────────────────── */

  /** 教師：課堂歷程草稿清單（GET /api/v1/sessions/:id/artifacts） */
  listSessionArtifacts(sessionId: string, authToken?: string | null) {
    return request<SessionArtifactsResponse>(
      `/sessions/${sessionId}/artifacts`,
      {},
      authToken,
    );
  },

  /** 教師：手動重新產生課堂歷程草稿（POST /api/v1/sessions/:id/portfolio/generate） */
  generateSessionPortfolio(sessionId: string, authToken?: string | null) {
    return request<{ sessionId: string; status: string }>(
      `/sessions/${sessionId}/portfolio/generate`,
      { method: 'POST', body: JSON.stringify({}) },
      authToken,
    );
  },

  /** 教師：單一歷程詳情（含 content 與 transparency） */
  getArtifact(id: string, authToken?: string | null) {
    return request<ArtifactDetail>(`/artifacts/${id}`, {}, authToken);
  },

  /** 教師：編輯內容或隱藏透明度（PATCH /api/v1/artifacts/:id） */
  patchArtifact(id: string, body: PatchArtifactInput, authToken?: string | null) {
    return request<ArtifactDetail>(
      `/artifacts/${id}`,
      { method: 'PATCH', body: JSON.stringify(body) },
      authToken,
    );
  },

  /** 教師：核准草稿（draft -> teacher_approved） */
  approveArtifact(id: string, authToken?: string | null) {
    return request<ArtifactDetail>(
      `/artifacts/${id}/approve`,
      { method: 'POST', body: JSON.stringify({}) },
      authToken,
    );
  },

  /** 教師：退回已核准草稿（teacher_approved -> draft，可附原因） */
  returnArtifact(id: string, note?: string, authToken?: string | null) {
    return request<ArtifactDetail>(
      `/artifacts/${id}/return`,
      {
        method: 'POST',
        body: JSON.stringify(note ? { note } : {}),
      },
      authToken,
    );
  },

  /** 教師：發布已核准草稿（teacher_approved -> published） */
  publishArtifact(id: string, authToken?: string | null) {
    return request<ArtifactDetail>(
      `/artifacts/${id}/publish`,
      { method: 'POST', body: JSON.stringify({}) },
      authToken,
    );
  },

  /** 家長：已發布的白話報告列表（GET /api/v1/parent/reports?studentUserId=...） */
  listParentReports(studentUserId: string, authToken?: string | null) {
    return request<ParentReportsResponse>(
      `/parent/reports?studentUserId=${encodeURIComponent(studentUserId)}`,
      {},
      authToken,
    );
  },

  /** 家長：單一已發布報告（GET /api/v1/parent/reports/:id） */
  getParentReport(id: string, authToken?: string | null) {
    return request<ParentReportDto>(`/parent/reports/${id}`, {}, authToken);
  },

  /** 學生：個人已發布學習歷程（GET /api/v1/me/portfolio） */
  getMyPortfolio(authToken?: string | null) {
    return request<StudentPortfolioResponse>('/me/portfolio', {}, authToken);
  },

  /** 學校治理：全校學習歷程總覽（GET /api/v1/admin/portfolios/overview） */
  getSchoolPortfolioOverview(authToken?: string | null) {
    return request<SchoolPortfolioOverview>('/admin/portfolios/overview', {}, authToken);
  },

  /** 教師／已發布對象：請求匯出檔（POST /api/v1/artifacts/:id/exports） */
  requestArtifactExport(
    id: string,
    format: ArtifactExportFormat,
    authToken?: string | null,
  ) {
    return request<ArtifactExport>(
      `/artifacts/${id}/exports`,
      { method: 'POST', body: JSON.stringify({ format }) },
      authToken,
    );
  },

  /** 教師／已發布對象：匯出檔列表（GET /api/v1/artifacts/:id/exports） */
  listArtifactExports(id: string, authToken?: string | null) {
    return request<ArtifactExportsResponse>(`/artifacts/${id}/exports`, {}, authToken);
  },

  /** 教師／已發布對象：取得短效簽名下載 URL（GET /api/v1/artifact-exports/:id/download） */
  downloadArtifactExport(exportId: string, authToken?: string | null) {
    return request<{ url: string; expiresInSeconds: number }>(
      `/artifact-exports/${exportId}/download`,
      {},
      authToken,
    );
  },

  /* ── M8.5-A 作業派發、批改、成績冊、互評 ───────────────────────────── */

  /** 教師：作業列表（GET /api/v1/teacher/assignments） */
  listTeacherAssignments(authToken?: string | null) {
    return request<TeacherAssignmentsResponse>('/teacher/assignments', {}, authToken);
  },

  /** 教師：批改工作台詳情（GET /api/v1/teacher/distributions/:distId） */
  getTeacherDistribution(distributionId: string, authToken?: string | null) {
    return request<TeacherDistributionDetail>(
      `/teacher/distributions/${distributionId}`,
      {},
      authToken,
    );
  },

  /** 教師：作業參考附件預簽名上傳（POST /api/v1/teacher/assignment-attachments/init-upload） */
  initAssignmentAttachmentUpload(
    input: AssignmentAttachmentInitInput,
    authToken?: string | null,
  ) {
    return request<AssignmentAttachmentInitResponse>(
      '/teacher/assignment-attachments/init-upload',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 作業附件下載（GET /api/v1/assignment-attachments/:assignmentId/:attachmentId/download） */
  getAssignmentAttachmentDownload(
    assignmentId: string,
    attachmentId: string,
    authToken?: string | null,
  ) {
    return request<AssignmentAttachmentDownloadResponse>(
      `/assignment-attachments/${assignmentId}/${attachmentId}/download`,
      {},
      authToken,
    );
  },

  /** 教師：指派作業（POST /api/v1/assignments） */
  createAssignment(input: CreateAssignmentInput, authToken?: string | null) {
    return request<Assignment>('/assignments', { method: 'POST', body: JSON.stringify(input) }, authToken);
  },

  /** 教師：AI 課綱草擬（POST /api/v1/assignments/ai-draft） */
  aiDraftAssignment(input: AiDraftAssignmentInput, authToken?: string | null) {
    return request<AiDraftAssignmentResponse>(
      '/assignments/ai-draft',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 教師：AI 初評草稿（POST /api/v1/teacher/distributions/:distId/ai-pregrade） */
  aiPregrade(
    distributionId: string,
    input: AiPregradeRequest,
    authToken?: string | null,
  ) {
    return request<AiPregradeResponse>(
      `/teacher/distributions/${distributionId}/ai-pregrade`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 教師：儲存批改草稿（POST /api/v1/teacher/distributions/:distId/grades/draft） */
  saveGradeDraft(
    distributionId: string,
    input: SaveGradeDraftInput,
    authToken?: string | null,
  ) {
    return request<SaveGradeDraftResponse>(
      `/teacher/distributions/${distributionId}/grades/draft`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 教師：退回訂正（POST /api/v1/teacher/distributions/:distId/submissions/:submissionId/return） */
  returnSubmission(
    distributionId: string,
    submissionId: string,
    reason: string,
    authToken?: string | null,
  ) {
    return request<ReturnSubmissionResponse>(
      `/teacher/distributions/${distributionId}/submissions/${submissionId}/return`,
      { method: 'POST', body: JSON.stringify({ reason }) },
      authToken,
    );
  },

  /** 教師：一鍵催繳缺交（POST /api/v1/teacher/distributions/:distId/remind-missing） */
  remindMissing(distributionId: string, message?: string, authToken?: string | null) {
    return request<RemindMissingResponse>(
      `/teacher/distributions/${distributionId}/remind-missing`,
      { method: 'POST', body: JSON.stringify(message ? { message } : {}) },
      authToken,
    );
  },

  /** 教師：統一發布已批改成績（POST /api/v1/teacher/distributions/:distId/publish-grades） */
  publishGrades(distributionId: string, authToken?: string | null) {
    return request<PublishGradesResponse>(
      `/teacher/distributions/${distributionId}/publish-grades`,
      { method: 'POST', body: JSON.stringify({}) },
      authToken,
    );
  },

  /** 教師：平時成績冊（GET /api/v1/teacher/courses/:courseId/gradebook） */
  getCourseGradebook(courseId: string, authToken?: string | null) {
    return request<CourseGradebookResponse>(
      `/teacher/courses/${courseId}/gradebook`,
      {},
      authToken,
    );
  },

  /** 教師：校務系統試算表（GET /api/v1/teacher/courses/:courseId/gradebook.csv） */
  async downloadGradebookCsv(courseId: string, authToken?: string | null): Promise<Blob> {
    const token = authToken ?? getToken();
    const response = await fetch(`/api/v1/teacher/courses/${courseId}/gradebook.csv`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) {
      throw new ApiRequestError(response.status, 'INTERNAL_ERROR', '成績冊匯出失敗', 'unknown');
    }
    return response.blob();
  },

  /** 教師：事後修改分數（PATCH /api/v1/teacher/grade-entries/:id/override） */
  overrideGrade(
    gradeEntryId: string,
    input: OverrideScoreWithAuditInput,
    authToken?: string | null,
  ) {
    return request<OverrideGradeResponse>(
      `/teacher/grade-entries/${gradeEntryId}/override`,
      { method: 'PATCH', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 教師：儲存手寫標記與旋轉角度（PATCH /api/v1/teacher/submission-versions/:versionId/markup） */
  updatePreviewMarkup(
    versionId: string,
    input: UpdatePreviewMarkupInput,
    authToken?: string | null,
  ) {
    return request<SubmissionVersion>(
      `/teacher/submission-versions/${versionId}/markup`,
      { method: 'PATCH', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 教師：雙盲互評配對（POST /api/v1/teacher/distributions/:distId/peer-reviews/allocate） */
  allocatePeerReviews(distributionId: string, authToken?: string | null) {
    return request<PeerReviewAllocateResponse>(
      `/teacher/distributions/${distributionId}/peer-reviews/allocate`,
      { method: 'POST', body: JSON.stringify({}) },
      authToken,
    );
  },

  /** 教師：互評監控摘要（GET /api/v1/teacher/distributions/:distId/peer-reviews/summary） */
  getPeerReviewSummary(distributionId: string, authToken?: string | null) {
    return request<TeacherPeerReviewSummary>(
      `/teacher/distributions/${distributionId}/peer-reviews/summary`,
      {},
      authToken,
    );
  },

  /** 教師：排除／恢復離群互評（PATCH /api/v1/teacher/peer-reviews/:id/exclude） */
  excludePeerReview(
    reviewId: string,
    input: ExcludePeerReviewInput,
    authToken?: string | null,
  ) {
    return request<ExcludePeerReviewResponse>(
      `/teacher/peer-reviews/${reviewId}/exclude`,
      { method: 'PATCH', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 繳交版本短效簽名下載網址（GET /api/v1/submission-versions/:id/download） */
  getSubmissionVersionDownload(versionId: string, authToken?: string | null) {
    return request<{ url: string; expiresInSeconds: number; fileName: string }>(
      `/submission-versions/${versionId}/download`,
      {},
      authToken,
    );
  },

  /** 學生：作業列表（GET /api/v1/student/assignments） */
  listStudentAssignments(authToken?: string | null) {
    return request<StudentAssignmentsResponse>('/student/assignments', {}, authToken);
  },

  /** 學生：作業詳情（GET /api/v1/student/distributions/:distId） */
  getStudentDistribution(distributionId: string, authToken?: string | null) {
    return request<StudentAssignmentDetail>(
      `/student/distributions/${distributionId}`,
      {},
      authToken,
    );
  },

  /** 學生：初始化上傳（POST /api/v1/student/distributions/:distId/submissions/init-upload） */
  initSubmissionUpload(
    distributionId: string,
    input: SubmissionVersionInitInput,
    authToken?: string | null,
  ) {
    return request<SubmissionVersionInitResponse>(
      `/student/distributions/${distributionId}/submissions/init-upload`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 學生：完成上傳並排入安全檢查（POST /api/v1/student/submission-versions/:versionId/finalize） */
  finalizeSubmissionVersion(versionId: string, authToken?: string | null) {
    return request<FinalizeSubmissionVersionResponse>(
      `/student/submission-versions/${versionId}/finalize`,
      { method: 'POST', body: JSON.stringify({}) },
      authToken,
    );
  },

  /** 學生：雙盲互評任務（GET /api/v1/student/distributions/:distId/peer-reviews） */
  getStudentPeerReviews(distributionId: string, authToken?: string | null) {
    return request<StudentPeerReviewsResponse>(
      `/student/distributions/${distributionId}/peer-reviews`,
      {},
      authToken,
    );
  },

  /** 學生：送出互評回饋（POST /api/v1/student/peer-reviews/:assignId） */
  submitPeerReview(
    peerReviewAssignmentId: string,
    input: SubmitPeerReviewInput,
    authToken?: string | null,
  ) {
    return request<SubmitPeerReviewResponse>(
      `/student/peer-reviews/${peerReviewAssignmentId}`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 學生：加入學習歷程草稿（POST /api/v1/student/distributions/:distId/export-portfolio） */
  exportAssignmentPortfolio(distributionId: string, authToken?: string | null) {
    return request<ExportAssignmentPortfolioResponse>(
      `/student/distributions/${distributionId}/export-portfolio`,
      { method: 'POST', body: JSON.stringify({}) },
      authToken,
    );
  },

  /** 家長：孩子作業與評量進度（GET /api/v1/parent/children/:studentId/assignments） */
  listParentAssignments(studentId: string, authToken?: string | null) {
    return request<ParentAssignmentsResponse>(
      `/parent/children/${studentId}/assignments`,
      {},
      authToken,
    );
  },

  /* ── M8.5-B 自主學習、錯題本、自我評測與家長正向摘要 ───────────────── */

  /** 學生：照片／文件預簽名上傳（自主學習每週紀錄或錯題本） */
  initLearningBlockUpload(
    scope: 'self-directed' | 'error-notebook',
    input: LearningBlockUploadInitInput,
    authToken?: string | null,
  ) {
    const path =
      scope === 'self-directed'
        ? '/student/self-directed/logs/init-upload'
        : '/student/error-notebook/init-upload';
    return request<LearningBlockUploadInitResponse>(
      path,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 學生：自主學習計畫清單 */
  listSelfDirectedPlans(authToken?: string | null) {
    return request<SelfDirectedPlansResponse>('/student/self-directed/plans', {}, authToken);
  },

  /** 學生：建立自主學習計畫 */
  createSelfDirectedPlan(input: CreateSelfDirectedPlanInput, authToken?: string | null) {
    return request<SelfDirectedPlan>(
      '/student/self-directed/plans',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 學生：單一自主學習計畫 */
  getSelfDirectedPlan(planId: string, authToken?: string | null) {
    return request<SelfDirectedPlan>(`/student/self-directed/plans/${planId}`, {}, authToken);
  },

  /** 學生：AI 拆解 18 週進度草稿（無金鑰時降級標準階段） */
  aiSplitSelfDirectedPlan(
    planId: string,
    input: AiSplitPlanInput,
    authToken?: string | null,
  ) {
    return request<AiSplitPlanResponse>(
      `/student/self-directed/plans/${planId}/ai-split`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 學生：送出計畫書給指導老師審核 */
  submitSelfDirectedPlan(planId: string, authToken?: string | null) {
    return request<SelfDirectedPlan>(
      `/student/self-directed/plans/${planId}/submit`,
      { method: 'POST', body: JSON.stringify({}) },
      authToken,
    );
  },

  /** 學生：期中計畫微調（保留原版對照） */
  createSelfDirectedPlanRevision(
    planId: string,
    input: CreatePlanRevisionInput,
    authToken?: string | null,
  ) {
    return request<CreatePlanRevisionResponse>(
      `/student/self-directed/plans/${planId}/revisions`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 學生：新增每週微紀錄 */
  createSelfDirectedLog(
    planId: string,
    input: CreateWeeklyLogInput,
    authToken?: string | null,
  ) {
    return request<CreateWeeklyLogResponse>(
      `/student/self-directed/plans/${planId}/logs`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 學生：彙整多元表現成果報告 */
  createSelfDirectedExport(
    planId: string,
    input: CreateSelfDirectedExportInput,
    authToken?: string | null,
  ) {
    return request<CreateSelfDirectedExportResponse>(
      `/student/self-directed/plans/${planId}/export-pdf`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 學生：查詢匯出狀態 */
  getSelfDirectedExport(exportId: string, authToken?: string | null) {
    return request<SelfDirectedExport>(
      `/student/self-directed/exports/${exportId}`,
      {},
      authToken,
    );
  },

  /** 學生：取得成果報告短效下載網址 */
  getSelfDirectedExportDownload(exportId: string, authToken?: string | null) {
    return request<LearningBlockDownloadResponse>(
      `/student/self-directed/exports/${exportId}/download`,
      {},
      authToken,
    );
  },

  /** 教師：自主學習指導雷達清單 */
  listTeacherSelfDirectedPlans(
    status: 'all' | 'needs_approval' | 'stuck' | 'smooth' = 'all',
    authToken?: string | null,
  ) {
    return request<TeacherSelfDirectedPlansResponse>(
      `/teacher/self-directed/plans?status=${encodeURIComponent(status)}`,
      {},
      authToken,
    );
  },

  /** 教師：核准自主學習計畫書 */
  approveTeacherSelfDirectedPlan(
    planId: string,
    input: TeacherApprovePlanInput,
    authToken?: string | null,
  ) {
    return request<TeacherSelfDirectedPlan>(
      `/teacher/self-directed/plans/${planId}/approve`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 教師：送出指導回饋 */
  feedbackTeacherSelfDirectedPlan(
    planId: string,
    input: TeacherGuidanceInput,
    authToken?: string | null,
  ) {
    return request<TeacherSelfDirectedPlan>(
      `/teacher/self-directed/plans/${planId}/feedback`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 教師：取得學生成果報告短效下載網址 */
  getTeacherSelfDirectedExportDownload(exportId: string, authToken?: string | null) {
    return request<LearningBlockDownloadResponse>(
      `/teacher/self-directed/exports/${exportId}/download`,
      {},
      authToken,
    );
  },

  /** 學生或指導老師：取得每週紀錄照片短效下載網址 */
  getSelfDirectedLogDownload(logId: string, authToken?: string | null) {
    return request<LearningBlockDownloadResponse>(
      `/learning-blocks/self-directed/logs/${logId}/download`,
      {},
      authToken,
    );
  },

  /** 學生：個人錯題本清單（支援篩選） */
  listErrorNotebookEntries(
    filters: {
      subject?: string;
      unitName?: string;
      cause?: string;
      dueOnly?: boolean;
    } = {},
    authToken?: string | null,
  ) {
    const query = new URLSearchParams();
    if (filters.subject) query.set('subject', filters.subject);
    if (filters.unitName) query.set('unitName', filters.unitName);
    if (filters.cause) query.set('cause', filters.cause);
    if (filters.dueOnly) query.set('dueOnly', 'true');
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return request<ErrorNotebookEntriesResponse>(`/student/error-notebook${suffix}`, {}, authToken);
  },

  /** 學生：收錄錯題 */
  createErrorNotebookEntry(input: CreateErrorEntryInput, authToken?: string | null) {
    return request<ErrorNotebookEntry>(
      '/student/error-notebook',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 學生：更新錯題（含旋轉角度、自我筆記） */
  updateErrorNotebookEntry(
    entryId: string,
    input: UpdateErrorEntryInput,
    authToken?: string | null,
  ) {
    return request<ErrorNotebookEntry>(
      `/student/error-notebook/${entryId}`,
      { method: 'PATCH', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 學生：刪除錯題 */
  deleteErrorNotebookEntry(entryId: string, authToken?: string | null) {
    return request<{ deleted: true }>(
      `/student/error-notebook/${entryId}`,
      { method: 'DELETE' },
      authToken,
    );
  },

  /** 學生：回報複習結果（已克服／需再練） */
  reviewErrorNotebookEntry(
    entryId: string,
    outcome: ErrorReviewOutcome,
    authToken?: string | null,
  ) {
    return request<ErrorNotebookReviewResponse>(
      `/student/error-notebook/${entryId}/review`,
      { method: 'POST', body: JSON.stringify({ outcome }) },
      authToken,
    );
  },

  /** 學生：取得逐步提示（最多 3 階，不直接給答案） */
  requestErrorNotebookHint(
    entryId: string,
    input: SocraticErrorHintInput,
    authToken?: string | null,
  ) {
    return request<SocraticErrorHintOutput>(
      `/student/error-notebook/${entryId}/hint`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 學生：同概念變式練習題 */
  requestErrorNotebookVariant(entryId: string, authToken?: string | null) {
    return request<VariantQuestionResponse>(
      `/student/error-notebook/${entryId}/variant`,
      { method: 'POST', body: JSON.stringify({}) },
      authToken,
    );
  },

  /** 學生：建立紙本複習卷匯出 */
  createErrorPrintExport(input: CreateErrorPrintExportInput, authToken?: string | null) {
    return request<ErrorNotebookPrintExport>(
      '/student/error-notebook/print-export',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 學生：查詢紙本複習卷匯出狀態 */
  getErrorPrintExport(exportId: string, authToken?: string | null) {
    return request<ErrorNotebookPrintExport>(
      `/student/error-notebook/print-exports/${exportId}`,
      {},
      authToken,
    );
  },

  /** 學生：取得紙本複習卷短效下載網址 */
  getErrorPrintExportDownload(exportId: string, authToken?: string | null) {
    return request<LearningBlockDownloadResponse>(
      `/student/error-notebook/print-exports/${exportId}/download`,
      {},
      authToken,
    );
  },

  /** 學生：取得錯題照片短效下載網址 */
  getErrorNotebookPhotoDownload(entryId: string, authToken?: string | null) {
    return request<LearningBlockDownloadResponse>(
      `/learning-blocks/error-notebook/${entryId}/download`,
      {},
      authToken,
    );
  },

  /** 教師：建立單元自我評測 */
  createSelfAssessment(
    courseId: string,
    input: CreateSelfAssessmentInput,
    authToken?: string | null,
  ) {
    return request<TeacherSelfAssessment>(
      `/teacher/courses/${courseId}/self-assessments`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 教師：課程自我評測清單 */
  listTeacherSelfAssessments(courseId: string, authToken?: string | null) {
    return request<TeacherSelfAssessmentsResponse>(
      `/teacher/courses/${courseId}/self-assessments`,
      {},
      authToken,
    );
  },

  /** 教師：班級匿名概念熱點統計 */
  getConceptStats(courseId: string, assessmentId: string, authToken?: string | null) {
    return request<TeacherCourseConceptStats>(
      `/teacher/courses/${courseId}/self-assessments/${assessmentId}/concept-stats`,
      {},
      authToken,
    );
  },

  /** 學生：可作答的自我評測清單 */
  listStudentSelfAssessments(courseId?: string, authToken?: string | null) {
    const suffix = courseId ? `?courseId=${encodeURIComponent(courseId)}` : '';
    return request<SelfAssessmentsResponse>(`/student/self-assessments${suffix}`, {}, authToken);
  },

  /** 學生：送出自我評測作答（不計入正式成績） */
  submitSelfAssessmentAttempt(
    assessmentId: string,
    answers: Record<string, number>,
    authToken?: string | null,
  ) {
    return request<SelfAssessmentAttemptResult>(
      `/student/self-assessments/${assessmentId}/attempts`,
      { method: 'POST', body: JSON.stringify({ answers }) },
      authToken,
    );
  },

  /** 學生：把答錯題目一鍵收進個人錯題本 */
  importAssessmentErrors(
    assessmentId: string,
    attemptId?: string,
    authToken?: string | null,
  ) {
    return request<ImportAssessmentErrorsResponse>(
      `/student/self-assessments/${assessmentId}/import-errors`,
      { method: 'POST', body: JSON.stringify(attemptId ? { attemptId } : {}) },
      authToken,
    );
  },


  // ---- M9A-1 外部系統整合 ----
  getIntegrationOidcStatus(authToken?: string | null) {
    return request<OidcStatusResponse>('/integrations/oidc/status', {}, authToken);
  },

  listIntegrationEndpoints(authToken?: string | null) {
    return request<IntegrationEndpointListResponse>('/integrations/endpoints', {}, authToken);
  },

  createIntegrationEndpoint(input: CreateIntegrationEndpointInput, authToken?: string | null) {
    return request<IntegrationEndpoint>(
      '/integrations/endpoints',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  updateIntegrationEndpoint(
    id: string,
    input: UpdateIntegrationEndpointInput,
    authToken?: string | null,
  ) {
    return request<IntegrationEndpoint>(
      `/integrations/endpoints/${id}`,
      { method: 'PATCH', body: JSON.stringify(input) },
      authToken,
    );
  },

  deleteIntegrationEndpoint(id: string, authToken?: string | null) {
    return request<void>(`/integrations/endpoints/${id}`, { method: 'DELETE' }, authToken);
  },

  previewRoster(input: RosterImportRequest, authToken?: string | null) {
    return request<RosterPreviewResponse>(
      '/integrations/roster/preview',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  applyRoster(input: RosterImportRequest, authToken?: string | null) {
    return request<RosterApplyResponse>(
      '/integrations/roster/apply',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  pushXapi(input: XapiPushRequest, authToken?: string | null) {
    return request<{ created: number; queued: number; statements: number }>(
      '/integrations/xapi/push',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  listIntegrationDeliveries(authToken?: string | null, endpointId?: string) {
    const suffix = endpointId ? `?endpointId=${encodeURIComponent(endpointId)}` : '';
    return request<IntegrationDeliveryLogListResponse>(
      `/integrations/deliveries${suffix}`,
      {},
      authToken,
    );
  },

  archiveByos(endpointId: string, input: ByosArchiveRequest, authToken?: string | null) {
    return request<ByosArchiveResponse>(
      `/integrations/endpoints/${endpointId}/archive`,
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },


  // ---- M9A-2 LTI 1.3 / OneRoster 1.1 ----
  listLtiPlatforms(authToken?: string | null) {
    return request<{ platforms: LtiPlatform[] }>('/lti/platforms', {}, authToken);
  },
  createLtiPlatform(input: CreateLtiPlatformInput, authToken?: string | null) {
    return request<LtiPlatform>('/lti/platforms', { method: 'POST', body: JSON.stringify(input) }, authToken);
  },
  updateLtiPlatform(id: string, input: UpdateLtiPlatformInput, authToken?: string | null) {
    return request<LtiPlatform>(`/lti/platforms/${id}`, { method: 'PATCH', body: JSON.stringify(input) }, authToken);
  },
  listLtiKeys(authToken?: string | null) {
    return request<{ keys: LtiToolKey[] }>('/lti/keys', {}, authToken);
  },
  rotateLtiKey(authToken?: string | null) {
    return request<LtiToolKey>('/lti/keys/rotate', { method: 'POST' }, authToken);
  },
  promoteLtiKey(id: string, authToken?: string | null) {
    return request<{ keys: LtiToolKey[] }>(`/lti/keys/${id}/promote`, { method: 'POST' }, authToken);
  },
  retireLtiKey(id: string, authToken?: string | null) {
    return request<{ keys: LtiToolKey[] }>(`/lti/keys/${id}/retire`, { method: 'POST' }, authToken);
  },
  getLtiToolConfig(authToken?: string | null) {
    return request<Record<string, unknown>>('/lti/tool-config', {}, authToken);
  },
  signLtiDeepLinkingResponse(input: LtiDeepLinkingResponseRequest, authToken?: string | null) {
    return request<{ jwt: string; returnUrl: string; kid: string }>(
      '/lti/deep-linking/response',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },
  syncLtiAgs(input: LtiAgsSyncInput, authToken?: string | null) {
    return request<{ synced: number; duplicates: number; failed: number; logs: unknown[] }>(
      '/lti/ags/sync',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },
  getLtiAgsLogs(authToken?: string | null, resourceLinkId?: string) {
    const suffix = resourceLinkId ? `?resourceLinkId=${encodeURIComponent(resourceLinkId)}` : '';
    return request<{ logs: Array<Record<string, unknown>> }>(`/lti/ags/logs${suffix}`, {}, authToken);
  },
  previewLtiNrps(input: LtiNrpsRequest, authToken?: string | null) {
    return request<{ members: Array<Record<string, unknown>>; pages: number; total: number }>(
      '/lti/nrps/preview',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },
  importLtiNrps(input: LtiNrpsRequest, authToken?: string | null) {
    return request<{ createdUsers: number; updatedUsers: number; createdEnrollments: number; total: number }>(
      '/lti/nrps/import',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },
  previewOneRoster(input: OneRosterImportInput, authToken?: string | null) {
    return request<OneRosterPreviewResponse>(
      '/integrations/oneroster/preview',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },
  applyOneRoster(input: OneRosterImportInput, authToken?: string | null) {
    return request<OneRosterApplyResponse>(
      '/integrations/oneroster/apply',
      { method: 'POST', body: JSON.stringify(input) },
      authToken,
    );
  },

  /** 家長：孩子自主學習與複習正向摘要 */
  getParentLearningBlocksDigest(studentId: string, authToken?: string | null) {
    return request<ParentLearningBlocksDigest>(
      `/parent/children/${studentId}/learning-blocks`,
      {},
      authToken,
    );
  },
};




export async function downloadIntegrationFile(
  path: string,
  authToken?: string | null,
): Promise<{ blob: Blob; filename: string }> {
  const token = authToken ?? getToken();
  const response = await fetch(`/api/v1${path}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const message =
      payload && typeof payload === 'object' && 'error' in payload
        ? (payload as { error?: { message?: string } }).error?.message
        : null;
    throw new ApiRequestError(
      response.status,
      'DOWNLOAD_FAILED',
      message ?? `下載失敗（${response.status}）`,
      'unknown',
    );
  }
  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') ?? '';
  const match = disposition.match(/filename="?([^";]+)"?/i);
  return { blob, filename: match?.[1] ?? 'download.bin' };
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) return error.message;
  if (error instanceof Error) return error.message;
  return '發生未知錯誤';
}
