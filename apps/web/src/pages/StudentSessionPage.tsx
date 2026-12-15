import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Hand, Mic, MicOff, PhoneOff, Presentation, Video, VideoOff } from 'lucide-react';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { ProjectedRoomState, WhiteboardDocumentsResponse } from '@comclass/contracts';
import { apiClient, getErrorMessage } from '../lib/api-client.js';
import { findWhiteboardDocument, useWhiteboardDocuments, useWhiteboardOverlaySignal } from '../lib/use-whiteboards.js';
import { SessionWsClient, loadDraft, saveDraftSilently, uuidv7 } from '../lib/ws-client.js';
import { readStoredSessionToken } from '../lib/stored-session.js';

const WhiteboardPanel = lazy(() =>
  import('../components/WhiteboardPanel.js').then((module) => ({
    default: module.WhiteboardPanel,
  })),
);
import { useCountdown } from '../lib/use-countdown.js';
import { AiTutorPanel } from '../components/AiTutorPanel.js';
import { LazyMediaRoomPanel as MediaRoomPanel } from '../components/LazyMediaRoomPanel.js';
import type { MediaRoomControls, MediaRoomStatus } from '../components/LazyMediaRoomPanel.js';
import { ClassLinkButton, ClassLinkDialog } from '../components/classroom/ClassLinkDialog.js';
import { OnlineClassroomDock, type DockAction } from '../components/classroom/OnlineClassroomDock.js';
import { WhiteboardOverlay, resolveClassWhiteboardDocument } from '../components/classroom/WhiteboardOverlay.js';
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
  const [whiteboardOpen, setWhiteboardOpen] = useState(false);
  const [mediaStatus, setMediaStatus] = useState<MediaRoomStatus | null>(null);
  const mediaControlsRef = useRef<MediaRoomControls | null>(null);
  const sharedDoc = resolveClassWhiteboardDocument(whiteboards, state.activeBlockId);
  const teacherOverlayOpen = useWhiteboardOverlaySignal(sharedDoc?.documentName, whiteboardToken);
  const selfAnon = self?.anonAlias ?? '匿名學生';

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
      id: 'whiteboard',
      label: '白板',
      ariaLabel: '開啟共用電子白板',
      icon: Presentation,
      onClick: () => setWhiteboardOpen(true),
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

        <fieldset disabled={readOnly} className="mx-auto mt-4 max-w-3xl border-0 p-0">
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
              <h1 className="text-2xl font-bold">{block.title}</h1>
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
                    <div className="mt-4">
                      <Suspense fallback={<p className="p-4 text-text-secondary">白板載入中…</p>}>
                        <WhiteboardPanel
                          documentName={document.documentName}
                          token={whiteboardToken}
                          readOnly={state.screenLocked || readOnly}
                          compact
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

        <AiTutorPanel sessionId={state.sessionId} active={!readOnly} />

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
            className="fixed bottom-4 right-4 z-40 rounded-full px-6 max-sm:bottom-24"
            variant={state.myHandRaised ? 'lock' : 'primary'}
            aria-describedby="student-hand-hint"
            onClick={() => onSendCommand('student.toggle_hand', { raised: !state.myHandRaised })}
          >
            <AppIcon icon={Hand} />
            {state.myHandRaised ? '取消舉手求助' : '舉手求助'}
          </Button>
        )}
        </div>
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

        <fieldset disabled={readOnly} className="mx-auto mt-4 max-w-3xl border-0 p-0">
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
              <h1 className="text-2xl font-bold">{block.title}</h1>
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
                    <div className="mt-4">
                      <Suspense fallback={<p className="p-4 text-text-secondary">白板載入中…</p>}>
                        <WhiteboardPanel
                          documentName={document.documentName}
                          token={whiteboardToken}
                          readOnly={state.screenLocked || readOnly}
                          compact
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

        <AiTutorPanel sessionId={state.sessionId} active={!readOnly} />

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
            className="fixed bottom-4 right-4 z-40 rounded-full px-6 max-sm:bottom-24"
            variant={state.myHandRaised ? 'lock' : 'primary'}
            aria-describedby="student-hand-hint"
            onClick={() => onSendCommand('student.toggle_hand', { raised: !state.myHandRaised })}
          >
            <AppIcon icon={Hand} />
            {state.myHandRaised ? '取消舉手求助' : '舉手求助'}
          </Button>
        )}
        </div>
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
      <WhiteboardOverlay
        open={whiteboardOpen}
        onClose={() => setWhiteboardOpen(false)}
        whiteboards={whiteboards}
        activeBlockId={state.activeBlockId}
        token={whiteboardToken}
        userName={selfAnon}
        readOnly={state.screenLocked || readOnly}
        theme={isOnline ? 'online' : 'general'}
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

export function StudentSessionPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [joinCode, setJoinCode] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [inPhysicalRoom, setInPhysicalRoom] = useState(true);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<ProjectedRoomState | null>(null);
  const [client, setClient] = useState<SessionWsClient | null>(null);
  const [wsConnected, setWsConnected] = useState(true);
  const storedStudent = id ? readStoredStudent(id) : null;
  const remoteMode = storedStudent?.remote === true;
  const whiteboardToken = id ? readStoredSessionToken(`comclass.student.${id}`) : undefined;
  const whiteboards = useWhiteboardDocuments(
    id ?? '',
    whiteboardToken,
    state ? `${state.activeBlockId}:${state.myGroupId ?? ''}` : null,
  );

  useEffect(() => {
    if (!id) return;
    const stored = readStoredStudent(id);
    if (!stored) return;
    const ws = new SessionWsClient({
      sessionId: id,
      token: stored.token,
      onState: setState,
      onConnectionChange: setWsConnected,
    });
    setClient(ws);
    ws.connect();
    return () => ws.close();
  }, [id]);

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
                setJoinCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))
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
      onSendCommand={(type, payload, clientMutationId) =>
        client?.send(type, payload, clientMutationId)
      }
    />
  );
}
