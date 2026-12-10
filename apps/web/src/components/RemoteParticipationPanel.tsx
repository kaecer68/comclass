import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, useToast } from '@comclass/ui';
import type {
  AttendanceMode,
  AttendanceRecord,
  RemoteRoster,
  RemoteWaitingList,
  SessionStatus,
  SpeakingList,
} from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../lib/api-client.js';

const WAITING_POLL_MS = 5000;

const WAITING_STATUS_LABELS: Record<string, string> = {
  waiting: '等候核准',
  admitted: '已核准',
  rejected: '已拒絕',
};

const ATTENDANCE_MODE_LABELS: Record<AttendanceMode, string> = {
  present: '現場出席',
  remote: '遠距出席',
  absent: '缺席',
  excused: '請假',
};

const ATTENDANCE_SOURCE_LABELS: Record<string, string> = {
  auto: '系統自動',
  teacher: '教師覆核',
};

const REVIEW_STATUS_LABELS: Record<string, string> = {
  pending: '待覆核',
  approved: '已覆核',
};

export interface RemoteParticipationPanelProps {
  sessionId: string;
  sessionStatus: SessionStatus;
  /** 有即時連線時同步通知房間，避免學生端看不到發言權變化 */
  onSetSpeaking?: (participantId: string, allowed: boolean) => void;
  /** WS 是否連線；連線時發言權只走 WS（單一事件），斷線才 fallback REST */
  wsConnected?: boolean;
  /** 等候室輪詢間隔（毫秒）；預設 5 秒 */
  waitingPollMs?: number;
}

interface IssuedInvite {
  userId: string;
  displayName: string;
  url: string;
  expiresAt: string;
}

interface AttendanceDraft {
  mode: AttendanceMode;
  reason: string;
}

/**
 * 教師中控台的遠距參與面板：名冊邀請、等候室、發言權與出席覆核。
 * 邀請 token 只在建立當下顯示一次，之後只能重新發送。
 */
