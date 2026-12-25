import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { GlassPanel, springTransition } from '@comclass/ui';
import type {
  FieldAssetItem,
  FieldGuestApproved,
  ProjectedRoomState,
  WhiteboardDocumentsResponse,
} from '@comclass/contracts';
import { apiClient, getToken } from '../lib/api-client.js';
import { findWhiteboardDocument, useWhiteboardOverlaySignal } from '../lib/use-whiteboards.js';
import { resolveClassWhiteboardDocument } from './classroom/WhiteboardOverlay.js';
import { WhiteboardGrid } from './WhiteboardGrid.js';
import { readStoredSessionToken } from '../lib/stored-session.js';
import { useCountdown } from '../lib/use-countdown.js';

const WhiteboardPanel = lazy(() =>
  import('./WhiteboardPanel.js').then((module) => ({
    default: module.WhiteboardPanel,
  })),
);

/**
 * 投影畫面版面：projector 是真正的教室大螢幕頁面，preview 是教師授課畫面內的縮放預覽。
 */
export type ProjectorVariant = 'projector' | 'preview';

export interface ProjectorViewProps {
  state: ProjectedRoomState;
  whiteboardToken?: string;
  whiteboards?: WhiteboardDocumentsResponse | null;
  /** preview 會讓版面填滿外框，讓教師端可以用縮放預覽投影畫面。 */
  variant?: ProjectorVariant;
}

