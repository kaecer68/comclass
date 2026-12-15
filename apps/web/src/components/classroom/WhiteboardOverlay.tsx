import { lazy, Suspense, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import {
  SESSION_WHITEBOARD_BLOCK_ID,
  type WhiteboardDocumentsResponse,
} from '@comclass/contracts';
import { AppButton } from '../ui/AppButton.js';
import { AppIcon } from '../AppIcon.js';

const WhiteboardPanel = lazy(() =>
  import('../WhiteboardPanel.js').then((module) => ({
    default: module.WhiteboardPanel,
  })),
);

export function resolveClassWhiteboardDocument(
  whiteboards: WhiteboardDocumentsResponse | null,
  activeBlockId?: string | null,
) {
  if (!whiteboards) return undefined;
  const classDocs = whiteboards.documents.filter((doc) => doc.scope === 'class');
  if (activeBlockId) {
    const activeDoc = classDocs.find((doc) => doc.blockId === activeBlockId);
    if (activeDoc) return activeDoc;
  }
  return (
    classDocs.find((doc) => doc.blockId === SESSION_WHITEBOARD_BLOCK_ID) ?? classDocs[0]
  );
}

/**
 * 共用 Excalidraw 電子白板覆蓋層（R2 視覺規格 §6）。
 * 從一般教室或線上教室工具列隨時開啟／收合；外框嚴格跟隨所在教室主題。
 */
export function WhiteboardOverlay({
  open,
  onClose,
  whiteboards,
  activeBlockId,
  token,
  userName,
  readOnly = false,
  theme = 'general',
}: {
  open: boolean;
  onClose: () => void;
  whiteboards: WhiteboardDocumentsResponse | null;
  activeBlockId?: string | null;
  token?: string;
  userName: string;
  readOnly?: boolean;
  theme?: 'general' | 'online';
}) {
  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    }
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, onClose]);

  if (!open) return null;

  const whiteboardDoc = resolveClassWhiteboardDocument(whiteboards, activeBlockId);

  return createPortal(
    <div
      data-theme={theme === 'online' ? 'online' : undefined}
      role="dialog"
      aria-modal="true"
      aria-label={readOnly ? '共用電子白板（唯讀）' : '共用電子白板'}
      className="fixed inset-0 z-[70] flex flex-col bg-surface-canvas text-text-primary"
    >
      <header className="flex min-h-topbar shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-elevated px-3 py-2">
        <div className="min-w-0">
          <h2 className="truncate text-title font-bold text-text-primary">
            共用電子白板{readOnly ? '（唯讀）' : ''}
          </h2>
          <p className="text-meta text-text-secondary">
            {readOnly ? '跟隨教師切換頁面與板書內容' : '多頁板書即時同步，可匯出 PNG 或 PDF 掛入本堂紀錄'}
          </p>
        </div>
        <AppButton
          variant="secondary"
          icon={<AppIcon icon={X} className="h-5 w-5" />}
          onClick={onClose}
          autoFocus
        >
          收合白板
        </AppButton>
      </header>
      <div className="min-h-0 flex-1 p-2 sm:p-3">
        {!token || !whiteboards ? (
          <p role="status" className="grid h-full place-items-center text-body text-text-secondary">
            白板連線資訊載入中…
          </p>
        ) : !whiteboardDoc ? (
          <p role="alert" className="grid h-full place-items-center text-body text-text-secondary">
            找不到本堂課的共用白板文件。
          </p>
        ) : (
          <Suspense
            fallback={
              <p role="status" className="grid h-full place-items-center text-body text-text-secondary">
                白板載入中…
              </p>
            }
          >
            <WhiteboardPanel
              documentName={whiteboardDoc.documentName}
              token={token}
              readOnly={readOnly}
              userName={userName}
              broadcastOverlay={!readOnly}
            />
          </Suspense>
        )}
      </div>
    </div>,
    document.body,
  );
}
