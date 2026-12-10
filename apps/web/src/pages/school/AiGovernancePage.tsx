import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type {
  AiAuditResponse,
  AiByokMetadata,
  AiTaskRegistryEntry,
} from '@comclass/contracts';
import {
  ApiRequestError,
  apiClient,
  clearToken,
  getErrorMessage,
  getToken,
} from '../../lib/api-client.js';
import { useAuth } from '../../lib/auth-context.js';
import { RoleShell } from '../../components/RoleShell.js';

const STAGE_LABELS: Record<string, string> = {
  elementary: '國小',
  junior: '國中',
  high: '高中',
};

const APPROVAL_LABELS: Record<string, string> = {
  approved: '已核准',
  pending: '待核准',
  blocked: '已封鎖',
};

const COST_TIER_LABELS: Record<string, string> = {
  low: '低成本',
  medium: '中成本',
  high: '高成本',
};

const DECISION_LABELS: Record<string, string> = {
  allowed: '放行',
  blocked: '攔截',
  flagged: '標記',
  unknown: '未標示',
};

const AUDIT_EVENT_LIMIT = 50;

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('zh-TW', { hour12: false });
}

function stageRange(entry: AiTaskRegistryEntry): string {
  const min = STAGE_LABELS[entry.minStage] ?? entry.minStage;
  const max = STAGE_LABELS[entry.maxStage] ?? entry.maxStage;
  return min === max ? min : `${min}～${max}`;
}

