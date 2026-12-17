import type { Dispatch, ReactNode, SetStateAction } from 'react';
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
import { Button } from '@comclass/ui';
import type { ProjectedRoomState, WhiteboardDocumentsResponse } from '@comclass/contracts';
import { LazyMediaRoomPanel as MediaRoomPanel } from '../LazyMediaRoomPanel.js';
import type { MediaRoomStatus, MediaStage } from '../MediaRoomPanel.js';
import type { MediaRoomControls } from '../MediaRoomPanel.js';
import type { MediaLayout } from '../media/media-layout.js';
import { SessionShell, type SessionConnectionStatus } from '../session/SessionShell.js';
import { SessionTabs, type SessionTabPanel } from '../session/SessionTabs.js';
import { ProjectorStatusPanel } from '../ProjectorStatusPanel.js';
import { AppButton } from '../ui/AppButton.js';
import { AppIcon } from '../AppIcon.js';
import { ClassLinkButton } from './ClassLinkDialog.js';
import { RemoteAttendanceBubble } from './RemoteAttendanceBubble.js';
import { OnlineClassroomDock, type DockAction } from './OnlineClassroomDock.js';
import { OnlineClassroomDrawer } from './OnlineClassroomDrawer.js';
import { LeadBridgeLayout } from './LeadBridgeLayout.js';
import {
  ClassroomToolRegistry,
  type ClassroomToolContext,
  type ClassroomToolPlugin,
  type ClassroomToolTier,
} from './tool-registry.js';

export interface LeadClassroomLayoutProps {
  state: ProjectedRoomState;
  sessionTitle: string;
  studentCount: number;
  connectionStatus: SessionConnectionStatus;
  onBackToWorkspace?: () => void;
  onEndSession?: () => void;
  sessionToken?: string;
  whiteboardToken?: string;
  whiteboards: WhiteboardDocumentsResponse | null;
  lmsControls: ReactNode;
  panels: SessionTabPanel[];
  activeTab: string;
  changeTab: (id: string) => void;
  drawerOpen: boolean;
  setDrawerOpen: (updater: boolean | ((value: boolean) => boolean)) => void;
  mediaLayout: MediaLayout;
  setMediaLayout: Dispatch<SetStateAction<MediaLayout>>;
  mediaStage: MediaStage;
  setMediaStage: Dispatch<SetStateAction<MediaStage>>;
  mediaStatus: MediaRoomStatus | null;
  setMediaStatus: Dispatch<SetStateAction<MediaRoomStatus | null>>;
  mediaControlsRef: { current: MediaRoomControls | null };
  recordingStatus: { active: boolean; startedAt: number | null };
  endedSummary: ReactNode;
  sharedDialogs: ReactNode;
  onSendCommand: (type: string, payload: unknown) => void;
  readOnly: boolean;
  isOnline: boolean;
  raisedHands: ProjectedRoomState['participants'];
  generalVideoVisible: boolean;
  setWhiteboardOpen: (open: boolean) => void;
  setFlipOpen: (open: boolean) => void;
  setClassLinkOpen: (open: boolean) => void;
  toolContext: ClassroomToolContext;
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
    active: action.active,
    disabled: action.disabled,
  };
}

export function LeadClassroomLayout(props: LeadClassroomLayoutProps) {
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
    drawerOpen,
    setDrawerOpen,
    mediaLayout,
    setMediaLayout,
    mediaStage,
    setMediaStage,
    mediaStatus,
    setMediaStatus,
    mediaControlsRef,
    recordingStatus,
    endedSummary,
    sharedDialogs,
    onSendCommand,
    readOnly,
    isOnline,
    raisedHands,
    generalVideoVisible,
    setWhiteboardOpen,
    setFlipOpen,
    setClassLinkOpen,
    toolContext,
  } = props;
  const setActiveTab = changeTab;
  if (!isOnline && (state.bridgeActive || (state.classGroups?.length ?? 0) > 1)) {
    return <LeadBridgeLayout {...props} />;
  }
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
          toolContext={toolContext}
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
