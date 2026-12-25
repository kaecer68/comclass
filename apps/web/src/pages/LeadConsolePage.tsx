import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { GlassPanel } from '@comclass/ui';
import type { PreClassSummary } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../lib/api-client.js';
import { readStoredSessionToken } from '../lib/stored-session.js';
import { useSessionWs } from '../lib/use-session-ws.js';
import { useWhiteboardDocuments } from '../lib/use-whiteboards.js';
import { LeadConsoleView } from '../components/classroom/LeadConsoleView.js';

export { LeadConsoleView, type LeadConsoleViewProps } from '../components/classroom/LeadConsoleView.js';

/**
 * 教師授課頁：純組裝層。
 *
 * 連線交給 useSessionWs，畫面拆分到 components/classroom/*，
 * 這個頁面只負責把 session state、白板與課前摘要接到 LeadConsoleView。
 */
export function LeadConsolePage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const whiteboardToken = id ? readStoredSessionToken(`comclass.lead.${id}`) : undefined;
  const { state, send, connected: wsConnected } = useSessionWs({
    sessionId: id,
    token: whiteboardToken,
  });
  const [preClassSummary, setPreClassSummary] = useState<PreClassSummary | null>(null);
  const [groupCreating, setGroupCreating] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);
  const whiteboards = useWhiteboardDocuments(
    id,
    whiteboardToken,
    state ? `${state.activeBlockId}:${state.myGroupId ?? ''}` : null,
  );

  useEffect(() => {
    if (!whiteboardToken || !state) return;
    if (state.status !== 'pre_class' && state.status !== 'ended') {
      setPreClassSummary(null);
      return;
    }
    let cancelled = false;
    void apiClient
      .getPreClassSummary(id, whiteboardToken)
      .then((summary) => {
        if (!cancelled) setPreClassSummary(summary);
      })
      .catch(() => {
        if (!cancelled) setPreClassSummary(null);
      });
    return () => {
      cancelled = true;
    };
  }, [id, whiteboardToken, state?.status, state?.version]);

  async function createSessionGroup() {
    const token = getToken();
    if (!token || !id) return;
    setGroupCreating(true);
    setGroupError(null);
    try {
      await apiClient.createCommunityGroup({ sessionId: id }, token);
      navigate('/teacher/community');
    } catch (cause) {
      setGroupError(getErrorMessage(cause));
    } finally {
      setGroupCreating(false);
    }
  }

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
      connectionStatus={wsConnected ? 'connected' : 'connecting'}
      whiteboardToken={whiteboardToken}
      sessionToken={whiteboardToken}
      whiteboards={whiteboards.data}
      onReloadWhiteboards={whiteboards.reload}
      preClassSummary={preClassSummary}
      onBackToWorkspace={() => navigate('/teacher')}
      onSendCommand={(type, payload) => {
        send(type, payload);
      }}
      onEndSession={() => {
        const token = getToken();
        if (!token) return;
        void apiClient.endSession(id, token).catch(() => {
          send('control.end_session', {});
        });
      }}
      onCreateCommunityGroup={groupCreating ? undefined : () => void createSessionGroup()}
      communityGroupBusy={groupCreating}
      communityGroupError={groupError}
    />
  );
}
