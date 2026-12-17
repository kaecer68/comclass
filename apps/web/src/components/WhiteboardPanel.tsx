import { useCallback, useEffect, useRef, useState } from 'react';
import { Excalidraw, convertToExcalidrawElements } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import type {
  BinaryFiles,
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
  SESSION_WHITEBOARD_BLOCK_ID,
} from '@comclass/contracts';
import {
  addWhiteboardPage,
  applyWhiteboardElements,
  DEFAULT_WHITEBOARD_PAGE_ID,
  getActiveWhiteboardPageId,
  listWhiteboardPages,
  readWhiteboardState,
  reorderWhiteboardElements,
  setActiveWhiteboardPageId,
  type WhiteboardElement,
  type WhiteboardPageInfo,
} from '@comclass/whiteboard-sync';
import type { WhiteboardExport } from '@comclass/contracts';
import { MousePointer2, PenLine, Plus, Zap } from 'lucide-react';
import { apiClient } from '../lib/api-client.js';
import { exportAndArchiveWhiteboard } from '../lib/whiteboard-export.js';
import { AppButton } from './ui/AppButton.js';
import { AppIcon } from './AppIcon.js';
import { cx } from './ui/cx.js';

interface WhiteboardPanelProps {
  documentName: string;
  token: string;
  readOnly?: boolean;
  compact?: boolean;
  userName?: string;
  /** 是否顯示多頁、快捷筆色與匯出工具列（compact 監看卡預設關閉） */
  showToolbar?: boolean;
  /** 教師開啟全螢幕白板覆蓋層時，透過 Yjs awareness 通知投影畫面同步顯示白板 */
  broadcastOverlay?: boolean;
}

const PEN_SWATCHES = [
  { key: 'ink', token: '--wb-pen-ink', label: '黑色畫筆' },
  { key: 'red', token: '--wb-pen-red', label: '紅色畫筆' },
  { key: 'blue', token: '--wb-pen-blue', label: '藍色畫筆' },
  { key: 'green', token: '--wb-pen-green', label: '綠色畫筆' },
  { key: 'amber', token: '--wb-pen-amber', label: '琥珀色畫筆' },
  { key: 'orange', token: '--wb-pen-orange', label: '橘色畫筆' },
] as const;

const STROKE_WIDTHS = [
  { value: 1, label: '細筆' },
  { value: 2, label: '中筆' },
  { value: 4, label: '粗筆' },
] as const;

function toWhiteboardElement(element: OrderedExcalidrawElement): WhiteboardElement {
  return JSON.parse(JSON.stringify(element)) as WhiteboardElement;
}

function isSyncedImage(element: OrderedExcalidrawElement): boolean {
  const assetId = (element.customData as { assetId?: unknown } | undefined)?.assetId;
  return element.type === 'image' && typeof assetId === 'string';
}

function readCssColor(token: string): string {
  if (typeof window === 'undefined') return '';
  return getComputedStyle(document.documentElement).getPropertyValue(token).trim();
}

function resolveAssetId(element: OrderedExcalidrawElement): string | null {
  const custom = (element.customData as { assetId?: unknown } | undefined)?.assetId;
  if (typeof custom === 'string') return custom;
  return 'fileId' in element && typeof element.fileId === 'string' ? element.fileId : null;
}

