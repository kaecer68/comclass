import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { VideoRecording, WhiteboardExport } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';
import { Card, PageTitleCard, Row } from '../../components/ui/Card.js';
import { AppButton } from '../../components/ui/AppButton.js';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/StateViews.js';
import { ModuleGate } from '../../components/ui/ModuleGate.js';
import { Modal } from '../../components/ui/Modal.js';

interface HistoryItem {
  recording: VideoRecording;
  boardCount: number;
  exports: WhiteboardExport[];
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

/**
 * 歷史紀錄與錄影（R1 視覺規格 §5.6）。
 * recording_makeup 關閉時整個區塊不渲染（ModuleGate）。
 */
export function StudentHistoryPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [exportTarget, setExportTarget] = useState<HistoryItem | null>(null);

  const load = useCallback(() => {
    const token = getToken();
    if (!token) {
      setState('ready');
      setItems([]);
      return;
    }
    setState('loading');
    void apiClient
      .listMyRecordings(token)
      .then(async (response) => {
        const recordings = response.recordings.slice(0, 6);
        const withBoards = await Promise.all(
          recordings.map(async (recording) => {
            const [documents, boardExports] = await Promise.all([
              apiClient.getWhiteboardDocuments(recording.sessionId, token).catch(() => null),
              apiClient.listWhiteboardExports(recording.sessionId, token).catch(() => null),
            ]);
            return {
              recording,
              boardCount: documents?.documents.length ?? 0,
              exports: boardExports?.exports ?? [],
            };
          }),
        );
        setItems(withBoards);
        setState('ready');
      })
      .catch((cause) => {
        setError(getErrorMessage(cause));
        setState('error');
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <RoleShell>
      <div className="grid gap-6">
        <PageTitleCard
          role="student"
          badge="學生專屬空間"
          title="歷史紀錄與錄影"
          description="回看過往課堂的板書與自己的作答。"
        />

        <ModuleGate flag="recordingMakeup">
          <Card>
            {state === 'loading' ? <Skeleton rows={3} label="載入歷史紀錄" /> : null}
            {state === 'error' ? (
              <ErrorState title="無法載入歷史紀錄" message={error} onRetry={load} />
            ) : null}
            {state === 'ready' && items.length === 0 ? (
              <EmptyState
                title="還沒有課堂紀錄"
                description="上過課並完成錄影之後，歷史紀錄會出現在這裡。"
              />
            ) : null}
            {state === 'ready' && items.length > 0 ? (
              <ul className="grid gap-2">
                {items.map((item) => (
                  <li key={item.recording.id}>
                    <Row
                      title={item.recording.title}
                      meta={
                        <span className="flex flex-wrap items-center gap-2">
                          <span>{formatDate(item.recording.createdAt)}</span>
                          <span>
                            共 {item.boardCount} 份白板、{item.exports.length} 份匯出板書與個人作答
                          </span>
                        </span>
                      }
                      trailing={
                        <AppButton
                          variant="outline"
                          onClick={() =>
                            item.exports.length > 0
                              ? setExportTarget(item)
                              : navigate('/student/review')
                          }
                          aria-label={`檢視板書 ${item.recording.title}`}
                        >
                          檢視板書
                        </AppButton>
                      }
                    />
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
        </ModuleGate>
      </div>

      <Modal
        open={exportTarget !== null}
        onClose={() => setExportTarget(null)}
        title="本堂板書紀錄"
        description={exportTarget?.recording.title}
      >
        <div className="grid gap-3">
          <ul className="grid gap-2">
            {exportTarget?.exports.map((item) => (
              <li
                key={item.id}
                className="flex min-h-12 flex-wrap items-center justify-between gap-2 rounded-tile bg-surface-panel px-3 py-2"
              >
                <span className="min-w-0">
                  <span className="block truncate text-body font-semibold text-text-primary">
                    {item.title}
                  </span>
                  <span className="block text-meta text-text-secondary">
                    {item.mimeType === 'application/pdf' ? 'PDF' : 'PNG'}・
                    {Math.max(1, Math.round(item.sizeBytes / 1024))} KB
                  </span>
                </span>
                {item.downloadUrl ? (
                  <a
                    href={item.downloadUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-12 items-center rounded-control px-3 text-body font-semibold text-accent-primary underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                  >
                    下載
                  </a>
                ) : (
                  <span className="text-meta text-text-secondary">處理中</span>
                )}
              </li>
            ))}
          </ul>
          <AppButton
            variant="outline"
            onClick={() => {
              setExportTarget(null);
              navigate('/student/review');
            }}
          >
            前往課後回放與補課
          </AppButton>
        </div>
      </Modal>
    </RoleShell>
  );
}
