import { lazy, Suspense, useState } from 'react';
import { Button } from '@comclass/ui';
import type { ProjectedRoomState, WhiteboardDocumentsResponse } from '@comclass/contracts';
import { apiClient, getErrorMessage } from '../../lib/api-client.js';
import { WhiteboardGrid } from '../WhiteboardGrid.js';

const WhiteboardPanel = lazy(() =>
  import('../WhiteboardPanel.js').then((module) => ({
    default: module.WhiteboardPanel,
  })),
);

export function LeadWhiteboardMonitor({
  state,
  token,
  whiteboards,
  onSendCommand,
  onReload,
}: {
  state: ProjectedRoomState;
  token: string;
  whiteboards: WhiteboardDocumentsResponse | null;
  onSendCommand: (type: string, payload: unknown) => void;
  onReload?: () => void;
}) {
  const block = state.activeBlock;
  if (!block || block.type !== 'whiteboard') return null;
  const mode = block.payload.mode;

  if (!whiteboards) {
    return <p className="p-4 text-text-secondary">白板資訊載入中…</p>;
  }

  if (mode === 'group') {
    return (
      <GroupMonitor
        state={state}
        token={token}
        whiteboards={whiteboards}
        onSendCommand={onSendCommand}
        onReload={onReload}
      />
    );
  }

  const documents = whiteboards.documents.filter(
    (document) => document.blockId === block.id,
  );
  if (mode === 'individual') {
    return (
      <WhiteboardGrid
        documents={documents.filter((document) => document.scope === 'individual')}
        token={token}
        userName="教師監看"
      />
    );
  }

  const document = documents.find((candidate) => candidate.scope === 'class');
  if (!document) return <p className="p-4 text-text-secondary">找不到班級白板。</p>;
  return (
    <Suspense fallback={<p className="p-4 text-text-secondary">白板載入中…</p>}>
      <WhiteboardPanel documentName={document.documentName} token={token} compact />
    </Suspense>
  );
}

function GroupMonitor({
  state,
  token,
  whiteboards,
  onSendCommand,
  onReload,
}: {
  state: ProjectedRoomState;
  token: string;
  whiteboards: WhiteboardDocumentsResponse;
  onSendCommand: (type: string, payload: unknown) => void;
  onReload?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const block = state.activeBlock;
  const blockId = block?.id ?? '';
  const documents = whiteboards.documents.filter(
    (document) => document.blockId === blockId && document.scope === 'group',
  );
  const students = state.participants.filter((participant) => participant.role === 'student');

  async function autoGroup() {
    if (students.length === 0) return;
    const groupSize = 4;
    const groups = [];
    for (let index = 0; index < students.length; index += groupSize) {
      const members = students.slice(index, index + groupSize);
      groups.push({
        name: `第 ${groups.length + 1} 組`,
        participantIds: members.map((member) => member.participantId),
      });
    }
    setBusy(true);
    setError(null);
    try {
      const saved = await apiClient.replaceSessionGroups(state.sessionId, groups, token);
      for (const group of saved.groups) {
        for (const participantId of group.participantIds) {
          onSendCommand('control.assign_group', { participantId, groupId: group.id });
        }
      }
      onReload?.();
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-lg font-bold">分組白板監看</h3>
          <p className="text-sm text-text-secondary">
            {whiteboards.groups.length > 0
              ? `${whiteboards.groups.length} 組 · 唯讀監看`
              : '尚未建立分組'}
          </p>
        </div>
        <Button
          variant="secondary"
          disabled={busy || students.length === 0}
          onClick={() => void autoGroup()}
        >
          {whiteboards.groups.length > 0 ? '重新分成 4 人組' : '建立 4 人分組'}
        </Button>
      </div>
      {error ? <p className="text-sm text-accent-danger">{error}</p> : null}
      {whiteboards.groups.length > 0 ? (
        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {whiteboards.groups.map((group) => (
            <div key={group.id} className="rounded-xl bg-surface-panel p-2 text-sm">
              <p className="font-bold">{group.name}</p>
              <p className="mt-1 text-text-secondary">
                {group.participantIds
                  .map(
                    (participantId) =>
                      state.participants.find(
                        (participant) => participant.participantId === participantId,
                      )?.displayName,
                  )
                  .filter(Boolean)
                  .join('、') || '尚未指派學生'}
              </p>
            </div>
          ))}
        </div>
      ) : null}
      <WhiteboardGrid documents={documents} token={token} userName="教師監看" />
    </div>
  );
}
