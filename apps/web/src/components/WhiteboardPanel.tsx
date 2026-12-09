import { useEffect, useRef, useState } from 'react';
import { Excalidraw, convertToExcalidrawElements } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import type {
  ExcalidrawImperativeAPI,
  ExcalidrawProps,
} from '@excalidraw/excalidraw/types';
import type { FileId, OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { DataURL } from '@excalidraw/excalidraw/types';
import { HocuspocusProvider } from '@hocuspocus/provider';
import * as Y from 'yjs';
import {
  buildWhiteboardSocketPath,
  parseWhiteboardDocumentName,
} from '@comclass/contracts';
import {
  applyWhiteboardElements,
  readWhiteboardState,
  reorderWhiteboardElements,
  type WhiteboardElement,
} from '@comclass/whiteboard-sync';
import { apiClient } from '../lib/api-client.js';

interface WhiteboardPanelProps {
  documentName: string;
  token: string;
  readOnly?: boolean;
  compact?: boolean;
  userName?: string;
}

function toWhiteboardElement(element: OrderedExcalidrawElement): WhiteboardElement {
  return JSON.parse(JSON.stringify(element)) as WhiteboardElement;
}

function isSyncedImage(element: OrderedExcalidrawElement): boolean {
  const assetId = (element.customData as { assetId?: unknown } | undefined)?.assetId;
  return element.type === 'image' && typeof assetId === 'string';
}

export function WhiteboardPanel({
  documentName,
  token,
  readOnly = false,
  compact = false,
  userName = '匿名參與者',
}: WhiteboardPanelProps) {
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const providerRef = useRef<HocuspocusProvider | null>(null);
  const lastSignatureRef = useRef('');
  const hydratedRef = useRef(new Set<string>());
  const [uploading, setUploading] = useState(false);
  const [elementCount, setElementCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function hydrateImageFiles(elements: OrderedExcalidrawElement[]): Promise<void> {
    for (const element of elements) {
      if (element.type !== 'image') continue;
      const assetId =
        (element.customData as { assetId?: unknown } | undefined)?.assetId ?? element.fileId;
      if (typeof assetId !== 'string' || hydratedRef.current.has(assetId)) continue;
      hydratedRef.current.add(assetId);
      try {
        const asset = await apiClient.getMediaAsset(assetId, token);
        if (!asset.url) {
          hydratedRef.current.delete(assetId);
          continue;
        }
        const response = await fetch(asset.url);
        if (!response.ok) throw new Error('圖片下載失敗');
        const dataURL = (await blobToDataUrl(await response.blob())) as DataURL;
        apiRef.current?.addFiles([
          {
            id: assetId as FileId,
            dataURL,
            mimeType: asset.mimeType as 'image/jpeg',
            created: Date.now(),
          },
        ]);
      } catch {
        hydratedRef.current.delete(assetId);
      }
    }
  }

  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const document = new Y.Doc();
    const provider = new HocuspocusProvider({
      url: `${protocol}//${window.location.host}${buildWhiteboardSocketPath(documentName)}`,
      name: documentName,
      token,
      document,
      flushDelay: 10,
    });
    provider.awareness?.setLocalStateField('user', { name: userName });
    providerRef.current = provider;
    const debugEnabled = new URLSearchParams(window.location.search).has('whiteboardDebug');
    if (debugEnabled) {
      const addProbe = (key: string) => {
        const [element] = convertToExcalidrawElements([
          {
            type: 'rectangle',
            x: 1,
            y: 1,
            width: 2,
            height: 2,
            customData: { probeKey: key },
          },
        ]);
        if (element && apiRef.current) {
          apiRef.current.updateScene({
            elements: [...apiRef.current.getSceneElements(), element],
          });
        }
      };
      (
        window as unknown as {
          __comclassWhiteboard?: {
            document: Y.Doc;
            provider: HocuspocusProvider;
            addProbe: (key: string) => void;
          };
        }
      ).__comclassWhiteboard = { document, provider, addProbe };
    }

    const syncFromDocument = () => {
      const elements = readWhiteboardState(document).elements as OrderedExcalidrawElement[];
      setElementCount(elements.length);
      const signature = JSON.stringify(elements);
      if (signature === lastSignatureRef.current) return;
      lastSignatureRef.current = signature;
      apiRef.current?.updateScene({ elements });
      void hydrateImageFiles(elements);
    };

    document.getMap('elements').observe(syncFromDocument);
    document.getArray('order').observe(syncFromDocument);
    syncFromDocument();

    return () => {
      document.getMap('elements').unobserve(syncFromDocument);
      document.getArray('order').unobserve(syncFromDocument);
      provider.destroy();
      document.destroy();
      if (debugEnabled) {
        delete (
          window as unknown as {
            __comclassWhiteboard?: {
              document: Y.Doc;
              provider: HocuspocusProvider;
              addProbe: (key: string) => void;
            };
          }
        ).__comclassWhiteboard;
      }
      providerRef.current = null;
      apiRef.current = null;
      lastSignatureRef.current = '';
      hydratedRef.current.clear();
    };
  }, [documentName, token, userName]);

  const handleChange: ExcalidrawProps['onChange'] = (elements) => {
    const provider = providerRef.current;
    if (!provider || readOnly) return;
    const whiteboardElements = elements
      .filter((element) => element.type !== 'image' || isSyncedImage(element))
      .map(toWhiteboardElement);
    const signature = JSON.stringify(whiteboardElements);
    if (signature === lastSignatureRef.current) return;
    lastSignatureRef.current = signature;
    applyWhiteboardElements(provider.document, whiteboardElements);

    const nextOrder = whiteboardElements.map((element) => element.id);
    const nextOrderSet = new Set(nextOrder);
    const currentOrder = provider.document
      .getArray<string>('order')
      .toArray()
      .filter((id) => nextOrderSet.has(id));
    const orderChanged =
      currentOrder.length !== nextOrder.length ||
      nextOrder.some((id, index) => currentOrder[index] !== id);
    if (orderChanged) reorderWhiteboardElements(provider.document, nextOrder);
  };

  async function uploadImage(file: File): Promise<void> {
    const parsed = parseWhiteboardDocumentName(documentName);
    if (!parsed) {
      setError('白板文件識別錯誤，無法上傳圖片。');
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('只接受 JPEG、PNG 或 WebP 圖片。');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setError('圖片不可超過 15MB。');
      return;
    }

    setUploading(true);
    setError(null);
    try {
      const ticket = await apiClient.createMediaUpload(
        {
          sessionId: parsed.sessionId,
          fileName: file.name,
          mimeType: file.type as 'image/jpeg' | 'image/png' | 'image/webp',
          sizeBytes: file.size,
        },
        token,
      );
      const upload = await fetch(ticket.uploadUrl, {
        method: 'PUT',
        headers: { 'content-type': file.type },
        body: file,
      });
      if (!upload.ok) throw new Error('圖片上傳失敗');
      await apiClient.finalizeMedia(ticket.assetId, token);

      const asset = await waitForReady(ticket.assetId, token);
      if (!asset.url) throw new Error('圖片處理尚未完成');
      const response = await fetch(asset.url);
      if (!response.ok) throw new Error('圖片下載失敗');
      const dataURL = (await blobToDataUrl(await response.blob())) as DataURL;
      apiRef.current?.addFiles([
        {
          id: ticket.assetId as FileId,
          dataURL,
          mimeType: asset.mimeType as 'image/jpeg',
          created: Date.now(),
        },
      ]);
      const [element] = convertToExcalidrawElements([
        {
          type: 'image',
          x: 40,
          y: 40,
          width: 320,
          height: 240,
          fileId: ticket.assetId as FileId,
          customData: { assetId: ticket.assetId },
        },
      ]);
      if (element && apiRef.current) {
        apiRef.current.updateScene({
          elements: [...apiRef.current.getSceneElements(), element],
        });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '圖片上傳失敗');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  return (
    <div
      data-testid="whiteboard-panel"
      className={`relative ${compact ? 'h-[56vh] min-h-[420px]' : 'h-[72vh] min-h-[560px]'}`}
    >
      <span data-testid="whiteboard-element-count" className="sr-only" aria-live="polite">
        {elementCount}
      </span>
      {!readOnly ? (
        <div className="absolute right-2 top-2 z-10 flex flex-col items-end gap-1">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void uploadImage(file);
            }}
          />
          <button
            type="button"
            className="min-h-12 rounded-xl bg-accent-primary px-3 text-sm font-semibold text-on-accent disabled:opacity-60"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploading ? '圖片處理中…' : '插入圖片'}
          </button>
          {error ? (
            <p className="max-w-56 rounded-lg bg-surface-panel p-2 text-xs text-accent-danger">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
      <Excalidraw
        excalidrawAPI={(api) => {
          apiRef.current = api;
        }}
        initialData={{ elements: [] }}
        UIOptions={{ tools: { image: false } }}
        isCollaborating
        onChange={handleChange}
        viewModeEnabled={readOnly}
      />
    </div>
  );
}

async function waitForReady(assetId: string, token: string) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const asset = await apiClient.getMediaAsset(assetId, token);
    if (asset.status === 'ready') return asset;
    if (asset.status === 'failed') throw new Error('圖片處理失敗，請換一張圖片。');
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('圖片處理逾時，請稍後再試。');
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('圖片讀取失敗'));
    reader.readAsDataURL(blob);
  });
}
