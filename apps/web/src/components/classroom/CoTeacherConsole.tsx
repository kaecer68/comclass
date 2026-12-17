import { useMemo, useState } from 'react';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { GroupWorkCard, ProjectedRoomState } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { SessionShell, type SessionConnectionStatus } from '../session/SessionShell.js';
import { Modal } from '../ui/Modal.js';

function deriveLocalGroupCards(
  state: ProjectedRoomState,
  classGroupId: string | null,
): GroupWorkCard[] {
  if (state.groupProgressGrid && state.groupProgressGrid.length > 0) {
    return state.groupProgressGrid.filter(
      (card) => !classGroupId || card.classGroupId === classGroupId,
    );
  }
  const students = state.participants.filter(
    (participant) =>
      participant.role === 'student' &&
      (!classGroupId || participant.classGroupId === classGroupId),
  );
  const cards: GroupWorkCard[] = [];
  const seen = new Set<string>();
  for (const student of students) {
    const groupId = student.groupId ?? `${student.participantId}:solo`;
    if (seen.has(groupId)) continue;
    seen.add(groupId);
    cards.push({
      groupId,
      classGroupId: classGroupId ?? 'origin',
      displayLabel: student.groupId ? `第 ${cards.length + 1} 組` : `${student.displayName} 的個人板`,
      progressPct: state.submissions?.some((item) => item.participantId === student.participantId)
        ? 100
        : student.handRaised
          ? 40
          : 70,
      stuck: student.handRaised,
      summary: student.handRaised ? '需要協助' : '共筆進行中',
      updatedAtMs: 0,
    });
  }
  if (cards.length === 0) {
    for (let index = 1; index <= 6; index += 1) {
      cards.push({
        groupId: `group-${index}`,
        classGroupId: classGroupId ?? 'origin',
        displayLabel: `第 ${index} 組`,
        progressPct: 0,
        stuck: false,
        summary: '等待小組共筆',
        updatedAtMs: 0,
      });
    }
  }
  return cards;
}

