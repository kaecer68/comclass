import { useEffect, useState } from 'react';
import { Check, Copy, Network } from 'lucide-react';
import type { BridgeInvite, BridgeStateResponse, ProjectedRoomState } from '@comclass/contracts';
import { SESSION_STATUS_LABELS } from '../../lib/status-labels.js';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { Modal } from '../ui/Modal.js';
import { AppButton } from '../ui/AppButton.js';
import { AppIcon } from '../AppIcon.js';

/**
 * 【班班相聯】按鈕：一般教室與線上教室頂部列右側的唯一對聯入口。
 * 兩類教室都放在「下課／離開」按鈕左側的相同位置。
 */
export function ClassLinkButton({ onClick }: { onClick: () => void }) {
  return (
    <AppButton
      variant="outline"
      icon={<AppIcon icon={Network} className="h-5 w-5" />}
      aria-haspopup="dialog"
      aria-label="班班相聯：跨班跨校對聯共學"
      onClick={onClick}
      className="shrink-0"
    >
      班班相聯
    </AppButton>
  );
}

/**
 * 【班班相聯】對聯彈窗。
 * 主講可產生邀請碼、查看目前聯網班級與中斷全部聯網；教師可輸入邀請碼加入他班。
 */
export function ClassLinkDialog({
  open,
  onClose,
  state,
  auditCode,
  sessionToken,
}: {
  open: boolean;
  onClose: () => void;
  state: ProjectedRoomState;
  auditCode?: string | null;
  sessionToken?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [bridge, setBridge] = useState<BridgeStateResponse | null>(null);
  const [invite, setInvite] = useState<BridgeInvite | null>(null);
  const [joinCode, setJoinCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isTeacher = state.viewerRole === 'lead' || state.viewerRole === 'co_teacher';
  const sessionAuthToken = () => sessionToken ?? getToken();
  const userAuthToken = () => getToken() ?? sessionToken;

  useEffect(() => {
    if (!open) return;
    const token = sessionAuthToken();
    if (!token) return;
    let cancelled = false;
    void apiClient
      .getBridgeState(state.sessionId, token)
      .then((next) => {
        if (!cancelled) setBridge(next);
      })
      .catch(() => {
        if (!cancelled) setBridge(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, state.sessionId, sessionToken]);

  async function copyJoinCode() {
    if (!state.joinCode) return;
    try {
      await navigator.clipboard.writeText(state.joinCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  async function createInvite() {
    const token = userAuthToken();
    if (!token || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await apiClient.createBridgeInvite(
        state.sessionId,
        { allowedScope: 'both', maxClasses: 6, expiresInMinutes: 120 },
        token,
      );
      setInvite(result.invite);
      const next = await apiClient.getBridgeState(state.sessionId, userAuthToken());
      setBridge(next);
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function joinByCode() {
    const token = userAuthToken();
    if (!token || !joinCode.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await apiClient.joinBridge({ inviteCode: joinCode.trim() }, token);
      setJoinCode('');
      onClose();
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function leaveBridge() {
    const token = sessionAuthToken();
    if (!token || busy) return;
    setBusy(true);
    setError(null);
    try {
      await apiClient.leaveBridge(state.sessionId, undefined, token);
      const next = await apiClient.getBridgeState(state.sessionId, userAuthToken());
      setBridge(next);
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const groups = bridge?.classGroups ?? state.classGroups ?? [];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="班班相聯"
      description="跨班、跨校對聯共學；兩班各自保留教學活動進度。"
    >
      <div className="grid gap-4">
        <section aria-labelledby="class-link-local-heading" className="grid gap-2">
          <h3 id="class-link-local-heading" className="text-title font-bold text-text-primary">
            本班課堂資訊
          </h3>
          <dl className="grid gap-2 rounded-tile bg-surface-panel p-3 text-body">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="text-text-secondary">課堂狀態</dt>
              <dd className="font-semibold text-text-primary">
                {SESSION_STATUS_LABELS[state.status]}
              </dd>
            </div>
            {state.joinCode ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-text-secondary">課堂代碼</dt>
                <dd className="flex items-center gap-2">
                  <span className="font-mono text-title font-bold tracking-widest text-text-primary">
                    {state.joinCode}
                  </span>
                  <AppButton
                    variant="ghost"
                    iconOnly
                    aria-label={copied ? '已複製課堂代碼' : '複製課堂代碼'}
                    icon={<AppIcon icon={copied ? Check : Copy} className="h-4 w-4" />}
                    onClick={() => void copyJoinCode()}
                  />
                </dd>
              </div>
            ) : null}
            {isTeacher && state.pairingCode ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-text-secondary">投影配對碼</dt>
                <dd className="font-mono text-title font-bold tracking-widest text-text-primary">
                  {state.pairingCode}
                </dd>
              </div>
            ) : null}
            {isTeacher && auditCode ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-text-secondary">旁聽碼</dt>
                <dd className="font-mono text-title font-bold tracking-widest text-text-primary">
                  {auditCode}
                </dd>
              </div>
            ) : null}
          </dl>
          <span className="sr-only" aria-live="polite">
            {copied ? '已複製課堂代碼' : ''}
          </span>
        </section>

        {isTeacher ? (
          <section aria-labelledby="class-link-bridge-heading" className="grid gap-2">
            <h3 id="class-link-bridge-heading" className="text-title font-bold text-text-primary">
              即時班班相聯（目前 {groups.length} / 6 班）
            </h3>
            {groups.length > 0 ? (
              <>
                <ul className="grid gap-2">
                  {groups.map((group) => (
                    <li
                      key={group.classGroupId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-tile bg-surface-panel px-3 py-2 text-body"
                    >
                      <span className="font-semibold text-text-primary">{group.classLabel}</span>
                      <span className="text-sm text-text-secondary">
                        {group.isCurrentLead ? '主講' : group.scope === 'cross_school' ? '跨校' : '同校'}
                        {group.localPracticePaused ? '・本班練習中' : ''}
                      </span>
                    </li>
                  ))}
                </ul>
                {groups.length <= 1 ? (
                  <p className="text-body text-text-secondary">
                    尚未建立跨校橋接連線；可先產生邀請碼提供其他班級加入。
                  </p>
                ) : null}
              </>
            ) : (
              <>
                <p className="text-body text-text-secondary">尚未加入其他班級；目前為單班課堂。</p>
                <p className="text-body text-text-secondary">尚未建立跨校橋接連線；可先產生邀請碼提供其他班級加入。</p>
              </>
            )}
            {state.viewerRole === 'lead' ? (
              <div className="flex flex-wrap items-center gap-2">
                <AppButton
                  variant="primary"
                  className="min-h-12"
                  disabled={busy}
                  onClick={() => void createInvite()}
                >
                  {busy ? '產生中…' : '產生聯網邀請碼'}
                </AppButton>
                {groups.length > 1 ? (
                  <AppButton
                    variant="outline"
                    className="min-h-12"
                    disabled={busy}
                    onClick={() => void leaveBridge()}
                  >
                    中斷全部聯網（回到單班）
                  </AppButton>
                ) : null}
              </div>
            ) : null}
            {invite ? (
              <p className="rounded-tile bg-accent-lock-soft p-3 text-title font-bold text-text-primary">
                邀請碼：
                <span className="font-mono tracking-widest">{invite.inviteCode}</span>
                <span className="ml-2 text-sm font-normal text-text-secondary">
                  （{invite.allowedScope === 'both' ? '同校與跨校' : invite.allowedScope === 'same_school' ? '僅同校' : '僅跨校'}，上限 {invite.maxClasses} 班）
                </span>
              </p>
            ) : null}
            {state.viewerRole !== 'lead' ? (
              <div className="flex flex-wrap items-center gap-2">
                <label className="grid min-w-0 flex-1 gap-1 text-sm font-semibold">
                  輸入他班邀請碼
                  <input
                    className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3 uppercase tracking-widest"
                    value={joinCode}
                    onChange={(event) => setJoinCode(event.target.value.toUpperCase().slice(0, 12))}
                    placeholder="例如 ABC23456"
                  />
                </label>
                <AppButton
                  variant="primary"
                  className="min-h-12"
                  disabled={busy || joinCode.trim().length < 6}
                  onClick={() => void joinByCode()}
                >
                  加入聯網
                </AppButton>
              </div>
            ) : null}
            {error ? (
              <p role="alert" className="text-body font-semibold text-accent-danger">
                {error}
              </p>
            ) : null}
          </section>
        ) : null}

        <section aria-labelledby="class-link-how-heading" className="grid gap-1">
          <h3 id="class-link-how-heading" className="text-title font-bold text-text-primary">
            對聯方式
          </h3>
          <p className="text-body text-text-secondary">
            邀請對方班級的教師登入班聯網，在課堂清單輸入本班課堂代碼即可共同授課；學生也可依本班開放條件進班或旁聽。
          </p>
        </section>

        <div className="rounded-tile bg-accent-lock-soft p-3">
          <p className="flex items-center gap-2 text-title font-bold text-text-primary">
            <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-accent-lock" />
            跨校即時橋接即將推出
          </p>
          <p className="mt-1 text-body text-text-primary">
            跨校多班即時橋接與雙師耳語已可使用邀請碼加入；若網路不穩，系統會保留聲音與簡報並優先恢復連線。
          </p>
        </div>
      </div>
    </Modal>
  );
}
