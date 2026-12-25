import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Hand, Mic, MicOff, PhoneOff, Video, VideoOff } from 'lucide-react';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { ProjectedRoomState, WhiteboardDocumentsResponse } from '@comclass/contracts';
import { apiClient, getErrorMessage } from '../lib/api-client.js';
import { findWhiteboardDocument, useWhiteboardDocuments, useWhiteboardOverlaySignal } from '../lib/use-whiteboards.js';
import { loadDraft, saveDraftSilently, uuidv7 } from '../lib/ws-client.js';
import { useSessionWs } from '../lib/use-session-ws.js';
import { readStoredSessionToken } from '../lib/stored-session.js';

const WhiteboardPanel = lazy(() =>
  import('../components/WhiteboardPanel.js').then((module) => ({
    default: module.WhiteboardPanel,
  })),
);
import { useCountdown } from '../lib/use-countdown.js';
import { AiTutorPanel } from '../components/AiTutorPanel.js';
import { SystemCapabilityGate } from '../components/ui/SystemCapabilitiesGate.js';
import { LazyMediaRoomPanel as MediaRoomPanel } from '../components/LazyMediaRoomPanel.js';
import type { MediaRoomControls, MediaRoomStatus } from '../components/LazyMediaRoomPanel.js';
import { ClassLinkButton, ClassLinkDialog } from '../components/classroom/ClassLinkDialog.js';
import { OnlineClassroomDock, type DockAction } from '../components/classroom/OnlineClassroomDock.js';
import { resolveClassWhiteboardDocument } from '../components/classroom/WhiteboardOverlay.js';
import type { MediaLayout } from '../components/media/media-layout.js';
import { SessionShell, type SessionConnectionStatus } from '../components/session/SessionShell.js';
import { AppIcon } from '../components/AppIcon.js';

export interface StudentSessionViewProps {
  state: ProjectedRoomState;
  onSendCommand: (type: string, payload: unknown, clientMutationId?: string) => void;
  whiteboardToken?: string;
  sessionToken?: string;
  whiteboards?: WhiteboardDocumentsResponse | null;
  onBackToWorkspace?: () => void;
  onLeaveRemote?: () => void;
  /** 即時連線狀態，顯示在課堂外殼頁首 */
  connectionStatus?: SessionConnectionStatus;
  /** 是否在實體教室內（true 時學生自動關閉遠端視訊以省頻寬）。 */
  inPhysicalRoom?: boolean;
  /** 需要時可覆寫 receiveVideo。 */
  receiveVideo?: boolean;
}

