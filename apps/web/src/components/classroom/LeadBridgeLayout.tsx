import { useMemo, useState } from 'react';
import { Button, GlassPanel } from '@comclass/ui';
import type { GroupWorkCard, ProjectedRoomState } from '@comclass/contracts';
import type { LeadClassroomLayoutProps } from './LeadClassroomLayout.js';
import { SessionShell } from '../session/SessionShell.js';
import { ClassLinkButton } from './ClassLinkDialog.js';
import { RemoteAttendanceBubble } from './RemoteAttendanceBubble.js';
import { LazyMediaRoomPanel as MediaRoomPanel } from '../LazyMediaRoomPanel.js';

function deriveGroupCards(state: ProjectedRoomState): GroupWorkCard[] {
  if (state.groupProgressGrid && state.groupProgressGrid.length > 0) {
    return state.groupProgressGrid;
  }
  const groups = state.classGroups ?? [];
  const cards: GroupWorkCard[] = [];
  const seen = new Set<string>();
  for (const participant of state.participants) {
    if (participant.role !== 'student') continue;
    const classGroupId = participant.classGroupId ?? groups[0]?.classGroupId ?? 'origin';
    const groupId = participant.groupId ?? `${classGroupId}:class`;
    const key = `${classGroupId}:${groupId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const classGroup = groups.find((group) => group.classGroupId === classGroupId);
    const cross = classGroup?.scope === 'cross_school';
    cards.push({
      groupId,
      classGroupId,
      displayLabel: cross
        ? `匿名小組 #${String(cards.length + 1).padStart(2, '0')}`
        : `${classGroup?.classLabel ?? '本班'} 第 ${cards.length + 1} 組`,
      progressPct: state.submissions?.some((item) => item.participantId === participant.participantId)
        ? 100
        : 50,
      stuck: participant.handRaised,
      summary: participant.handRaised ? '學生舉手求助中' : '共筆進行中',
      updatedAtMs: 0,
    });
  }
  const coveredGroups = new Set(cards.map((card) => card.classGroupId));
  for (const group of groups) {
    if (coveredGroups.has(group.classGroupId)) continue;
    cards.push({
      groupId: `group-${group.classGroupId}`,
      classGroupId: group.classGroupId,
      displayLabel:
        group.scope === 'cross_school'
          ? `匿名小組 #${String(cards.length + 1).padStart(2, '0')}`
          : `${group.classLabel} 第 1 組`,
      progressPct: 0,
      stuck: false,
      summary: '等待小組共筆',
      updatedAtMs: 0,
    });
  }
  return cards;
}

