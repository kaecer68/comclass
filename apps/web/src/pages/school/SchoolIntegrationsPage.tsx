import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '@comclass/ui';
import type {
  Course,
  CreateIntegrationEndpointInput,
  IntegrationDeliveryLog,
  IntegrationEndpoint,
  OidcStatusResponse,
  RosterImportRequest,
  RosterPreviewResponse,
  LtiPlatform,
  LtiToolKey,
  CreateLtiPlatformInput,
  OneRosterImportInput,
} from '@comclass/contracts';
import {
  ApiRequestError,
  apiClient,
  clearToken,
  downloadIntegrationFile,
  getErrorMessage,
  getToken,
} from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';
import { Card } from '../../components/ui/Card.js';

type TabKey = 'oidc' | 'lti' | 'oneroster' | 'roster' | 'xapi' | 'byos';

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'oidc', label: '教育雲與單一登入' },
  { key: 'lti', label: 'LTI 1.3（Moodle／Canvas）' },
  { key: 'oneroster', label: 'OneRoster 1.1 標準' },
  { key: 'roster', label: '校務名冊與成績' },
  { key: 'xapi', label: '學習紀錄（xAPI／PADS）' },
  { key: 'byos', label: '校本儲存歸檔（BYOS）' },
];

function byosKindLabel(kind: string): string {
  const labels: Record<string, string> = {
    byos_s3: 'S3 相容',
    byos_webdav: 'WebDAV',
    byos_google_drive: 'Google Drive',
    byos_onedrive: 'OneDrive',
  };
  return labels[kind] ?? kind;
}

const INPUT_CLASS =
  'min-h-12 w-full rounded-xl border border-border-subtle bg-surface-canvas px-3 text-text-primary';
const BUTTON_CLASS =
  'inline-flex min-h-12 items-center justify-center rounded-xl border border-border-subtle bg-surface-panel px-4 font-semibold text-text-primary hover:bg-surface-canvas disabled:opacity-50 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary';
const DANGER_BUTTON_CLASS =
  'inline-flex min-h-12 items-center justify-center rounded-xl bg-danger px-4 font-semibold text-white hover:opacity-90 disabled:opacity-50 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary';
const PRIMARY_BUTTON_CLASS =
  'inline-flex min-h-12 items-center justify-center rounded-xl bg-accent-primary px-4 font-semibold text-white hover:opacity-90 disabled:opacity-50 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary';

function bytesToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]!);
  }
  return btoa(binary);
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString('zh-TW', { hour12: false });
}

function deliveryStatusLabel(status: string): string {
  return (
    { pending: '待推送', delivered: '已送達', failed: '失敗', purged: '已歸檔並清理暫存' }[status] ??
    status
  );
}

