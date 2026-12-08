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
