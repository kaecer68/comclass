import { useEffect, useState } from 'react';
import { Button, GlassPanel } from '@comclass/ui';
import type { LeadClassroomLayoutProps } from './LeadClassroomLayout.js';
import { useClassroomController } from '../../lib/classroom/use-classroom-controller.js';
import { SessionShell } from '../session/SessionShell.js';
import { SessionTabs } from '../session/SessionTabs.js';
import { ProjectorStatusPanel } from '../ProjectorStatusPanel.js';
import { ClassLinkButton } from './ClassLinkDialog.js';
import { RemoteAttendanceBubble } from './RemoteAttendanceBubble.js';
import { LazyMediaRoomPanel as MediaRoomPanel } from '../LazyMediaRoomPanel.js';

/**
 * 一般教室（N=1 與 N=2..6 共用）統一三欄主控台。
 *
 * - 左欄：教案流程時間軸（N=1 與 N>=2 一律顯示）。
 * - 中欄：授課主舞台（投影狀態、SessionTabs 五個分區、授課分頁下的小組九宮格）。
 * - 右欄：N=1 顯示本班即時動態與跨班提示；N>=2 原地展開班級與發言／教師耳語；
 *   全畫面只有此處一個 MediaRoomPanel 掛載點，切換分頁或聯網狀態不重掛載。
 */