export function LeadBridgeLayout(props: LeadClassroomLayoutProps) {
  const {
    state,
    sessionTitle,
    studentCount,
    connectionStatus,
    onBackToWorkspace,
    onEndSession,
    sessionToken,
    lmsControls,
    mediaLayout,
    setMediaLayout,
    setMediaStage,
    setMediaStatus,
    mediaControlsRef,
    recordingStatus,
    endedSummary,
    sharedDialogs,
    onSendCommand,
    readOnly,
    setClassLinkOpen,
  } = props;
  const [rightTab, setRightTab] = useState<'classes' | 'whispers'>('classes');
  const [whisperText, setWhisperText] = useState('');
  const classGroups = state.classGroups ?? [];
  const self = state.participants.find((participant) => participant.isSelf);
  const ownClassGroupId = self?.classGroupId ?? classGroups.find((g) => g.isOriginHost)?.classGroupId ?? null;
  const leadClassGroupId =
    state.leadClassGroupId ?? classGroups.find((group) => group.isCurrentLead)?.classGroupId ?? null;
  const isCurrentLead = !leadClassGroupId || leadClassGroupId === ownClassGroupId;
  const blocks = [...state.blocksSummary].sort((left, right) => left.order - right.order);
  const groupCards = useMemo(() => deriveGroupCards(state), [state]);
  const whispers = state.whispers ?? [];
  const forwardedHands = state.forwardedHands ?? [];

  function sendWhisper() {
    const message = whisperText.trim();
    if (!message) return;
    onSendCommand('bridge.send_whisper', { message });
    setWhisperText('');
  }

  return (
    <>
      <SessionShell
        theme="general"
        courseName={sessionTitle}
        roleLabel={`教師（${classGroups.length} 班共學）`}
        connectionStatus={connectionStatus}
        studentCount={studentCount}
        onBackToWorkspace={onBackToWorkspace}
        backLabel="返回教師工作台"
        headerActions={
          <>
            {state.viewerRole === 'lead' && !isCurrentLead ? (
              <Button
                variant="secondary"
                className="min-h-12"
                onClick={() => onSendCommand('bridge.reclaim_lead', {})}
              >
                收回主講權
              </Button>
            ) : null}
            <ClassLinkButton onClick={() => setClassLinkOpen(true)} />
          </>
        }
        onLeaveSession={onEndSession ? () => onEndSession() : undefined}
        leaveLabel={readOnly ? '已下課' : '下課'}
        leaveHint="下課後學生端會進入唯讀回放，之後仍可從課堂管理重新進入。"
        leaveDisabled={readOnly}
        primary={
          <div className="grid gap-3 pb-24">
            {endedSummary}
            <RemoteAttendanceBubble state={state} sessionToken={sessionToken} />
            {lmsControls}
            <div className="grid min-w-0 gap-3 min-[1100px]:grid-cols-[minmax(0,18fr)_minmax(0,60fr)_minmax(0,22fr)]">
              <GlassPanel className="min-w-0 rounded-2xl p-3">
                <h2 className="text-lg font-bold">教案流程時間軸</h2>
                <p className="mt-1 text-xs text-text-secondary">
                  點擊任一積木，所有聯網班級的大屏與學生平板會同步推進。
                </p>
                <div className="mt-2 grid gap-2">
                  {blocks.map((block, index) => (
                    <Button
                      key={block.id}
                      variant={block.id === state.activeBlockId ? 'primary' : 'secondary'}
                      className="min-h-12 justify-start text-left"
                      onClick={() => onSendCommand('control.goto_block', { blockId: block.id })}
                    >
                      <span className="mr-2 rounded-full bg-surface-panel px-2 text-sm text-text-primary">
                        {index + 1}
                      </span>
                      {block.title}
                    </Button>
                  ))}
                </div>
              </GlassPanel>

              <div className="grid min-w-0 gap-3">
                <GlassPanel className="min-w-0 rounded-2xl p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-xl font-bold">
                      {state.activeBlock?.title ?? '等待課堂內容'}
                    </h2>
                    <span className="rounded-full bg-surface-panel px-3 py-1 text-sm font-semibold text-text-secondary">
                      {classGroups.length > 1 ? `${classGroups.length} 班同步共學中` : '單班進行中'}
                    </span>
                  </div>
                  {state.activeBlock?.type === 'presentation' ? (
                    <div className="mt-3 grid gap-2">
                      {state.activeBlock.payload.slides.map((slide, index) => (
                        <div key={slide.id ?? index} className="rounded-xl bg-surface-elevated p-3">
                          <p className="text-lg font-semibold">{slide.title}</p>
                          <p className="whitespace-pre-wrap text-text-secondary">{slide.markdown}</p>
                        </div>
                      ))}
                    </div>
                  ) : state.activeBlock?.type === 'quiz' ? (
                    <div className="mt-3 grid gap-2">
                      {state.activeBlock.payload.questions.map((question) => (
                        <p key={question.id} className="rounded-xl bg-surface-elevated p-3">
                          {question.prompt}
                        </p>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-3 text-text-secondary">
                      本階段內容已同步呈現於所有聯網班級的大屏與學生平板。
                    </p>
                  )}
                </GlassPanel>

                <GlassPanel className="min-w-0 rounded-2xl p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-lg font-bold">本班小組九宮格</h2>
                    <span className="text-sm text-text-secondary">
                      目前進度：{state.activeBlock?.title ?? '等待課堂'}
                    </span>
                  </div>
                  {state.projectedGroupWork ? (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-accent-lock-soft p-3">
                      <p className="font-semibold text-text-primary">
                        正匿名投射作品至全體大屏：{state.projectedGroupWork.displayLabel}
                      </p>
                      <Button
                        variant="secondary"
                        className="min-h-12"
                        onClick={() => onSendCommand('bridge.clear_group_projection', {})}
                      >
                        結束投射
                      </Button>
                    </div>
                  ) : null}
                  <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {groupCards.map((card) => (
                      <div key={card.groupId} className="grid gap-2 rounded-xl bg-surface-elevated p-3">
                        <p className="font-semibold text-text-primary">{card.displayLabel}</p>
                        <p className="text-sm text-text-secondary">
                          進度 {Math.round(card.progressPct)}%・{card.summary || '共筆進行中'}
                        </p>
                        {card.stuck ? (
                          <span className="w-fit rounded-full bg-accent-warn px-2 py-0.5 text-xs font-bold text-on-accent">
                            需要協助
                          </span>
                        ) : null}
                        <Button
                          variant="secondary"
                          className="min-h-12"
                          disabled={readOnly}
                          onClick={() =>
                            onSendCommand('bridge.project_group_work', { ...card })
                          }
                        >
                          匿名投射大屏
                        </Button>
                      </div>
                    ))}
                  </div>
                </GlassPanel>
              </div>

              <div className="grid min-w-0 gap-3">
                <GlassPanel className="min-w-0 rounded-2xl p-3">
                  <div className="grid grid-cols-2 gap-2" role="tablist" aria-label="班級與耳語">
                    <Button
                      variant={rightTab === 'classes' ? 'primary' : 'secondary'}
                      className="min-h-12"
                      role="tab"
                      aria-selected={rightTab === 'classes'}
                      onClick={() => setRightTab('classes')}
                    >
                      班級與發言
                    </Button>
                    <Button
                      variant={rightTab === 'whispers' ? 'primary' : 'secondary'}
                      className="min-h-12"
                      role="tab"
                      aria-selected={rightTab === 'whispers'}
                      onClick={() => setRightTab('whispers')}
                    >
                      教師耳語（{whispers.length}）
                    </Button>
                  </div>
                  {rightTab === 'classes' ? (
                    <div className="mt-3 grid gap-2">
                      {classGroups.map((group) => (
                        <div key={group.classGroupId} className="grid gap-2 rounded-xl bg-surface-elevated p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-semibold text-text-primary">{group.classLabel}</p>
                            <span className="text-xs text-text-secondary">
                              {group.isCurrentLead ? '主講' : group.scope === 'cross_school' ? '跨校' : '同校'}
                            </span>
                          </div>
                          <p className="text-sm text-text-secondary">
                            {group.micActive
                              ? '發言中（自動靜音他班）'
                              : group.speakRequested
                                ? '舉手申請發言'
                                : '目前靜音'}
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {group.isCurrentLead ? (
                              <span className="rounded-full bg-surface-panel px-3 py-2 text-sm font-semibold text-text-secondary">
                                目前主講
                              </span>
                            ) : group.isOriginHost && state.viewerRole === 'lead' ? (
                              <Button
                                variant="secondary"
                                className="min-h-12"
                                onClick={() => onSendCommand('bridge.reclaim_lead', {})}
                              >
                                收回主講
                              </Button>
                            ) : state.viewerRole === 'lead' ? (
                              <Button
                                variant="secondary"
                                className="min-h-12"
                                onClick={() =>
                                  onSendCommand('bridge.handoff_lead', {
                                    classGroupId: group.classGroupId,
                                  })
                                }
                              >
                                移交主講
                              </Button>
                            ) : null}
                            <Button
                              variant={group.micActive ? 'danger' : 'secondary'}
                              className="min-h-12"
                              disabled={readOnly}
                              onClick={() =>
                                onSendCommand('bridge.grant_speak', {
                                  classGroupId: group.classGroupId,
                                  allowed: !group.micActive,
                                })
                              }
                            >
                              {group.micActive ? '結束發言' : '准許此班發言'}
                            </Button>
                            <Button
                              variant="ghost"
                              className="min-h-12"
                              disabled={readOnly}
                              onClick={() =>
                                onSendCommand('bridge.toggle_local_practice', {
                                  classGroupId: group.classGroupId,
                                  paused: !group.localPracticePaused,
                                })
                              }
                            >
                              {group.localPracticePaused ? '回到聯網共學' : '暫切本班練習'}
                            </Button>
                          </div>
                        </div>
                      ))}
                      {forwardedHands.length > 0 ? (
                        <div className="grid gap-2 rounded-xl bg-surface-panel p-3">
                          <p className="text-sm font-semibold">匿名轉送舉手</p>
                          {forwardedHands.map((hand) => (
                            <div
                              key={hand.participantId}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-elevated px-2 py-1"
                            >
                              <span className="text-sm">
                                {hand.displayLabel}
                                {hand.question ? `：${hand.question}` : ''}
                              </span>
                              <Button
                                variant="ghost"
                                className="min-h-12"
                                onClick={() =>
                                  onSendCommand('bridge.forward_hand', {
                                    participantId: hand.participantId,
                                    action: 'resolve',
                                  })
                                }
                              >
                                標記已處理
                              </Button>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <div className="mt-3 grid gap-2">
                      {whispers.length === 0 ? (
                        <p className="text-sm text-text-secondary">目前沒有教師耳語。</p>
                      ) : null}
                      {whispers.map((whisper) => (
                        <div key={whisper.whisperId} className="rounded-xl bg-surface-elevated p-3">
                          <p className="text-xs font-semibold text-text-secondary">
                            {whisper.senderLabel}
                            {whisper.isQuickAlert ? '・緊急提醒' : ''}
                          </p>
                          <p className="mt-1 whitespace-pre-wrap text-sm">{whisper.message}</p>
                        </div>
                      ))}
                      <div className="flex flex-wrap items-end gap-2">
                        <label className="grid min-w-0 flex-1 gap-1 text-sm font-semibold">
                          傳送私密耳語
                          <input
                            className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                            value={whisperText}
                            onChange={(event) => setWhisperText(event.target.value)}
                            placeholder="輸入私密耳語給教師…"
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
                  )}
                </GlassPanel>
                <GlassPanel className="min-w-0 rounded-2xl p-3">
                  <h2 className="text-base font-bold">外置發言視訊</h2>
                  <div className="mt-2 min-h-[180px]">
                    <MediaRoomPanel
                      sessionId={state.sessionId}
                      sessionStatus={state.status}
                      sessionToken={sessionToken}
                      layout={mediaLayout}
                      onLayoutChange={setMediaLayout}
                      onStageChange={setMediaStage}
                      onStatusChange={setMediaStatus}
                      recording={recordingStatus}
                      hideControlBar
                      controlsRef={mediaControlsRef}
                    />
                  </div>
                </GlassPanel>
              </div>
            </div>
          </div>
        }
      />
      {sharedDialogs}
    </>
  );
}
