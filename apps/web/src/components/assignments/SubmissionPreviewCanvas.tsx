import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { AnnotationPin as AnnotationPinData, SubmissionVersion } from '@comclass/contracts';
import {
  FileText,
  Highlighter,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  RotateCw,
  Camera,
} from 'lucide-react';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { formatDateTime, formatFileSize } from '../../lib/assignment-labels.js';
import {
  pointerToSheetPercent,
  rotateLeft,
  rotateRight,
  zoomIn,
  zoomOut,
  type RotationDeg,
} from '../../lib/annotation-math.js';
import { AnnotationPin } from './AnnotationPin.js';
import { AppButton } from '../ui/AppButton.js';
import { AppIcon } from '../AppIcon.js';
import { StatusPill } from '../ui/Chip.js';

export interface SubmissionPreviewCanvasProps {
  studentName: string;
  version: SubmissionVersion | null;
  versions: SubmissionVersion[];
  rotationDeg: RotationDeg;
  onRotationChange: (rotation: RotationDeg) => void;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  annotations: AnnotationPinData[];
  onAnnotationsChange: (annotations: AnnotationPinData[]) => void;
  annotating: boolean;
  onAnnotatingChange: (annotating: boolean) => void;
  isLate: boolean;
  onSaveMarkup?: () => void;
  savingMarkup?: boolean;
}

/**
 * 左覽預覽區。
 *
 * - .annotation-pin 必須是 .preview-sheet 的子節點，並使用百分比座標，
 *   旋轉（0/90/180/270）與縮放都不改動 left / top。
 * - 標記鍵盤替代路徑：在紙張中央新增標記、方向鍵微調、Delete 移除。
 */
