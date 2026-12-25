import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Cast } from 'lucide-react';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import { apiClient, getErrorMessage } from '../lib/api-client.js';
import { useWhiteboardDocuments } from '../lib/use-whiteboards.js';
import { useSessionWs } from '../lib/use-session-ws.js';
import { readStoredSessionToken } from '../lib/stored-session.js';
import { ProjectorView } from '../components/ProjectorView.js';
import { AppIcon } from '../components/AppIcon.js';

export { ProjectorView };

/** 投影畫面連線狀態：連線中／已連線／連線中斷 */
type ProjectorConnection = 'connecting' | 'connected' | 'offline';

const CONNECTION_TEXT: Record<ProjectorConnection, string> = {
  connecting: '正在連線投影畫面…',
  connected: '投影畫面已連線',
  offline: '連線中斷，正在重新連線中…',
};

export function ProjectorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const whiteboardToken = id
    ? readStoredSessionToken(`comclass.projector.${id}`)
    : undefined;
  const { state, connection: wsConnection } = useSessionWs({
    sessionId: id,
    token: whiteboardToken,
  });
  const connection: ProjectorConnection =
    wsConnection === 'connected' ? 'connected' : wsConnection === 'disconnected' ? 'offline' : 'connecting';
  const whiteboards = useWhiteboardDocuments(
    id ?? '',
    whiteboardToken,
    state ? `${state.activeBlockId}:${state.myGroupId ?? ''}` : null,
  );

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
      <main className="flex min-h-screen items-center justify-center bg-surface-canvas p-6">
        <GlassPanel className="w-full min-w-0 max-w-lg rounded-3xl p-6">
          <h1 className="text-3xl font-bold">投影畫面配對</h1>
          <p className="mt-2 text-text-secondary">請輸入授課畫面顯示的 6 碼投影配對碼。</p>
          <label className="mt-5 grid gap-1 text-sm font-semibold">
            投影配對碼
            <input
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-4 text-2xl tracking-[0.3em]"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
            />
          </label>
          <Button className="mt-4 w-full" disabled={busy || code.length !== 6} onClick={() => void pair()}>
            <AppIcon icon={Cast} />
            連線投影畫面
          </Button>
        </GlassPanel>
      </main>
    );
  }

  if (!state) {
    return (
      <main className="grid min-h-screen place-items-center bg-surface-canvas p-6">
        <GlassPanel className="rounded-2xl p-6" role="status" aria-live="polite">
          {CONNECTION_TEXT[connection]}
        </GlassPanel>
      </main>
    );
  }

  return (
    <>
      {connection === 'connected' ? null : (
        <div
          role="status"
          aria-live="polite"
          data-testid="projector-connection-banner"
          className="fixed inset-x-0 top-0 z-50 bg-surface-panel px-4 py-3 text-center text-lg font-bold text-text-primary"
        >
          {CONNECTION_TEXT[connection]}
        </div>
      )}
      <ProjectorView
        state={state}
        whiteboardToken={whiteboardToken}
        whiteboards={whiteboards.data}
      />
    </>
  );
}
