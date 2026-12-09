import { lazy, Suspense, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Button, GlassPanel, springTransition } from '@comclass/ui';
import type { FieldAssetItem, ProjectedRoomState, WhiteboardDocumentsResponse } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../lib/api-client.js';
import { findWhiteboardDocument, useWhiteboardDocuments } from '../lib/use-whiteboards.js';
import { WhiteboardGrid } from '../components/WhiteboardGrid.js';
import { SessionWsClient } from '../lib/ws-client.js';
import { readStoredSessionToken } from '../lib/stored-session.js';

const WhiteboardPanel = lazy(() =>
  import('../components/WhiteboardPanel.js').then((module) => ({
    default: module.WhiteboardPanel,
  })),
);
import { useToast } from '@comclass/ui';
import { useCountdown } from '../lib/use-countdown.js';

export function ProjectorView({
  state,
  whiteboardToken,
  whiteboards = null,
}: {
  state: ProjectedRoomState;
  whiteboardToken?: string;
  whiteboards?: WhiteboardDocumentsResponse | null;
}) {
  const countdown = useCountdown(state.timer);
  const reducedMotion = useReducedMotion();
  const block = state.activeBlock;
  const contentKey =
    state.projectorView === 'spotlight' && state.spotlight
      ? `spotlight-${state.spotlight.submissionId}`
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

  return (
    <div data-theme="projector" className="min-h-screen bg-surface-canvas text-text-primary">
      <GlassPanel className="flex flex-wrap items-center justify-between gap-4 rounded-none p-4">
        <span className="text-[32px] font-bold">{block?.title ?? '等待課堂開始'}</span>
        <div className="flex flex-wrap items-center gap-6 text-[32px] font-semibold">
          {countdown ? <span>倒數 {countdown}</span> : null}
          {state.joinCode ? <span>進班碼 {state.joinCode}</span> : null}
          {state.observerCount > 0 ? (
            <span>本課有 {state.observerCount} 位觀課者</span>
          ) : null}
        </div>
      </GlassPanel>

      <main className="mx-auto grid min-h-[80vh] max-w-[1600px] place-items-center p-8 text-center">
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
            {state.projectorView === 'field_stream' ? (
              <FieldStreamView state={state} />
            ) : state.projectorView === 'field_map' ? (
              <FieldMapView state={state} />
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
              <div className="h-[76vh] w-full text-left">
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
                            userName="大屏"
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
                      userName="大屏"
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
  );
}

interface StoredProjector {
  sessionId: string;
  token: string;
}

export function ProjectorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [code, setCode] = useState('');
  const [state, setState] = useState<ProjectedRoomState | null>(null);
  const [busy, setBusy] = useState(false);
  const whiteboardToken = id
    ? readStoredSessionToken(`comclass.projector.${id}`)
    : undefined;
  const whiteboards = useWhiteboardDocuments(
    id ?? '',
    whiteboardToken,
    state ? `${state.activeBlockId}:${state.myGroupId ?? ''}` : null,
  );

  useEffect(() => {
    if (!id) return;
    const raw = sessionStorage.getItem(`comclass.projector.${id}`);
    if (!raw) return;
    const stored = JSON.parse(raw) as StoredProjector;
    const client = new SessionWsClient({
      sessionId: id,
      token: stored.token,
      onState: setState,
    });
    client.connect();
    return () => client.close();
  }, [id]);

  async function pair() {
    setBusy(true);
    try {
      const result = await apiClient.pairProjector(code);
      sessionStorage.setItem(
        `comclass.projector.${result.sessionId}`,
        JSON.stringify({ sessionId: result.sessionId, token: result.wsToken }),
      );
      navigate(`/sessions/${result.sessionId}/projector`);
    } catch (error) {
      toast.show({ title: '配對失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  if (!id) {
    return (
      <main className="grid min-h-screen place-items-center bg-surface-canvas p-6">
        <GlassPanel className="w-full max-w-lg rounded-3xl p-6">
          <h1 className="text-3xl font-bold">大屏配對</h1>
          <p className="mt-2 text-text-secondary">請輸入教師中控台顯示的 6 碼配對碼。</p>
          <label className="mt-5 grid gap-1 text-sm font-semibold">
            配對碼
            <input
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-4 text-2xl tracking-[0.3em]"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
            />
          </label>
          <Button className="mt-4 w-full" disabled={busy || code.length !== 6} onClick={() => void pair()}>
            連線大屏
          </Button>
        </GlassPanel>
      </main>
    );
  }

  if (!state) {
    return (
      <main className="grid min-h-screen place-items-center bg-surface-canvas p-6">
        <GlassPanel className="rounded-2xl p-6">正在連線大屏…</GlassPanel>
      </main>
    );
  }
  return (
    <ProjectorView
      state={state}
      whiteboardToken={whiteboardToken}
      whiteboards={whiteboards.data}
    />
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
