import { useEffect, useRef, useState } from 'react';
import {
  Circle,
  LayoutGrid,
  Lock,
  LockOpen,
  MonitorUp,
  PanelRight,
  Pause,
  Play,
  Presentation,
  Square,
  Timer,
  Users,
  Video,
  VideoOff,
  Mic,
  MicOff,
} from 'lucide-react';
import { Button, GlassPanel } from '@comclass/ui';
import type {
  AiTutorSettings,
  ProjectedRoomState,
  PreClassSummary,
  WhiteboardDocumentsResponse,
} from '@comclass/contracts';
import { apiClient, getToken } from '../../lib/api-client.js';
import { useCountdown } from '../../lib/use-countdown.js';
import { SESSION_STATUS_LABELS } from '../../lib/status-labels.js';
import { RemoteParticipationPanel } from '../RemoteParticipationPanel.js';
import { RecordingPanel } from '../RecordingPanel.js';
import {
  LazyMediaRoomPanel as MediaRoomPanel,
  type MediaRoomStatus,
  type MediaStage,
} from '../LazyMediaRoomPanel.js';
import type { MediaRoomControls } from '../MediaRoomPanel.js';
import { ClassLinkButton, ClassLinkDialog } from './ClassLinkDialog.js';
import { RemoteAttendanceBubble } from './RemoteAttendanceBubble.js';
import { OnlineClassroomDock, type DockAction } from './OnlineClassroomDock.js';
import { OnlineClassroomDrawer } from './OnlineClassroomDrawer.js';
import { WhiteboardOverlay } from './WhiteboardOverlay.js';
import { Modal } from '../ui/Modal.js';
import { AppButton } from '../ui/AppButton.js';
import {
  MEDIA_LAYOUT_HINTS,
  MEDIA_LAYOUT_LABELS,
  MEDIA_LAYOUT_ORDER,
  type MediaLayout,
} from '../media/media-layout.js';
import { SessionShell, type SessionConnectionStatus } from '../session/SessionShell.js';
import { SessionTabs, type SessionTabPanel } from '../session/SessionTabs.js';
import { ProjectorStatusPanel } from '../ProjectorStatusPanel.js';
import { AppIcon } from '../AppIcon.js';
import { TeachingStagePanel } from './TeachingStagePanel.js';
import { FieldCommandPanel } from './FieldCommandPanel.js';
import {
  ClassroomToolRegistry,
  type ClassroomToolPlugin,
  type ClassroomToolTier,
} from './tool-registry.js';

export interface LeadConsoleViewProps {
  state: ProjectedRoomState;
  onSendCommand: (type: string, payload: unknown) => void;
  onEndSession?: () => void;
  whiteboardToken?: string;
  sessionToken?: string;
  whiteboards?: WhiteboardDocumentsResponse | null;
  onReloadWhiteboards?: () => void;
  preClassSummary?: PreClassSummary | null;
  onBackToWorkspace?: () => void;
  /** 即時連線狀態，顯示在課堂外殼頁首 */
  connectionStatus?: SessionConnectionStatus;
  /** 課堂結束後一鍵建立課堂交流群組（教師） */
  onCreateCommunityGroup?: () => void;
  /** 建立課堂交流群組進行中 */
  communityGroupBusy?: boolean;
  /** 建立課堂交流群組的錯誤訊息 */
  communityGroupError?: string | null;
}

function orderedBlocks(state: ProjectedRoomState) {
  return [...state.blocksSummary].sort((left, right) => left.order - right.order);
}

function statusLabel(status: ProjectedRoomState['status']): string {
  const base = SESSION_STATUS_LABELS[status];
  return status === 'ended' ? `${base} · 唯讀` : base;
}

const LEAD_TAB_IDS = ['teaching', 'students', 'media', 'recording', 'field'] as const;
type LeadTabId = (typeof LEAD_TAB_IDS)[number];

function isLeadTabId(id: string): id is LeadTabId {
  return (LEAD_TAB_IDS as readonly string[]).includes(id);
}

interface StoredLeadSession {
  sessionId: string;
  token: string;
  joinCode: string;
  pairingCode: string;
  auditCode?: string | null;
}


function dockActionPlugin(action: DockAction, tier: ClassroomToolTier): ClassroomToolPlugin {
  return {
    id: action.id,
    tier,
    roles: ['lead'],
    deliveryModes: ['online'],
    label: action.label,
    ariaLabel: action.ariaLabel,
    icon: action.icon,
    onClick: action.onClick,
    danger: action.danger,
  };
}