export function ProjectorView({
  state,
  whiteboardToken,
  whiteboards = null,
  variant = 'projector',
}: ProjectorViewProps) {
  const countdown = useCountdown(state.timer);
  const reducedMotion = useReducedMotion();
  const block = state.activeBlock;
  const isPreview = variant === 'preview';
  const sharedDoc = resolveClassWhiteboardDocument(whiteboards, state.activeBlockId);
  const overlayOpen = useWhiteboardOverlaySignal(sharedDoc?.documentName, whiteboardToken);
  const rootClass = isPreview
    ? 'h-full w-full bg-surface-canvas text-text-primary'
    : 'min-h-screen bg-surface-canvas text-text-primary';
  const isBridge = Boolean(state.bridgeActive) || (state.classGroups?.length ?? 0) > 1;
  const self = state.participants.find((participant) => participant.isSelf);
  const ownGroup =
    state.classGroups?.find((group) => group.classGroupId === self?.classGroupId) ??
    state.classGroups?.find((group) => group.isOriginHost);
  const projectedGroup = state.projectedGroupWork ?? null;
  const activeSpeakerGroup = state.classGroups?.find(
    (group) => group.classGroupId === state.activeSpeakerClassGroupId,
  );
  const contentKey =
    state.projectorView === 'flipped_dual'
      ? 'flipped-dual'
      : projectedGroup
        ? `group-${projectedGroup.groupId}`
        : state.projectorView === 'spotlight' && state.spotlight
      ? `spotlight-${state.spotlight.submissionId}`
      : state.projectorView === 'field_live' && state.fieldGuest?.approved
        ? 'field-live'
        : state.projectorView === 'field_stream'
          ? 'field-stream'
          : state.projectorView === 'field_map'
            ? 'field-map'
            : `block-${block?.id ?? 'empty'}`;
  const spotlightAnswers = state.spotlight
    ? Object.entries(state.spotlight.answers)
        .map(([key, value]) => `${key}：${String(value)}`)
        .join('　')
    : '';

  // 暫停投影：教室大螢幕不再顯示任何課堂內容，只留一個明確的空白狀態。
  if (state.projectorView === 'blank') {
    return (
      <div data-theme="projector" data-testid="projector-blank" className={rootClass}>
        <div className="grid h-full w-full place-items-center p-8">
          <p className="text-[32px] font-semibold text-text-secondary">投影畫面已暫停</p>
        </div>
      </div>
    );
  }

  return (
    <div data-theme="projector" className={rootClass}>
      <div className={isBridge ? 'grid min-h-screen grid-cols-1 min-[1160px]:grid-cols-[minmax(0,82fr)_minmax(0,18fr)]' : 'min-h-screen'}>
      <div className="min-w-0">
      <GlassPanel className="flex flex-wrap items-center justify-between gap-4 rounded-none p-4">
        <h1 className="text-[48px] font-bold">{block?.title ?? '等待課堂開始'}</h1>
        <div className="flex flex-wrap items-center gap-6 text-[32px] font-semibold">
          {countdown ? <span>倒數 {countdown}</span> : null}
          {state.joinCode ? <span>課堂代碼 {state.joinCode}</span> : null}
          {state.observerCount > 0 ? (
            <span>本課有 {state.observerCount} 位觀課者</span>
          ) : null}
        </div>
      </GlassPanel>

      <main
        className={
          isPreview
            ? 'mx-auto grid min-h-full w-full max-w-[1600px] place-items-center p-8 text-center'
            : 'mx-auto grid min-h-[80vh] max-w-[1600px] place-items-center p-8 text-center'
        }
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={contentKey}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            transition={springTransition(Boolean(reducedMotion))}
            className="grid w-full place-items-center gap-6"
            data-testid="projector-slide"
          >
            {state.projectorView === 'flipped_dual' ? (
              <div
                data-testid="projector-flipped-dual"
                className="grid w-full grid-cols-1 gap-4 text-left min-[1024px]:grid-cols-2 min-[1024px]:gap-6"
              >
                <section className="grid min-h-[42vh] content-start gap-4 rounded-3xl bg-surface-panel p-4 text-left min-[1024px]:min-h-[68vh]">
                  <h2 className="text-[32px] font-bold text-text-primary">遠距客座師／外景專家</h2>
                  {state.fieldGuest?.approved ? (
                    <FieldLiveView state={state} approved={state.fieldGuest.approved} />
                  ) : activeSpeakerGroup ? (
                    <div className="grid min-h-[36vh] place-items-center rounded-2xl bg-surface-elevated p-6 text-center">
                      <p className="text-[32px] font-bold text-text-primary">
                        {activeSpeakerGroup.scope === 'cross_school'
                          ? '跨校客座班級發言中'
                          : `${activeSpeakerGroup.classLabel} 發言中`}
                      </p>
                    </div>
                  ) : (
                    <div className="grid min-h-[36vh] place-items-center rounded-2xl bg-surface-elevated p-6 text-center">
                      <p className="text-[32px] font-semibold text-text-secondary">
                        遠距客座師連線區
                      </p>
                    </div>
                  )}
                </section>
                <section className="grid min-h-[42vh] content-start gap-4 rounded-3xl bg-surface-panel p-4 text-left min-[1024px]:min-h-[68vh]">
                  {state.flippedPresenter ? (
                    <p
                      data-testid="projector-flipped-presenter"
                      className="w-fit rounded-full bg-accent-primary-soft px-4 py-2 text-[24px] font-bold text-text-primary"
                    >
                      上台發表：{state.flippedPresenter.displayLabel}
                    </p>
                  ) : null}
                  {projectedGroup ? (
                    <div className="grid gap-4" data-testid="projector-flipped-group-work">
                      <p className="text-[28px] font-semibold text-text-secondary">匿名小組作品展示</p>
                      <h2 className="text-[36px] font-bold text-text-primary">
                        {projectedGroup.displayLabel}
                      </h2>
                      <p className="text-[28px] text-text-secondary">
                        進度 {Math.round(projectedGroup.progressPct)}%・{projectedGroup.summary}
                      </p>
                    </div>
                  ) : state.spotlight ? (
                    <div className="grid gap-4" data-testid="projector-flipped-spotlight">
                      <p className="text-[32px] font-bold text-text-primary">
                        {state.spotlight.authorLabel}
                      </p>
                      <p className="text-[28px] text-text-secondary">{spotlightAnswers}</p>
                    </div>
                  ) : overlayOpen && sharedDoc && whiteboardToken && block?.type !== 'whiteboard' ? (
                    <div
                      className="projector-whiteboard h-[46vh] w-full text-left min-[1024px]:h-[56vh]"
                      data-testid="projector-flipped-whiteboard"
                    >
                      <Suspense fallback={<h2 className="text-[36px] font-bold">白板載入中…</h2>}>
                        <WhiteboardPanel
                          documentName={sharedDoc.documentName}
                          token={whiteboardToken}
                          readOnly
                          compact
                          showToolbar={false}
                          userName="投影畫面"
                        />
                      </Suspense>
                    </div>
                  ) : block?.type === 'presentation' ? (
                    <div className="grid gap-4">
                      <h2 className="text-[36px] font-bold text-text-primary">
                        {block.payload.slides[0]?.title}
                      </h2>
                      <p className="whitespace-pre-wrap text-[28px] leading-relaxed text-text-secondary">
                        {block.payload.slides[0]?.markdown}
                      </p>
                    </div>
                  ) : block?.type === 'quiz' ? (
                    <div className="grid gap-4">
                      <h2 className="text-[36px] font-bold text-text-primary">{block.title}</h2>
                      <p className="text-[28px] text-text-secondary">
                        {block.payload.questions[0]?.prompt}
                      </p>
                    </div>
                  ) : (
                    <div className="grid gap-4">
                      <h2 className="text-[36px] font-bold text-text-primary">
                        {block?.title ?? '等待課堂開始'}
                      </h2>
                    </div>
                  )}
                </section>
              </div>
            ) : projectedGroup ? (
              <div className="grid max-w-5xl gap-6" data-testid="projector-group-work">
                <p className="text-[32px] font-semibold text-text-secondary">匿名小組作品展示</p>
                <h1 className="text-[48px] font-bold">{projectedGroup.displayLabel}</h1>
                <p className="text-[32px] text-text-secondary">
                  進度 {Math.round(projectedGroup.progressPct)}%・{projectedGroup.summary}
                </p>
                <p className="text-[28px] text-text-secondary">
                  小組即時共筆白板同步放大預覽（大屏隱藏學生個人資訊）
                </p>
              </div>
            ) : overlayOpen && sharedDoc && whiteboardToken && block?.type !== 'whiteboard' ? (
              <div className="projector-whiteboard h-[46vh] w-full text-left min-[1160px]:h-[76vh]" data-testid="projector-shared-whiteboard">
                <Suspense fallback={<h1 className="text-[48px] font-bold">白板載入中…</h1>}>
                  <WhiteboardPanel
                    documentName={sharedDoc.documentName}
                    token={whiteboardToken}
                    readOnly
                    compact
                    showToolbar={false}
                    userName="投影畫面"
                  />
                </Suspense>
              </div>
            ) : state.projectorView === 'field_stream' ? (
              <FieldStreamView state={state} />
            ) : state.projectorView === 'field_map' ? (
              <FieldMapView state={state} />
            ) : state.projectorView === 'field_live' && state.fieldGuest?.approved ? (
              <FieldLiveView state={state} approved={state.fieldGuest.approved} />
            ) : state.projectorView === 'spotlight' && state.spotlight ? (
              <div className="grid gap-6">
                <p className="text-[48px] font-bold">{state.spotlight.authorLabel}</p>
                <p className="text-[32px] text-text-secondary">{spotlightAnswers}</p>
              </div>
            ) : block?.type === 'presentation' ? (
              <div className="grid max-w-5xl gap-6">
                <h1 className="text-[48px] font-bold">{block.payload.slides[0]?.title}</h1>
                <p className="whitespace-pre-wrap text-[32px] leading-relaxed">
                  {block.payload.slides[0]?.markdown}
                </p>
              </div>
            ) : block?.type === 'whiteboard' ? (
              <div className="projector-whiteboard h-[46vh] w-full text-left min-[1160px]:h-[76vh]">
                {whiteboardToken && whiteboards ? (
                  block.payload.mode === 'class' ? (
                    (() => {
                      const document = findWhiteboardDocument(
                        whiteboards,
                        block.id,
                        'class',
                      );
                      return document ? (
                        <Suspense fallback={<h1 className="text-[48px] font-bold">白板載入中…</h1>}>
                          <WhiteboardPanel
                            documentName={document.documentName}
                            token={whiteboardToken}
                            readOnly
                            showToolbar={false}
                            userName="投影畫面"
                          />
                        </Suspense>
                      ) : (
                        <h1 className="text-[48px] font-bold">找不到白板</h1>
                      );
                    })()
                  ) : (
                    <WhiteboardGrid
                      documents={whiteboards.documents.filter(
                        (document) => document.blockId === block.id,
                      )}
                      token={whiteboardToken}
                      userName="投影畫面"
                    />
                  )
                ) : (
                  <h1 className="text-[48px] font-bold">白板連線資訊載入中…</h1>
                )}
              </div>
            ) : block?.type === 'quiz' ? (
              <div className="grid gap-6">
                <h1 className="text-[48px] font-bold">{block.title}</h1>
                <p className="text-[32px]">{block.payload.questions[0]?.prompt}</p>
              </div>
            ) : (
              <h1 className="text-[48px] font-bold">{block?.title ?? '準備中'}</h1>
            )}
          </motion.div>
        </AnimatePresence>
      </main>
      </div>
      {isBridge ? (
        <aside className="order-first min-w-0 border-b border-border-subtle bg-surface-panel p-3 min-[1160px]:order-last min-[1160px]:border-b-0 min-[1160px]:border-l min-[1160px]:p-4" aria-label="聯網公播狀態">
          <div className="grid grid-cols-2 gap-2 min-[1160px]:grid-cols-1 min-[1160px]:gap-4">
            <p className="text-[20px] font-bold text-text-primary min-[1160px]:text-[28px]">
              {state.classGroups?.length ?? 0} 班共學中
            </p>
            <p className="text-[18px] font-semibold text-text-secondary min-[1160px]:text-[24px]">
              {ownGroup?.micActive ? '本班發言中' : '本班已靜音'}
            </p>
            {ownGroup?.localPracticePaused ? (
              <p className="col-span-2 rounded-xl bg-accent-warn-soft p-2 text-[18px] font-bold text-text-primary min-[1160px]:text-[24px]">
                本班獨立討論中
              </p>
            ) : null}
            <div className="min-[1160px]:block">
              <p className="text-[16px] font-semibold text-text-secondary min-[1160px]:text-[20px]">
                目前發言者
              </p>
              <p className="mt-0.5 text-[18px] font-bold text-text-primary min-[1160px]:mt-1 min-[1160px]:text-[24px]">
                {activeSpeakerGroup
                  ? activeSpeakerGroup.scope === 'cross_school'
                    ? '跨校匿名發言者'
                    : activeSpeakerGroup.classLabel
                  : '目前無人發言'}
              </p>
              <p className="mt-0.5 text-[14px] text-text-secondary min-[1160px]:mt-1 min-[1160px]:text-[18px]">
                其餘班級已靜音防干擾
              </p>
            </div>
            <div className="hidden min-[1160px]:block">
              <p className="text-[20px] font-semibold text-text-secondary">今日課程進度</p>
              <ol className="mt-2 grid gap-2">
                {(state.blocksSummary ?? []).map((item, index) => (
                  <li
                    key={item.id}
                    className={
                      item.id === state.activeBlockId
                        ? 'rounded-xl bg-accent-primary/10 px-3 py-2 text-[22px] font-bold text-text-primary'
                        : 'rounded-xl bg-surface-elevated px-3 py-2 text-[20px] text-text-secondary'
                    }
                  >
                    {index + 1} {item.title}
                  </li>
                ))}
              </ol>
            </div>
            <p className="col-span-2 text-[14px] text-text-secondary min-[1160px]:hidden">
              今日課程進度：
              {(state.blocksSummary ?? []).find((item) => item.id === state.activeBlockId)?.title ??
                '等待課堂'}
            </p>
          </div>
        </aside>
      ) : null}
      </div>
    </div>
  );
}

