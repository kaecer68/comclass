import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, GlassPanel } from '@comclass/ui';
import type {
  AiTutorSettings,
  ProjectedRoomState,
  PreClassSummary,
  WhiteboardDocumentsResponse,
} from '@comclass/contracts';
import { apiClient, getToken } from '../../lib/api-client.js';
import { useCountdown } from '../../lib/use-countdown.js';
import { useModuleFlags } from '../ui/ModuleGate.js';
import type { MediaRoomStatus, MediaStage } from '../LazyMediaRoomPanel.js';
import type { MediaRoomControls } from '../MediaRoomPanel.js';
import type { MediaLayout } from '../media/media-layout.js';
import type { SessionConnectionStatus } from '../session/SessionShell.js';
import { LeadLmsControls } from './LeadLmsControls.js';
import { LeadClassroomDialogs } from './LeadClassroomDialogs.js';
import { createLeadConsolePanels } from './LeadConsolePanels.js';
import { LeadClassroomLayout } from './LeadClassroomLayout.js';
import { CoTeacherConsole } from './CoTeacherConsole.js';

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
  /** 初始是否以極簡無線投影模式開啟（未提供時由 sessionStorage 判斷）。 */
  initialQuickPresentation?: boolean;
}

function orderedBlocks(state: ProjectedRoomState) {
  return [...state.blocksSummary].sort((left, right) => left.order - right.order);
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
  initialQuickPresentation,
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

  const moduleFlags = useModuleFlags();
  const toolContext = useMemo(
    () => ({ role: 'lead', deliveryMode: state.deliveryMode, moduleFlags }),
    [state.deliveryMode, moduleFlags],
  );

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

  const classGroupCount = state.classGroups?.length ?? 0;
  const allClassesLocked =
    classGroupCount > 1 && (state.classGroups ?? []).every((group) => group.studentsLocked);
  const lmsControls = (
    <LeadLmsControls
      state={state}
      readOnly={readOnly}
      countdown={countdown}
      aiSettings={aiSettings}
      aiBusy={aiBusy}
      onUpdateAiSettings={(patch) => void updateAiSettings(patch)}
      onSendCommand={onSendCommand}
      onOpenWhiteboard={() => setWhiteboardOpen(true)}
      lockLabel={
        classGroupCount > 1
          ? allClassesLocked
            ? `解除全部 ${classGroupCount} 班鎖定`
            : `鎖定全部 ${classGroupCount} 班學生畫面`
          : undefined
      }
      onToggleLock={
        classGroupCount > 1
          ? () =>
              onSendCommand('bridge.set_class_lock', {
                lockedAll: true,
                locked: !allClassesLocked,
              })
          : undefined
      }
    />
  );

  const panels = createLeadConsolePanels({
    state,
    submissions,
    readOnly,
    isOnline,
    whiteboardToken,
    whiteboards,
    onReloadWhiteboards,
    onSendCommand,
    preClassSummary,
    hideTimeline: !isOnline,
    students,
    raisedHands,
    mediaStage,
    mediaStatus,
    mediaLayout,
    setMediaLayout,
    mediaControlsRef,
    setRecordingStatus,
  });

  const sharedDialogs = (
    <LeadClassroomDialogs
      state={state}
      auditCode={storedAuditCode}
      classLinkOpen={classLinkOpen}
      onClassLinkOpenChange={setClassLinkOpen}
      whiteboardOpen={whiteboardOpen}
      onWhiteboardOpenChange={setWhiteboardOpen}
      whiteboards={whiteboards}
      whiteboardToken={whiteboardToken}
      sessionToken={sessionToken}
      isOnline={isOnline}
      flipOpen={flipOpen}
      onFlipOpenChange={setFlipOpen}
      students={students}
      readOnly={readOnly}
      onSendCommand={onSendCommand}
    />
  );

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

  if (state.viewerRole === 'co_teacher') {
    return (
      <CoTeacherConsole
        state={state}
        onSendCommand={onSendCommand}
        sessionToken={sessionToken}
        onBackToWorkspace={onBackToWorkspace}
        connectionStatus={connectionStatus}
      />
    );
  }

  return (
    <LeadClassroomLayout
      state={state}
      sessionTitle={sessionTitle}
      studentCount={studentCount}
      connectionStatus={connectionStatus}
      onBackToWorkspace={onBackToWorkspace}
      onEndSession={onEndSession}
      sessionToken={sessionToken}
      whiteboardToken={whiteboardToken}
      whiteboards={whiteboards}
      lmsControls={lmsControls}
      panels={panels}
      activeTab={activeTab}
      changeTab={changeTab}
      drawerOpen={drawerOpen}
      setDrawerOpen={setDrawerOpen}
      mediaLayout={mediaLayout}
      setMediaLayout={setMediaLayout}
      mediaStage={mediaStage}
      setMediaStage={setMediaStage}
      mediaStatus={mediaStatus}
      setMediaStatus={setMediaStatus}
      mediaControlsRef={mediaControlsRef}
      recordingStatus={recordingStatus}
      endedSummary={endedSummary}
      sharedDialogs={sharedDialogs}
      onSendCommand={onSendCommand}
      readOnly={readOnly}
      isOnline={isOnline}
      raisedHands={raisedHands}
      generalVideoVisible={generalVideoVisible}
      setWhiteboardOpen={setWhiteboardOpen}
      setFlipOpen={setFlipOpen}
      setClassLinkOpen={setClassLinkOpen}
      toolContext={toolContext}
      initialQuickPresentation={initialQuickPresentation}
    />
  );
}