export function LeadConsoleView({
  state,
  onSendCommand,
  onEndSession,
  whiteboardToken,
  sessionToken,
  whiteboards = null,
  onReloadWhiteboards,
  preClassSummary = null,
  onBackToWorkspace,
  connectionStatus = 'connected',
  onCreateCommunityGroup,
  communityGroupBusy = false,
  communityGroupError = null,
}: LeadConsoleViewProps) {
  const countdown = useCountdown(state.timer);
  const [aiSettings, setAiSettings] = useState<AiTutorSettings | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  /** 目前所在的授課畫面分區；預設停在授課，不會自動跳到課堂視訊。 */
  const [activeTab, setActiveTab] = useState<LeadTabId>('teaching');
  /** 課堂視訊目前是否已加入；切到其他分區時仍需顯示進行中提示。 */
  const [mediaStage, setMediaStage] = useState<MediaStage>('idle');
  /** 課堂視訊的版面模式；切換只換畫面位置，不會重連視訊房間。 */
  const [mediaLayout, setMediaLayout] = useState<MediaLayout>('side-by-side');
  /**
   * 一般教室的課堂視訊區塊是否顯示。
   * - 未加入視訊且不在「課堂視訊」分頁 → 不顯示，避免壓住右下角「遠距 N 人」氣泡。
   * - 已加入視訊或正在視訊分頁 → 顯示；掛載點不卸載，切換分區不會中斷視訊連線。
   */
  const generalVideoVisible = mediaStage !== 'idle' || activeTab === 'media';
  const isOnline = state.deliveryMode === 'online';
  const [classLinkOpen, setClassLinkOpen] = useState(false);
  const [whiteboardOpen, setWhiteboardOpen] = useState(false);
  /**
   * 線上教室右側抽屜的開關。
   * - 桌面（>= 1024px）預設展開，抽屜是右側固定欄。
   * - < 1024px 預設收合，讓手機／直立平板首眼看到視訊舞台。
   * SSR 或測試環境沒有 matchMedia 時一律收合（避免誤判成桌面寬度）。
   */
  const [drawerOpen, setDrawerOpen] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(min-width: 1024px)').matches;
  });
  const [flipOpen, setFlipOpen] = useState(false);
  const mediaControlsRef = useRef<MediaRoomControls | null>(null);
  const [storedAuditCode, setStoredAuditCode] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(`comclass.lead.${state.sessionId}`);
      if (raw) setStoredAuditCode((JSON.parse(raw) as StoredLeadSession).auditCode ?? null);
    } catch {
      setStoredAuditCode(null);
    }
  }, [state.sessionId]);
  /** 視訊狀態由 MediaRoomPanel 回報，讓分區控制與錄影快捷看得到真實狀態。 */
  const [mediaStatus, setMediaStatus] = useState<MediaRoomStatus | null>(null);
  /** 錄影狀態由錄影面板回報（不自行猜測後端狀態）。 */
  const [recordingStatus, setRecordingStatus] = useState<{
    active: boolean;
    startedAt: number | null;
  }>({ active: false, startedAt: null });

  function changeTab(id: string) {
    if (isLeadTabId(id)) setActiveTab(id);
  }

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let cancelled = false;
    void apiClient
      .getAiTutorSettings(state.sessionId, token)
      .then((next) => {
        if (!cancelled) setAiSettings(next);
      })
      .catch(() => {
        if (!cancelled) setAiSettings(null);
      });
    return () => {
      cancelled = true;
    };
  }, [state.sessionId]);

  async function updateAiSettings(patch: { enabled?: boolean; maxHintLevel?: number }) {
    const token = getToken();
    if (!token || aiBusy) return;
    setAiBusy(true);
    try {
      const next = await apiClient.updateAiTutorSettings(state.sessionId, patch, token);
      setAiSettings(next);
    } finally {
      setAiBusy(false);
    }
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      // 分頁列用左右方向鍵切換分區，不要同時切換教學活動。
      if (target instanceof HTMLElement && target.closest('[role="tablist"]')) return;
      const index = blocks.findIndex((block) => block.id === state.activeBlockId);
      if (event.key === 'ArrowRight' && index >= 0 && index < blocks.length - 1) {
        onSendCommand('control.goto_block', { blockId: blocks[index + 1]?.id });
      }
      if (event.key === 'ArrowLeft' && index > 0) {
        onSendCommand('control.goto_block', { blockId: blocks[index - 1]?.id });
      }
      if (event.key === 'l') {
        onSendCommand('control.set_lock', { locked: !state.screenLocked });
      }
      if (event.key === 'a') {
        onSendCommand('control.set_anonymous', { anonymous: !state.projectorAnonymous });
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state, onSendCommand]);

  const blocks = orderedBlocks(state);
  const raisedHands = state.participants.filter((participant) => participant.handRaised);
  const submissions = state.submissions ?? [];
  const readOnly = state.status === 'ended';
  /**
   * 頁首標題優先顯示「班級・教案」名稱；取不到名稱才退回課堂代碼，
   * 讓教師一眼看出自己在哪一堂課而不是只看到一串代碼。
   */
  const [sessionLabel, setSessionLabel] = useState<string | null>(null);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let cancelled = false;
    void apiClient
      .listSessions({}, token)
      .then((rows) => {
        if (cancelled) return;
        const row = rows.find((item) => item.id === state.sessionId);
        const parts = [row?.courseName, row?.lessonTitle].filter(
          (value): value is string => Boolean(value && value.trim()),
        );
        setSessionLabel(parts.length > 0 ? parts.join('・') : null);
      })
      .catch(() => {
        if (!cancelled) setSessionLabel(null);
      });
    return () => {
      cancelled = true;
    };
  }, [state.sessionId]);

  const sessionTitle =
    sessionLabel ?? (state.joinCode ? `課堂代碼 ${state.joinCode}` : '課堂');
  const students = state.participants.filter((participant) => participant.role === 'student');
  const studentCount = students.length;

  const lmsControls = (
          <GlassPanel className="rounded-2xl p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant={state.screenLocked ? 'lock' : 'primary'}
                  disabled={readOnly}
                  onClick={() => onSendCommand('control.set_lock', { locked: !state.screenLocked })}
                >
                  <AppIcon icon={state.screenLocked ? LockOpen : Lock} />
                  {state.screenLocked ? '解除鎖定' : '鎖定學生畫面'}
                </Button>
                <Button
                  variant="secondary"
                  disabled={readOnly}
                  onClick={() =>
                    onSendCommand('control.set_anonymous', {
                      anonymous: !state.projectorAnonymous,
                    })
                  }
                >
                  {state.projectorAnonymous ? '匿名開關：開' : '匿名開關：關'}
                </Button>
                {[1, 3, 5].map((minutes) => (
                  <Button
                    key={minutes}
                    variant="ghost"
                    disabled={readOnly}
                    onClick={() =>
                      onSendCommand('control.set_timer', {
                        durationSeconds: minutes * 60,
                        running: true,
                      })
                    }
                  >
                    {minutes} 分
                  </Button>
                ))}
                <Button
                  variant="ghost"
                  disabled={readOnly}
                  onClick={() => onSendCommand('control.set_timer', { endsAtMs: null, running: false })}
                >
                  停止計時
                </Button>
                <Button
                  variant="secondary"
                  disabled={readOnly}
                  onClick={() => setWhiteboardOpen(true)}
                >
                  開白板
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-sm font-semibold">
                {countdown ? <span>倒數 {countdown}</span> : null}
                <span>{statusLabel(state.status)}</span>
                <span>投影配對碼 {state.pairingCode}</span>
                <span>課堂代碼 {state.joinCode}</span>
                {aiSettings ? (
                  <>
                    <label className="flex min-h-12 items-center gap-2 rounded-xl bg-surface-panel px-3">
                      <input
                        type="checkbox"
                        checked={aiSettings.enabled}
                        disabled={readOnly || aiBusy}
                        onChange={(event) => void updateAiSettings({ enabled: event.target.checked })}
                      />
                      AI 助教
                    </label>
                    <label className="flex min-h-12 items-center gap-2 rounded-xl bg-surface-panel px-3">
                      提示上限
                      <select
                        className="min-h-12 rounded-lg border border-border-subtle bg-surface-canvas px-2"
                        value={aiSettings.maxHintLevel}
                        disabled={readOnly || aiBusy}
                        onChange={(event) =>
                          void updateAiSettings({ maxHintLevel: Number(event.target.value) })
                        }
                      >
                        {[0, 1, 2, 3].map((level) => (
                          <option key={level} value={level}>
                            {level}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                ) : null}
                {state.status === 'scheduled' ? (
                  <Button
                    variant="secondary"
                    onClick={() => onSendCommand('control.open_pre_class', {})}
                  >
                    開放課前預習
                  </Button>
                ) : null}
                {state.status === 'scheduled' || state.status === 'pre_class' ? (
                  <Button onClick={() => onSendCommand('control.start_session', {})}>
                    開始上課
                  </Button>
                ) : null}
              </div>
            </div>
          </GlassPanel>
  );

  const panels: SessionTabPanel[] = [
    {
      id: 'teaching',
      label: '授課',
      hint: '廣播主畫布：目前內容、白板、測驗統計、作答投影與教學活動時間軸。',
      content: (
        <TeachingStagePanel
          state={state}
          submissions={submissions}
          readOnly={readOnly}
          isOnline={isOnline}
          whiteboardToken={whiteboardToken}
          whiteboards={whiteboards}
          onReloadWhiteboards={onReloadWhiteboards}
          onSendCommand={onSendCommand}
          preClassSummary={preClassSummary}
        />
      ),
    },
    {
      id: 'students',
      label: '學生',
      hint: '進班學生、遠距參與、等候室、發言權、出席與待協助學生。',
      badge: raisedHands.length > 0 ? `${raisedHands.length} 人舉手` : undefined,
      content: (
        <div className="grid gap-3">
          <GlassPanel className="rounded-2xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold">進班學生</h2>
              <span className="text-sm text-text-secondary">{students.length} 人</span>
            </div>
            {students.length === 0 ? (
              <p className="mt-2 text-text-secondary">目前沒有學生進班。</p>
            ) : null}
            <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {students.map((participant) => (
                <div
                  key={participant.participantId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-panel px-3 py-2"
                >
                  <span className="font-semibold">{participant.displayName}</span>
                  <span className="text-sm text-text-secondary">{participant.anonAlias}</span>
                  <span className="flex flex-wrap items-center gap-1 text-xs">
                    {!participant.connected ? (
                      <span className="rounded-full bg-surface-elevated px-2 py-1">已離線</span>
                    ) : null}
                    {participant.speakingAllowed ? (
                      <span className="rounded-full bg-accent-live px-2 py-1 text-on-accent">可發言</span>
                    ) : null}
                    {participant.speakingRequested ? (
                      <span className="rounded-full bg-surface-elevated px-2 py-1">申請發言</span>
                    ) : null}
                  </span>
                </div>
              ))}
            </div>
          </GlassPanel>

          {/*
            一般教室：兩個區塊左右並排（>= 1024px 才雙欄）。
            線上教室：同一份內容放在 320–360px 的右側抽屜裡，改為單欄垂直堆疊，
            避免「教學時間軸」被擠成直排斷字。
          */}
          <div
            className={
              isOnline
                ? 'grid gap-3'
                : 'grid gap-3 lg:grid-cols-[minmax(0,20fr)_minmax(0,55fr)]'
            }
          >
            <GlassPanel className="rounded-2xl p-4">
              <h2 className="text-lg font-bold">待協助學生</h2>
              <div className="mt-2 grid gap-2">
                {raisedHands.length === 0 ? <p className="text-text-secondary">目前無人舉手</p> : null}
                {raisedHands.map((participant) => (
                  <div
                    key={participant.participantId}
                    className="rounded-xl bg-accent-warn p-3 text-on-accent"
                  >
                    <p className="font-bold">{participant.displayName}</p>
                    <p className="text-sm">{participant.anonAlias}</p>
                  </div>
                ))}
              </div>
            </GlassPanel>
            <div className="min-w-0">
              <RemoteParticipationPanel
                sessionId={state.sessionId}
                sessionStatus={state.status}
              />
            </div>
          </div>
        </div>
      ),
    },
    {
      id: 'media',
      label: '課堂視訊',
      hint: '視訊版面與狀態控制；視訊畫面固定顯示在右側（手機在上方），切換版面不會中斷連線。',
      badge: mediaStage === 'idle' ? undefined : '進行中',
      content: (
        <div className="grid gap-3">
          <GlassPanel className="rounded-2xl p-4">
            <h2 className="text-lg font-bold">課堂視訊控制</h2>
            <p className="mt-1 text-sm text-text-secondary" role="status" aria-live="polite">
              {mediaStatus?.statusText ?? '尚未加入視訊。'}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {MEDIA_LAYOUT_ORDER.map((option) => (
                <Button
                  key={option}
                  variant={mediaLayout === option ? 'primary' : 'secondary'}
                  className="min-h-12"
                  aria-pressed={mediaLayout === option}
                  onClick={() => setMediaLayout(option)}
                >
                  {MEDIA_LAYOUT_LABELS[option]}
                </Button>
              ))}
            </div>
            <p className="mt-2 text-sm text-text-secondary">{MEDIA_LAYOUT_HINTS[mediaLayout]}</p>
            {mediaStatus && mediaStatus.stage === 'joined' ? (
              <p className="mt-1 text-sm text-text-secondary">
                視訊房間已有 {mediaStatus.participantCount} 人參與。
              </p>
            ) : null}
            {/*
              一般教室沒有底部 Dock，視訊控制放在這個分頁；
              線上教室由底部 Meet Dock 接手，不重複顯示。
            */}
            {!isOnline && mediaStatus?.stage === 'joined' ? (
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  className="min-h-12"
                  aria-pressed={mediaStatus.micEnabled}
                  onClick={() => void mediaControlsRef.current?.toggleMic()}
                >
                  {mediaStatus.micEnabled ? '關閉麥克風' : '開啟麥克風'}
                </Button>
                <Button
                  variant="secondary"
                  className="min-h-12"
                  aria-pressed={mediaStatus.cameraEnabled}
                  onClick={() => void mediaControlsRef.current?.toggleCamera()}
                >
                  {mediaStatus.cameraEnabled ? '關閉攝影機' : '開啟攝影機'}
                </Button>
                <Button
                  variant="secondary"
                  className="min-h-12"
                  onClick={() => mediaControlsRef.current?.leave()}
                >
                  離開視訊
                </Button>
              </div>
            ) : null}
          </GlassPanel>
        </div>
      ),
    },
    {
      id: 'recording',
      label: '錄影',
      hint: '開始或停止錄影，處理字幕與發布。',
      content: (
        <div className="grid gap-3">
          <RecordingPanel
            sessionId={state.sessionId}
            sessionStatus={state.status}
            onStatusChange={setRecordingStatus}
          />
        </div>
      ),
    },
    {
      id: 'field',
      label: '外景',
      hint: '指派外景任務並查看回傳素材。',
      badge: '即將推出',
      content: (
        <div className="grid gap-3">
          <FieldCommandPanel state={state} onSendCommand={onSendCommand} />
          <p className="rounded-2xl bg-surface-panel px-3 py-2 text-sm text-text-secondary">
            外景任務指揮與素材照片牆已可用；觀課者管理與公開觀課即將推出，目前只顯示觀課人數。
          </p>
        </div>
      ),
    },
  ];


  const sharedDialogs = (
    <>
      <ClassLinkDialog
        open={classLinkOpen}
        onClose={() => setClassLinkOpen(false)}
        state={state}
        auditCode={storedAuditCode}
      />
      <WhiteboardOverlay
        open={whiteboardOpen}
        onClose={() => setWhiteboardOpen(false)}
        whiteboards={whiteboards}
        activeBlockId={state.activeBlockId}
        token={whiteboardToken}
        userName="教師"
        theme={isOnline ? 'online' : 'general'}
      />
      <Modal
        open={flipOpen}
        onClose={() => setFlipOpen(false)}
        title="翻轉組長與小老師展示"
        description="讓學生上台展示作品或發言，課堂主控權仍由教師保留。"
      >
        <div className="grid gap-3">
          <p className="text-body text-text-secondary">
            選擇一位學生開啟發言權，或到「授課」分區將學生作品匿名投影分享；若要讓學生協同備課，可在班級名冊設為協同教師。
          </p>
          <ul className="grid max-h-72 gap-2 overflow-y-auto">
            {students.map((student) => (
              <li key={student.participantId}>
                <AppButton
                  variant={student.speakingAllowed ? 'secondary' : 'outline'}
                  className="w-full justify-between"
                  disabled={readOnly}
                  onClick={() =>
                    onSendCommand('control.set_speaking', {
                      participantId: student.participantId,
                      allowed: !student.speakingAllowed,
                    })
                  }
                >
                  <span>{student.displayName}</span>
                  <span className="text-meta">
                    {student.speakingAllowed ? '收回發言權' : '開放發言（翻轉展示）'}
                  </span>
                </AppButton>
              </li>
            ))}
          </ul>
        </div>
      </Modal>
    </>
  );

  /**
   * 課堂結束總結：老師下課後可以一鍵建立「課堂交流群組」，
   * 學生在社群裡繼續提問（社群群組沒有 courseId，以 sessionId 連結）。
   */
  const endedSummary = readOnly ? (
    <GlassPanel className="rounded-2xl p-4">
      <h2 className="text-xl font-bold text-text-primary">課堂已結束</h2>
      <p className="mt-1 text-sm text-text-secondary">
        可一鍵建立課堂交流群組，讓學生在課後繼續討論與提問。
      </p>
      <div className="mt-3">
        <Button
          variant="secondary"
          onClick={() => onCreateCommunityGroup?.()}
          disabled={!onCreateCommunityGroup || communityGroupBusy}
        >
          {communityGroupBusy ? '建立中…' : '建立課堂交流群組'}
        </Button>
      </div>
      {communityGroupError ? (
        <p role="alert" className="mt-2 text-sm font-semibold text-accent-warn">
          {communityGroupError}
        </p>
      ) : null}
    </GlassPanel>
  ) : null;

  if (isOnline) {
    const dockPrimary: DockAction[] = [
      {
        id: 'mic',
        label: '麥克風',
        ariaLabel: mediaStatus?.micEnabled ? '關閉麥克風' : '開啟麥克風',
        icon: mediaStatus?.micEnabled ? Mic : MicOff,
        active: mediaStatus?.micEnabled ?? false,
        disabled: !mediaStatus?.canPublish,
        onClick: () => void mediaControlsRef.current?.toggleMic(),
      },
      {
        id: 'camera',
        label: '攝影機',
        ariaLabel: mediaStatus?.cameraEnabled ? '關閉攝影機' : '開啟攝影機',
        icon: mediaStatus?.cameraEnabled ? Video : VideoOff,
        active: mediaStatus?.cameraEnabled ?? false,
        disabled: !mediaStatus?.canPublish,
        onClick: () => void mediaControlsRef.current?.toggleCamera(),
      },
      {
        id: 'share',
        label: '分享',
        ariaLabel: mediaStatus?.screenSharing ? '停止分享螢幕' : '分享螢幕畫面',
        icon: MonitorUp,
        active: mediaStatus?.screenSharing ?? false,
        disabled: !mediaStatus?.canPublish,
        onClick: () => void mediaControlsRef.current?.toggleScreenShare(),
      },
      {
        id: 'whiteboard',
        label: '白板',
        ariaLabel: '開啟共用電子白板',
        icon: Presentation,
        onClick: () => setWhiteboardOpen(true),
      },
    ];
    const dockSecondary: DockAction[] = [
      {
        id: 'flip',
        label: '翻轉',
        ariaLabel: '翻轉組長與小老師展示',
        icon: Users,
        disabled: readOnly,
        onClick: () => setFlipOpen(true),
      },
      {
        id: 'lock',
        label: '鎖定',
        ariaLabel: state.screenLocked ? '解除鎖定學生畫面' : '鎖定學生畫面',
        icon: state.screenLocked ? LockOpen : Lock,
        active: state.screenLocked,
        disabled: readOnly,
        onClick: () => onSendCommand('control.set_lock', { locked: !state.screenLocked }),
      },
      {
        id: 'blank',
        label: '投影',
        ariaLabel: state.projectorView === 'blank' ? '開始投影' : '暫停投影畫面',
        icon: state.projectorView === 'blank' ? Play : Pause,
        active: state.projectorView === 'blank',
        disabled: readOnly,
        onClick: () =>
          onSendCommand('control.set_view', {
            view: state.projectorView === 'blank' ? 'block' : 'blank',
          }),
      },
      {
        id: 'timer',
        label: '計時',
        ariaLabel: '開始 3 分鐘計時',
        icon: Timer,
        disabled: readOnly,
        onClick: () =>
          onSendCommand('control.set_timer', { durationSeconds: 180, running: true }),
      },
      {
        id: 'recording',
        label: '錄影',
        ariaLabel: '開啟錄影管理',
        icon: Circle,
        active: recordingStatus.active,
        onClick: () => {
          setActiveTab('recording');
          setDrawerOpen(true);
        },
      },
      {
        id: 'grid',
        label: '版面',
        ariaLabel: '切換視訊版面',
        icon: LayoutGrid,
        onClick: () =>
          setMediaLayout((current) =>
            current === 'side-by-side' ? 'pip' : current === 'pip' ? 'fullscreen' : 'side-by-side',
          ),
      },
    ];
    const toolRegistry = new ClassroomToolRegistry([
      ...dockPrimary.map((action) => dockActionPlugin(action, 'core')),
      ...dockSecondary.slice(0, 4).map((action) => dockActionPlugin(action, 'contextual')),
      ...dockSecondary.slice(4).map((action) => dockActionPlugin(action, 'pinnable')),
    ]);

    return (
      <div data-theme="online" className="min-h-screen bg-surface-canvas text-text-primary">
        <SessionShell
          courseName={sessionTitle}
          roleLabel="教師"
          connectionStatus={connectionStatus}
          studentCount={studentCount}
          onBackToWorkspace={onBackToWorkspace}
          backLabel="返回教師工作台"
          headerActions={
            /*
              抽屜按鈕放在【班班相聯】左側，讓兩類教室頂部右側最後三顆按鈕
              順序完全一致：【班班相聯】【返回教師工作台】【下課】。
            */
            <>
              <AppButton
                variant="ghost"
                icon={<AppIcon icon={PanelRight} className="h-5 w-5" />}
                aria-label="切換側邊抽屜"
                aria-expanded={drawerOpen}
                onClick={() => setDrawerOpen((value) => !value)}
              >
                抽屜
              </AppButton>
              <ClassLinkButton onClick={() => setClassLinkOpen(true)} />
            </>
          }
          onLeaveSession={onEndSession ? () => onEndSession() : undefined}
          leaveLabel={readOnly ? '已下課' : '下課'}
          leaveHint="下課後學生端會進入唯讀回放，之後仍可從課堂管理重新進入。"
          leaveDisabled={readOnly}
          primary={
            <div className="flex min-h-[calc(100dvh-148px)] items-stretch gap-3 pb-20">
              <div className="flex min-w-0 flex-1 flex-col gap-3 pb-24">
                {endedSummary}
                <ProjectorStatusPanel
                  state={state}
                  disabled={readOnly}
                  whiteboardToken={whiteboardToken}
                  whiteboards={whiteboards}
                  onSetView={(view) => onSendCommand('control.set_view', { view })}
                />
                <div className="min-h-[420px] flex-1 rounded-hero border border-border-subtle bg-surface-elevated p-3">
                  <MediaRoomPanel
                    sessionId={state.sessionId}
                    sessionStatus={state.status}
                    sessionToken={sessionToken}
                    layout={mediaLayout}
                    onLayoutChange={setMediaLayout}
                    onStageChange={setMediaStage}
                    onStatusChange={setMediaStatus}
                    recording={recordingStatus}
                    onOpenRecording={() => {
                      setActiveTab('recording');
                      setDrawerOpen(true);
                    }}
                    hideControlBar
                    controlsRef={mediaControlsRef}
                  />
                </div>
              </div>
              <OnlineClassroomDrawer
                open={drawerOpen}
                onClose={() => setDrawerOpen(false)}
                tabs={[
                  {
                    id: 'flow',
                    label: '流程與 AI',
                    content: (
                      <div className="grid gap-3">
                        {lmsControls}
                        <SessionTabs
                          panels={panels.filter((panel) =>
                            panel.id === 'teaching' || panel.id === 'recording' || panel.id === 'field',
                          )}
                          activeTabId={activeTab === 'recording' ? 'recording' : activeTab === 'field' ? 'field' : 'teaching'}
                          onTabChange={changeTab}
                          label="教學流程分區"
                        />
                      </div>
                    ),
                  },
                  {
                    id: 'rollcall',
                    label: '點名催叫',
                    content: (
                      <div className="grid gap-3">
                        <div className="rounded-tile bg-surface-panel p-3 text-body">
                          目前進班學生 <strong>{studentCount}</strong> 人
                          {raisedHands.length > 0 ? `・${raisedHands.length} 人舉手` : ''}
                        </div>
                        <SessionTabs
                          panels={panels.filter((panel) => panel.id === 'students' || panel.id === 'media')}
                          activeTabId={activeTab === 'media' ? 'media' : 'students'}
                          onTabChange={changeTab}
                          label="點名與視訊分區"
                        />
                      </div>
                    ),
                  },
                  {
                    id: 'community',
                    label: '班與人聯',
                    content: (
                      <div className="grid gap-3 text-body text-text-secondary">
                        <p>課堂代碼：<strong className="text-text-primary">{state.joinCode}</strong></p>
                        <p>投影配對碼：<strong className="text-text-primary">{state.pairingCode}</strong></p>
                        <p>跨班或跨校對聯請使用頂部列右側的【班班相聯】按鈕。</p>
                      </div>
                    ),
                  },
                ]}
              />
            </div>
          }
        />
        <OnlineClassroomDock
          drawerOpen={drawerOpen}
          primaryActions={dockPrimary}
          secondaryActions={dockSecondary}
          registry={toolRegistry}
          toolContext={{ role: 'lead', deliveryMode: 'online' }}
          hangupAction={{
            id: 'hangup',
            label: '掛斷',
            ariaLabel: '結束課堂並掛斷',
            icon: Square,
            danger: true,
            disabled: readOnly,
            onClick: () => onEndSession?.(),
          }}
        />
        {sharedDialogs}
      </div>
    );
  }

  return (
    <>
      <SessionShell
        theme="general"
        courseName={sessionTitle}
        roleLabel="教師"
        connectionStatus={connectionStatus}
        studentCount={studentCount}
        onBackToWorkspace={onBackToWorkspace}
        backLabel="返回教師工作台"
        headerActions={<ClassLinkButton onClick={() => setClassLinkOpen(true)} />}
        onLeaveSession={onEndSession ? () => onEndSession() : undefined}
        leaveLabel={readOnly ? '已下課' : '下課'}
        leaveHint="下課後學生端會進入唯讀回放，之後仍可從課堂管理重新進入。"
        leaveDisabled={readOnly}
        primary={
          <div className="grid gap-3 pb-24">
            {endedSummary}
            {/*
              遠距參與氣泡：>= 640px 浮動在視窗右下角；
              < 640px 為主區內的靜態列，避免浮動氣泡壓住授課操作按鈕。
            */}
            <RemoteAttendanceBubble state={state} sessionToken={sessionToken} />
            {lmsControls}
            <ProjectorStatusPanel
              state={state}
              disabled={readOnly}
              whiteboardToken={whiteboardToken}
              whiteboards={whiteboards}
              onSetView={(view) => onSendCommand('control.set_view', { view })}
            />
            {/*
              課堂視訊掛載點：一般教室唯一的視訊掛載位置。
              - 未加入視訊且不在「課堂視訊」分頁時不顯示，避免壓住右下角「遠距 N 人」氣泡。
              - 區塊本身不卸載（只用 hidden 隱藏），切換分區不會中斷進行中的視訊連線。
              - 視訊進行中時以輕量狀態列提示；實際畫面走浮動小窗，避開右下角氣泡。
            */}
            <section
              aria-label="課堂視訊精簡列"
              hidden={!generalVideoVisible}
              className="rounded-card border border-border-subtle bg-surface-elevated p-3"
            >
              {mediaStage !== 'idle' && activeTab !== 'media' ? (
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2" role="status">
                  <p className="text-body font-semibold text-text-primary">視訊進行中（小窗顯示，不佔用廣播主畫布）</p>
                  <Button variant="secondary" className="min-h-12" onClick={() => setActiveTab('media')}>
                    視訊設定
                  </Button>
                </div>
              ) : null}
              <MediaRoomPanel
                sessionId={state.sessionId}
                sessionStatus={state.status}
                sessionToken={sessionToken}
                layout={mediaStage === 'joined' ? 'pip' : mediaLayout}
                onLayoutChange={setMediaLayout}
                onStageChange={setMediaStage}
                onStatusChange={setMediaStatus}
                recording={recordingStatus}
                onOpenRecording={() => setActiveTab('recording')}
                hideControlBar
                controlsRef={mediaControlsRef}
              />
            </section>
            <SessionTabs
              panels={panels}
              activeTabId={activeTab}
              onTabChange={changeTab}
              label="授課畫面分區"
            />
          </div>
        }
      />
      {sharedDialogs}
    </>
  );
}