function FieldStreamView({ state }: { state: ProjectedRoomState }) {
  const [items, setItems] = useState<FieldAssetItem[]>([]);
  const token = readStoredSessionToken(`comclass.projector.${state.sessionId}`) ?? getToken();

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    const load = () =>
      void apiClient
        .listFieldAssets(state.sessionId, token)
        .then((rows) => {
          if (!cancelled) setItems(rows);
        })
        .catch(() => undefined);
    load();
    const timer = window.setInterval(load, 8_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [state.sessionId, token, state.version]);

  return (
    <section className="grid w-full gap-4">
      {state.fieldTask ? (
        <p className="rounded-2xl bg-surface-panel px-6 py-4 text-left text-[32px] font-bold">
          外景任務：{state.fieldTask.text}
        </p>
      ) : null}
      {items.length === 0 ? (
        <p className="text-[32px] text-text-secondary">等待外景素材空投…</p>
      ) : (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
          {items.slice(0, 9).map((asset) =>
            asset.downloadUrl && asset.mimeType.startsWith('image/') ? (
              <img
                key={asset.assetId}
                src={asset.downloadUrl}
                alt={asset.caption ?? '外景素材'}
                className="h-64 w-full rounded-2xl object-cover"
              />
            ) : asset.downloadUrl && asset.mimeType.startsWith('audio/') ? (
              <audio
                key={asset.assetId}
                src={asset.downloadUrl}
                controls
                className="w-full rounded-2xl"
              />
            ) : (
              <video
                key={asset.assetId}
                src={asset.downloadUrl ?? undefined}
                controls
                className="h-64 w-full rounded-2xl"
              />
            ),
          )}
        </div>
      )}
    </section>
  );
}

