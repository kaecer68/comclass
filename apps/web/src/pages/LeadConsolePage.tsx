import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, GlassPanel } from '@comclass/ui';
import type { ProjectedRoomState } from '@comclass/contracts';
import { SessionWsClient } from '../lib/ws-client.js';
import { apiClient } from '../lib/api-client.js';

export interface LeadConsoleViewProps {
  state: ProjectedRoomState;
  onSendCommand: (type: string, payload: unknown) => void;
  onEndSession?: () => void;
}

function orderedBlocks(state: ProjectedRoomState) {
  return [...state.blocksSummary].sort((left, right) => left.order - right.order);
}

export function LeadConsoleView({ state, onSendCommand, onEndSession }: LeadConsoleViewProps) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const blocks = orderedBlocks(state);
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
  const activeIndex = blocks.findIndex((block) => block.id === state.activeBlockId);
  const raisedHands = state.participants.filter((participant) => participant.handRaised);
  const submissions = state.submissions ?? [];

  return (
    <main className="min-h-screen bg-surface-canvas p-3 text-text-primary lg:p-4">
      <GlassPanel className="sticky top-3 z-20 rounded-2xl p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={state.screenLocked ? 'lock' : 'primary'}
              onClick={() => onSendCommand('control.set_lock', { locked: !state.screenLocked })}
            >
              {state.screenLocked ? '解除鎖屏' : '全域鎖屏'}
            </Button>
            <Button
              variant="secondary"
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
              onClick={() => onSendCommand('control.set_timer', { endsAtMs: null, running: false })}
            >
              停止計時
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm font-semibold">
            <span>配對碼 {state.pairingCode}</span>
            <span>進班碼 {state.joinCode}</span>
            <Button variant="danger" onClick={onEndSession}>
              下課
            </Button>
          </div>
        </div>
      </GlassPanel>

      <div className="mt-3 grid gap-3 lg:grid-cols-[20%_55%_25%]">
        <GlassPanel className="rounded-2xl p-3">
          <h2 className="text-lg font-bold">教學時間軸</h2>
          <div className="mt-2 grid gap-2">
            {blocks.map((block, index) => (
              <Button
                key={block.id}
                variant={index === activeIndex ? 'primary' : 'secondary'}
                className="justify-start text-left"
                onClick={() => onSendCommand('control.goto_block', { blockId: block.id })}
              >
                <span className="mr-2 rounded-full bg-surface-panel px-2 text-sm text-text-primary">
                  {index + 1}
                </span>
                {block.title}
              </Button>
            ))}
          </div>
        </GlassPanel>

        <GlassPanel className="rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-bold">目前內容</h2>
            <span className="rounded-full bg-accent-live px-3 py-1 text-sm font-bold text-on-accent">
              {state.observerCount > 0 ? `觀課 ${state.observerCount} 人` : '進行中'}
            </span>
          </div>

          {state.activeBlock ? (
            <div className="mt-3 rounded-2xl bg-surface-panel p-4">
              <h3 className="text-2xl font-bold">{state.activeBlock.title}</h3>
              {state.activeBlock.type === 'presentation' ? (
                <div className="mt-3 grid gap-2">
                  {state.activeBlock.payload.slides.map((slide, index) => (
                    <div key={slide.id ?? index} className="rounded-xl bg-surface-elevated p-3">
                      <p className="text-lg font-semibold">{slide.title}</p>
                      <p className="whitespace-pre-wrap text-text-secondary">{slide.markdown}</p>
                    </div>
                  ))}
                </div>
              ) : null}
              {state.activeBlock.type === 'quiz' ? (
                <div className="mt-3 grid gap-2">
                  {state.activeBlock.payload.questions.map((question) => (
                    <p key={question.id} className="rounded-xl bg-surface-elevated p-3">
                      {question.prompt}
                    </p>
                  ))}
                </div>
              ) : null}
            </div>
          ) : (
            <p className="mt-4 text-text-secondary">尚未選擇積木</p>
          )}

          <div className="mt-4">
            <h3 className="font-bold">作答與作品</h3>
            <div className="mt-2 grid gap-2">
              {submissions.length === 0 ? (
                <p className="text-text-secondary">尚未收到作答</p>
              ) : null}
              {submissions.map((submission) => (
                <div
                  key={submission.submissionId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-elevated p-3"
                >
                  <span className="font-semibold">{submission.authorLabel}</span>
                  <code className="text-sm text-text-secondary">{JSON.stringify(submission.answers)}</code>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      onSendCommand('control.spotlight', {
                        submissionId: submission.submissionId,
                      })
                    }
                  >
                    匿廣播
                  </Button>
                </div>
              ))}
            </div>
          </div>
        </GlassPanel>

        <GlassPanel className="rounded-2xl p-3">
          <h2 className="text-lg font-bold">進班學生</h2>
          <div className="mt-2 grid gap-1 text-sm">
            {state.participants
              .filter((participant) => participant.role === 'student')
              .map((participant) => (
                <div
                  key={participant.participantId}
                  className="flex items-center justify-between rounded-lg bg-surface-panel px-3 py-2"
                >
                  <span className="font-semibold">{participant.displayName}</span>
                  <span className="text-text-secondary">{participant.anonAlias}</span>
                </div>
              ))}
          </div>
          <h2 className="mt-5 text-lg font-bold">待協助學生</h2>
          <div className="mt-2 grid gap-2">
            {raisedHands.length === 0 ? <p className="text-text-secondary">目前無人舉手</p> : null}
            {raisedHands.map((participant) => (
              <div key={participant.participantId} className="rounded-xl bg-accent-warn p-3 text-on-accent">
                <p className="font-bold">{participant.displayName}</p>
                <p className="text-sm">{participant.anonAlias}</p>
              </div>
            ))}
          </div>
          <h2 className="mt-5 text-lg font-bold">教師備註</h2>
          <p className="mt-2 whitespace-pre-wrap rounded-xl bg-surface-panel p-3 text-text-secondary">
            {state.activeBlock?.teacherOnlyNotes ?? '此積木沒有教師備註'}
          </p>
        </GlassPanel>
      </div>
    </main>
  );
}

interface StoredLeadSession {
  sessionId: string;
  token: string;
  joinCode: string;
  pairingCode: string;
}

export function LeadConsolePage() {
  const { id = '' } = useParams();
  const [state, setState] = useState<ProjectedRoomState | null>(null);
  const [client, setClient] = useState<SessionWsClient | null>(null);

  useEffect(() => {
    const raw = sessionStorage.getItem(`comclass.lead.${id}`);
    if (!raw) return;
    const stored = JSON.parse(raw) as StoredLeadSession;
    const ws = new SessionWsClient({
      sessionId: id,
      token: stored.token,
      onState: setState,
    });
    setClient(ws);
    ws.connect();
    return () => ws.close();
  }, [id]);

  if (!state) {
    return (
      <main className="grid min-h-screen place-items-center bg-surface-canvas p-6">
        <GlassPanel className="rounded-2xl p-6">正在連線課堂…</GlassPanel>
      </main>
    );
  }

  return (
    <LeadConsoleView
      state={state}
      onSendCommand={(type, payload) => client?.send(type, payload)}
      onEndSession={() => {
        void apiClient.endSession(id).finally(() => client?.close());
      }}
    />
  );
}