export function WhiteboardPanel({
  documentName,
  token,
  readOnly = false,
  compact = false,
  userName = '匿名參與者',
  showToolbar,
  broadcastOverlay = false,
}: WhiteboardPanelProps) {
  const toolbarVisible = showToolbar ?? !compact;
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const providerRef = useRef<HocuspocusProvider | null>(null);
  const docRef = useRef<Y.Doc | null>(null);
  const lastSignatureRef = useRef('');
  const hydratedRef = useRef(new Set<string>());
  const blockedImagesRef = useRef(new Map<string, OrderedExcalidrawElement>());
  const [uploading, setUploading] = useState(false);
  const [elementCount, setElementCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [pages, setPages] = useState<WhiteboardPageInfo[]>([
    { id: DEFAULT_WHITEBOARD_PAGE_ID, title: '第 1 頁' },
  ]);
  const [activePageId, setActivePageId] = useState(DEFAULT_WHITEBOARD_PAGE_ID);
  const [activeTool, setActiveTool] = useState<'selection' | 'freedraw' | 'laser'>('selection');
  const [strokeWidth, setStrokeWidth] = useState(2);
  const [exporting, setExporting] = useState<'png' | 'pdf' | null>(null);
  const [exportsOpen, setExportsOpen] = useState(false);
  const [exportsList, setExportsList] = useState<WhiteboardExport[]>([]);
  const [exportsLoading, setExportsLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const parsed = parseWhiteboardDocumentName(documentName);
  const sessionId = parsed?.sessionId ?? '';
  const canEdit = !readOnly;

  const hydrateImageFiles = useCallback(
    async (elements: OrderedExcalidrawElement[], pageId: string) => {
      let blockedChanged = false;
      for (const element of elements) {
        if (element.type !== 'image') continue;
        const assetId = resolveAssetId(element);
        if (!assetId || hydratedRef.current.has(assetId)) continue;
        hydratedRef.current.add(assetId);
        try {
          const asset = await apiClient.getMediaAsset(assetId, token);
          if (!asset.url) throw new Error('圖片尚未就緒');
          const response = await fetch(asset.url);
          if (!response.ok) throw new Error('圖片下載失敗');
          const dataURL = (await blobToDataUrl(await response.blob())) as DataURL;
          if (docRef.current && getActiveWhiteboardPageId(docRef.current) !== pageId) return;
          blockedImagesRef.current.delete(element.id);
          apiRef.current?.addFiles([
            {
              id: assetId as FileId,
              dataURL,
              mimeType: asset.mimeType as 'image/jpeg',
              created: Date.now(),
            },
          ]);
        } catch {
          // 旁聽者對未審核或非附件圖片會收到 403：不顯示破圖，從本地場景隱藏但保留 Yjs 資料。
          blockedImagesRef.current.set(element.id, element);
          blockedChanged = true;
        }
      }
      if (blockedChanged) {
        setNotice('部分圖片未開放旁聽檢視');
        const visible = elements.filter((el) => !blockedImagesRef.current.has(el.id));
        apiRef.current?.updateScene({ elements: visible });
      }
    },
    [token],
  );

  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const document = new Y.Doc();
    docRef.current = document;
    const provider = new HocuspocusProvider({
      url: `${protocol}//${window.location.host}${buildWhiteboardSocketPath(documentName)}`,
      name: documentName,
      token,
      document,
      flushDelay: 10,
    });
    provider.awareness?.setLocalStateField('user', { name: userName });
    if (broadcastOverlay) {
      provider.awareness?.setLocalStateField('whiteboardOverlay', {
        open: true,
        pageId: getActiveWhiteboardPageId(document),
      });
    }
    providerRef.current = provider;

    const syncPages = () => {
      setPages(listWhiteboardPages(document));
      setActivePageId(getActiveWhiteboardPageId(document));
      if (broadcastOverlay) {
        provider.awareness?.setLocalStateField('whiteboardOverlay', {
          open: true,
          pageId: getActiveWhiteboardPageId(document),
        });
      }
    };

    const renderPage = (pageId: string) => {
      const rawElements = readWhiteboardState(document, pageId)
        .elements as OrderedExcalidrawElement[];
      setElementCount(rawElements.length);
      const visibleElements = rawElements.filter((el) => !blockedImagesRef.current.has(el.id));
      const signature = `${pageId}:${JSON.stringify(visibleElements)}`;
      if (signature !== lastSignatureRef.current) {
        lastSignatureRef.current = signature;
        apiRef.current?.updateScene({ elements: visibleElements });
      }
      void hydrateImageFiles(rawElements, pageId);
    };

    let observedPageId = getActiveWhiteboardPageId(document);
    let observedElementsKey = 'elements';
    let observedOrderKey = 'order';

    const pageKeys = (pageId: string) => ({
      elementsKey: pageId === DEFAULT_WHITEBOARD_PAGE_ID ? 'elements' : `elements:${pageId}`,
      orderKey: pageId === DEFAULT_WHITEBOARD_PAGE_ID ? 'order' : `order:${pageId}`,
    });

    const onPageContentChange = () => renderPage(observedPageId);

    const bindPage = (nextPageId: string) => {
      document.getMap(observedElementsKey).unobserve(onPageContentChange);
      document.getArray(observedOrderKey).unobserve(onPageContentChange);
      observedPageId = nextPageId;
      const keys = pageKeys(nextPageId);
      observedElementsKey = keys.elementsKey;
      observedOrderKey = keys.orderKey;
      lastSignatureRef.current = '';
      blockedImagesRef.current.clear();
      setNotice('');
      document.getMap(observedElementsKey).observe(onPageContentChange);
      document.getArray(observedOrderKey).observe(onPageContentChange);
      renderPage(nextPageId);
    };

    const onMetaChange = () => {
      syncPages();
      const nextPageId = getActiveWhiteboardPageId(document);
      if (nextPageId !== observedPageId) bindPage(nextPageId);
    };

    document.getArray('pages').observe(onMetaChange);
    document.getMap('meta').observe(onMetaChange);
    bindPage(observedPageId);
    syncPages();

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

    return () => {
      document.getArray('pages').unobserve(onMetaChange);
      document.getMap('meta').unobserve(onMetaChange);
      document.getMap(observedElementsKey).unobserve(onPageContentChange);
      document.getArray(observedOrderKey).unobserve(onPageContentChange);
      if (broadcastOverlay) {
        provider.awareness?.setLocalStateField('whiteboardOverlay', { open: false });
      }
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
      docRef.current = null;
      apiRef.current = null;
      lastSignatureRef.current = '';
      hydratedRef.current.clear();
      blockedImagesRef.current.clear();
    };
  }, [documentName, token, userName, broadcastOverlay, hydrateImageFiles]);

  const handleChange: ExcalidrawProps['onChange'] = (elements) => {
    const provider = providerRef.current;
    if (!provider || !canEdit) return;
    const pageId = getActiveWhiteboardPageId(provider.document);
    const visible = elements
      .filter((element) => element.type !== 'image' || isSyncedImage(element))
      .map(toWhiteboardElement);
    // 補回因權限不足而隱藏的圖片元素，避免學生協作時誤刪他人未審核貼圖。
    const incomingIds = new Set(visible.map((el) => el.id));
    for (const [id, hidden] of blockedImagesRef.current) {
      if (!incomingIds.has(id)) visible.push(toWhiteboardElement(hidden));
    }
    const signature = `${pageId}:${JSON.stringify(visible)}`;
    if (signature === lastSignatureRef.current) return;
    lastSignatureRef.current = signature;
    applyWhiteboardElements(provider.document, visible, pageId);

    const nextOrder = visible.map((element) => element.id);
    const nextOrderSet = new Set(nextOrder);
    const orderKey = pageId === DEFAULT_WHITEBOARD_PAGE_ID ? 'order' : `order:${pageId}`;
    const currentOrder = provider.document
      .getArray<string>(orderKey)
      .toArray()
      .filter((id) => nextOrderSet.has(id));
    const orderChanged =
      currentOrder.length !== nextOrder.length ||
      nextOrder.some((id, index) => currentOrder[index] !== id);
    if (orderChanged) reorderWhiteboardElements(provider.document, nextOrder, pageId);
  };

  function applyTool(tool: 'selection' | 'freedraw' | 'laser', width = strokeWidth) {
    setActiveTool(tool);
    apiRef.current?.setActiveTool({ type: tool });
    apiRef.current?.updateScene({
      appState: { currentItemStrokeWidth: width },
    });
  }

  function applyPenColor(tokenName: string) {
    const color = readCssColor(tokenName);
    if (!color) return;
    setActiveTool('freedraw');
    apiRef.current?.setActiveTool({ type: 'freedraw' });
    apiRef.current?.updateScene({
      appState: {
        currentItemStrokeColor: color,
        currentItemStrokeWidth: strokeWidth,
      },
    });
  }

  function applyStrokeWidth(width: number) {
    setStrokeWidth(width);
    apiRef.current?.updateScene({
      appState: { currentItemStrokeWidth: width },
    });
  }

  function handleAddPage() {
    const doc = docRef.current;
    if (!doc || !canEdit) return;
    const created = addWhiteboardPage(doc);
    setActiveWhiteboardPageId(doc, created.id);
  }

  function handleSelectPage(pageId: string) {
    const doc = docRef.current;
    if (!doc) return;
    setActiveWhiteboardPageId(doc, pageId);
  }

  async function loadExports() {
    if (!sessionId) return;
    setExportsLoading(true);
    try {
      const result = await apiClient.listWhiteboardExports(sessionId, token);
      setExportsList(result.exports);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '無法載入板書紀錄');
    } finally {
      setExportsLoading(false);
    }
  }

  async function handleExport(format: 'png' | 'pdf') {
    const doc = docRef.current;
    if (!doc || !sessionId || exporting) return;
    setExporting(format);
    setError('');
    setNotice('');
    try {
      const files: BinaryFiles = { ...(apiRef.current?.getFiles() ?? {}) };
      const allPages = listWhiteboardPages(doc).map((page) => ({
        page,
        elements: readWhiteboardState(doc, page.id).elements,
      }));
      const pageLabel =
        format === 'pdf'
          ? `第 1–${allPages.length} 頁板書 PDF`
          : `${getActiveWhiteboardPageId(doc) === DEFAULT_WHITEBOARD_PAGE_ID ? '第 1 頁' : `第 ${getActiveWhiteboardPageId(doc).replace('page-', '')} 頁`}板書 PNG`;
      await exportAndArchiveWhiteboard({
        sessionId,
        token,
        pages:
          format === 'png'
            ? allPages.filter((p) => p.page.id === getActiveWhiteboardPageId(doc))
            : allPages,
        files,
        format,
        caption: pageLabel,
      });
      setNotice(format === 'pdf' ? '已匯出多頁 PDF 並掛入本堂紀錄' : '已匯出 PNG 並掛入本堂紀錄');
      if (exportsOpen) await loadExports();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '白板匯出失敗');
    } finally {
      setExporting(null);
    }
  }

  async function uploadImage(file: File): Promise<void> {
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
      className={cx(
        'relative flex min-h-0 w-full min-w-0 flex-col overflow-hidden rounded-card border border-border-subtle bg-surface-elevated',
        compact ? 'h-[56vh] min-h-[420px]' : toolbarVisible ? 'h-full min-h-[480px]' : 'h-[72vh] min-h-[560px]',
      )}
    >
      <span data-testid="whiteboard-element-count" className="sr-only" aria-live="polite">
        {elementCount}
      </span>

      {toolbarVisible ? (
        <div className="grid shrink-0 gap-2 border-b border-border-subtle bg-surface-elevated p-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="白板頁面"
              className="flex min-w-0 flex-wrap items-center gap-1"
            >
              {pages.map((page) => {
                const selected = page.id === activePageId;
                return (
                  <button
                    key={page.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => handleSelectPage(page.id)}
                    className={cx(
                      'inline-flex min-h-12 min-w-12 items-center justify-center rounded-control px-3 text-body font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                      selected
                        ? 'bg-role-teacher-soft text-role-teacher-strong'
                        : 'text-text-secondary hover:bg-surface-panel',
                    )}
                  >
                    {page.title}
                  </button>
                );
              })}
              {canEdit ? (
                <AppButton
                  variant="ghost"
                  icon={<AppIcon icon={Plus} className="h-4 w-4" />}
                  aria-label="新增空白頁"
                  onClick={handleAddPage}
                >
                  新增頁
                </AppButton>
              ) : null}
            </div>

            {canEdit ? (
              <div className="flex flex-wrap items-center gap-1">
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
                <AppButton
                  variant="ghost"
                  loading={uploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  插入圖片
                </AppButton>
                <AppButton
                  variant="ghost"
                  loading={exporting === 'png'}
                  onClick={() => void handleExport('png')}
                >
                  匯出 PNG
                </AppButton>
                <AppButton
                  variant="secondary"
                  loading={exporting === 'pdf'}
                  onClick={() => void handleExport('pdf')}
                >
                  匯出 PDF
                </AppButton>
                <AppButton
                  variant="ghost"
                  aria-expanded={exportsOpen}
                  onClick={() => {
                    const next = !exportsOpen;
                    setExportsOpen(next);
                    if (next) void loadExports();
                  }}
                >
                  板書紀錄
                </AppButton>
              </div>
            ) : null}
          </div>

          {canEdit ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="畫筆顏色">
                {PEN_SWATCHES.map((swatch) => (
                  <button
                    key={swatch.key}
                    type="button"
                    aria-label={swatch.label}
                    onClick={() => applyPenColor(swatch.token)}
                    className="inline-flex h-12 w-12 items-center justify-center rounded-control hover:bg-surface-panel focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                  >
                    <span
                      aria-hidden="true"
                      className="h-6 w-6 rounded-full border border-border-control"
                      style={{ backgroundColor: `var(${swatch.token})` }}
                    />
                  </button>
                ))}
              </div>
              <span aria-hidden="true" className="h-6 w-px bg-border-subtle" />
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="筆畫粗細">
                {STROKE_WIDTHS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    aria-label={item.label}
                    aria-pressed={strokeWidth === item.value}
                    onClick={() => applyStrokeWidth(item.value)}
                    className={cx(
                      'inline-flex min-h-12 min-w-12 items-center justify-center rounded-control px-2 text-body font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                      strokeWidth === item.value
                        ? 'bg-role-teacher-soft text-role-teacher-strong'
                        : 'text-text-secondary hover:bg-surface-panel',
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <span aria-hidden="true" className="h-6 w-px bg-border-subtle" />
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="白板工具">
                <AppButton
                  variant={activeTool === 'selection' ? 'secondary' : 'ghost'}
                  icon={<AppIcon icon={MousePointer2} className="h-4 w-4" />}
                  aria-pressed={activeTool === 'selection'}
                  onClick={() => applyTool('selection')}
                >
                  選取
                </AppButton>
                <AppButton
                  variant={activeTool === 'freedraw' ? 'secondary' : 'ghost'}
                  icon={<AppIcon icon={PenLine} className="h-4 w-4" />}
                  aria-pressed={activeTool === 'freedraw'}
                  onClick={() => applyTool('freedraw')}
                >
                  畫筆
                </AppButton>
                <AppButton
                  variant={activeTool === 'laser' ? 'secondary' : 'ghost'}
                  icon={<AppIcon icon={Zap} className="h-4 w-4" />}
                  aria-pressed={activeTool === 'laser'}
                  aria-label="雷射筆（講解高亮，數秒自動淡出）"
                  onClick={() => applyTool('laser')}
                >
                  雷射筆
                </AppButton>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {notice ? (
        <p role="status" className="shrink-0 bg-accent-live-soft px-3 py-1 text-meta text-text-primary">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="shrink-0 bg-accent-warn-soft px-3 py-1 text-meta text-text-primary">
          {error}
        </p>
      ) : null}

      <div className="relative min-h-0 min-w-0 flex-1 bg-surface-elevated">
        <Excalidraw
          excalidrawAPI={(api) => {
            apiRef.current = api;
          }}
          initialData={{ elements: [] }}
          langCode="zh-TW"
          UIOptions={{
            tools: { image: false },
            canvasActions: {
              export: false,
              saveAsImage: false,
              saveToActiveFile: false,
              loadScene: false,
              toggleTheme: false,
              changeViewBackgroundColor: false,
            },
          }}
          isCollaborating
          onChange={handleChange}
          viewModeEnabled={readOnly}
        />
      </div>

      {exportsOpen && canEdit ? (
        <section
          aria-label="板書紀錄"
          className="max-h-56 shrink-0 overflow-y-auto border-t border-border-subtle bg-surface-panel p-3"
        >
          <h3 className="text-body font-bold text-text-primary">本堂板書紀錄</h3>
          {exportsLoading ? (
            <p className="mt-2 text-body text-text-secondary">載入中…</p>
          ) : exportsList.length === 0 ? (
            <p className="mt-2 text-body text-text-secondary">尚未匯出板書。</p>
          ) : (
            <ul className="mt-2 grid gap-2">
              {exportsList.map((item) => (
                <li
                  key={item.id}
                  className="flex min-h-12 flex-wrap items-center justify-between gap-2 rounded-tile bg-surface-elevated px-3 py-2"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-body font-semibold text-text-primary">
                      {item.title}
                    </span>
                    <span className="block text-meta text-text-secondary">
                      {new Intl.DateTimeFormat('zh-TW', {
                        month: 'numeric',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      }).format(new Date(item.createdAt))}
                      {'・'}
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
          )}
        </section>
      ) : null}

      {documentName.endsWith(`:${SESSION_WHITEBOARD_BLOCK_ID}:class:`) ? (
        <span className="sr-only">課堂共用白板</span>
      ) : null}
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