export function RemoteParticipationPanel({
  sessionId,
  sessionStatus,
  onSetSpeaking,
  wsConnected = false,
  waitingPollMs = WAITING_POLL_MS,
}: RemoteParticipationPanelProps) {
  const toast = useToast();
  const [roster, setRoster] = useState<RemoteRoster | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [invites, setInvites] = useState<IssuedInvite[]>([]);
  const [waiting, setWaiting] = useState<RemoteWaitingList['waiting']>([]);
  const [speaking, setSpeaking] = useState<SpeakingList | null>(null);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [drafts, setDrafts] = useState<Record<string, AttendanceDraft>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const polling = useRef(false);

  const loadRoster = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    try {
      const next = await apiClient.getRemoteRoster(sessionId, token);
      setRoster(next);
    } catch (cause) {
      setError(getErrorMessage(cause));
    }
  }, [sessionId]);

  const loadWaiting = useCallback(async () => {
    const token = getToken();
    if (!token || polling.current) return;
    polling.current = true;
    try {
      const next = await apiClient.listRemoteWaiting(sessionId, token);
      setWaiting(next.waiting);
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      polling.current = false;
    }
  }, [sessionId]);

  const loadSpeaking = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    try {
      const next = await apiClient.listSpeaking(sessionId, token);
      setSpeaking(next);
    } catch (cause) {
      setError(getErrorMessage(cause));
    }
  }, [sessionId]);

  const loadAttendance = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    try {
      const next = await apiClient.listAttendance(sessionId, token);
      setAttendance(next.attendance);
      setDrafts((current) => {
        const merged = { ...current };
        for (const record of next.attendance) {
          if (!record.userId) continue;
          if (!merged[record.userId]) {
            merged[record.userId] = {
              mode: record.mode ?? 'present',
              reason: record.reason ?? '',
            };
          }
        }
        return merged;
      });
    } catch (cause) {
      setError(getErrorMessage(cause));
    }
  }, [sessionId]);

  useEffect(() => {
    void loadRoster();
    void loadWaiting();
    void loadSpeaking();
    void loadAttendance();
  }, [loadRoster, loadWaiting, loadSpeaking, loadAttendance]);

  // 等候室與發言權每 5 秒輪詢；課堂結束後停止。
  useEffect(() => {
    if (sessionStatus === 'ended') return;
    const timer = window.setInterval(() => {
      void loadWaiting();
      void loadSpeaking();
    }, waitingPollMs);
    return () => window.clearInterval(timer);
  }, [loadWaiting, loadSpeaking, sessionStatus, waitingPollMs]);

  function toggleStudent(userId: string) {
    setSelected((current) =>
      current.includes(userId)
        ? current.filter((id) => id !== userId)
        : [...current, userId],
    );
  }

  async function createInvites() {
    const token = getToken();
    if (!token || busy || selected.length === 0) return;
    setBusy('invite');
    setError(null);
    try {
      const created = await apiClient.createRemoteInvites(sessionId, selected, token);
      const nameOf = (userId: string) =>
        roster?.students.find((student) => student.userId === userId)?.displayName ?? '學生';
      setInvites(
        created.invites.map((invite) => ({
          userId: invite.userId,
          displayName: nameOf(invite.userId),
          url: `${window.location.origin}/remote/join?token=${invite.token}`,
          expiresAt: invite.expiresAt,
        })),
      );
      setSelected([]);
      toast.show({
        title: '遠距邀請已建立',
        description: '連結只顯示一次，請立即複製並傳給學生。',
        variant: 'success',
      });
      await loadWaiting();
    } catch (cause) {
      const message = getErrorMessage(cause);
      setError(message);
      toast.show({ title: '建立遠距邀請失敗', description: message, variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function decide(waitingId: string, action: 'admit' | 'reject') {
    const token = getToken();
    if (!token || busy) return;
    const key = `${action}:${waitingId}`;
    setBusy(key);
    setError(null);
    try {
      if (action === 'admit') {
        await apiClient.admitRemoteWaiting(sessionId, waitingId, token);
        toast.show({ title: '已核准遠距參與', variant: 'success' });
      } else {
        await apiClient.rejectRemoteWaiting(sessionId, waitingId, token);
        toast.show({ title: '已拒絕遠距參與', variant: 'info' });
      }
      await loadWaiting();
      await loadAttendance();
    } catch (cause) {
      const message = getErrorMessage(cause);
      setError(message);
      toast.show({
        title: action === 'admit' ? '核准遠距參與失敗' : '拒絕遠距參與失敗',
        description: message,
        variant: 'error',
      });
    } finally {
      setBusy(null);
    }
  }

  async function setSpeakingAllowed(participantId: string, allowed: boolean) {
    const token = getToken();
    if (!token || busy) return;
    setBusy(`speaking:${participantId}`);
    setError(null);
    try {
      if (wsConnected && onSetSpeaking) {
        onSetSpeaking(participantId, allowed);
        window.setTimeout(() => void loadSpeaking(), 400);
      } else {
        await apiClient.setSpeaking(sessionId, participantId, allowed, token);
        await loadSpeaking();
      }
      toast.show({
        title: allowed ? '已授權發言' : '已撤銷發言權',
        variant: 'success',
      });
    } catch (cause) {
      const message = getErrorMessage(cause);
      setError(message);
      toast.show({ title: '更新發言權失敗', description: message, variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function submitAttendance(userId: string) {
    const token = getToken();
    const draft = drafts[userId];
    if (!token || !draft || busy) return;
    setBusy(`attendance:${userId}`);
    setError(null);
    try {
      await apiClient.updateAttendance(
        sessionId,
        userId,
        {
          mode: draft.mode,
          ...(draft.reason.trim() ? { reason: draft.reason.trim() } : {}),
        },
        token,
      );
      toast.show({ title: '已送出出席覆核', variant: 'success' });
      await loadAttendance();
    } catch (cause) {
      const message = getErrorMessage(cause);
      setError(message);
      toast.show({ title: '送出出席覆核失敗', description: message, variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function copyInvite(url: string) {
    try {
      if (!navigator.clipboard) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(url);
      toast.show({ title: '已複製邀請連結', variant: 'success' });
    } catch {
      toast.show({
        title: '無法自動複製',
        description: '請手動選取並複製邀請連結。',
        variant: 'error',
      });
    }
  }

  const students = roster?.students ?? [];

  return (
    <section aria-label="遠距參與" className="mt-4 grid gap-3">
      <h2 className="text-lg font-bold">遠距參與</h2>
      {error ? (
        <p className="rounded-xl bg-surface-panel px-3 py-2 text-sm text-accent-danger">{error}</p>
      ) : null}

      <div className="rounded-xl bg-surface-panel p-3">
        <h3 className="font-bold">名冊邀請</h3>
        {students.length === 0 ? (
          <p className="mt-1 text-sm text-text-secondary">本班沒有可邀請的學生。</p>
        ) : (
          <ul aria-label="本班名單" className="mt-2 grid gap-1 text-sm">
            {students.map((student) => (
              <li key={student.userId}>
                <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg bg-surface-elevated px-3">
                  <input
                    type="checkbox"
                    checked={selected.includes(student.userId)}
                    onChange={() => toggleStudent(student.userId)}
                  />
                  <span className="font-semibold">{student.displayName}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <Button
          className="mt-2"
          disabled={busy !== null || selected.length === 0 || sessionStatus === 'ended'}
          onClick={() => void createInvites()}
        >
          {busy === 'invite' ? '建立中…' : `發送遠距邀請（${selected.length}）`}
        </Button>
        {invites.length > 0 ? (
          <div className="mt-2 grid gap-2">
            <p className="text-xs text-text-secondary">
              邀請連結只顯示一次、30 分鐘內有效；關閉後無法再次查看，請重新發送。
            </p>
            {invites.map((invite) => (
              <div key={invite.userId} className="rounded-lg bg-surface-elevated p-2 text-sm">
                <p className="font-semibold">{invite.displayName}</p>
                <code className="mt-1 block break-all text-xs text-text-secondary">{invite.url}</code>
                <Button
                  className="mt-1"
                  variant="secondary"
                  onClick={() => void copyInvite(invite.url)}
                >
                  複製邀請連結
                </Button>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      <div className="rounded-xl bg-surface-panel p-3">
        <h3 className="font-bold">等候室</h3>
        {waiting.length === 0 ? (
          <p className="mt-1 text-sm text-text-secondary">目前沒有人申請遠距參與。</p>
        ) : (
          <ul aria-label="等候名單" className="mt-2 grid gap-2 text-sm">
            {waiting.map((entry) => (
              <li key={entry.waitingId} className="rounded-lg bg-surface-elevated p-2">
                <p className="font-semibold">{entry.displayName}</p>
                <p className="text-xs text-text-secondary">
                  {WAITING_STATUS_LABELS[entry.status] ?? entry.status}
                </p>
                {entry.status === 'waiting' ? (
                  <div className="mt-1 flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      disabled={busy !== null}
                      onClick={() => void decide(entry.waitingId, 'admit')}
                    >
                      {busy === `admit:${entry.waitingId}` ? '核准中…' : '核准'}
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={busy !== null}
                      onClick={() => void decide(entry.waitingId, 'reject')}
                    >
                      {busy === `reject:${entry.waitingId}` ? '拒絕中…' : '拒絕'}
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-xl bg-surface-panel p-3">
        <h3 className="font-bold">發言權</h3>
        <h4 className="mt-2 text-sm font-semibold text-text-secondary">等待教師處理</h4>
        {(speaking?.pending.length ?? 0) === 0 ? (
          <p className="mt-1 text-sm text-text-secondary">目前沒有學生請求發言。</p>
        ) : (
          <ul className="mt-1 grid gap-2 text-sm">
            {speaking?.pending.map((participant) => (
              <li
                key={participant.participantId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-elevated px-3 py-2"
              >
                <span className="font-semibold">{participant.displayName}</span>
                <Button
                  variant="secondary"
                  disabled={busy !== null}
                  onClick={() => void setSpeakingAllowed(participant.participantId, true)}
                >
                  {busy === `speaking:${participant.participantId}` ? '授權中…' : '授權發言'}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <h4 className="mt-3 text-sm font-semibold text-text-secondary">已授權</h4>
        {(speaking?.allowed.length ?? 0) === 0 ? (
          <p className="mt-1 text-sm text-text-secondary">目前沒有已授權的學生。</p>
        ) : (
          <ul className="mt-1 grid gap-2 text-sm">
            {speaking?.allowed.map((participant) => (
              <li
                key={participant.participantId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-elevated px-3 py-2"
              >
                <span className="font-semibold">{participant.displayName}</span>
                <Button
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={() => void setSpeakingAllowed(participant.participantId, false)}
                >
                  {busy === `speaking:${participant.participantId}` ? '撤銷中…' : '撤銷發言權'}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-xl bg-surface-panel p-3">
        <h3 className="font-bold">出席</h3>
        {attendance.length === 0 ? (
          <p className="mt-1 text-sm text-text-secondary">尚無出席紀錄。</p>
        ) : (
          <ul aria-label="出席名單" className="mt-2 grid gap-2 text-sm">
            {attendance.map((record) => {
              const draft = record.userId ? drafts[record.userId] : undefined;
              return (
                <li key={record.participantId} className="rounded-lg bg-surface-elevated p-2">
                  <p className="font-semibold">{record.displayName}</p>
                  <p className="text-xs text-text-secondary">
                    {record.mode ? ATTENDANCE_MODE_LABELS[record.mode] : '未記錄'}・{record.minutes} 分鐘・
                    {record.source ? ATTENDANCE_SOURCE_LABELS[record.source] : '未標記來源'}・
                    {record.reviewStatus
                      ? REVIEW_STATUS_LABELS[record.reviewStatus]
                      : '未覆核'}
                  </p>
                  {record.userId && draft ? (
                    <div className="mt-2 grid gap-2">
                      <label className="grid gap-1 text-xs font-semibold">
                        出席狀態
                        <select
                          className="min-h-12 rounded-lg border border-border-subtle bg-surface-canvas px-2 text-sm font-normal"
                          value={draft.mode}
                          disabled={busy !== null}
                          onChange={(event) =>
                            setDrafts((current) => ({
                              ...current,
                              [record.userId as string]: {
                                ...(current[record.userId as string] ?? {
                                  mode: 'present' as AttendanceMode,
                                  reason: '',
                                }),
                                mode: event.target.value as AttendanceMode,
                              },
                            }))
                          }
                        >
                          {(Object.keys(ATTENDANCE_MODE_LABELS) as AttendanceMode[]).map((mode) => (
                            <option key={mode} value={mode}>
                              {ATTENDANCE_MODE_LABELS[mode]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="grid gap-1 text-xs font-semibold">
                        原因
                        <input
                          className="min-h-12 rounded-lg border border-border-subtle bg-surface-canvas px-3 text-sm font-normal"
                          value={draft.reason}
                          disabled={busy !== null}
                          onChange={(event) =>
                            setDrafts((current) => ({
                              ...current,
                              [record.userId as string]: {
                                ...(current[record.userId as string] ?? {
                                  mode: 'present' as AttendanceMode,
                                  reason: '',
                                }),
                                reason: event.target.value,
                              },
                            }))
                          }
                          placeholder="可留空"
                        />
                      </label>
                      <Button
                        variant="secondary"
                        disabled={busy !== null}
                        onClick={() => void submitAttendance(record.userId as string)}
                      >
                        {busy === `attendance:${record.userId}` ? '送出中…' : '送出覆核'}
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