export function AiGovernancePage() {
  const toast = useToast();
  const navigate = useNavigate();
  const { user: me } = useAuth();
  const isSuperAdmin = me?.role === 'super_admin';

  const [keys, setKeys] = useState<AiByokMetadata[]>([]);
  const [registry, setRegistry] = useState<AiTaskRegistryEntry[]>([]);
  const [audit, setAudit] = useState<AiAuditResponse | null>(null);
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [byokError, setByokError] = useState<string | null>(null);
  const [registryError, setRegistryError] = useState<string | null>(null);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [apiKey, setApiKey] = useState('');

  /** 401 導回登入；403 顯示無權限；其餘以訊息呈現。 */
  const handleError = useCallback(
    (error: unknown, fallback: string): string => {
      if (error instanceof ApiRequestError) {
        if (error.status === 401) {
          clearToken();
          navigate('/login', { replace: true });
          return '登入已失效，請重新登入後再試。';
        }
        if (error.status === 403) {
          return '您沒有權限執行此操作。';
        }
        return error.message || fallback;
      }
      return getErrorMessage(error) || fallback;
    },
    [navigate],
  );

  const loadByok = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    try {
      const result = await apiClient.getByokKeys(token);
      setKeys(result.keys);
      setByokError(null);
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 503) {
        setByokError('平台尚未設定 BYOK 主密鑰，暫時無法管理自帶金鑰。');
        return;
      }
      setByokError(handleError(error, '載入金鑰失敗。'));
    }
  }, [handleError]);

  const loadRegistry = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    try {
      const result = await apiClient.getAiRegistry(token);
      setRegistry(result.entries);
      setRegistryError(null);
    } catch (error) {
      setRegistryError(handleError(error, '載入任務登錄失敗。'));
    }
  }, [handleError]);

  const loadAudit = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    try {
      const result = await apiClient.getAiAudit(AUDIT_EVENT_LIMIT, token);
      setAudit(result);
      setAuditError(null);
    } catch (error) {
      setAuditError(handleError(error, '載入稽核摘要失敗。'));
    }
  }, [handleError]);

  useEffect(() => {
    let cancelled = false;
    async function loadAll() {
      setLoading(true);
      await loadByok();
      if (isSuperAdmin) {
        await loadRegistry();
        await loadAudit();
      }
      if (!cancelled) setLoading(false);
    }
    void loadAll();
    return () => {
      cancelled = true;
    };
  }, [isSuperAdmin, loadAudit, loadByok, loadRegistry]);

  useEffect(() => {
    setNotesDraft(Object.fromEntries(registry.map((entry) => [entry.id, entry.notes ?? ''])));
  }, [registry]);

  const decisionCounts = useMemo(() => {
    const counts = audit?.summary.byDecision ?? {};
    return {
      allowed: counts['allowed'] ?? audit?.summary.allowed ?? 0,
      blocked: counts['blocked'] ?? audit?.summary.blocked ?? 0,
      flagged: counts['flagged'] ?? 0,
    };
  }, [audit]);

  async function createByokKey() {
    const token = getToken();
    if (!token) return;
    setBusy('byok-create');
    try {
      const created = await apiClient.createByokKey(
        { label: label.trim(), apiKey: apiKey.trim() },
        token,
      );
      setKeys((current) => [created, ...current]);
      setLabel('');
      setApiKey('');
      toast.show({
        title: '金鑰已建立',
        description: `指紋 ${created.fingerprint}（金鑰不會回傳，請自行保管）`,
        variant: 'success',
      });
    } catch (error) {
      const message =
        error instanceof ApiRequestError && error.status === 503
          ? '平台尚未設定 BYOK 主密鑰，暫時無法建立金鑰。'
          : handleError(error, '建立金鑰失敗。');
      setByokError(message);
      toast.show({ title: '建立金鑰失敗', description: message, variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function revokeByokKey(key: AiByokMetadata) {
    const token = getToken();
    if (!token) return;
    if (!window.confirm(`確定要撤銷金鑰「${key.label}」嗎？撤銷後無法復原。`)) return;
    setBusy(`byok-${key.id}`);
    try {
      const revoked = await apiClient.revokeByokKey(key.id, token);
      setKeys((current) => current.map((item) => (item.id === revoked.id ? revoked : item)));
      toast.show({ title: '金鑰已撤銷', description: `指紋 ${revoked.fingerprint}`, variant: 'success' });
    } catch (error) {
      const message = handleError(error, '撤銷金鑰失敗。');
      setByokError(message);
      toast.show({ title: '撤銷金鑰失敗', description: message, variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function patchRegistry(
    entry: AiTaskRegistryEntry,
    input: {
      enabled?: boolean;
      approvalStatus?: 'approved' | 'pending' | 'blocked';
      notes?: string | null;
    },
  ) {
    const token = getToken();
    if (!token) return;
    setBusy(`registry-${entry.id}`);
    try {
      const updated = await apiClient.patchAiRegistry(entry.id, input, token);
      setRegistry((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      toast.show({ title: '任務登錄已更新', description: updated.displayName, variant: 'success' });
    } catch (error) {
      const message = handleError(error, '更新任務登錄失敗。');
      setRegistryError(message);
      toast.show({ title: '更新任務登錄失敗', description: message, variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  return (
    <RoleShell>
      <div className="grid gap-4">
        <GlassPanel className="rounded-3xl p-6">
          <p className="text-sm font-bold text-accent-primary">AI 治理</p>
          <h1 className="mt-1 text-3xl font-bold">BYOK、任務登錄與稽核摘要</h1>
          <p className="mt-2 text-sm text-text-secondary">
            本頁只顯示治理必要欄位：金鑰僅顯示指紋，稽核事件不含學生訊息、提示詞或金鑰內容。
          </p>
        </GlassPanel>

        <GlassPanel className="rounded-2xl p-5">
          <h2 className="text-xl font-bold">BYOK 金鑰</h2>
          <p className="mt-1 text-sm text-text-secondary">
            只顯示指紋，金鑰不會回傳。建立後請自行保管原始金鑰，遺失時只能重新輸入。
          </p>
          {byokError ? (
            <p className="mt-3 rounded-xl bg-surface-panel p-3 text-sm text-accent-warn">{byokError}</p>
          ) : null}
          <form
            className="mt-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] md:items-end"
            onSubmit={(event) => {
              event.preventDefault();
              void createByokKey();
            }}
          >
            <label className="grid gap-1 text-sm font-semibold">
              金鑰標籤
              <input
                className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                maxLength={60}
                required
              />
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              金鑰內容
              <input
                type="password"
                className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                autoComplete="off"
                required
              />
            </label>
            <Button type="submit" disabled={busy === 'byok-create' || !label.trim() || !apiKey.trim()}>
              {busy === 'byok-create' ? '建立中…' : '新增金鑰'}
            </Button>
          </form>
          <div className="mt-4 grid gap-2">
            {keys.length === 0 && !loading ? (
              <p className="rounded-xl bg-surface-panel p-3 text-sm text-text-secondary">
                尚未建立任何 BYOK 金鑰。
              </p>
            ) : null}
            {keys.map((key) => (
              <div
                key={key.id}
                className="grid gap-2 rounded-xl bg-surface-panel p-3 md:grid-cols-[1fr_auto_auto] md:items-center"
              >
                <div>
                  <p className="font-semibold">{key.label}</p>
                  <p className="text-sm text-text-secondary">
                    指紋 {key.fingerprint} · {key.status === 'active' ? '使用中' : '已撤銷'} · 建立於{' '}
                    {formatTime(key.createdAt)}
                  </p>
                </div>
                <span className="text-sm text-text-secondary">
                  {key.status === 'active' ? '有效' : '已失效'}
                </span>
                {key.status === 'active' ? (
                  <Button
                    variant="danger"
                    disabled={busy === `byok-${key.id}`}
                    onClick={() => void revokeByokKey(key)}
                  >
                    撤銷
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        </GlassPanel>

        {isSuperAdmin ? (
          <GlassPanel className="rounded-2xl p-5">
            <h2 className="text-xl font-bold">Task Registry</h2>
            <p className="mt-1 text-sm text-text-secondary">
              平台層級的任務登錄表：只有「啟用且已核准」且學段符合的模型才會被路由使用。
            </p>
            {registryError ? (
              <p className="mt-3 rounded-xl bg-surface-panel p-3 text-sm text-accent-warn">{registryError}</p>
            ) : null}
            {registry.length === 0 && !loading ? (
              <p className="mt-3 rounded-xl bg-surface-panel p-3 text-sm text-text-secondary">
                目前沒有任何任務登錄列。
              </p>
            ) : null}
            {registry.length > 0 ? (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="text-text-secondary">
                      <th scope="col" className="py-2 pr-3">任務</th>
                      <th scope="col" className="py-2 pr-3">供應商／模型</th>
                      <th scope="col" className="py-2 pr-3">顯示名稱</th>
                      <th scope="col" className="py-2 pr-3">適用學段</th>
                      <th scope="col" className="py-2 pr-3">啟用</th>
                      <th scope="col" className="py-2 pr-3">核准狀態</th>
                      <th scope="col" className="py-2 pr-3">成本級距</th>
                      <th scope="col" className="py-2 pr-3">備註</th>
                    </tr>
                  </thead>
                  <tbody>
                    {registry.map((entry) => (
                      <tr key={entry.id} className="border-t border-border-subtle align-top">
                        <td className="py-2 pr-3 font-semibold">{entry.taskKey}</td>
                        <td className="py-2 pr-3">
                          {entry.provider}
                          <span className="block text-text-secondary">{entry.model}</span>
                        </td>
                        <td className="py-2 pr-3">{entry.displayName}</td>
                        <td className="py-2 pr-3">{stageRange(entry)}</td>
                        <td className="py-2 pr-3">
                          <label className="flex min-h-12 items-center gap-2">
                            <input
                              type="checkbox"
                              className="h-6 w-6 accent-accent-primary"
                              checked={entry.enabled}
                              disabled={busy === `registry-${entry.id}`}
                              onChange={(event) =>
                                void patchRegistry(entry, { enabled: event.target.checked })
                              }
                            />
                            <span className="text-text-secondary">
                              {entry.enabled ? '已啟用' : '已停用'}
                            </span>
                          </label>
                        </td>
                        <td className="py-2 pr-3">
                          <select
                            className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                            value={entry.approvalStatus}
                            disabled={busy === `registry-${entry.id}`}
                            onChange={(event) =>
                              void patchRegistry(entry, {
                                approvalStatus: event.target.value as
                                  | 'approved'
                                  | 'pending'
                                  | 'blocked',
                              })
                            }
                          >
                            <option value="approved">{APPROVAL_LABELS['approved']}</option>
                            <option value="pending">{APPROVAL_LABELS['pending']}</option>
                            <option value="blocked">{APPROVAL_LABELS['blocked']}</option>
                          </select>
                        </td>
                        <td className="py-2 pr-3">{COST_TIER_LABELS[entry.costTier] ?? entry.costTier}</td>
                        <td className="py-2 pr-3">
                          <div className="flex gap-2">
                            <input
                              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                              value={notesDraft[entry.id] ?? ''}
                              onChange={(event) =>
                                setNotesDraft((current) => ({
                                  ...current,
                                  [entry.id]: event.target.value,
                                }))
                              }
                              aria-label={`${entry.displayName} 備註`}
                            />
                            <Button
                              variant="secondary"
                              disabled={busy === `registry-${entry.id}`}
                              onClick={() =>
                                void patchRegistry(entry, { notes: notesDraft[entry.id] ?? '' })
                              }
                            >
                              儲存備註
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </GlassPanel>
        ) : null}

        {isSuperAdmin ? (
          <GlassPanel className="rounded-2xl p-5">
            <h2 className="text-xl font-bold">稽核摘要</h2>
            <p className="mt-1 text-sm text-text-secondary">
              僅顯示決策與原因，不含學生訊息、提示詞或輸出內容。摘要統計取近 7 天最近 500 筆。
            </p>
            {auditError ? (
              <p className="mt-3 rounded-xl bg-surface-panel p-3 text-sm text-accent-warn">{auditError}</p>
            ) : null}
            <div className="mt-3 grid gap-2 md:grid-cols-4">
              <div className="rounded-xl bg-surface-panel p-3">
                <p className="text-sm text-text-secondary">近 7 天事件</p>
                <p className="text-2xl font-bold">{audit?.summary.total ?? 0}</p>
              </div>
              <div className="rounded-xl bg-surface-panel p-3">
                <p className="text-sm text-text-secondary">攔截</p>
                <p className="text-2xl font-bold">{decisionCounts.blocked}</p>
              </div>
              <div className="rounded-xl bg-surface-panel p-3">
                <p className="text-sm text-text-secondary">放行</p>
                <p className="text-2xl font-bold">{decisionCounts.allowed}</p>
              </div>
              <div className="rounded-xl bg-surface-panel p-3">
                <p className="text-sm text-text-secondary">標記</p>
                <p className="text-2xl font-bold">{decisionCounts.flagged}</p>
              </div>
            </div>

            <h3 className="mt-5 text-lg font-bold">事件型別</h3>
            {audit && Object.keys(audit.summary.byEventType).length > 0 ? (
              <div className="mt-2 grid gap-2">
                {Object.entries(audit.summary.byEventType).map(([eventType, count]) => (
                  <div
                    key={eventType}
                    className="flex items-center justify-between rounded-xl bg-surface-panel px-3 py-2 text-sm"
                  >
                    <span>{eventType}</span>
                    <span className="font-semibold">{count}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 rounded-xl bg-surface-panel p-3 text-sm text-text-secondary">
                近 7 天沒有任何事件型別紀錄。
              </p>
            )}

            <h3 className="mt-5 text-lg font-bold">最近事件</h3>
            {audit && audit.events.length > 0 ? (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="text-text-secondary">
                      <th scope="col" className="py-2 pr-3">時間</th>
                      <th scope="col" className="py-2 pr-3">事件型別</th>
                      <th scope="col" className="py-2 pr-3">任務</th>
                      <th scope="col" className="py-2 pr-3">模型</th>
                      <th scope="col" className="py-2 pr-3">決策</th>
                      <th scope="col" className="py-2 pr-3">原因</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audit.events.map((event) => (
                      <tr key={event.id} className="border-t border-border-subtle">
                        <td className="py-2 pr-3">{formatTime(event.createdAt)}</td>
                        <td className="py-2 pr-3">{event.eventType}</td>
                        <td className="py-2 pr-3">{event.taskKey ?? '—'}</td>
                        <td className="py-2 pr-3">{event.model ?? '—'}</td>
                        <td className="py-2 pr-3">
                          {DECISION_LABELS[event.decision ?? 'unknown'] ?? event.decision}
                        </td>
                        <td className="py-2 pr-3">{event.reason ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-2 rounded-xl bg-surface-panel p-3 text-sm text-text-secondary">
                近 7 天沒有稽核事件。
              </p>
            )}
          </GlassPanel>
        ) : null}
      </div>
    </RoleShell>
  );
}