export function StudentSessionView({
  state,
  onSendCommand,
  whiteboardToken,
  sessionToken,
  whiteboards = null,
  onBackToWorkspace,
  onLeaveRemote,
  connectionStatus = 'connected',
  inPhysicalRoom = true,
  receiveVideo,
}: StudentSessionViewProps) {
  const [answers, setAnswers] = useState<Record<string, unknown>>(
    () => loadDraft<Record<string, unknown>>(state.sessionId, state.activeBlockId) ?? {},
  );
  const block = state.activeBlock;
  const readOnly = state.status === 'ended';
  const countdown = useCountdown(state.timer);

  useEffect(() => {
    setAnswers(loadDraft<Record<string, unknown>>(state.sessionId, state.activeBlockId) ?? {});
  }, [state.sessionId, state.activeBlockId]);

  function updateAnswer(questionId: string, value: unknown) {
    const next = { ...answers, [questionId]: value };
    setAnswers(next);
    saveDraftSilently(state.sessionId, state.activeBlockId, next);
  }

  function submit() {
    onSendCommand(
      'student.submit_quiz',
      { blockId: state.activeBlockId, answers },
      uuidv7(),
    );
  }

  // 發言權僅對學生節點有意義；其他角色不顯示發言控制。
  const self =
    state.viewerRole === 'student'
      ? state.participants.find((participant) => participant.isSelf)
      : undefined;
  const speakingAllowed = self?.speakingAllowed ?? false;
  const speakingRequested = self?.speakingRequested ?? false;
  /**
   * 音視訊房間回報的實際發布權限。
   * 還沒加入音視訊時是 null，此時以教師的授權狀態為準。
   */
  const [liveSpeakingAllowed, setLiveSpeakingAllowed] = useState<boolean | null>(null);
  const effectiveSpeakingAllowed = liveSpeakingAllowed ?? speakingAllowed;
  /** 視訊版面：教材與視訊同時存在，切換版面不會中斷連線。 */
  const [mediaLayout, setMediaLayout] = useState<MediaLayout>('side-by-side');
  const isOnline = state.deliveryMode === 'online';
  const [classLinkOpen, setClassLinkOpen] = useState(false);
  const [promptCollapsed, setPromptCollapsed] = useState(false);
  const [mediaStatus, setMediaStatus] = useState<MediaRoomStatus | null>(null);
  const shouldReceiveVideo = receiveVideo ?? !inPhysicalRoom;
  const mediaControlsRef = useRef<MediaRoomControls | null>(null);
  const sharedDoc = resolveClassWhiteboardDocument(whiteboards, state.activeBlockId);
  const teacherOverlayOpen = useWhiteboardOverlaySignal(sharedDoc?.documentName, whiteboardToken);
  const selfAnon = self?.anonAlias ?? '匿名學生';
  const presenterBlocks = [...state.blocksSummary].sort((left, right) => left.order - right.order);
  const presenterBlockIndex = presenterBlocks.findIndex((item) => item.id === state.activeBlockId);
  const presenterPreviousBlock =
    presenterBlockIndex > 0 ? presenterBlocks[presenterBlockIndex - 1] : null;
  const presenterNextBlock =
    presenterBlockIndex >= 0
      ? presenterBlocks[presenterBlockIndex + 1]
      : presenterBlocks[0];

  function requestSpeaking() {
    if (effectiveSpeakingAllowed || speakingRequested) return;
    onSendCommand('student.request_speaking', {});
  }

  const sessionTitle = state.joinCode ? `課堂代碼 ${state.joinCode}` : '課堂';


  const mediaPanel = (
    <MediaRoomPanel
      sessionId={state.sessionId}
      sessionStatus={state.status}
      sessionToken={sessionToken}
      layout={mediaLayout}
      onLayoutChange={setMediaLayout}
      onRequestSpeaking={requestSpeaking}
      speakingAllowed={speakingAllowed}
      speakingRequested={speakingRequested}
      onSpeakingAllowedChange={setLiveSpeakingAllowed}
      onStatusChange={setMediaStatus}
      hideControlBar={isOnline}
      controlsRef={mediaControlsRef}
      receiveVideo={shouldReceiveVideo}
    />
  );

  const studentDockPrimary: DockAction[] = [
    {
      id: 'mic',
      label: '麥克風',
      ariaLabel: effectiveSpeakingAllowed
        ? mediaStatus?.micEnabled
          ? '關閉麥克風'
          : '開啟麥克風'
        : '申請開麥發言',
      icon: effectiveSpeakingAllowed && mediaStatus?.micEnabled ? Mic : MicOff,
      active: Boolean(effectiveSpeakingAllowed && mediaStatus?.micEnabled),
      disabled: readOnly || (!effectiveSpeakingAllowed && speakingRequested),
      onClick: () => {
        if (effectiveSpeakingAllowed) void mediaControlsRef.current?.toggleMic();
        else requestSpeaking();
      },
    },
    {
      id: 'camera',
      label: '攝影機',
      ariaLabel: mediaStatus?.cameraEnabled ? '關閉攝影機' : '開啟攝影機',
      icon: mediaStatus?.cameraEnabled ? Video : VideoOff,
      active: mediaStatus?.cameraEnabled ?? false,
      disabled: readOnly || !mediaStatus?.canPublish,
      onClick: () => void mediaControlsRef.current?.toggleCamera(),
    },
    {
      id: 'hand',
      label: '舉手',
      ariaLabel: state.myHandRaised ? '取消舉手求助' : '舉手求助',
      icon: Hand,
      active: Boolean(state.myHandRaised),
      disabled: readOnly,
      onClick: () => onSendCommand('student.toggle_hand', { raised: !state.myHandRaised }),
    },
  ];

  /**
   * 活動作答內容：線上教室與一般教室共用同一份 JSX。
   * 兩種教室只有「視訊位置」不同，作答流程、欄位與草稿行為完全一致，
   * 因此抽成共用變數，避免重複貼上兩百多行。
   */
  const activityContent = (
    <div className="pb-28">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-panel px-3 py-2">
        <div className="flex flex-wrap items-center gap-3 text-sm text-text-secondary">
          <span className="font-semibold text-text-primary">
            {state.activeBlock?.title ?? '等待課堂'}
          </span>
          {countdown ? <span>倒數 {countdown}</span> : null}
        </div>
        {self && !isOnline ? (
          <div className="flex flex-wrap items-center gap-2">
            {effectiveSpeakingAllowed ? (
              <span className="rounded-xl bg-surface-panel px-3 py-2 font-semibold">
                麥克風已開啟，可以發言
              </span>
            ) : speakingRequested ? (
              <span className="rounded-xl bg-surface-panel px-3 py-2 font-semibold">
                已送出開麥申請，等待老師
              </span>
            ) : (
              <Button
                variant="secondary"
                className="min-h-12"
                disabled={readOnly}
                onClick={requestSpeaking}
              >
                申請開麥發言
              </Button>
            )}
          </div>
        ) : null}
      </div>
      {state.flippedPresenter?.isSelf === true && state.status === 'live' ? (
        <div
          data-testid="student-flipped-presenter-bar"
          className="mx-auto mt-3 flex w-full max-w-3xl flex-wrap items-center justify-between gap-2 rounded-2xl border border-border-subtle bg-surface-elevated px-4 py-3"
        >
          <p className="text-body font-semibold text-text-primary">
            你目前擁有上台投影主控權
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              className="min-h-12"
              disabled={!presenterPreviousBlock}
              onClick={() => {
                if (presenterPreviousBlock) {
                  onSendCommand('control.goto_block', { blockId: presenterPreviousBlock.id });
                }
              }}
            >
              上一單元
            </Button>
            <Button
              variant="secondary"
              className="min-h-12"
              disabled={!presenterNextBlock}
              onClick={() => {
                if (presenterNextBlock) {
                  onSendCommand('control.goto_block', { blockId: presenterNextBlock.id });
                }
              }}
            >
              下一單元
            </Button>
          </div>
        </div>
      ) : null}

      {self ? (
        <p id="student-hand-hint" className="mt-1 text-xs text-text-secondary">
          「申請開麥發言」是請老師開啟你的麥克風；右下角的「舉手求助」只是私下請老師注意到你，不會開啟麥克風。
        </p>
      ) : null}

      {readOnly ? (
        <p className="mx-auto mt-3 max-w-3xl rounded-xl bg-surface-panel px-4 py-3 text-sm font-semibold text-text-secondary">
          課堂已結束，以下為唯讀回放。
        </p>
      ) : null}

      <fieldset disabled={readOnly} className="mx-auto mt-4 w-full min-w-0 max-w-3xl border-0 p-0">
      <section>
        {block?.type === 'presentation' ? (
          <GlassPanel className="rounded-3xl p-6">
            <h1 className="text-3xl font-bold">{block.payload.slides[0]?.title}</h1>
            <p className="mt-3 whitespace-pre-wrap text-lg text-text-secondary">
              {block.payload.slides[0]?.markdown}
            </p>
          </GlassPanel>
        ) : null}

        {block?.type === 'quiz' ? (
          <GlassPanel className="rounded-3xl p-6">
            <h1 className="text-2xl font-bold">{block.title}</h1>
            <div className="mt-4 grid gap-4">
              {block.payload.questions.map((question) => (
                <div key={question.id} className="rounded-2xl bg-surface-panel p-4">
                  <p className="text-lg font-semibold">{question.prompt}</p>
                  {question.kind === 'single_choice' ? (
                    <div className="mt-3 grid gap-2">
                      {question.options.map((option, index) => (
                        <label
                          key={`${question.id}-${index}`}
                          className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl bg-surface-elevated px-3"
                        >
                          <input
                            type="radio"
                            name={question.id}
                            checked={answers[question.id] === index}
                            onChange={() => updateAnswer(question.id, index)}
                          />
                          <span>{option}</span>
                        </label>
                      ))}
                    </div>
                  ) : null}
                  {question.kind === 'short_text' ? (
                    <textarea
                      className="mt-3 min-h-24 w-full rounded-xl border border-border-subtle bg-surface-elevated p-3"
                      value={String(answers[question.id] ?? '')}
                      onChange={(event) => updateAnswer(question.id, event.target.value)}
                      placeholder="請輸入答案"
                    />
                  ) : null}
                  {question.kind === 'multi_choice' ? (
                    <div className="mt-3 grid gap-2">
                      {question.options.map((option, index) => {
                        const selected = Array.isArray(answers[question.id])
                          ? (answers[question.id] as number[])
                          : [];
                        return (
                          <label
                            key={`${question.id}-${index}`}
                            className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl bg-surface-elevated px-3"
                          >
                            <input
                              type="checkbox"
                              checked={selected.includes(index)}
                              onChange={() =>
                                updateAnswer(
                                  question.id,
                                  selected.includes(index)
                                    ? selected.filter((value) => value !== index)
                                    : [...selected, index],
                                )
                              }
                            />
                            <span>{option}</span>
                          </label>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
            <Button className="mt-4 w-full" onClick={submit}>
              送出答案
            </Button>
          </GlassPanel>
        ) : null}

        {block?.type === 'inquiry_task' ? (
          <GlassPanel className="rounded-3xl p-6">
            <h1 className="text-2xl font-bold">{block.title}</h1>
            <p className="mt-3 whitespace-pre-wrap text-lg">{block.payload.prompt}</p>
            <div className="mt-4 grid gap-2 text-sm text-text-secondary">
              <p>鷹架：{block.payload.tiers.scaffold}</p>
              <p>標準：{block.payload.tiers.standard}</p>
              <p>挑戰：{block.payload.tiers.challenge}</p>
            </div>
          </GlassPanel>
        ) : null}

        {block?.type === 'media_intro' ? (
          <GlassPanel className="rounded-3xl p-6">
            <h1 className="text-2xl font-bold">{block.title}</h1>
            {block.payload.mediaUrl ? (
              <a
                className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-accent-primary px-4 font-semibold text-on-accent"
                href={block.payload.mediaUrl}
                target="_blank"
                rel="noreferrer"
              >
                開啟影音
              </a>
            ) : null}
          </GlassPanel>
        ) : null}

        {block?.type === 'whiteboard' ? (
          <GlassPanel className="rounded-3xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-2xl font-bold">{block.title}</h1>
              <Button
                variant="secondary"
                className="min-h-12"
                aria-expanded={!promptCollapsed}
                onClick={() => setPromptCollapsed((value) => !value)}
              >
                {promptCollapsed ? '展開題目' : '收折題目'}
              </Button>
            </div>
            {promptCollapsed ? null : (
              <p className="mt-2 rounded-xl bg-surface-panel px-3 py-2 text-sm text-text-secondary">
                任務題目：請在小組白板上完成討論與紀錄，完成後可即時同步給組員與老師。
              </p>
            )}
            {whiteboardToken && whiteboards ? (
              (() => {
                const document = findWhiteboardDocument(
                  whiteboards,
                  block.id,
                  block.payload.mode,
                );
                if (!document) {
                  return (
                    <p className="mt-3 text-text-secondary">
                      {block.payload.mode === 'group' && !whiteboards.myGroupId
                        ? '等待老師分組後即可進入小組白板。'
                        : '找不到這個白板，請重新整理。'}
                    </p>
                  );
                }
                const self = state.participants.find((participant) => participant.isSelf);
                return (
                  <div className="mt-4 h-[62dvh] min-h-[480px]">
                    <Suspense fallback={<p className="p-4 text-text-secondary">白板載入中…</p>}>
                      <WhiteboardPanel
                        documentName={document.documentName}
                        token={whiteboardToken}
                        readOnly={state.screenLocked || readOnly}
                        userName={self?.anonAlias ?? '匿名學生'}
                      />
                    </Suspense>
                  </div>
                );
              })()
            ) : (
              <p className="mt-3 text-text-secondary">白板連線資訊載入中…</p>
            )}
          </GlassPanel>
        ) : null}

        {block?.type === 'field_mission' ? (
          <GlassPanel className="rounded-3xl p-6">
            <h1 className="text-2xl font-bold">{block.title}</h1>
            <p className="mt-3 whitespace-pre-wrap text-lg">{block.payload.instructions}</p>
            <p className="mt-2 text-sm text-text-secondary">
              允許素材：{block.payload.allowedMedia.join('、')}
            </p>
          </GlassPanel>
        ) : null}

        {block?.type === 'external_embed' ? (
          <GlassPanel className="rounded-3xl p-6">
            <h1 className="text-2xl font-bold">{block.title}</h1>
            <a
              className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-accent-primary px-4 font-semibold text-on-accent"
              href={block.payload.fallbackLink ?? block.payload.url}
              target="_blank"
              rel="noreferrer"
            >
              開啟外部資源
            </a>
          </GlassPanel>
        ) : null}

        {block?.type === 'reflection' ? (
          <GlassPanel className="rounded-3xl p-6">
            <h1 className="text-2xl font-bold">{block.title}</h1>
            <div className="mt-4 grid gap-3">
              {block.payload.prompts.map((prompt, index) => (
                <label key={prompt} className="grid gap-1 text-sm font-semibold">
                  反思題目 {index + 1}
                  <textarea
                    className="min-h-24 rounded-xl border border-border-subtle bg-surface-elevated p-3 text-base font-normal"
                    placeholder={prompt}
                    value={String(answers[`reflection-${index}`] ?? '')}
                    onChange={(event) =>
                      updateAnswer(`reflection-${index}`, event.target.value)
                    }
                  />
                </label>
              ))}
            </div>
          </GlassPanel>
        ) : null}
      </section>
      </fieldset>

      <SystemCapabilityGate flag="aiTutor">
        <AiTutorPanel sessionId={state.sessionId} active={!readOnly} />
      </SystemCapabilityGate>

      {state.screenLocked ? (
        <div className="absolute inset-0 z-30 grid place-items-center bg-surface-glass p-6 backdrop-blur-[20px]">
          <GlassPanel className="max-w-xl rounded-3xl p-8 text-center">
            <h2 className="text-3xl font-bold">請專心看投影畫面</h2>
            <p className="mt-3 text-lg text-text-secondary">
              你的草稿已保留，解除鎖定後可繼續作答。
            </p>
          </GlassPanel>
        </div>
      ) : null}

      {readOnly || isOnline ? null : (
        <Button
          className="sticky bottom-3 z-40 ml-auto mt-3 w-fit rounded-full px-6 max-lg:static lg:fixed lg:bottom-4 lg:right-4"
          variant={state.myHandRaised ? 'lock' : 'primary'}
          aria-describedby="student-hand-hint"
          onClick={() => onSendCommand('student.toggle_hand', { raised: !state.myHandRaised })}
        >
          <AppIcon icon={Hand} />
          {state.myHandRaised ? '取消舉手求助' : '舉手求助'}
        </Button>
      )}
    </div>
  );

  return (
    <div data-theme={isOnline ? 'online' : undefined} className="min-h-screen bg-surface-canvas text-text-primary">
      <SessionShell
        courseName={sessionTitle}
        roleLabel="學生"
        connectionStatus={connectionStatus}
        onBackToWorkspace={onBackToWorkspace}
        backLabel="返回學生工作台"
        headerActions={<ClassLinkButton onClick={() => setClassLinkOpen(true)} />}
        onLeaveSession={onLeaveRemote ? () => onLeaveRemote() : undefined}
        leaveLabel="離開課堂"
        leaveHint="離開後會離開這堂遠距課堂，之後需要重新進班。"
        primary={
          isOnline ? (
            <div className="grid gap-3 pb-24">
              <div className="min-h-[360px] rounded-hero border border-border-subtle bg-surface-elevated p-3">
                {mediaPanel}
              </div>
              {teacherOverlayOpen && sharedDoc && whiteboardToken && block?.type !== 'whiteboard' ? (
                <section className="h-[56dvh] rounded-hero border border-border-subtle bg-surface-elevated p-2">
                  <Suspense fallback={<p className="p-4 text-text-secondary">白板載入中…</p>}>
                    <WhiteboardPanel
                      documentName={sharedDoc.documentName}
                      token={whiteboardToken}
                      readOnly
                      userName={selfAnon}
                    />
                  </Suspense>
                </section>
              ) : null}
              {activityContent}
            </div>
          ) : (
            <div className="grid gap-3">
              {teacherOverlayOpen && sharedDoc && whiteboardToken && block?.type !== 'whiteboard' ? (
                <section className="h-[60dvh] rounded-card border border-border-subtle bg-surface-elevated p-2">
                  <Suspense fallback={<p className="p-4 text-text-secondary">白板載入中…</p>}>
                    <WhiteboardPanel
                      documentName={sharedDoc.documentName}
                      token={whiteboardToken}
                      readOnly
                      userName={selfAnon}
                    />
                  </Suspense>
                </section>
              ) : null}
              {activityContent}
              <section
                aria-label="課堂視訊精簡列"
                className="rounded-card border border-border-subtle bg-surface-elevated p-3"
              >
                {mediaPanel}
              </section>
            </div>
          )
        }
      />
      {isOnline ? (
        <OnlineClassroomDock
          primaryActions={studentDockPrimary}
          secondaryActions={[]}
          hangupAction={
            onLeaveRemote
              ? {
                  id: 'leave',
                  label: '離開',
                  ariaLabel: '離開課堂',
                  icon: PhoneOff,
                  danger: true,
                  onClick: onLeaveRemote,
                }
              : undefined
          }
        />
      ) : null}
      <ClassLinkDialog
        open={classLinkOpen}
        onClose={() => setClassLinkOpen(false)}
        state={state}
      />
    </div>
  );
}

interface StoredStudent {
  sessionId: string;
  token: string;
  remote?: boolean;
}

function readStoredStudent(sessionId: string): StoredStudent | null {
  try {
    const raw = sessionStorage.getItem(`comclass.student.${sessionId}`);
    return raw ? (JSON.parse(raw) as StoredStudent) : null;
  } catch {
    return null;
  }
}

/** 課堂代碼：6 碼英數大寫（首頁快速進班以 ?code= 帶入） */
function normalizeJoinCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function StudentSessionPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const [joinCode, setJoinCode] = useState(() => normalizeJoinCode(searchParams.get('code') ?? ''));
  const [displayName, setDisplayName] = useState('');
  const [inPhysicalRoom, setInPhysicalRoom] = useState(true);
  const [busy, setBusy] = useState(false);
  const storedStudent = id ? readStoredStudent(id) : null;
  const { state, send, connected: wsConnected } = useSessionWs({
    sessionId: id,
    token: storedStudent?.token,
    initialConnected: true,
  });
  const remoteMode = storedStudent?.remote === true;
  const whiteboardToken = id ? readStoredSessionToken(`comclass.student.${id}`) : undefined;
  const whiteboards = useWhiteboardDocuments(
    id ?? '',
    whiteboardToken,
    state ? `${state.activeBlockId}:${state.myGroupId ?? ''}` : null,
  );

  useEffect(() => {
    if (!id || !remoteMode) return;
    const leave = () => apiClient.leaveRemoteBeacon(id);
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, [id, remoteMode]);

  async function leaveRemoteSession() {
    if (!id) return;
    setBusy(true);
    try {
      await apiClient.leaveRemote(id);
    } catch (error) {
      toast.show({
        title: '離場紀錄未送出',
        description: getErrorMessage(error),
        variant: 'error',
      });
    } finally {
      sessionStorage.removeItem(`comclass.student.${id}`);
      setBusy(false);
      navigate('/student');
    }
  }

  async function join() {
    setBusy(true);
    try {
      const result = await apiClient.joinSession({ joinCode, displayName, inPhysicalRoom });
      sessionStorage.setItem(
        `comclass.student.${result.sessionId}`,
        JSON.stringify({ sessionId: result.sessionId, token: result.wsToken }),
      );
      navigate(`/sessions/${result.sessionId}/student`);
    } catch (error) {
      toast.show({ title: '進班失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  if (!id) {
    return (
      <main className="grid min-h-screen place-items-center bg-surface-canvas p-4">
        <GlassPanel className="w-full max-w-lg rounded-3xl p-6">
          <h1 className="text-3xl font-bold">學生進班</h1>
          <label className="mt-5 grid gap-1 text-sm font-semibold">
            課堂代碼
            <input
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-4 text-2xl tracking-[0.3em]"
              value={joinCode}
              onChange={(event) =>
                setJoinCode(normalizeJoinCode(event.target.value))
              }
            />
          </label>
          <label className="mt-3 grid gap-1 text-sm font-semibold">
            姓名或暱稱
            <input
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              placeholder="可留空以匿名進班"
            />
          </label>
          <label className="mt-3 flex min-h-12 items-center gap-3 rounded-xl bg-surface-panel px-3">
            <input
              type="checkbox"
              checked={inPhysicalRoom}
              onChange={(event) => setInPhysicalRoom(event.target.checked)}
            />
            我在教室內（使用教室大螢幕的聲音）
          </label>
          <Button className="mt-4 w-full" disabled={busy || joinCode.length !== 6} onClick={() => void join()}>
            進班
          </Button>
        </GlassPanel>
      </main>
    );
  }

  if (!state) {
    return (
      <main className="grid min-h-screen place-items-center bg-surface-canvas p-6">
        <GlassPanel className="rounded-2xl p-6">正在進入課堂…</GlassPanel>
      </main>
    );
  }

  return (
    <StudentSessionView
      state={state}
      whiteboardToken={whiteboardToken}
      sessionToken={whiteboardToken}
      whiteboards={whiteboards.data}
      connectionStatus={wsConnected ? 'connected' : 'connecting'}
      onBackToWorkspace={() => navigate('/student')}
      onLeaveRemote={remoteMode ? () => void leaveRemoteSession() : undefined}
      inPhysicalRoom={!remoteMode}
      receiveVideo={remoteMode}
      onSendCommand={(type, payload, clientMutationId) => send(type, payload, clientMutationId)}
    />
  );
}