export function CoTeacherConsole({
  state,
  onSendCommand,
  sessionToken,
  onBackToWorkspace,
  connectionStatus = 'connected',
}: {
  state: ProjectedRoomState;
  onSendCommand: (type: string, payload: unknown) => void;
  sessionToken?: string;
  onBackToWorkspace?: () => void;
  connectionStatus?: SessionConnectionStatus;
}) {
  const toast = useToast();
  const classGroups = state.classGroups ?? [];
  const self = state.participants.find((participant) => participant.isSelf);
  const ownClassGroupId =
    self?.classGroupId ??
    classGroups.find((group) => !group.isOriginHost)?.classGroupId ??
    classGroups[0]?.classGroupId ??
    null;
  const ownGroup = classGroups.find((group) => group.classGroupId === ownClassGroupId);
  const ownStudents = state.participants.filter(
    (participant) =>
      participant.role === 'student' &&
      (!ownClassGroupId || participant.classGroupId === ownClassGroupId),
  );
  const groupCards = useMemo(
    () => deriveLocalGroupCards(state, ownClassGroupId),
    [state, ownClassGroupId],
  );
  const whispers = state.whispers ?? [];
  const [whisperText, setWhisperText] = useState('');
  const [emergencyOpen, setEmergencyOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const localPracticePaused = Boolean(ownGroup?.localPracticePaused);
  const micActive = Boolean(ownGroup?.micActive);
  const speakRequested = Boolean(ownGroup?.speakRequested);
  const studentsLocked = Boolean(ownGroup?.studentsLocked);

  function sendWhisper() {
    const message = whisperText.trim();
    if (!message) return;
    onSendCommand('bridge.send_whisper', { message });
    setWhisperText('');
  }

  async function confirmLeave() {
    const token = sessionToken ?? getToken();
    if (!token || busy) return;
    setBusy(true);
    try {
      await apiClient.leaveBridge(state.sessionId, ownClassGroupId ?? undefined, token);
      setLeaveOpen(false);
      onBackToWorkspace?.();
    } catch (cause) {
      toast.show({ title: '退出聯網失敗', description: getErrorMessage(cause), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SessionShell
        theme="general"
        courseName={`${state.activeBlock?.title ?? '課堂'}｜跨校共學`}
        roleLabel="協同教師"
        connectionStatus={connectionStatus}
        studentCount={ownStudents.length}
        onBackToWorkspace={onBackToWorkspace}
        backLabel="返回教師工作台"
        primary={
          <div className="grid gap-3 pb-24">
            <GlassPanel className="rounded-2xl p-3">
              <div className="flex flex-wrap items-center gap-2">
                {micActive ? (
                  <Button
                    variant="secondary"
                    className="min-h-12"
                    onClick={() =>
                      onSendCommand('bridge.grant_speak', {
                        classGroupId: ownClassGroupId,
                        allowed: false,
                      })
                    }
                  >
                    本班發言中（點我結束發言）
                  </Button>
                ) : speakRequested ? (
                  <Button
                    variant="secondary"
                    className="min-h-12"
                    onClick={() =>
                      onSendCommand('bridge.cancel_speak', {
                        classGroupId: ownClassGroupId,
                      })
                    }
                  >
                    已申請發言（點我取消）
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    className="min-h-12"
                    onClick={() =>
                      onSendCommand('bridge.request_speak', {
                        classGroupId: ownClassGroupId,
                      })
                    }
                  >
                    申請本班發言
                  </Button>
                )}
                <Button
                  variant="danger"
                  className="min-h-12"
                  onClick={() => setEmergencyOpen(true)}
                >
                  緊急插話
                </Button>
                <Button
                  variant="secondary"
                  className="min-h-12"
                  onClick={() =>
                    onSendCommand('bridge.toggle_local_practice', {
                      classGroupId: ownClassGroupId,
                      paused: !localPracticePaused,
                    })
                  }
                >
                  {localPracticePaused ? '回到聯網共學' : '暫切本班練習'}
                </Button>
                <Button
                  variant="secondary"
                  className="min-h-12"
                  onClick={() =>
                    onSendCommand('bridge.set_class_lock', {
                      classGroupId: ownClassGroupId,
                      locked: !studentsLocked,
                    })
                  }
                >
                  {studentsLocked ? '已鎖定本班平板（點我解除）' : '鎖定本班平板'}
                </Button>
                <Button variant="ghost" className="min-h-12" onClick={() => setLeaveOpen(true)}>
                  僅本班退出聯網
                </Button>
              </div>
              <p className="mt-2 text-xs text-text-secondary">
                一般情況按「申請本班發言」待主講准許，避免巡堂誤觸強制插話。
              </p>
              {localPracticePaused ? (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-accent-warn-soft p-3">
                  <p className="text-sm font-semibold text-text-primary">
                    目前已暫切為本班獨立討論（主講音訊暫停，不影響其他班級）。
                  </p>
                  <Button
                    variant="secondary"
                    className="min-h-12"
                    onClick={() =>
                      onSendCommand('bridge.toggle_local_practice', {
                        classGroupId: ownClassGroupId,
                        paused: false,
                      })
                    }
                  >
                    回到聯網共學
                  </Button>
                </div>
              ) : null}
            </GlassPanel>

            <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)]">
              <div className="grid min-w-0 gap-3">
                <GlassPanel className="min-w-0 rounded-2xl p-4">
                  <h2 className="text-lg font-bold">本班舉手初篩（僅本班教師可見真實姓名）</h2>
                  <p className="mt-1 text-xs text-text-secondary">
                    轉送主講與大屏會自動遮蔽為匿名代號。
                  </p>
                  <div className="mt-3 grid gap-2">
                    {ownStudents.filter((student) => student.handRaised).length === 0 ? (
                      <p className="text-text-secondary">目前沒有本班學生舉手。</p>
                    ) : null}
                    {ownStudents
                      .filter((student) => student.handRaised)
                      .map((student) => (
                        <div
                          key={student.participantId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-elevated p-3"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-text-primary">
                              {student.displayName}・{student.anonAlias}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <Button
                              variant="secondary"
                              className="min-h-12"
                              onClick={() =>
                                onSendCommand('bridge.forward_hand', {
                                  participantId: student.participantId,
                                  action: 'private',
                                })
                              }
                            >
                              本班處理
                            </Button>
                            <Button
                              variant="primary"
                              className="min-h-12"
                              onClick={() =>
                                onSendCommand('bridge.forward_hand', {
                                  participantId: student.participantId,
                                  action: 'forward',
                                })
                              }
                            >
                              匿名轉送主講
                            </Button>
                          </div>
                        </div>
                      ))}
                  </div>
                </GlassPanel>

                <GlassPanel className="min-w-0 rounded-2xl p-4">
                  <h2 className="text-lg font-bold">本班 6 組共筆進度與白板縮圖</h2>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    {groupCards.map((card) => (
                      <div key={card.groupId} className="grid gap-2 rounded-xl bg-surface-elevated p-3">
                        <p className="font-semibold text-text-primary">{card.displayLabel}</p>
                        <p className="text-sm text-text-secondary">
                          {Math.round(card.progressPct)}%・{card.summary}
                        </p>
                        <span
                          className={
                            card.stuck
                              ? 'w-fit rounded-full bg-accent-warn px-2 py-0.5 text-xs font-bold text-on-accent'
                              : 'w-fit rounded-full bg-surface-panel px-2 py-0.5 text-xs font-semibold text-text-secondary'
                          }
                        >
                          {card.stuck ? '需要我過去輔導' : '共筆進行中'}
                        </span>
                      </div>
                    ))}
                  </div>
                </GlassPanel>
              </div>

              <div className="grid min-w-0 gap-3">
                <GlassPanel className="min-w-0 rounded-2xl p-4">
                  <h2 className="text-lg font-bold">主講畫面縮圖（大屏同步中）</h2>
                  <p className="mt-2 text-sm text-text-secondary">
                    {ownGroup?.classLabel ?? '本班'}・主講同步：{state.activeBlock?.title ?? '等待課堂'}
                  </p>
                </GlassPanel>

                <GlassPanel className="min-w-0 rounded-2xl p-4">
                  <h2 className="text-lg font-bold">教師私密耳語</h2>
                  <div className="mt-2 grid gap-2">
                    {whispers.length === 0 ? (
                      <p className="text-sm text-text-secondary">目前沒有教師耳語。</p>
                    ) : null}
                    {whispers.map((whisper) => (
                      <div key={whisper.whisperId} className="rounded-xl bg-surface-elevated p-3">
                        <p className="text-xs font-semibold text-text-secondary">
                          {whisper.senderLabel}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-sm">{whisper.message}</p>
                      </div>
                    ))}
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="grid min-w-0 flex-1 gap-1 text-sm font-semibold">
                        私密耳語
                        <input
                          className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                          value={whisperText}
                          onChange={(event) => setWhisperText(event.target.value)}
                          placeholder="輸入私密耳語給主講老師…"
                        />
                      </label>
                      <Button
                        className="min-h-12"
                        disabled={!whisperText.trim()}
                        onClick={sendWhisper}
                      >
                        傳送
                      </Button>
                    </div>
                  </div>
                </GlassPanel>

                <GlassPanel className="min-w-0 rounded-2xl p-4">
                  <h2 className="text-lg font-bold">
                    本班點名（{ownStudents.filter((student) => student.connected).length}/{ownStudents.length}）
                  </h2>
                  <ul className="mt-2 grid gap-2">
                    {ownStudents.map((student) => (
                      <li
                        key={student.participantId}
                        className="flex items-center justify-between rounded-xl bg-surface-elevated px-3 py-2 text-sm"
                      >
                        <span>{student.displayName}</span>
                        <span className="font-semibold text-text-secondary">
                          {student.connected ? '已到' : '缺席'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </GlassPanel>
              </div>
            </div>
          </div>
        }
      />

      <Modal
        open={emergencyOpen}
        onClose={() => setEmergencyOpen(false)}
        title="確認要緊急插話嗎？"
        description="確認後會立即靜音主講與其餘班級、把全場麥克風切換給本班；若非突發狀況，建議改用「申請本班發言」。"
      >
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" className="min-h-12" onClick={() => setEmergencyOpen(false)}>
            取消
          </Button>
          <Button
            variant="danger"
            className="min-h-12"
            onClick={() => {
              onSendCommand('bridge.emergency_interrupt', {
                classGroupId: ownClassGroupId,
                confirmed: true,
              });
              setEmergencyOpen(false);
            }}
          >
            確認緊急插話
          </Button>
        </div>
      </Modal>

      <Modal
        open={leaveOpen}
        onClose={() => setLeaveOpen(false)}
        title="僅本班退出本次聯網嗎？"
        description="只有本班會退出聯網回到本班空間；其他班級繼續上課不受影響。"
      >
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" className="min-h-12" onClick={() => setLeaveOpen(false)}>
            繼續共學
          </Button>
          <Button
            variant="danger"
            className="min-h-12"
            disabled={busy}
            onClick={() => void confirmLeave()}
          >
            確認本班退出
          </Button>
        </div>
      </Modal>
    </>
  );
}