export function LeadBridgeLayout(props: LeadClassroomLayoutProps & { initialQuickPresentation?: boolean }) {
  const {
    state,
    sessionTitle,
    studentCount,
    connectionStatus,
    onBackToWorkspace,
    onEndSession,
    sessionToken,
    whiteboardToken,
    whiteboards,
    lmsControls,
    panels,
    activeTab,
    changeTab,
    mediaLayout,
    setMediaLayout,
    mediaStage,
    setMediaStage,
    setMediaStatus,
    mediaControlsRef,
    recordingStatus,
    endedSummary,
    sharedDialogs,
    onSendCommand,
    readOnly,
    generalVideoVisible,
    setClassLinkOpen,
    setWhiteboardOpen,
    setFlipOpen,
  } = props;
  const [rightTab, setRightTab] = useState<'classes' | 'whispers'>('classes');
  const [whisperText, setWhisperText] = useState('');
  const [quickPresentation, setQuickPresentation] = useState<boolean>(() => {
    if (props.initialQuickPresentation !== undefined) return props.initialQuickPresentation;
    try {
      if (typeof window === 'undefined') return false;
      const raw = window.sessionStorage.getItem(`comclass.lead.${state.sessionId}`);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as { quickPresentation?: unknown };
      return parsed.quickPresentation === true;
    } catch {
      return false;
    }
  });
  const controller = useClassroomController({
    sessionId: state.sessionId,
    state,
    send: onSendCommand,
    sessionToken,
    enabled: false,
  });
  const {
    session,
    classGroups,
    groupCards,
    handRaises,
    whispers,
    forwardedHands,
    actions,
    state: controllerState,
  } = controller;
  const viewState = controllerState ?? state;
  const isBridge = session.isLinked;
  const activeBlock = session.activeBlock;
  const activeBlockId = viewState.activeBlockId;
  const projectedGroup = controller.stage.projectedGroup;
  const blocks = [...session.blocksSummary].sort((left, right) => left.order - right.order);
  const activeBlockIndex = blocks.findIndex((block) => block.id === activeBlockId);
  const currentBlockIndex = activeBlockIndex >= 0 ? activeBlockIndex : 0;
  const previousBlock = activeBlockIndex > 0 ? blocks[activeBlockIndex - 1] : null;
  const nextBlock = activeBlockIndex >= 0 ? blocks[activeBlockIndex + 1] : blocks[0];
  const teachingPanel = panels.find((panel) => panel.id === 'teaching');
  const showQuickMode = quickPresentation && !isBridge;

  useEffect(() => {
    if (isBridge && quickPresentation) updateQuickPresentation(false);
  }, [isBridge, quickPresentation]);

  function updateQuickPresentation(next: boolean) {
    setQuickPresentation(next);
    try {
      if (typeof window === 'undefined') return;
      const key = `comclass.lead.${state.sessionId}`;
      const raw = window.sessionStorage.getItem(key);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
      window.sessionStorage.setItem(
        key,
        JSON.stringify({ ...parsed, quickPresentation: next }),
      );
    } catch {
      // sessionStorage 不可用時靜默忽略，維持目前畫面狀態。
    }
  }

  function sendWhisper() {
    const message = whisperText.trim();
    if (!message) return;
    actions.sendWhisper(message);
    setWhisperText('');
  }

  const groupGrid = (
    <GlassPanel className="rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">本班小組九宮格</h2>
        <span className="text-sm text-text-secondary">
          目前進度：{activeBlock?.title ?? '等待課堂'}
        </span>
      </div>
      {projectedGroup ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-accent-lock-soft p-3">
          <p className="font-semibold text-text-primary">
            正匿名投射作品至全體大屏：{projectedGroup.displayLabel}
          </p>
          <Button
            variant="secondary"
            className="min-h-12"
            onClick={() => actions.clearGroupProjection()}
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
              onClick={() => actions.projectGroup(card)}
            >
              匿名投射大屏
            </Button>
          </div>
        ))}
      </div>
    </GlassPanel>
  );

  const unifiedPanels = panels.map((panel) =>
    panel.id === 'teaching'
      ? {
          ...panel,
          content: (
            <div className="grid gap-3">
              {panel.content}
              {groupGrid}
            </div>
          ),
        }
      : panel,
  );

  return (
    <>
      <SessionShell
        theme="general"
        courseName={sessionTitle}
        roleLabel={isBridge ? `教師（${classGroups.length} 班共學）` : '教師'}
        connectionStatus={connectionStatus}
        studentCount={studentCount}
        onBackToWorkspace={onBackToWorkspace}
        backLabel="返回教師工作台"
        headerActions={
          <>
            {session.canReclaimLead ? (
              <Button
                variant="secondary"
                className="min-h-12"
                onClick={() => actions.reclaimLead()}
              >
                收回主講權
              </Button>
            ) : null}
            <ClassLinkButton
              onClick={() => {
                if (showQuickMode || quickPresentation) updateQuickPresentation(false);
                setClassLinkOpen(true);
              }}
            />
          </>
        }
        onLeaveSession={onEndSession ? () => onEndSession() : undefined}
        leaveLabel={readOnly ? '已下課' : '下課'}
        leaveHint="下課後學生端會進入唯讀回放，之後仍可從課堂管理重新進入。"
        leaveDisabled={readOnly}
        primary={
          <div className="grid gap-3 pb-24">
            {endedSummary}
            <div className={showQuickMode ? 'hidden' : 'grid gap-3'}>
              {!showQuickMode ? (
                <>
                  <RemoteAttendanceBubble state={viewState} sessionToken={sessionToken} />
                  {lmsControls}
                </>
              ) : null}
            </div>
            <div
              className={
                showQuickMode
                  ? 'grid min-w-0 gap-3'
                  : 'grid min-w-0 gap-3 min-[1160px]:grid-cols-[minmax(0,18fr)_minmax(0,56fr)_minmax(0,26fr)]'
              }
            >
              <aside
                aria-label={showQuickMode ? undefined : '教案流程時間軸'}
                className={showQuickMode ? 'hidden' : 'min-w-0'}
              >
                {!showQuickMode ? (
                <GlassPanel className="rounded-2xl p-3">
                  <h2 className="text-lg font-bold">教學時間軸</h2>
                  <p className="mt-1 text-xs text-text-secondary">教案流程時間軸</p>
                  {readOnly ? (
                    <p className="mt-1 text-sm text-text-secondary">
                      課後回放：可切換教學活動，作答與其他控制已停用。
                    </p>
                  ) : null}
                  <div className="mt-2 grid gap-2">
                    {blocks.map((block, index) => (
                      <Button
                        key={block.id}
                        variant={block.id === activeBlockId ? 'primary' : 'secondary'}
                        className="min-h-12 justify-start text-left"
                        aria-label={`${index + 1} ${block.title}`}
                        onClick={() => actions.gotoBlock(block.id)}
                      >
                        <span className="mr-2 rounded-full bg-surface-panel px-2 text-sm text-text-primary">
                          {index + 1}
                        </span>
                        {block.title}
                      </Button>
                    ))}
                  </div>
                </GlassPanel>
                ) : null}
              </aside>

              <div className="grid min-w-0 content-start gap-3">
                {viewState.flippedPresenter ? (
                  <GlassPanel
                    data-testid="mentor-view-banner"
                    className="rounded-2xl border-accent-primary/40 bg-accent-primary-soft p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-body font-semibold text-text-primary">
                        {`巡堂導師模式：目前由 ${viewState.flippedPresenter.displayLabel} 上台投影主講，老師可巡堂引導並隨時收回主控權`}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="secondary"
                          className="min-h-12"
                          onClick={() =>
                            onSendCommand('control.set_view', {
                              view:
                                viewState.projectorView === 'flipped_dual'
                                  ? 'block'
                                  : 'flipped_dual',
                            })
                          }
                        >
                          切換雙視窗／單一畫面
                        </Button>
                        <Button
                          variant="secondary"
                          className="min-h-12"
                          onClick={() =>
                            onSendCommand('control.set_flipped_presenter', {
                              participantId: null,
                            })
                          }
                        >
                          立即收回主控權
                        </Button>
                      </div>
                    </div>
                  </GlassPanel>
                ) : null}
                {showQuickMode ? (
                  <>
                    <GlassPanel className="rounded-2xl p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-title font-bold text-text-primary">
                          {blocks.length === 0
                            ? '尚無單元'
                            : `第 ${currentBlockIndex + 1} / ${blocks.length} 單元`}
                        </span>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="secondary"
                            className="min-h-12"
                            disabled={!previousBlock}
                            onClick={() => {
                              if (previousBlock) actions.gotoBlock(previousBlock.id);
                            }}
                          >
                            上一單元
                          </Button>
                          <Button
                            variant="secondary"
                            className="min-h-12"
                            disabled={!nextBlock}
                            onClick={() => {
                              if (nextBlock) actions.gotoBlock(nextBlock.id);
                            }}
                          >
                            下一單元
                          </Button>
                          <Button
                            variant="secondary"
                            className="min-h-12"
                            onClick={() => setWhiteboardOpen(true)}
                          >
                            開啟共用白板
                          </Button>
                          <Button
                            variant="primary"
                            className="min-h-12"
                            onClick={() => updateQuickPresentation(false)}
                          >
                            展開完整翻轉控台
                          </Button>
                        </div>
                      </div>
                    </GlassPanel>
                    <ProjectorStatusPanel
                      state={viewState}
                      disabled={readOnly}
                      whiteboardToken={whiteboardToken}
                      whiteboards={whiteboards}
                      onSetView={(view) => onSendCommand('control.set_view', { view })}
                    />
                    <div className="min-w-0">{teachingPanel?.content}</div>
                  </>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-lg font-bold">授課主舞台</h2>
                      <div className="flex flex-wrap items-center gap-2">
                        {!readOnly ? (
                          <Button
                            variant="secondary"
                            className="min-h-12"
                            onClick={() => setFlipOpen(true)}
                          >
                            翻轉交接
                          </Button>
                        ) : null}
                        {!isBridge && !readOnly ? (
                          <Button
                            variant="secondary"
                            className="min-h-12"
                            onClick={() => updateQuickPresentation(true)}
                          >
                            極簡投影模式
                          </Button>
                        ) : null}
                        <span className="rounded-full bg-surface-panel px-3 py-1 text-sm font-semibold text-text-secondary">
                          {classGroups.length > 1 ? `${classGroups.length} 班同步共學中` : '單班進行中'}
                        </span>
                      </div>
                    </div>
                    <ProjectorStatusPanel
                      state={viewState}
                      disabled={readOnly}
                      whiteboardToken={whiteboardToken}
                      whiteboards={whiteboards}
                      onSetView={(view) => onSendCommand('control.set_view', { view })}
                    />
                    <SessionTabs
                      panels={unifiedPanels}
                      activeTabId={activeTab}
                      onTabChange={changeTab}
                      label="授課畫面分區"
                    />
                  </>
                )}
              </div>

              <div
                className={
                  showQuickMode
                    ? generalVideoVisible || isBridge
                      ? 'grid min-w-0 content-start gap-3'
                      : 'hidden'
                    : 'grid min-w-0 content-start gap-3'
                }
              >
                <div className={showQuickMode ? 'hidden' : 'grid min-w-0 content-start gap-3'}>
                  {!showQuickMode ? (
                    <aside
                      aria-label="即時互動與協作欄"
                      className="grid min-w-0 content-start gap-3"
                    >
                {isBridge ? (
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
                          <div
                            key={group.classGroupId}
                            className="grid gap-2 rounded-xl bg-surface-elevated p-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="font-semibold text-text-primary">{group.classLabel}</p>
                              <span className="text-xs text-text-secondary">
                                {group.isCurrentLead
                                  ? '主講'
                                  : group.scope === 'cross_school'
                                    ? '跨校'
                                    : '同校'}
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
                              ) : group.isOriginHost && session.canReclaimLead ? (
                                <Button
                                  variant="secondary"
                                  className="min-h-12"
                                  onClick={() => actions.reclaimLead()}
                                >
                                  收回主講
                                </Button>
                              ) : session.isCurrentLead ? (
                                <Button
                                  variant="secondary"
                                  className="min-h-12"
                                  onClick={() => actions.handoffLead(group.classGroupId)}
                                >
                                  移交主講
                                </Button>
                              ) : null}
                              <Button
                                variant={group.micActive ? 'danger' : 'secondary'}
                                className="min-h-12"
                                disabled={readOnly}
                                onClick={() =>
                                  actions.grantSpeak(group.classGroupId, !group.micActive)
                                }
                              >
                                {group.micActive ? '結束發言' : '准許此班發言'}
                              </Button>
                              <Button
                                variant="ghost"
                                className="min-h-12"
                                disabled={readOnly}
                                onClick={() =>
                                  actions.toggleLocalPractice(
                                    group.classGroupId,
                                    !group.localPracticePaused,
                                  )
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
                                  onClick={() => actions.forwardHand(hand.participantId, 'resolve')}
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
                ) : (
                  <>
                    <GlassPanel className="min-w-0 rounded-2xl p-3">
                      <h2 className="text-lg font-bold">本班即時動態</h2>
                      <p className="mt-2 text-sm text-text-secondary">
                        進班人數：{controller.students.length} 人
                      </p>
                      <div className="mt-2 grid gap-2">
                        {handRaises.length === 0 ? (
                          <p className="text-sm text-text-secondary">目前沒有學生舉手待協助。</p>
                        ) : (
                          handRaises.map((student) => (
                            <div
                              key={student.participantId}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-accent-warn px-3 py-2 text-sm text-on-accent"
                            >
                              <span className="font-bold">{student.displayName}</span>
                              <span>{student.anonAlias}</span>
                            </div>
                          ))
                        )}
                      </div>
                    </GlassPanel>
                    <GlassPanel className="min-w-0 rounded-2xl p-3">
                      <h2 className="text-lg font-bold">跨班共學提示</h2>
                      <p className="mt-2 text-sm text-text-secondary">
                        想和同校或跨校班級一起上課？點擊右上角「班班相聯」即可產生邀請碼，原地展開多班共學。
                      </p>
                    </GlassPanel>
                  </>
                )}
                    </aside>
                  ) : null}
                </div>

                <section
                  aria-label="課堂視訊精簡列"
                  hidden={!isBridge && !generalVideoVisible}
                  className="min-w-0 rounded-card border border-border-subtle bg-surface-elevated p-3"
                >
                  <h2 className="text-base font-bold">{isBridge ? '外置發言視訊' : '課堂視訊'}</h2>
                  <div className="mt-2 min-h-[180px]">
                    <MediaRoomPanel
                      sessionId={viewState.sessionId}
                      sessionStatus={viewState.status}
                      sessionToken={sessionToken}
                      layout={mediaLayout}
                      onLayoutChange={setMediaLayout}
                      onStageChange={setMediaStage}
                      onStatusChange={setMediaStatus}
                      recording={recordingStatus}
                      onOpenRecording={() => changeTab('recording')}
                      hideControlBar
                      controlsRef={mediaControlsRef}
                    />
                  </div>
                  {mediaStage !== 'idle' && activeTab !== 'media' ? (
                    <div
                      className="mt-2 flex flex-wrap items-center justify-between gap-2"
                      role="status"
                    >
                      <p className="text-sm font-semibold text-text-primary">
                        視訊進行中（小窗顯示，不佔用廣播主畫布）
                      </p>
                      <Button
                        variant="secondary"
                        className="min-h-12"
                        onClick={() => changeTab('media')}
                      >
                        視訊設定
                      </Button>
                    </div>
                  ) : null}
                </section>
              </div>
            </div>
          </div>
        }
      />
      {sharedDialogs}
    </>
  );
}