function FieldMapView({ state }: { state: ProjectedRoomState }) {
  const points = (state.fieldAssets ?? []).filter(
    (asset) => asset.lat !== null && asset.lng !== null,
  );
  if (points.length === 0) {
    return (
      <section className="grid w-full place-items-center">
        <p className="text-[32px] text-text-secondary">尚無含定位的外景素材</p>
      </section>
    );
  }
  const lats = points.map((p) => p.lat!);
  const lngs = points.map((p) => p.lng!);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const pad = 0.002;
  const x = (lng: number) => ((lng - (minLng - pad)) / (maxLng - minLng + pad * 2 || 1)) * 100;
  const y = (lat: number) =>
    (1 - (lat - (minLat - pad)) / (maxLat - minLat + pad * 2 || 1)) * 100;
  return (
    <section className="grid w-full place-items-center">
      <svg viewBox="0 0 100 100" className="h-[60vh] w-full rounded-2xl bg-surface-panel">
        {points.map((point) => (
          <g key={point.assetId}>
            <circle cx={x(point.lng!)} cy={y(point.lat!)} r="2.4" className="fill-accent-primary" />
            <text x={x(point.lng!) + 3} y={y(point.lat!) + 1} className="fill-text-primary" fontSize="4">
              {point.lat!.toFixed(3)}, {point.lng!.toFixed(3)}
            </text>
          </g>
        ))}
      </svg>
    </section>
  );
}


