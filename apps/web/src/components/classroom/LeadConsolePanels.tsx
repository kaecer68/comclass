import { Button, GlassPanel } from '@comclass/ui';
import type {
  PreClassSummary,
  ProjectedRoomState,
  ProjectedSubmission,
  WhiteboardDocumentsResponse,
} from '@comclass/contracts';
import { RemoteParticipationPanel } from '../RemoteParticipationPanel.js';
import { RecordingPanel } from '../RecordingPanel.js';
import type { MediaRoomStatus, MediaStage } from '../MediaRoomPanel.js';
import type { MediaRoomControls } from '../MediaRoomPanel.js';
import {
  MEDIA_LAYOUT_HINTS,
  MEDIA_LAYOUT_LABELS,
  MEDIA_LAYOUT_ORDER,
  type MediaLayout,
} from '../media/media-layout.js';
import type { SessionTabPanel } from '../session/SessionTabs.js';
import { TeachingStagePanel } from './TeachingStagePanel.js';
import { FieldCommandPanel } from './FieldCommandPanel.js';

export function createLeadConsolePanels(args: {
  state: ProjectedRoomState;
  submissions: ProjectedSubmission[];
  readOnly: boolean;
  isOnline: boolean;
  whiteboardToken?: string;
  whiteboards: WhiteboardDocumentsResponse | null;
  onReloadWhiteboards?: () => void;
  onSendCommand: (type: string, payload: unknown) => void;
  preClassSummary: PreClassSummary | null;
  hideTimeline?: boolean;
  students: ProjectedRoomState['participants'];
  raisedHands: ProjectedRoomState['participants'];
  mediaStage: MediaStage;
  mediaStatus: MediaRoomStatus | null;
  mediaLayout: MediaLayout;
  setMediaLayout: (layout: MediaLayout) => void;
  mediaControlsRef: { current: MediaRoomControls | null };
  setRecordingStatus: (status: { active: boolean; startedAt: number | null }) => void;
}): SessionTabPanel[] {
  const {
    state,
    submissions,
    readOnly,
    isOnline,
    whiteboardToken,
    whiteboards,
    onReloadWhiteboards,
    onSendCommand,
    preClassSummary,
    hideTimeline = false,
    students,
    raisedHands,
    mediaStage,
    mediaStatus,
    mediaLayout,
    setMediaLayout,
    mediaControlsRef,
    setRecordingStatus,
  } = args;
  const self = state.participants.find((participant) => participant.isSelf);
  const ownClassGroupId =
    self?.classGroupId ??
    state.classGroups?.find((group) => group.isOriginHost)?.classGroupId ??
    null;
  const isBridged = Boolean(state.bridgeActive) || (state.classGroups?.length ?? 0) > 1;
  const studentLabel = (participant: ProjectedRoomState['participants'][number]) =>
    isBridged &&
    ownClassGroupId &&
    participant.classGroupId &&
    participant.classGroupId !== ownClassGroupId
      ? participant.anonAlias
      : participant.displayName;

  return [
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
          hideTimeline={hideTimeline}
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
                  <span className="font-semibold">{studentLabel(participant)}</span>
                  <span className="text-sm text-text-secondary">{participant.anonAlias}</span>
                  <span className="flex flex-wrap items-center gap-1 text-xs">
                    {!participant.connected ? (
                      <span className="rounded-full bg-surface-elevated px-2 py-1">已離線</span>
                    ) : null}
                    {participant.speakingAllowed ? (
                      <span className="rounded-full bg-accent-live px-2 py-1 text-on-accent">
                        可發言
                      </span>
                    ) : null}
                    {participant.speakingRequested ? (
                      <span className="rounded-full bg-surface-elevated px-2 py-1">申請發言</span>
                    ) : null}
                  </span>
                </div>
              ))}
            </div>
          </GlassPanel>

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
                {raisedHands.length === 0 ? (
                  <p className="text-text-secondary">目前無人舉手</p>
                ) : null}
                {raisedHands.map((participant) => (
                  <div
                    key={participant.participantId}
                    className="rounded-xl bg-accent-warn p-3 text-on-accent"
                  >
                    <p className="font-bold">{studentLabel(participant)}</p>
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
}