export function SchoolIntegrationsPage() {
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<TabKey>('oidc');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [oidcStatus, setOidcStatus] = useState<OidcStatusResponse | null>(null);
  const [endpoints, setEndpoints] = useState<IntegrationEndpoint[]>([]);
  const [deliveries, setDeliveries] = useState<IntegrationDeliveryLog[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [ltiPlatforms, setLtiPlatforms] = useState<LtiPlatform[]>([]);
  const [ltiKeys, setLtiKeys] = useState<LtiToolKey[]>([]);
  const [ltiName, setLtiName] = useState('');
  const [ltiIssuer, setLtiIssuer] = useState('');
  const [ltiClientId, setLtiClientId] = useState('');
  const [ltiDeploymentId, setLtiDeploymentId] = useState('');
  const [ltiAuthLoginUrl, setLtiAuthLoginUrl] = useState('');
  const [ltiAuthTokenUrl, setLtiAuthTokenUrl] = useState('');
  const [ltiKeysetUrl, setLtiKeysetUrl] = useState('');
  const [ltiLaunchMode, setLtiLaunchMode] = useState<'new_tab' | 'iframe'>('new_tab');
  const [ltiResourceLinkId, setLtiResourceLinkId] = useState('');
  const [ltiAssignmentId, setLtiAssignmentId] = useState('');
  const [ltiCourseId, setLtiCourseId] = useState('');
  const [ltiReturnUrl, setLtiReturnUrl] = useState('');
  const [ltiLessonId, setLtiLessonId] = useState('');
  const [ltiDeepLinkJwt, setLtiDeepLinkJwt] = useState<string | null>(null);
  const [ltiLogs, setLtiLogs] = useState<Array<Record<string, unknown>>>([]);
  const [ltiNrpsPreview, setLtiNrpsPreview] = useState<Record<string, unknown> | null>(null);
  const [orUsers, setOrUsers] = useState('');
  const [orClasses, setOrClasses] = useState('');
  const [orEnrollments, setOrEnrollments] = useState('');
  const [orZipBase64, setOrZipBase64] = useState<string | null>(null);
  const [orZipName, setOrZipName] = useState<string | null>(null);
  const [orPreview, setOrPreview] = useState<Record<string, unknown> | null>(null);
  const [orCourseId, setOrCourseId] = useState('');

  const [rosterText, setRosterText] = useState('');
  const [rosterFileName, setRosterFileName] = useState<string | null>(null);
  const [rosterBase64, setRosterBase64] = useState<string | null>(null);
  const [rosterPreview, setRosterPreview] = useState<RosterPreviewResponse | null>(null);
  const [gradeCourseId, setGradeCourseId] = useState('');
  const [gradeMode, setGradeMode] = useState<'quanyi' | 'xinhe' | 'standard'>('quanyi');

  const [xapiName, setXapiName] = useState('');
  const [xapiUrl, setXapiUrl] = useState('');
  const [xapiVersion, setXapiVersion] = useState<'1.0.3' | '2.0.0'>('1.0.3');
  const [xapiToken, setXapiToken] = useState('');
  const [pushEndpointId, setPushEndpointId] = useState('');
  const [pushCourseId, setPushCourseId] = useState('');

  const [byosKind, setByosKind] = useState<'byos_s3' | 'byos_webdav' | 'byos_google_drive' | 'byos_onedrive'>('byos_s3');
  const [byosName, setByosName] = useState('');
  const [byosEndpoint, setByosEndpoint] = useState('');
  const [byosBucket, setByosBucket] = useState('');
  const [byosPrefix, setByosPrefix] = useState('archive');
  const [byosAccessKey, setByosAccessKey] = useState('');
  const [byosSecretKey, setByosSecretKey] = useState('');
  const [byosUsername, setByosUsername] = useState('');
  const [byosPassword, setByosPassword] = useState('');
  const [byosBearerToken, setByosBearerToken] = useState('');
  const [byosFolderId, setByosFolderId] = useState('');
  const [byosDriveId, setByosDriveId] = useState('');
  const [byosApiBaseUrl, setByosApiBaseUrl] = useState('');
  const [byosAccessToken, setByosAccessToken] = useState('');
  const [byosPurge, setByosPurge] = useState(false);
  const [archiveEndpointId, setArchiveEndpointId] = useState('');
  const [archiveCourseId, setArchiveCourseId] = useState('');

  const handleError = useCallback(
    (error: unknown, fallback: string): string => {
      if (error instanceof ApiRequestError) {
        if (error.status === 401) {
          clearToken();
          navigate('/login', { replace: true });
          return '登入已失效，請重新登入。';
        }
        if (error.status === 403) return '您沒有權限使用外部系統整合。';
        return error.message || fallback;
      }
      return getErrorMessage(error) || fallback;
    },
    [navigate],
  );

  const loadAll = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    setLoading(true);
    try {
      const [status, endpointResult, deliveryResult, courseResult, ltiPlatformResult, ltiKeyResult] =
        await Promise.all([
          apiClient.getIntegrationOidcStatus(token),
          apiClient.listIntegrationEndpoints(token),
          apiClient.listIntegrationDeliveries(token),
          apiClient.listCourses(token),
          apiClient.listLtiPlatforms(token),
          apiClient.listLtiKeys(token),
        ]);
      setOidcStatus(status);
      setEndpoints(endpointResult.endpoints);
      setDeliveries(deliveryResult.logs);
      setCourses(courseResult);
      setLtiPlatforms(ltiPlatformResult.platforms);
      setLtiKeys(ltiKeyResult.keys);
      const firstCourse = courseResult[0]?.id ?? '';
      setGradeCourseId((current) => current || firstCourse);
      setPushCourseId((current) => current || firstCourse);
      setArchiveCourseId((current) => current || firstCourse);
      const xapiEndpoints = endpointResult.endpoints.filter((endpoint) => endpoint.kind === 'xapi_lrs');
      const byosEndpoints = endpointResult.endpoints.filter((endpoint) =>
        ['byos_s3', 'byos_webdav', 'byos_google_drive', 'byos_onedrive'].includes(endpoint.kind),
      );
      setPushEndpointId((current) => current || xapiEndpoints[0]?.id || '');
      setArchiveEndpointId((current) => current || byosEndpoints[0]?.id || '');
    } catch (error) {
      toastRef.current.show({ title: '載入整合設定失敗', description: handleError(error, '請稍後重試。'), variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [handleError]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const xapiEndpoints = useMemo(
    () => endpoints.filter((endpoint) => endpoint.kind === 'xapi_lrs'),
    [endpoints],
  );
  const byosEndpoints = useMemo(
    () =>
      endpoints.filter((endpoint) =>
        ['byos_s3', 'byos_webdav', 'byos_google_drive', 'byos_onedrive'].includes(endpoint.kind),
      ),
    [endpoints],
  );

  async function handleFile(file: File) {
    try {
      const buffer = await file.arrayBuffer();
      setRosterBase64(bytesToBase64(buffer));
      setRosterFileName(file.name);
      setRosterText('');
      setRosterPreview(null);
      toast.show({
        title: '已選擇名冊檔案',
        description: `${file.name}（將自動判斷 UTF-8／Big5 編碼）`,
        variant: 'success',
      });
    } catch (error) {
      toast.show({ title: '讀取檔案失敗', description: getErrorMessage(error), variant: 'error' });
    }
  }

  function rosterRequest(): RosterImportRequest {
    return rosterBase64
      ? { contentBase64: rosterBase64, encoding: 'auto', defaultSubject: '綜合', defaultGradeBand: '國中', defaultAcademicTerm: '2026-1' }
      : { content: rosterText, encoding: 'auto', defaultSubject: '綜合', defaultGradeBand: '國中', defaultAcademicTerm: '2026-1' };
  }

  async function previewRoster() {
    const token = getToken();
    if (!token) return;
    setBusy('roster-preview');
    try {
      const result = await apiClient.previewRoster(rosterRequest(), token);
      setRosterPreview(result);
      toast.show({
        title: '名冊預覽完成',
        description: `辨識 ${result.validRows} 筆有效名冊（${result.encodingUsed.toUpperCase()}）`,
        variant: 'success',
      });
    } catch (error) {
      toast.show({ title: '名冊預覽失敗', description: handleError(error, '請檢查格式。'), variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function applyRoster() {
    const token = getToken();
    if (!token) return;
    setBusy('roster-apply');
    try {
      const result = await apiClient.applyRoster(rosterRequest(), token);
      setRosterPreview(result);
      toast.show({
        title: '名冊已匯入',
        description: `新增 ${result.createdUsers} 位帳號、更新 ${result.updatedUsers} 位、建立 ${result.createdCourses} 個班級、${result.createdEnrollments} 筆修課`,
        variant: 'success',
      });
      await loadAll();
    } catch (error) {
      toast.show({ title: '名冊匯入失敗', description: handleError(error, '請檢查名冊。'), variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function createXapiEndpoint() {
    const token = getToken();
    if (!token) return;
    setBusy('xapi-create');
    try {
      const input: CreateIntegrationEndpointInput = {
        kind: 'xapi_lrs',
        name: xapiName.trim(),
        config: { url: xapiUrl.trim(), xapiVersion },
        ...(xapiToken.trim() ? { credentials: { bearerToken: xapiToken.trim() } } : {}),
        enabled: true,
        purgeAfterArchive: false,
      };
      await apiClient.createIntegrationEndpoint(input, token);
      setXapiName('');
      setXapiUrl('');
      setXapiToken('');
      toast.show({ title: 'xAPI LRS 端點已建立', variant: 'success' });
      await loadAll();
    } catch (error) {
      toast.show({ title: '建立端點失敗', description: handleError(error, '請檢查設定。'), variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function createByosEndpoint() {
    const token = getToken();
    if (!token) return;
    setBusy('byos-create');
    try {
      const config =
        byosKind === 'byos_s3'
          ? { endpoint: byosEndpoint.trim(), bucket: byosBucket.trim(), prefix: byosPrefix.trim() || undefined, region: 'garage' }
          : byosKind === 'byos_webdav'
            ? { baseUrl: byosEndpoint.trim(), rootPath: byosPrefix.trim() || undefined }
            : byosKind === 'byos_google_drive'
              ? {
                  apiBaseUrl: byosApiBaseUrl.trim() || undefined,
                  folderId: byosFolderId.trim() || undefined,
                }
              : {
                  apiBaseUrl: byosApiBaseUrl.trim() || undefined,
                  driveId: byosDriveId.trim() || undefined,
                };
      const credentials: Record<string, string> =
        byosKind === 'byos_s3'
          ? { accessKeyId: byosAccessKey.trim(), secretAccessKey: byosSecretKey.trim() }
          : byosKind === 'byos_webdav'
            ? byosBearerToken.trim()
              ? { bearerToken: byosBearerToken.trim() }
              : { username: byosUsername.trim(), password: byosPassword }
            : { accessToken: byosAccessToken.trim() };
      await apiClient.createIntegrationEndpoint(
        {
          kind: byosKind,
          name: byosName.trim(),
          config,
          credentials,
          enabled: true,
          purgeAfterArchive: byosPurge,
        },
        token,
      );
      setByosName('');
      setByosEndpoint('');
      setByosBucket('');
      setByosAccessKey('');
      setByosSecretKey('');
      setByosUsername('');
      setByosPassword('');
      setByosBearerToken('');
      setByosFolderId('');
      setByosDriveId('');
      setByosApiBaseUrl('');
      setByosAccessToken('');
      toast.show({ title: 'BYOS 端點已建立', variant: 'success' });
      await loadAll();
    } catch (error) {
      toast.show({ title: '建立 BYOS 端點失敗', description: handleError(error, '請檢查設定。'), variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function pushXapi() {
    const token = getToken();
    if (!token) return;
    if (!pushEndpointId || !pushCourseId) {
      toast.show({ title: '請選擇 LRS 端點與班級', variant: 'error' });
      return;
    }
    setBusy('xapi-push');
    try {
      const result = await apiClient.pushXapi(
        { endpointId: pushEndpointId, courseId: pushCourseId },
        token,
      );
      toast.show({
        title: '已排入 xAPI 推送佇列',
        description: `建立 ${result.created} 筆交付紀錄，排入 ${result.queued} 筆`,
        variant: 'success',
      });
      await loadAll();
    } catch (error) {
      toast.show({ title: 'xAPI 推送失敗', description: handleError(error, '請稍後重試。'), variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function archiveByos() {
    const token = getToken();
    if (!token) return;
    if (!archiveEndpointId || !archiveCourseId) {
      toast.show({ title: '請選擇 BYOS 端點與班級', variant: 'error' });
      return;
    }
    setBusy('byos-archive');
    try {
      const result = await apiClient.archiveByos(
        archiveEndpointId,
        { courseId: archiveCourseId, contentType: 'application/zip' },
        token,
      );
      toast.show({
        title: result.status === 'failed' ? '歸檔失敗' : '歸檔完成',
        description:
          result.status === 'failed'
            ? result.errorMessage ?? '歸檔驗真失敗，原檔保留。'
            : `SHA-256 ${result.payloadSha256?.slice(0, 12) ?? ''}…${result.purged ? '，已清理暫存' : ''}`,
        variant: result.status === 'failed' ? 'error' : 'success',
      });
      await loadAll();
    } catch (error) {
      toast.show({ title: '歸檔失敗', description: handleError(error, '請檢查端點。'), variant: 'error' });
    } finally {
      setBusy(null);
    }
  }


  async function createLtiPlatform() {
    const token = getToken();
    if (!token) return;
    setBusy('lti-platform');
    try {
      const input: CreateLtiPlatformInput = {
        name: ltiName.trim(),
        issuer: ltiIssuer.trim(),
        clientId: ltiClientId.trim(),
        deploymentId: ltiDeploymentId.trim(),
        authLoginUrl: ltiAuthLoginUrl.trim(),
        authTokenUrl: ltiAuthTokenUrl.trim(),
        keysetUrl: ltiKeysetUrl.trim(),
        defaultLaunchMode: ltiLaunchMode,
        enabled: true,
      };
      await apiClient.createLtiPlatform(input, token);
      setLtiName('');
      setLtiIssuer('');
      setLtiClientId('');
      setLtiDeploymentId('');
      setLtiAuthLoginUrl('');
      setLtiAuthTokenUrl('');
      setLtiKeysetUrl('');
      toast.show({ title: 'LTI 平台已建立', variant: 'success' });
      await loadAll();
    } catch (error) {
      toast.show({ title: '建立 LTI 平台失敗', description: handleError(error, '請檢查設定。'), variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function rotateLtiKey() {
    const token = getToken();
    if (!token) return;
    setBusy('lti-key');
    try {
      await apiClient.rotateLtiKey(token);
      toast.show({ title: '已新增 next 金鑰', variant: 'success' });
      await loadAll();
    } catch (error) {
      toast.show({ title: '金鑰輪替失敗', description: handleError(error, '請稍後重試。'), variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function promoteLtiKey(id: string) {
    const token = getToken();
    if (!token) return;
    setBusy(`lti-promote-${id}`);
    try {
      await apiClient.promoteLtiKey(id, token);
      toast.show({ title: '金鑰已推廣為 active', variant: 'success' });
      await loadAll();
    } catch (error) {
      toast.show({ title: '推廣金鑰失敗', description: handleError(error, '請稍後重試。'), variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function retireLtiKey(id: string) {
    const token = getToken();
    if (!token) return;
    setBusy(`lti-retire-${id}`);
    try {
      await apiClient.retireLtiKey(id, token);
      toast.show({ title: '舊金鑰已停用', variant: 'success' });
      await loadAll();
    } catch (error) {
      toast.show({ title: '停用金鑰失敗', description: handleError(error, '請稍後重試。'), variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function syncLtiAgs() {
    const token = getToken();
    if (!token) return;
    setBusy('lti-ags');
    try {
      const result = await apiClient.syncLtiAgs(
        { resourceLinkId: ltiResourceLinkId.trim(), assignmentId: ltiAssignmentId.trim() || undefined },
        token,
      );
      toast.show({
        title: 'AGS 同步完成',
        description: `送出 ${result.synced}、重複 ${result.duplicates}、失敗 ${result.failed}`,
        variant: result.failed > 0 ? 'error' : 'success',
      });
      const logs = await apiClient.getLtiAgsLogs(token);
      setLtiLogs(logs.logs);
    } catch (error) {
      toast.show({ title: 'AGS 同步失敗', description: handleError(error, '僅已發布成績可回拋。'), variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function previewLtiNrps() {
    const token = getToken();
    if (!token) return;
    setBusy('lti-nrps-preview');
    try {
      const result = await apiClient.previewLtiNrps({ resourceLinkId: ltiResourceLinkId.trim() }, token);
      setLtiNrpsPreview(result as unknown as Record<string, unknown>);
      toast.show({ title: 'NRPS 預覽完成', description: `${result.total} 位成員`, variant: 'success' });
    } catch (error) {
      toast.show({ title: 'NRPS 預覽失敗', description: handleError(error, '請檢查資源連結。'), variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function importLtiNrps() {
    const token = getToken();
    if (!token) return;
    setBusy('lti-nrps-import');
    try {
      const result = await apiClient.importLtiNrps(
        { resourceLinkId: ltiResourceLinkId.trim(), courseId: ltiCourseId.trim() || undefined },
        token,
      );
      toast.show({
        title: 'NRPS 匯入完成',
        description: `新增 ${result.createdUsers} 人、${result.createdEnrollments} 筆修課`,
        variant: 'success',
      });
      await loadAll();
    } catch (error) {
      toast.show({ title: 'NRPS 匯入失敗', description: handleError(error, '請檢查班級。'), variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function signLtiDeepLink() {
    const token = getToken();
    if (!token) return;
    const platform = ltiPlatforms[0];
    if (!platform) {
      toast.show({ title: '請先建立 LTI 平台', variant: 'error' });
      return;
    }
    setBusy('lti-deep-link');
    try {
      const result = await apiClient.signLtiDeepLinkingResponse(
        {
          platformId: platform.id,
          returnUrl: ltiReturnUrl.trim() || `${platform.issuer}/mod/lti/return.php`,
          data: 'comclass-m9a2',
          selectedItems: [{ lessonId: ltiLessonId.trim() || undefined, title: 'ComClass 選定教案' }],
        },
        token,
      );
      setLtiDeepLinkJwt(result.jwt);
      toast.show({ title: 'Deep Linking 回應已簽發', description: `kid ${result.kid}`, variant: 'success' });
    } catch (error) {
      toast.show({ title: 'Deep Linking 簽發失敗', description: handleError(error, '請稍後重試。'), variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function handleOneRosterZip(file: File) {
    try {
      const buffer = await file.arrayBuffer();
      setOrZipBase64(bytesToBase64(buffer));
      setOrZipName(file.name);
      setOrPreview(null);
    } catch (error) {
      toast.show({ title: '讀取 OneRoster ZIP 失敗', description: getErrorMessage(error), variant: 'error' });
    }
  }

  function oneRosterRequest(): OneRosterImportInput {
    if (orZipBase64) {
      return {
        zipBase64: orZipBase64,
        defaultSubject: '綜合',
        defaultGradeBand: '國中',
        defaultAcademicTerm: '2026-1',
      };
    }
    return {
      files: { users: orUsers, classes: orClasses, enrollments: orEnrollments },
      defaultSubject: '綜合',
      defaultGradeBand: '國中',
      defaultAcademicTerm: '2026-1',
    };
  }

  async function previewOneRoster() {
    const token = getToken();
    if (!token) return;
    setBusy('oneroster-preview');
    try {
      const result = await apiClient.previewOneRoster(oneRosterRequest(), token);
      setOrPreview(result as unknown as Record<string, unknown>);
      toast.show({ title: 'OneRoster 預覽完成', description: `${result.users} 人／${result.classes} 班／${result.enrollments} 筆修課`, variant: 'success' });
    } catch (error) {
      toast.show({ title: 'OneRoster 預覽失敗', description: handleError(error, '請檢查 CSV 格式。'), variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function applyOneRoster() {
    const token = getToken();
    if (!token) return;
    setBusy('oneroster-apply');
    try {
      const result = await apiClient.applyOneRoster(oneRosterRequest(), token);
      setOrPreview(result as unknown as Record<string, unknown>);
      toast.show({
        title: 'OneRoster 已匯入',
        description: `新增 ${result.createdUsers} 人、${result.createdCourses} 班、${result.createdEnrollments} 筆修課`,
        variant: 'success',
      });
      await loadAll();
    } catch (error) {
      toast.show({ title: 'OneRoster 匯入失敗', description: handleError(error, '請檢查 CSV。'), variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function download(path: string, fallback: string) {
    const token = getToken();
    if (!token) return;
    try {
      const { blob, filename } = await downloadIntegrationFile(path, token);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename || fallback;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast.show({ title: '下載失敗', description: handleError(error, '請稍後重試。'), variant: 'error' });
    }
  }

  return (
    <RoleShell>
      <div className="grid gap-4 pb-24">
        <Card>
          <p className="text-sm font-bold text-accent-primary">學校工作台</p>
          <h1 className="mt-1 text-3xl font-bold">外部系統整合</h1>
          <p className="mt-2 text-body text-text-secondary">
            串接教育雲單一登入、校務名冊與成績、xAPI 學習紀錄與校本儲存歸檔；僅學校管理員可管理設定。
          </p>
        </Card>

        <div
          role="tablist"
          aria-label="外部系統整合分頁"
          className="flex flex-wrap gap-2"
          onKeyDown={(event) => {
            if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
            event.preventDefault();
            const index = TABS.findIndex((tab) => tab.key === activeTab);
            const nextIndex =
              (index + (event.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length;
            setActiveTab(TABS[nextIndex]!.key);
          }}
        >
          {TABS.map((tab) => (
            <button
              key={tab.key}
              id={`tab-${tab.key}`}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.key}
              aria-controls={`panel-${tab.key}`}
              tabIndex={activeTab === tab.key ? 0 : -1}
              className={`${BUTTON_CLASS} ${activeTab === tab.key ? 'border-accent-primary bg-accent-primary/10 text-accent-primary' : ''}`}
              onClick={() => setActiveTab(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {loading && !oidcStatus ? (
          <Card>
            <p role="status" className="text-body text-text-secondary">正在載入整合設定…</p>
          </Card>
        ) : (
          <>
        {activeTab === 'oidc' ? (
          <section id="panel-oidc" role="tabpanel" aria-labelledby="tab-oidc" aria-label="教育雲與單一登入" className="grid gap-4">
            <Card>
              <h2 className="text-xl font-bold">OIDC 與教育雲範本狀態</h2>
              <p className="mt-1 text-body text-text-secondary">
                教育雲預設 issuer 為 https://oidc.tanet.edu.tw，Scopes 為 openid profile email eduinfo classinfo rolecheck。此頁僅顯示狀態與 Claim 映射，不顯示任何密鑰。
              </p>
              {oidcStatus?.templates.find((template) => template.id === 'educloud' && !template.enabled) ? (
                <p className="mt-3 rounded-xl border border-border-subtle bg-surface-canvas p-3 text-body">
                  提醒：目前未設定教育雲 Client ID／Secret，教育雲登入尚未啟用；既有帳密登入不受影響。
                </p>
              ) : null}
              <div className="mt-4 grid gap-3">
                {(oidcStatus?.templates ?? []).map((template) => (
                  <div key={template.id} className="rounded-xl border border-border-subtle p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-bold">{template.label}</h3>
                      <span className="rounded-full border border-border-subtle px-2 py-1 text-sm">
                        {template.enabled ? '已啟用' : '未啟用'}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-text-secondary">Issuer：{template.issuer || '由部署端設定'}</p>
                    <p className="text-sm text-text-secondary">Scopes：{template.scopes}</p>
                    <details className="mt-2">
                      <summary className="min-h-12 cursor-pointer py-3 font-semibold">Claim 映射預覽</summary>
                      <dl className="grid gap-1 text-sm">
                        {Object.entries(template.claimMapping).map(([key, value]) => (
                          <div key={key} className="flex gap-2">
                            <dt className="font-semibold">{key}</dt>
                            <dd className="text-text-secondary">{value}</dd>
                          </div>
                        ))}
                      </dl>
                    </details>
                  </div>
                ))}
              </div>
            </Card>
            <Card>
              <h2 className="text-xl font-bold">介接檢查提醒</h2>
              <ul className="mt-2 list-disc pl-5 text-body text-text-secondary">
                <li>允許 Email 網域：{(oidcStatus?.allowedEmailDomains ?? []).join('、') || '尚未設定'}</li>
                <li>預設角色：{oidcStatus?.defaultRole === 'teacher' ? '教師' : '學生'}</li>
                <li>已啟用 Provider：{(oidcStatus?.configuredProviders ?? []).map((provider) => provider.label).join('、') || '無'}</li>
                <li>學生個資僅留在校內核心，不會因 OIDC 登入而轉送 Learn Hub。</li>
              </ul>
            </Card>
          </section>
        ) : null}

        {activeTab === 'lti' ? (
          <section id="panel-lti" role="tabpanel" aria-labelledby="tab-lti" aria-label="LTI 1.3（Moodle／Canvas）" className="grid gap-4">
            <Card>
              <h2 className="text-xl font-bold">LTI 1.3 工具設定與金鑰輪替</h2>
              <p className="mt-1 text-body text-text-secondary">
                Moodle 4.x／Canvas 可直接貼入工具設定；預設以新分頁啟動避開 iPad Safari ITP，iframe 情境使用 postMessage 儲存橋接。
              </p>
              <p className="mt-2 break-all text-sm text-text-secondary">
                Tool JWKS：{typeof window !== 'undefined' ? window.location.origin : ''}/api/v1/lti/jwks.json
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={BUTTON_CLASS} onClick={() => void download('/lti/tool-config', 'lti-tool-config.json')}>
                  下載工具設定 JSON
                </button>
                <button type="button" className={PRIMARY_BUTTON_CLASS} disabled={busy !== null || loading} onClick={() => void rotateLtiKey()}>
                  新增 next 金鑰
                </button>
              </div>
              <ul className="mt-3 grid gap-2">
                {ltiKeys.map((key) => (
                  <li key={key.id} className="rounded-xl border border-border-subtle p-3 text-sm">
                    <p className="break-all font-semibold">kid：{key.kid}</p>
                    <p className="text-text-secondary">
                      狀態：{key.status === 'active' ? '使用中（active）' : key.status === 'next' ? '待推廣（next）' : '已停用（retired）'}・{key.alg}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {key.status === 'next' ? (
                        <button type="button" className={BUTTON_CLASS} disabled={busy !== null || loading} onClick={() => void promoteLtiKey(key.id)}>
                          推廣為 active
                        </button>
                      ) : null}
                      {key.status === 'next' ? (
                        <button
                          type="button"
                          className={DANGER_BUTTON_CLASS}
                          disabled={busy !== null || loading}
                          onClick={() => {
                            if (!window.confirm('確定要捨棄這把 next 金鑰？捨棄後此金鑰無法再使用。')) return;
                            void retireLtiKey(key.id);
                          }}
                        >
                          捨棄 next 金鑰
                        </button>
                      ) : null}
                    </div>
                  </li>
                ))}
                {ltiKeys.length === 0 ? <li className="text-body text-text-secondary">尚未建立工具金鑰；可先新增 next 金鑰或由 Deep Linking 自動建立。</li> : null}
              </ul>
            </Card>
            <Card>
              <h2 className="text-xl font-bold">Moodle／Canvas 平台註冊</h2>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <label className="grid gap-1 font-semibold">
                  平台名稱
                  <input className={INPUT_CLASS} value={ltiName} onChange={(event) => setLtiName(event.target.value)} />
                </label>
                <label className="grid gap-1 font-semibold">
                  Issuer
                  <input className={INPUT_CLASS} value={ltiIssuer} onChange={(event) => setLtiIssuer(event.target.value)} placeholder="https://moodle.school.edu.tw" />
                </label>
                <label className="grid gap-1 font-semibold">
                  Client ID
                  <input className={INPUT_CLASS} value={ltiClientId} onChange={(event) => setLtiClientId(event.target.value)} />
                </label>
                <label className="grid gap-1 font-semibold">
                  Deployment ID
                  <input className={INPUT_CLASS} value={ltiDeploymentId} onChange={(event) => setLtiDeploymentId(event.target.value)} />
                </label>
                <label className="grid gap-1 font-semibold">
                  Auth Login URL
                  <input className={INPUT_CLASS} value={ltiAuthLoginUrl} onChange={(event) => setLtiAuthLoginUrl(event.target.value)} />
                </label>
                <label className="grid gap-1 font-semibold">
                  Auth Token URL
                  <input className={INPUT_CLASS} value={ltiAuthTokenUrl} onChange={(event) => setLtiAuthTokenUrl(event.target.value)} />
                </label>
                <label className="grid gap-1 font-semibold">
                  Keyset URL
                  <input className={INPUT_CLASS} value={ltiKeysetUrl} onChange={(event) => setLtiKeysetUrl(event.target.value)} />
                </label>
                <label className="grid gap-1 font-semibold">
                  預設啟動模式
                  <select className={INPUT_CLASS} value={ltiLaunchMode} onChange={(event) => setLtiLaunchMode(event.target.value as 'new_tab' | 'iframe')}>
                    <option value="new_tab">新分頁（預設）</option>
                    <option value="iframe">iframe（儲存橋接）</option>
                  </select>
                </label>
              </div>
              <div className="mt-3">
                <button
                  type="button"
                  className={PRIMARY_BUTTON_CLASS}
                  disabled={busy !== null || !ltiName.trim() || !ltiIssuer.trim() || !ltiClientId.trim() || !ltiDeploymentId.trim() || !ltiAuthLoginUrl.trim() || !ltiAuthTokenUrl.trim() || !ltiKeysetUrl.trim()}
                  onClick={() => void createLtiPlatform()}
                >
                  建立 LTI 平台
                </button>
              </div>
              <ul className="mt-3 grid gap-2">
                {ltiPlatforms.map((platform) => (
                  <li key={platform.id} className="rounded-xl border border-border-subtle p-3 text-sm">
                    <p className="font-bold">{platform.name}</p>
                    <p className="break-all text-text-secondary">Issuer：{platform.issuer}・Client：{platform.clientId}</p>
                    <p className="text-text-secondary">啟動模式：{platform.defaultLaunchMode === 'new_tab' ? '新分頁' : 'iframe'}</p>
                  </li>
                ))}
                {ltiPlatforms.length === 0 ? <li className="text-body text-text-secondary">尚未註冊 LTI 平台。</li> : null}
              </ul>
            </Card>
            <Card>
              <h2 className="text-xl font-bold">Deep Linking／AGS／NRPS 測試操作</h2>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <label className="grid gap-1 font-semibold">
                  LTI 資源連結 ID
                  <input className={INPUT_CLASS} value={ltiResourceLinkId} onChange={(event) => setLtiResourceLinkId(event.target.value)} />
                </label>
                <label className="grid gap-1 font-semibold">
                  作業 ID（AGS）
                  <input className={INPUT_CLASS} value={ltiAssignmentId} onChange={(event) => setLtiAssignmentId(event.target.value)} />
                </label>
                <label className="grid gap-1 font-semibold">
                  班級（NRPS 匯入）
                  <input className={INPUT_CLASS} value={ltiCourseId} onChange={(event) => setLtiCourseId(event.target.value)} />
                </label>
                <label className="grid gap-1 font-semibold">
                  Deep Linking 回傳 URL
                  <input className={INPUT_CLASS} value={ltiReturnUrl} onChange={(event) => setLtiReturnUrl(event.target.value)} />
                </label>
                <label className="grid gap-1 font-semibold">
                  Deep Linking 教案 ID
                  <input className={INPUT_CLASS} value={ltiLessonId} onChange={(event) => setLtiLessonId(event.target.value)} />
                </label>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={PRIMARY_BUTTON_CLASS} disabled={busy !== null || loading || !ltiResourceLinkId.trim()} onClick={() => void syncLtiAgs()}>
                  AGS 同步已發布成績
                </button>
                <button type="button" className={BUTTON_CLASS} disabled={busy !== null || loading || !ltiResourceLinkId.trim()} onClick={() => void previewLtiNrps()}>
                  NRPS 預覽名冊
                </button>
                <button type="button" className={BUTTON_CLASS} disabled={busy !== null || loading || !ltiResourceLinkId.trim()} onClick={() => void importLtiNrps()}>
                  NRPS 冪等匯入
                </button>
                <button type="button" className={BUTTON_CLASS} disabled={busy !== null || loading} onClick={() => void signLtiDeepLink()}>
                  簽發 Deep Linking 回應
                </button>
              </div>
              {ltiNrpsPreview ? (
                <div className="mt-3 rounded-xl border border-border-subtle bg-surface-canvas p-3 text-body">
                  <p className="font-bold">NRPS 預覽：{String(ltiNrpsPreview.total ?? 0)} 位成員（{String(ltiNrpsPreview.pages ?? 0)} 頁）</p>
                </div>
              ) : null}
              {ltiDeepLinkJwt ? (
                <p className="mt-3 break-all rounded-xl border border-border-subtle bg-surface-canvas p-3 text-xs">Deep Linking JWT：{ltiDeepLinkJwt.slice(0, 120)}…</p>
              ) : null}
              <h3 className="mt-4 font-bold">AGS 同步紀錄</h3>
              <ul className="mt-2 grid gap-2 text-sm">
                {ltiLogs.map((log, index) => (
                  <li key={String(log.id ?? index)} className="rounded-xl border border-border-subtle p-2">
                    {String(log.status ?? '')}・分數 {String(log.scoreGiven ?? '')}/{String(log.scoreMaximum ?? '')}
                  </li>
                ))}
                {ltiLogs.length === 0 ? <li className="text-body text-text-secondary">尚無 AGS 同步紀錄。</li> : null}
              </ul>
            </Card>
          </section>
        ) : null}

        {activeTab === 'oneroster' ? (
          <section id="panel-oneroster" role="tabpanel" aria-labelledby="tab-oneroster" aria-label="OneRoster 1.1 標準" className="grid gap-4">
            <Card>
              <h2 className="text-xl font-bold">OneRoster 1.1 CSV 匯入</h2>
              <p className="mt-1 text-body text-text-secondary">
                支援 users.csv／classes.csv／enrollments.csv 單檔或 ZIP；以 sourcedId 冪等對應，重跑不重複建帳或修課。
              </p>
              <div className="mt-3 grid gap-3">
                <label className="grid gap-1 font-semibold">
                  OneRoster ZIP 封裝
                  <input
                    type="file"
                    accept=".zip,application/zip"
                    className={`${INPUT_CLASS} py-2`}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void handleOneRosterZip(file);
                    }}
                  />
                </label>
                {orZipName ? <p className="text-sm text-text-secondary">已選擇：{orZipName}</p> : null}
                <label className="grid gap-1 font-semibold">
                  users.csv
                  <textarea className="min-h-24 w-full rounded-xl border border-border-subtle bg-surface-canvas p-3" value={orUsers} onChange={(event) => { setOrUsers(event.target.value); setOrZipBase64(null); }} />
                </label>
                <label className="grid gap-1 font-semibold">
                  classes.csv
                  <textarea className="min-h-24 w-full rounded-xl border border-border-subtle bg-surface-canvas p-3" value={orClasses} onChange={(event) => { setOrClasses(event.target.value); setOrZipBase64(null); }} />
                </label>
                <label className="grid gap-1 font-semibold">
                  enrollments.csv
                  <textarea className="min-h-24 w-full rounded-xl border border-border-subtle bg-surface-canvas p-3" value={orEnrollments} onChange={(event) => { setOrEnrollments(event.target.value); setOrZipBase64(null); }} />
                </label>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={BUTTON_CLASS} disabled={busy !== null || (!orZipBase64 && !orUsers.trim() && !orClasses.trim() && !orEnrollments.trim())} onClick={() => void previewOneRoster()}>
                  預覽 OneRoster
                </button>
                <button type="button" className={PRIMARY_BUTTON_CLASS} disabled={busy !== null || !orPreview} onClick={() => void applyOneRoster()}>
                  確認套用 OneRoster
                </button>
              </div>
              {orPreview ? (
                <div className="mt-3 rounded-xl border border-border-subtle bg-surface-canvas p-3 text-body">
                  <p className="font-bold">OneRoster 預覽結果</p>
                  <p>使用者 {String(orPreview.users ?? 0)}、班級 {String(orPreview.classes ?? 0)}、修課 {String(orPreview.enrollments ?? 0)}</p>
                  <p>預估新增帳號 {String(orPreview.estimatedNewUsers ?? 0)}、更新 {String(orPreview.estimatedUpdatedUsers ?? 0)}、班級 {String(orPreview.estimatedNewCourses ?? 0)}、修課 {String(orPreview.estimatedNewEnrollments ?? 0)}</p>
                </div>
              ) : null}
            </Card>
            <Card>
              <h2 className="text-xl font-bold">OneRoster 標準成績檔下載</h2>
              <p className="mt-1 text-body text-text-secondary">
                lineItems.csv／results.csv 僅包含教師已統一發布（published）的成績，含公式注入中和與 BOM 選項。
              </p>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <label className="grid gap-1 font-semibold">
                  班級
                  <select className={INPUT_CLASS} value={orCourseId} onChange={(event) => setOrCourseId(event.target.value)}>
                    <option value="">請選擇</option>
                    {courses.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
                  </select>
                </label>
              </div>
              <div className="mt-3">
                <button type="button" className={PRIMARY_BUTTON_CLASS} disabled={!orCourseId} onClick={() => void download(`/integrations/oneroster/export?courseId=${orCourseId}&bom=1`, 'oneroster-export.zip')}>
                  下載 OneRoster ZIP
                </button>
              </div>
            </Card>
          </section>
        ) : null}

        {activeTab === 'roster' ? (
          <section id="panel-roster" role="tabpanel" aria-labelledby="tab-roster" aria-label="校務名冊與成績" className="grid gap-4">
            <Card>
              <h2 className="text-xl font-bold">智慧名冊匯入</h2>
              <p className="mt-1 text-body text-text-secondary">
                貼上 Excel 複製的 TSV，或上傳 UTF-8／Big5 CSV；先預覽再確認套用，重複套用不會重複建立帳號或修課。
              </p>
              <div className="mt-3 grid gap-3">
                <label className="grid gap-1 font-semibold">
                  名冊檔案（UTF-8／Big5 CSV、TSV）
                  <input
                    type="file"
                    accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
                    className={`${INPUT_CLASS} py-2`}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void handleFile(file);
                    }}
                  />
                </label>
                {rosterFileName ? (
                  <p className="text-sm text-text-secondary">已選擇：{rosterFileName}</p>
                ) : null}
                <label className="grid gap-1 font-semibold">
                  或貼上名冊（第一列為欄位：班級、座號、學號、姓名、帳號／Email、角色）
                  <textarea
                    className="min-h-36 w-full rounded-xl border border-border-subtle bg-surface-canvas p-3 text-text-primary"
                    value={rosterText}
                    onChange={(event) => {
                      setRosterText(event.target.value);
                      setRosterBase64(null);
                      setRosterFileName(null);
                      setRosterPreview(null);
                    }}
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={BUTTON_CLASS}
                    disabled={busy !== null || (!rosterText.trim() && !rosterBase64)}
                    onClick={() => void previewRoster()}
                  >
                    預覽名冊
                  </button>
                  <button
                    type="button"
                    className={PRIMARY_BUTTON_CLASS}
                    disabled={busy !== null || !rosterPreview}
                    onClick={() => void applyRoster()}
                  >
                    確認套用
                  </button>
                </div>
                {rosterPreview ? (
                  <div className="rounded-xl border border-border-subtle bg-surface-canvas p-3 text-body">
                    <p className="font-bold">預覽結果</p>
                    <p>
                      辨識欄位：{rosterPreview.detectedColumns.join('、') || '無'}；有效 {rosterPreview.validRows}／{rosterPreview.totalRows} 筆（{rosterPreview.encodingUsed.toUpperCase()}）
                    </p>
                    <p>
                      預估新增帳號 {rosterPreview.estimatedNewUsers}、更新 {rosterPreview.estimatedUpdatedUsers}、新增班級 {rosterPreview.estimatedNewCourses}、新增修課 {rosterPreview.estimatedNewEnrollments}
                    </p>
                    {rosterPreview.warnings.length > 0 ? (
                      <ul className="mt-2 list-disc pl-5 text-text-secondary">
                        {rosterPreview.warnings.slice(0, 10).map((warning, index) => (
                          <li key={`${warning.row}-${warning.field}-${index}`}>第 {warning.row} 列：{warning.message}</li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </Card>
            <Card>
              <h2 className="text-xl font-bold">防亂碼成績匯出與整班封包</h2>
              <p className="mt-1 text-body text-text-secondary">
                僅匯出教師已統一發布（published）的成績；draft／returned／未發布分數不會出現在下載檔案。
              </p>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <label className="grid gap-1 font-semibold">
                  班級
                  <select
                    className={INPUT_CLASS}
                    value={gradeCourseId}
                    onChange={(event) => setGradeCourseId(event.target.value)}
                  >
                    <option value="">請選擇班級</option>
                    {courses.map((course) => (
                      <option key={course.id} value={course.id}>{course.name}</option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 font-semibold">
                  匯出模式
                  <select
                    className={INPUT_CLASS}
                    value={gradeMode}
                    onChange={(event) => setGradeMode(event.target.value as 'quanyi' | 'xinhe' | 'standard')}
                  >
                    <option value="quanyi">全誼相容（依座號排序、純分數）</option>
                    <option value="xinhe">欣河相容（依座號排序、純分數）</option>
                    <option value="standard">標準（含學生編號與 Email）</option>
                  </select>
                </label>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  className={BUTTON_CLASS}
                  disabled={!gradeCourseId}
                  onClick={() => void download(`/integrations/courses/${gradeCourseId}/grades/export?format=csv&mode=${gradeMode}`, 'grades.csv')}
                >
                  下載 UTF-8 BOM CSV
                </button>
                <button
                  type="button"
                  className={BUTTON_CLASS}
                  disabled={!gradeCourseId}
                  onClick={() => void download(`/integrations/courses/${gradeCourseId}/grades/export?format=xlsx&mode=${gradeMode}`, 'grades.xlsx')}
                >
                  下載 XLSX
                </button>
                <button
                  type="button"
                  className={PRIMARY_BUTTON_CLASS}
                  disabled={!gradeCourseId}
                  onClick={() => void download(`/integrations/courses/${gradeCourseId}/archive.zip`, 'class-archive.zip')}
                >
                  下載整班 ZIP 封包
                </button>
              </div>
            </Card>
          </section>
        ) : null}

        {activeTab === 'xapi' ? (
          <section id="panel-xapi" role="tabpanel" aria-labelledby="tab-xapi" aria-label="學習紀錄（xAPI／PADS）" className="grid gap-4">
            <Card>
              <h2 className="text-xl font-bold">xAPI LRS 端點</h2>
              <p className="mt-1 text-body text-text-secondary">
                支援 xAPI 1.0.3 預設與 2.0.0 切換；PADS Profile 使用去識別化 Actor 與 108 課綱 alignment extension。
              </p>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <label className="grid gap-1 font-semibold">
                  端點名稱
                  <input className={INPUT_CLASS} value={xapiName} onChange={(event) => setXapiName(event.target.value)} />
                </label>
                <label className="grid gap-1 font-semibold">
                  LRS URL
                  <input className={INPUT_CLASS} value={xapiUrl} onChange={(event) => setXapiUrl(event.target.value)} placeholder="https://lrs.example.edu/xapi" />
                </label>
                <label className="grid gap-1 font-semibold">
                  xAPI 版本
                  <select className={INPUT_CLASS} value={xapiVersion} onChange={(event) => setXapiVersion(event.target.value as '1.0.3' | '2.0.0')}>
                    <option value="1.0.3">1.0.3（預設）</option>
                    <option value="2.0.0">2.0.0</option>
                  </select>
                </label>
                <label className="grid gap-1 font-semibold">
                  Bearer Token（選填，加密儲存）
                  <input className={INPUT_CLASS} type="password" value={xapiToken} onChange={(event) => setXapiToken(event.target.value)} />
                </label>
              </div>
              <div className="mt-3">
                <button
                  type="button"
                  className={PRIMARY_BUTTON_CLASS}
                  disabled={busy !== null || !xapiName.trim() || !xapiUrl.trim()}
                  onClick={() => void createXapiEndpoint()}
                >
                  建立 LRS 端點
                </button>
              </div>
              <ul className="mt-3 grid gap-2">
                {xapiEndpoints.map((endpoint) => (
                  <li key={endpoint.id} className="rounded-xl border border-border-subtle p-3 text-body">
                    <p className="font-bold">{endpoint.name}</p>
                    <p className="text-text-secondary">版本 {String(endpoint.config.xapiVersion ?? '1.0.3')}；{endpoint.hasCredentials ? '已設定加密憑證' : '未設定憑證'}</p>
                  </li>
                ))}
                {xapiEndpoints.length === 0 ? <li className="text-body text-text-secondary">尚未建立 xAPI LRS 端點。</li> : null}
              </ul>
            </Card>
            <Card>
              <h2 className="text-xl font-bold">離線匯出與即時推送</h2>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <label className="grid gap-1 font-semibold">
                  LRS 端點
                  <select className={INPUT_CLASS} value={pushEndpointId} onChange={(event) => setPushEndpointId(event.target.value)}>
                    <option value="">請選擇</option>
                    {xapiEndpoints.map((endpoint) => <option key={endpoint.id} value={endpoint.id}>{endpoint.name}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 font-semibold">
                  班級
                  <select className={INPUT_CLASS} value={pushCourseId} onChange={(event) => setPushCourseId(event.target.value)}>
                    <option value="">請選擇</option>
                    {courses.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
                  </select>
                </label>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={PRIMARY_BUTTON_CLASS} disabled={busy !== null || !pushEndpointId || !pushCourseId} onClick={() => void pushXapi()}>
                  推送已發布成績至 LRS
                </button>
                <button type="button" className={BUTTON_CLASS} disabled={!pushCourseId} onClick={() => void download(`/integrations/xapi/export?format=json&courseId=${pushCourseId}`, 'pads-statements.json')}>
                  離線下載 JSON
                </button>
                <button type="button" className={BUTTON_CLASS} disabled={!pushCourseId} onClick={() => void download(`/integrations/xapi/export?format=ndjson&courseId=${pushCourseId}`, 'pads-statements.ndjson')}>
                  離線下載 NDJSON
                </button>
              </div>
              <h3 className="mt-4 font-bold">最近交付紀錄</h3>
              <ul className="mt-2 grid gap-2">
                {deliveries.filter((log) => log.deliveryKind === 'xapi_statement').slice(0, 10).map((log) => (
                  <li key={log.id} className="rounded-xl border border-border-subtle p-3 text-sm">
                    {deliveryStatusLabel(log.status)}・嘗試 {log.attemptCount} 次・{formatTime(log.createdAt)}
                    {log.errorMessage ? <span className="block text-text-secondary">{log.errorMessage}</span> : null}
                  </li>
                ))}
              </ul>
            </Card>
          </section>
        ) : null}

        {activeTab === 'byos' ? (
          <section id="panel-byos" role="tabpanel" aria-labelledby="tab-byos" aria-label="校本儲存歸檔（BYOS）" className="grid gap-4">
            <Card>
              <h2 className="text-xl font-bold">BYOS 端點設定</h2>
              <p className="mt-1 text-body text-text-secondary">
                支援校內 NAS 的 S3 相容與 WebDAV，以及選配 Google Drive（限 drive.file 免 CASA 範圍）與 OneDrive（適合固定網域託管版或縣市管理員核准 tenant）；雲端硬碟預設安全停用。
              </p>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <label className="grid gap-1 font-semibold">
                  類型
                  <select className={INPUT_CLASS} value={byosKind} onChange={(event) => setByosKind(event.target.value as 'byos_s3' | 'byos_webdav' | 'byos_google_drive' | 'byos_onedrive')}>
                    <option value="byos_s3">S3 相容（NAS／MinIO）</option>
                    <option value="byos_webdav">WebDAV（Synology／QNAP）</option>
                    <option value="byos_google_drive">Google Drive（drive.file）</option>
                    <option value="byos_onedrive">OneDrive（Graph）</option>
                  </select>
                </label>
                <label className="grid gap-1 font-semibold">
                  端點名稱
                  <input className={INPUT_CLASS} value={byosName} onChange={(event) => setByosName(event.target.value)} />
                </label>
                {byosKind === 'byos_s3' || byosKind === 'byos_webdav' ? (
                  <>
                    <label className="grid gap-1 font-semibold">
                      {byosKind === 'byos_s3' ? 'S3 Endpoint URL' : 'WebDAV Base URL'}
                      <input className={INPUT_CLASS} value={byosEndpoint} onChange={(event) => setByosEndpoint(event.target.value)} />
                    </label>
                    {byosKind === 'byos_s3' ? (
                      <label className="grid gap-1 font-semibold">
                        Bucket
                        <input className={INPUT_CLASS} value={byosBucket} onChange={(event) => setByosBucket(event.target.value)} />
                      </label>
                    ) : null}
                    <label className="grid gap-1 font-semibold">
                      {byosKind === 'byos_s3' ? 'Prefix' : 'Root Path'}
                      <input className={INPUT_CLASS} value={byosPrefix} onChange={(event) => setByosPrefix(event.target.value)} />
                    </label>
                    {byosKind === 'byos_s3' ? (
                      <>
                        <label className="grid gap-1 font-semibold">
                          Access Key ID（加密儲存）
                          <input className={INPUT_CLASS} value={byosAccessKey} onChange={(event) => setByosAccessKey(event.target.value)} />
                        </label>
                        <label className="grid gap-1 font-semibold">
                          Secret Access Key（加密儲存）
                          <input className={INPUT_CLASS} type="password" value={byosSecretKey} onChange={(event) => setByosSecretKey(event.target.value)} />
                        </label>
                      </>
                    ) : (
                      <>
                        <label className="grid gap-1 font-semibold">
                          Bearer Token（或改用帳密，皆加密儲存）
                          <input className={INPUT_CLASS} type="password" value={byosBearerToken} onChange={(event) => setByosBearerToken(event.target.value)} />
                        </label>
                        <label className="grid gap-1 font-semibold">
                          帳號
                          <input className={INPUT_CLASS} value={byosUsername} onChange={(event) => setByosUsername(event.target.value)} />
                        </label>
                        <label className="grid gap-1 font-semibold">
                          密碼
                          <input className={INPUT_CLASS} type="password" value={byosPassword} onChange={(event) => setByosPassword(event.target.value)} />
                        </label>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <label className="grid gap-1 font-semibold">
                      API Base URL（選填，測試／私有雲用）
                      <input className={INPUT_CLASS} value={byosApiBaseUrl} onChange={(event) => setByosApiBaseUrl(event.target.value)} />
                    </label>
                    {byosKind === 'byos_google_drive' ? (
                      <label className="grid gap-1 font-semibold">
                        Folder ID
                        <input className={INPUT_CLASS} value={byosFolderId} onChange={(event) => setByosFolderId(event.target.value)} />
                      </label>
                    ) : (
                      <label className="grid gap-1 font-semibold">
                        Drive ID（選填，預設 /me/drive）
                        <input className={INPUT_CLASS} value={byosDriveId} onChange={(event) => setByosDriveId(event.target.value)} />
                      </label>
                    )}
                    <label className="grid gap-1 font-semibold">
                      Access Token（加密儲存）
                      <input className={INPUT_CLASS} type="password" value={byosAccessToken} onChange={(event) => setByosAccessToken(event.target.value)} />
                    </label>
                  </>
                )}
              </div>
              <label className="mt-3 flex min-h-12 items-center gap-2 font-semibold">
                <input type="checkbox" className="h-5 w-5" checked={byosPurge} onChange={(event) => setByosPurge(event.target.checked)} />
                歸檔驗真成功後清理平台暫存（失敗時絕不刪除原檔）
              </label>
              <div className="mt-3">
                <button
                  type="button"
                  className={PRIMARY_BUTTON_CLASS}
                  disabled={busy !== null || !byosName.trim() || ((byosKind === 'byos_s3' || byosKind === 'byos_webdav') && !byosEndpoint.trim()) || (byosKind === 'byos_s3' && !byosBucket.trim()) || ((byosKind === 'byos_google_drive' || byosKind === 'byos_onedrive') && !byosAccessToken.trim())}
                  onClick={() => void createByosEndpoint()}
                >
                  建立 BYOS 端點
                </button>
              </div>
              <ul className="mt-3 grid gap-2">
                {byosEndpoints.map((endpoint) => (
                  <li key={endpoint.id} className="rounded-xl border border-border-subtle p-3 text-body">
                    <p className="font-bold">{endpoint.name}</p>
                    <p className="text-text-secondary">
                      {byosKindLabel(endpoint.kind)}；{endpoint.hasCredentials ? '已設定加密憑證' : '未設定憑證'}；{endpoint.purgeAfterArchive ? '歸檔後清理暫存' : '保留暫存'}
                    </p>
                  </li>
                ))}
                {byosEndpoints.length === 0 ? <li className="text-body text-text-secondary">尚未建立 BYOS 端點。</li> : null}
              </ul>
            </Card>
            <Card>
              <h2 className="text-xl font-bold">觸發歸檔與驗真收據</h2>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <label className="grid gap-1 font-semibold">
                  BYOS 端點
                  <select className={INPUT_CLASS} value={archiveEndpointId} onChange={(event) => setArchiveEndpointId(event.target.value)}>
                    <option value="">請選擇</option>
                    {byosEndpoints.map((endpoint) => <option key={endpoint.id} value={endpoint.id}>{endpoint.name}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 font-semibold">
                  班級
                  <select className={INPUT_CLASS} value={archiveCourseId} onChange={(event) => setArchiveCourseId(event.target.value)}>
                    <option value="">請選擇</option>
                    {courses.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
                  </select>
                </label>
              </div>
              <div className="mt-3">
                <button
                  type="button"
                  className={PRIMARY_BUTTON_CLASS}
                  disabled={busy !== null || !archiveEndpointId || !archiveCourseId}
                  onClick={() => void archiveByos()}
                >
                  歸檔並驗真 SHA-256
                </button>
              </div>
              <h3 className="mt-4 font-bold">歸檔收據</h3>
              <ul className="mt-2 grid gap-2">
                {deliveries.filter((log) => log.deliveryKind === 'byos_archive').slice(0, 10).map((log) => (
                  <li key={log.id} className="rounded-xl border border-border-subtle p-3 text-sm">
                    {deliveryStatusLabel(log.status)}・{log.remoteKey ?? '未命名'}・SHA-256 {log.payloadSha256?.slice(0, 16) ?? '—'}…・{formatTime(log.createdAt)}
                    {log.errorMessage ? <span className="block text-text-secondary">{log.errorMessage}</span> : null}
                  </li>
                ))}
                {deliveries.filter((log) => log.deliveryKind === 'byos_archive').length === 0 ? (
                  <li className="text-body text-text-secondary">尚無歸檔收據。</li>
                ) : null}
              </ul>
            </Card>
          </section>
        ) : null}
          </>
        )}
      </div>
    </RoleShell>
  );
}