export function SubmissionPreviewCanvas({
  studentName,
  version,
  versions,
  rotationDeg,
  onRotationChange,
  zoom,
  onZoomChange,
  annotations,
  onAnnotationsChange,
  annotating,
  onAnnotatingChange,
  isLate,
  onSaveMarkup,
  savingMarkup = false,
}: SubmissionPreviewCanvasProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const [mode, setMode] = useState<'photo' | 'text'>('photo');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ xPct: number; yPct: number } | null>(null);
  const [draftText, setDraftText] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    setImageUrl(null);
    setLoadError(null);
    if (!version || !version.id) return;
    if (!version.mimeType.startsWith('image/')) return;
    const token = getToken();
    let active = true;
    void apiClient
      .getSubmissionVersionDownload(version.id, token)
      .then((response) => {
        if (active) setImageUrl(response.url);
      })
      .catch((caught) => {
        if (active) setLoadError(getErrorMessage(caught));
      });
    return () => {
      active = false;
    };
  }, [version]);

  const addPinAt = (xPct: number, yPct: number) => {
    setDraft({ xPct, yPct });
    setDraftText('');
  };

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!annotating) return;
    pointerStartRef.current = { x: event.clientX, y: event.clientY };
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (!annotating) return;
    const start = pointerStartRef.current;
    pointerStartRef.current = null;
    if (!start) return;
    if (Math.abs(event.clientX - start.x) > 10 || Math.abs(event.clientY - start.y) > 10) return;
    const sheet = sheetRef.current;
    if (!sheet) return;
    const rect = sheet.getBoundingClientRect();
    const percent = pointerToSheetPercent({
      clientX: event.clientX,
      clientY: event.clientY,
      geometry: {
        rectLeft: rect.left,
        rectTop: rect.top,
        rectWidth: rect.width,
        rectHeight: rect.height,
        sheetWidth: sheet.offsetWidth || rect.width || 1,
        sheetHeight: sheet.offsetHeight || rect.height || 1,
      },
      zoom,
      rotationDeg,
    });
    addPinAt(percent.xPct, percent.yPct);
  }

  function saveDraftPin() {
    if (!draft) return;
    const text = draftText.trim();
    if (!text) return;
    onAnnotationsChange([
      ...annotations,
      { id: `pin-${Date.now()}-${annotations.length + 1}`, xPct: draft.xPct, yPct: draft.yPct, text },
    ]);
    setDraft(null);
    setDraftText('');
  }

  const nudge = (pinId: string, direction: 'left' | 'right' | 'up' | 'down', large = false) => {
    onAnnotationsChange(
      annotations.map((pin) => {
        if (pin.id !== pinId) return pin;
        const step = large ? 5 : 1;
        const deltaX = direction === 'left' ? -step : direction === 'right' ? step : 0;
        const deltaY = direction === 'up' ? -step : direction === 'down' ? step : 0;
        return {
          ...pin,
          xPct: Math.min(100, Math.max(0, pin.xPct + deltaX)),
          yPct: Math.min(100, Math.max(0, pin.yPct + deltaY)),
        };
      }),
    );
  };

  return (
    <section className="grid min-w-0 gap-3" aria-label="作業預覽">
      <header className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="min-w-0 break-words text-title font-bold text-text-primary">{studentName}</p>
          {version ? (
            <p className="min-w-0 truncate text-meta text-text-secondary" title={version.fileName}>
              {version.fileName}・{formatFileSize(version.fileSizeBytes)}
            </p>
          ) : (
            <p className="text-meta text-text-secondary">尚未繳交任何檔案</p>
          )}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {version ? (
            <StatusPill tone="neutral">最新版 v{version.versionNo}（目前批改依據）</StatusPill>
          ) : null}
          {isLate ? <StatusPill tone="warn">遲交</StatusPill> : null}
        </div>
      </header>

      {version ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <StatusPill tone="live">檔案已安全上傳 ✓</StatusPill>
          <StatusPill tone="neutral">上傳於 {formatDateTime(version.createdAt)}</StatusPill>
        </div>
      ) : null}

      <div
        role="toolbar"
        aria-label="作業預覽檢視工具"
        className="flex min-w-0 flex-wrap items-center gap-2"
      >
        <AppButton
          variant="outline"
          icon={<AppIcon icon={Camera} />}
          aria-pressed={mode === 'photo'}
          onClick={() => setMode('photo')}
        >
          手寫拍照
        </AppButton>
        <AppButton
          variant="outline"
          icon={<AppIcon icon={FileText} />}
          aria-pressed={mode === 'text'}
          onClick={() => setMode('text')}
        >
          報告內文
        </AppButton>
        <AppButton
          variant="outline"
          iconOnly
          icon={<AppIcon icon={RotateCcw} />}
          aria-label="向左旋轉 90 度"
          onClick={() => onRotationChange(rotateLeft(rotationDeg))}
        />
        <AppButton
          variant="outline"
          iconOnly
          icon={<AppIcon icon={RotateCw} />}
          aria-label="向右旋轉 90 度"
          onClick={() => onRotationChange(rotateRight(rotationDeg))}
        />
        <AppButton
          variant="outline"
          iconOnly
          icon={<AppIcon icon={Minus} />}
          aria-label="縮小預覽"
          onClick={() => onZoomChange(zoomOut(zoom))}
        />
        <span className="min-w-0 text-meta tabular-nums text-text-primary" aria-live="polite">
          {Math.round(zoom * 100)}%
        </span>
        <AppButton
          variant="outline"
          iconOnly
          icon={<AppIcon icon={Plus} />}
          aria-label="放大預覽"
          onClick={() => onZoomChange(zoomIn(zoom))}
        />
        <AppButton
          variant="outline"
          icon={<AppIcon icon={Highlighter} />}
          aria-pressed={annotating}
          onClick={() => onAnnotatingChange(!annotating)}
        >
          {annotating ? '標記中' : '簡易標記'}
        </AppButton>
      </div>

      {annotating ? (
        <p className="text-meta font-semibold text-accent-warn">
          點擊紙張可將標記釘在相對位置；旋轉或縮放都不會跑位。
        </p>
      ) : null}

      <div className="preview-stage" data-annotating={annotating ? 'true' : 'false'}>
        <div
          ref={sheetRef}
          className="preview-sheet mx-auto w-full max-w-[420px]"
          style={{ transform: `rotate(${rotationDeg}deg) scale(${zoom})` }}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
        >
          {mode === 'photo' ? (
            imageUrl ? (
              <img
                className="preview-image block w-full rounded-tile"
                src={imageUrl}
                alt={`${studentName}的手寫實驗紀錄照片`}
              />
            ) : (
              <div className="grid min-h-[280px] w-full place-items-center rounded-tile bg-surface-elevated p-4 text-center">
                <p className="break-words text-body text-text-secondary">
                  {version ? version.fileName : '尚無預覽內容'}
                  {loadError ? `（${loadError}）` : ''}
                </p>
              </div>
            )
          ) : (
            <div className="grid min-h-[280px] w-full place-items-center rounded-tile bg-surface-elevated p-4">
              <p className="break-words text-body text-text-primary">
                {version?.previewText ?? '這份繳交沒有可預覽的內文。'}
              </p>
            </div>
          )}
          {annotations.map((pin, index) => (
            <AnnotationPin
              key={pin.id}
              pin={pin}
              index={index + 1}
              rotationDeg={rotationDeg}
              onRemove={(pinId) =>
                onAnnotationsChange(annotations.filter((item) => item.id !== pinId))
              }
              onNudge={nudge}
            />
          ))}
        </div>
      </div>

      {annotating ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <AppButton
            variant="outline"
            icon={<AppIcon icon={Pencil} />}
            onClick={() => addPinAt(50, 50)}
          >
            在紙張中央新增標記
          </AppButton>
        </div>
      ) : null}

      {draft ? (
        <div className="grid min-w-0 gap-2 rounded-tile border border-border-subtle bg-surface-elevated p-3">
          <label className="text-title font-bold text-text-primary" htmlFor="annotation-text">
            標記說明
          </label>
          <input
            id="annotation-text"
            type="text"
            value={draftText}
            maxLength={100}
            onChange={(event) => setDraftText(event.target.value)}
            placeholder="例：單位請補上 m/s²"
            className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
          />
          <p className="text-meta text-text-secondary">
            位置：水平 {draft.xPct}%、垂直 {draft.yPct}%
          </p>
          <div className="flex flex-wrap gap-2">
            <AppButton variant="primary" onClick={saveDraftPin} disabled={!draftText.trim()}>
              儲存標記
            </AppButton>
            <AppButton variant="ghost" onClick={() => setDraft(null)}>
              取消
            </AppButton>
          </div>
        </div>
      ) : null}

      {onSaveMarkup ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <AppButton variant="secondary" loading={savingMarkup} onClick={onSaveMarkup}>
            儲存標記與旋轉
          </AppButton>
        </div>
      ) : null}

      {versions.length > 0 ? (
        <div className="grid min-w-0 gap-2">
          <button
            type="button"
            aria-expanded={historyOpen}
            aria-controls="submission-history"
            onClick={() => setHistoryOpen((open) => !open)}
            className="inline-flex min-h-12 min-w-12 items-center rounded-control px-3 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
          >
            繳交歷史紀錄（共 {versions.length} 版・唯讀封存）
          </button>
          {historyOpen ? (
            <ul id="submission-history" className="grid min-w-0 gap-2">
              {versions.map((item) => (
                <li
                  key={item.id}
                  className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-tile bg-surface-panel px-3 py-2"
                >
                  <span className="min-w-0 truncate text-meta text-text-primary" title={item.fileName}>
                    v{item.versionNo}・{item.fileName}
                  </span>
                  <span className="text-meta text-text-secondary">
                    {formatDateTime(item.createdAt)}
                  </span>
                  <StatusPill tone="neutral">
                    {item.versionNo === versions[0]?.versionNo ? '批改版' : '舊版僅查閱'}
                  </StatusPill>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
