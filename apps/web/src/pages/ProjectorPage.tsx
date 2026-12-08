import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, GlassPanel } from '@comclass/ui';
import type { ProjectedRoomState } from '@comclass/contracts';
import { apiClient, getErrorMessage } from '../lib/api-client.js';
import { SessionWsClient } from '../lib/ws-client.js';
import { useToast } from '@comclass/ui';

export function ProjectorView({ state }: { state: ProjectedRoomState }) {
  const block = state.activeBlock;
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
          {state.timer ? <span>計時中</span> : null}
          {state.joinCode ? <span>進班碼 {state.joinCode}</span> : null}
          {state.observerCount > 0 ? (
            <span>本課有 {state.observerCount} 位觀課者</span>
          ) : null}
        </div>
      </GlassPanel>

      <main className="mx-auto grid min-h-[80vh] max-w-[1600px] place-items-center p-8 text-center">
        {state.projectorView === 'spotlight' && state.spotlight ? (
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
        ) : block?.type === 'quiz' ? (
          <div className="grid gap-6">
            <h1 className="text-[48px] font-bold">{block.title}</h1>
            <p className="text-[32px]">{block.payload.questions[0]?.prompt}</p>
          </div>
        ) : (
          <h1 className="text-[48px] font-bold">{block?.title ?? '準備中'}</h1>
        )}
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
  return <ProjectorView state={state} />;
}
