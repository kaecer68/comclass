import { useEffect, useState } from 'react';
import type { WhiteboardDocument, WhiteboardDocumentsResponse } from '@comclass/contracts';
import { apiClient } from './api-client.js';

export function useWhiteboardDocuments(
  sessionId: string,
  token: string | undefined,
  refreshKey?: string | number | null,
) {
  const [data, setData] = useState<WhiteboardDocumentsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (!token) return;
    let active = true;
    setError(null);
    apiClient
      .getWhiteboardDocuments(sessionId, token)
      .then((next) => {
        if (active) setData(next);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : '白板資訊載入失敗');
      });
    return () => {
      active = false;
    };
  }, [sessionId, token, refreshKey, reloadToken]);

  return {
    data,
    error,
    reload: () => setReloadToken((value) => value + 1),
  };
}

export function findWhiteboardDocument(
  data: WhiteboardDocumentsResponse | null,
  blockId: string,
  mode: 'class' | 'group' | 'individual',
): WhiteboardDocument | undefined {
  if (!data) return undefined;
  const documents = data.documents.filter((document) => document.blockId === blockId);
  if (mode === 'class') return documents.find((document) => document.scope === 'class');
  if (mode === 'group') {
    return documents.find(
      (document) => document.scope === 'group' && document.scopeId === data.myGroupId,
    );
  }
  return documents.find((document) => document.scope === 'individual');
}

/**
 * 訂閱教師端共用白板覆蓋層的開關訊號（透過 Hocuspocus Yjs awareness，無需新增後端協議）。
 * 教師開啟白板覆蓋層時，投影畫面與學生端可自動切換顯示共用白板。
 */
export function useWhiteboardOverlaySignal(
  documentName: string | undefined,
  token: string | undefined,
): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!documentName || !token) {
      setOpen(false);
      return;
    }
    let cancelled = false;
    let cleanup = () => {};
    void Promise.all([import('yjs'), import('@hocuspocus/provider'), import('@comclass/contracts')]).then(
      ([Y, { HocuspocusProvider }, { buildWhiteboardSocketPath }]) => {
        if (cancelled) return;
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const doc = new Y.Doc();
        const provider = new HocuspocusProvider({
          url: `${protocol}//${window.location.host}${buildWhiteboardSocketPath(documentName)}`,
          name: documentName,
          token,
          document: doc,
        });
        const check = () => {
          const states = provider.awareness?.getStates();
          if (!states) return;
          let anyOpen = false;
          for (const state of states.values()) {
            const overlay = (state as { whiteboardOverlay?: { open?: unknown } }).whiteboardOverlay;
            if (overlay?.open === true) {
              anyOpen = true;
              break;
            }
          }
          setOpen(anyOpen);
        };
        provider.awareness?.on('change', check);
        check();
        cleanup = () => {
          provider.awareness?.off('change', check);
          provider.destroy();
          doc.destroy();
        };
      },
    );
    return () => {
      cancelled = true;
      cleanup();
    };
  }, [documentName, token]);

  return open;
}