function FieldLiveView({
  state,
  approved,
}: {
  state: ProjectedRoomState;
  approved: FieldGuestApproved;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let dispose: (() => void) | null = null;
    const projectorToken = readStoredSessionToken(`comclass.projector.${state.sessionId}`);
    const userToken = getToken();
    if (!projectorToken && !userToken) {
      setHint('目前尚未開啟即時外景影像，請以教室現場說明為主。');
      return;
    }
    if (!approved.livekitIdentity) {
      setHint('目前尚未開啟即時外景影像，請以教室現場說明為主。');
      return;
    }
    setHint(null);
    void (async () => {
      try {
        const issued = await apiClient.getLiveKitToken(
          state.sessionId,
          projectorToken ? null : userToken,
          projectorToken ?? undefined,
        );
        if (cancelled) return;
        const { LiveKitMediaAdapter } = await import('../lib/media-transport/livekit-adapter.js');
        if (cancelled) return;
        const adapter = new LiveKitMediaAdapter();
        let attached = false;
        const unsubscribe = adapter.subscribe((snapshot) => {
          if (cancelled || attached) return;
          const guest = snapshot.participants.find(
            (participant) => participant.identity === approved.livekitIdentity,
          );
          if (guest?.cameraTrack && videoRef.current) {
            attached = true;
            guest.cameraTrack.attach(videoRef.current);
          }
        });
        dispose = () => {
          unsubscribe();
          adapter.dispose();
        };
        await adapter.connect({
          url: issued.url,
          token: issued.token,
          canPublish: false,
          micEnabled: false,
          cameraEnabled: false,
          receiveVideo: true,
        });
        if (cancelled) {
          dispose();
        }
      } catch {
        if (!cancelled) {
          setHint('目前尚未開啟即時外景影像，請以教室現場說明為主。');
        }
      }
    })();
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [state.sessionId, approved.livekitIdentity]);

  return (
    <section data-testid="projector-field-live" className="grid w-full gap-6">
      <h1 className="text-[48px] font-bold">外景直播：{approved.guestLabel}</h1>
      <div className="relative grid min-h-[46vh] w-full place-items-center overflow-hidden rounded-3xl bg-surface-panel">
        <video
          ref={videoRef}
          data-testid="projector-field-live-video"
          className="h-full max-h-[70vh] w-full object-contain"
          autoPlay
          playsInline
        />
        {hint ? (
          <p className="absolute inset-0 grid place-items-center bg-surface-panel p-6 text-center text-[32px] font-semibold text-text-secondary">
            {hint}
          </p>
        ) : null}
      </div>
    </section>
  );
}
