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

type TabKey = 'oidc' | 'roster' | 'xapi' | 'byos';

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'oidc', label: '教育雲與單一登入' },
  { key: 'roster', label: '校務名冊與成績' },
  { key: 'xapi', label: '學習紀錄（xAPI／PADS）' },
  { key: 'byos', label: '校本儲存歸檔（BYOS）' },
];

const INPUT_CLASS =
  'min-h-12 w-full rounded-xl border border-border-subtle bg-surface-canvas px-3 text-text-primary';
const BUTTON_CLASS =
  'inline-flex min-h-12 items-center justify-center rounded-xl border border-border-subtle bg-surface-panel px-4 font-semibold text-text-primary hover:bg-surface-canvas disabled:opacity-50 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary';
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

  const [byosKind, setByosKind] = useState<'byos_s3' | 'byos_webdav'>('byos_s3');
  const [byosName, setByosName] = useState('');
  const [byosEndpoint, setByosEndpoint] = useState('');
  const [byosBucket, setByosBucket] = useState('');
  const [byosPrefix, setByosPrefix] = useState('archive');
  const [byosAccessKey, setByosAccessKey] = useState('');
  const [byosSecretKey, setByosSecretKey] = useState('');
  const [byosUsername, setByosUsername] = useState('');
  const [byosPassword, setByosPassword] = useState('');
  const [byosBearerToken, setByosBearerToken] = useState('');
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
      const [status, endpointResult, deliveryResult, courseResult] = await Promise.all([
        apiClient.getIntegrationOidcStatus(token),
        apiClient.listIntegrationEndpoints(token),
        apiClient.listIntegrationDeliveries(token),
        apiClient.listCourses(token),
      ]);
      setOidcStatus(status);
      setEndpoints(endpointResult.endpoints);
      setDeliveries(deliveryResult.logs);
      setCourses(courseResult);
      const firstCourse = courseResult[0]?.id ?? '';
      setGradeCourseId((current) => current || firstCourse);
      setPushCourseId((current) => current || firstCourse);
      setArchiveCourseId((current) => current || firstCourse);
      const xapiEndpoints = endpointResult.endpoints.filter((endpoint) => endpoint.kind === 'xapi_lrs');
      const byosEndpoints = endpointResult.endpoints.filter(
        (endpoint) => endpoint.kind === 'byos_s3' || endpoint.kind === 'byos_webdav',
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
    () => endpoints.filter((endpoint) => endpoint.kind === 'byos_s3' || endpoint.kind === 'byos_webdav'),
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
          : { baseUrl: byosEndpoint.trim(), rootPath: byosPrefix.trim() || undefined };
      const credentials: Record<string, string> =
        byosKind === 'byos_s3'
          ? { accessKeyId: byosAccessKey.trim(), secretAccessKey: byosSecretKey.trim() }
          : byosBearerToken.trim()
            ? { bearerToken: byosBearerToken.trim() }
            : { username: byosUsername.trim(), password: byosPassword };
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
        ) : null}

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
                支援校內 NAS 的 S3 相容與 WebDAV；Google Drive／OneDrive 將於下一切片作為選配外掛加入。
              </p>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <label className="grid gap-1 font-semibold">
                  類型
                  <select className={INPUT_CLASS} value={byosKind} onChange={(event) => setByosKind(event.target.value as 'byos_s3' | 'byos_webdav')}>
                    <option value="byos_s3">S3 相容（NAS／MinIO／Garage／R2）</option>
                    <option value="byos_webdav">WebDAV（Synology／QNAP NAS）</option>
                  </select>
                </label>
                <label className="grid gap-1 font-semibold">
                  端點名稱
                  <input className={INPUT_CLASS} value={byosName} onChange={(event) => setByosName(event.target.value)} />
                </label>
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
              </div>
              <label className="mt-3 flex min-h-12 items-center gap-2 font-semibold">
                <input type="checkbox" className="h-5 w-5" checked={byosPurge} onChange={(event) => setByosPurge(event.target.checked)} />
                歸檔驗真成功後清理平台暫存（失敗時絕不刪除原檔）
              </label>
              <div className="mt-3">
                <button
                  type="button"
                  className={PRIMARY_BUTTON_CLASS}
                  disabled={busy !== null || !byosName.trim() || !byosEndpoint.trim() || (byosKind === 'byos_s3' && !byosBucket.trim())}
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
                      {endpoint.kind === 'byos_s3' ? 'S3 相容' : 'WebDAV'}；{endpoint.hasCredentials ? '已設定加密憑證' : '未設定憑證'}；{endpoint.purgeAfterArchive ? '歸檔後清理暫存' : '保留暫存'}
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
      </div>
    </RoleShell>
  );
}
