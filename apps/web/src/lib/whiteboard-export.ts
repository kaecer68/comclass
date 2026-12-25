import type { BinaryFiles } from '@excalidraw/excalidraw/types';
import type { WhiteboardElement, WhiteboardPageInfo } from '@comclass/whiteboard-sync';
import { apiClient } from './api-client.js';

const EXPORT_PADDING = 32;
const MIN_EXPORT_WIDTH = 1280;
const MIN_EXPORT_HEIGHT = 720;
const MAX_EXPORT_SIDE = 4096;

interface Point {
  x: number;
  y: number;
}

function readToken(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function elementPoints(element: WhiteboardElement): Point[] {
  const raw = element.points;
  if (!Array.isArray(raw)) {
    return [
      { x: 0, y: 0 },
      { x: element.width, y: element.height },
    ];
  }
  return raw
    .filter((p): p is [number, number] => Array.isArray(p) && p.length >= 2)
    .map(([x, y]) => ({ x, y }));
}

export function whiteboardPageBounds(elements: WhiteboardElement[]) {
  const visible = elements.filter((el) => !el.isDeleted && el.type !== 'frame');
  if (visible.length === 0) {
    return { x: 0, y: 0, width: MIN_EXPORT_WIDTH, height: MIN_EXPORT_HEIGHT };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of visible) {
    minX = Math.min(minX, el.x);
    minY = Math.min(minY, el.y);
    maxX = Math.max(maxX, el.x + Math.abs(el.width));
    maxY = Math.max(maxY, el.y + Math.abs(el.height));
  }
  return {
    x: minX - EXPORT_PADDING,
    y: minY - EXPORT_PADDING,
    width: Math.max(MIN_EXPORT_WIDTH, maxX - minX + EXPORT_PADDING * 2),
    height: Math.max(MIN_EXPORT_HEIGHT, maxY - minY + EXPORT_PADDING * 2),
  };
}

function tracePolygon(ctx: CanvasRenderingContext2D, points: Point[]) {
  const [first, ...rest] = points;
  if (!first) return;
  ctx.beginPath();
  ctx.moveTo(first.x, first.y);
  for (const point of rest) ctx.lineTo(point.x, point.y);
  ctx.closePath();
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  from: Point,
  to: Point,
  size: number,
) {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(
    to.x - size * Math.cos(angle - Math.PI / 6),
    to.y - size * Math.sin(angle - Math.PI / 6),
  );
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(
    to.x - size * Math.cos(angle + Math.PI / 6),
    to.y - size * Math.sin(angle + Math.PI / 6),
  );
  ctx.stroke();
}

async function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * 將單頁白板元素繪製到白底 Canvas（不經過 Excalidraw UI，也不觸發內嵌字型子集化）。
 */
export async function renderWhiteboardPageToCanvas(
  elements: WhiteboardElement[],
  files: BinaryFiles = {},
): Promise<HTMLCanvasElement> {
  const bounds = whiteboardPageBounds(elements);
  const scale = Math.min(1, MAX_EXPORT_SIDE / bounds.width, MAX_EXPORT_SIDE / bounds.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bounds.width * scale));
  canvas.height = Math.max(1, Math.round(bounds.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('此瀏覽器不支援白板匯出');

  const paperColor = readToken('--surface-elevated', 'white');
  const fallbackInk = readToken('--text-primary', 'black');
  ctx.fillStyle = paperColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  ctx.translate(-bounds.x, -bounds.y);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const el of elements) {
    if (el.isDeleted || el.type === 'frame') continue;
    ctx.save();
    ctx.globalAlpha = typeof el.opacity === 'number' ? Math.max(0.05, el.opacity / 100) : 1;
    const stroke = typeof el.strokeColor === 'string' && el.strokeColor !== 'transparent'
      ? el.strokeColor
      : fallbackInk;
    const background =
      typeof el.backgroundColor === 'string' && el.backgroundColor !== 'transparent'
        ? el.backgroundColor
        : null;
    ctx.strokeStyle = stroke;
    ctx.fillStyle = background ?? stroke;
    ctx.lineWidth = typeof el.strokeWidth === 'number' ? Math.max(1, el.strokeWidth) : 2;
    if (el.strokeStyle === 'dashed') ctx.setLineDash([8, 6]);
    if (el.strokeStyle === 'dotted') ctx.setLineDash([2, 4]);

    const w = el.width;
    const h = el.height;
    if (el.angle) {
      ctx.translate(el.x + w / 2, el.y + h / 2);
      ctx.rotate(el.angle);
      ctx.translate(-w / 2, -h / 2);
    } else {
      ctx.translate(el.x, el.y);
    }

    if (el.type === 'freedraw') {
      const pts = elementPoints(el);
      const [first, ...rest] = pts;
      if (first) {
        ctx.beginPath();
        ctx.moveTo(first.x, first.y);
        for (const p of rest) ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }
    } else if (el.type === 'rectangle') {
      if (background) ctx.fillRect(0, 0, w, h);
      ctx.strokeRect(0, 0, w, h);
    } else if (el.type === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(w / 2, h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
      if (background) ctx.fill();
      ctx.stroke();
    } else if (el.type === 'diamond') {
      tracePolygon(ctx, [
        { x: w / 2, y: 0 },
        { x: w, y: h / 2 },
        { x: w / 2, y: h },
        { x: 0, y: h / 2 },
      ]);
      if (background) ctx.fill();
      ctx.stroke();
    } else if (el.type === 'line' || el.type === 'arrow') {
      const pts = elementPoints(el);
      const [first, ...rest] = pts;
      if (first) {
        ctx.beginPath();
        ctx.moveTo(first.x, first.y);
        for (const p of rest) ctx.lineTo(p.x, p.y);
        ctx.stroke();
        if (el.type === 'arrow' && rest.length > 0) {
          const last = rest[rest.length - 1]!;
          const prev = rest.length > 1 ? rest[rest.length - 2]! : first;
          drawArrowHead(ctx, prev, last, Math.max(10, ctx.lineWidth * 4));
        }
      }
    } else if (el.type === 'text' && typeof el.text === 'string') {
      const fontSize = typeof el.fontSize === 'number' ? el.fontSize : 20;
      ctx.font = `${fontSize}px 'Noto Sans TC', 'PingFang TC', sans-serif`;
      ctx.textBaseline = 'top';
      ctx.textAlign = el.textAlign === 'center' ? 'center' : el.textAlign === 'right' ? 'right' : 'left';
      const lines = el.text.split('\n');
      const lineHeight = fontSize * 1.25;
      lines.forEach((line, index) => {
        const tx = el.textAlign === 'center' ? w / 2 : el.textAlign === 'right' ? w : 0;
        ctx.fillText(line, tx, index * lineHeight);
      });
    } else if (el.type === 'image') {
      const customAssetId = (el.customData as { assetId?: unknown } | undefined)?.assetId;
      const key = typeof customAssetId === 'string' ? customAssetId : String(el.fileId ?? '');
      const dataUrl = key ? files[key]?.dataURL : undefined;
      if (dataUrl) {
        const img = await loadImage(dataUrl);
        if (img) ctx.drawImage(img, 0, 0, w, h);
      }
    }
    ctx.restore();
  }
  return canvas;
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('無法產生 PNG 圖檔'));
    }, 'image/png');
  });
}

export interface WhiteboardExportPage {
  page: WhiteboardPageInfo;
  elements: WhiteboardElement[];
}

/**
 * 將多頁白板輸出為 PNG（單頁）或多頁 PDF（jspdf 動態載入），並透過 media/uploads 歸檔到本堂紀錄。
 */
export async function exportAndArchiveWhiteboard(input: {
  sessionId: string;
  token: string;
  pages: WhiteboardExportPage[];
  files: BinaryFiles;
  format: 'png' | 'pdf';
  caption?: string;
}): Promise<{ assetId: string }> {
  const nonEmpty = input.pages.filter((p) => p.elements.some((el) => !el.isDeleted));
  const targets = nonEmpty.length > 0 ? nonEmpty : input.pages.slice(0, 1);
  if (targets.length === 0) throw new Error('沒有可匯出的白板頁面');

  const canvases: HTMLCanvasElement[] = [];
  for (const target of targets) {
    canvases.push(await renderWhiteboardPageToCanvas(target.elements, input.files));
  }

  let blob: Blob;
  let mimeType: 'image/png' | 'application/pdf';
  let fileName: string;
  const pageLabel =
    targets.length === 1
      ? targets[0]!.page.title
      : `第 1–${targets.length} 頁`;

  if (input.format === 'png') {
    blob = await canvasToPngBlob(canvases[0]!);
    mimeType = 'image/png';
    fileName = `whiteboard-${input.sessionId}-${targets[0]!.page.id}.png`;
  } else {
    const { jsPDF } = await import('jspdf');
    const first = canvases[0]!;
    const landscape = first.width >= first.height;
    const pdf = new jsPDF({
      orientation: landscape ? 'landscape' : 'portrait',
      unit: 'mm',
      format: 'a4',
    });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const margin = 10;
    canvases.forEach((canvas, index) => {
      if (index > 0) pdf.addPage('a4', landscape ? 'landscape' : 'portrait');
      const ratio = Math.min((pageW - margin * 2) / canvas.width, (pageH - margin * 2) / canvas.height);
      const drawW = canvas.width * ratio;
      const drawH = canvas.height * ratio;
      pdf.addImage(
        canvas.toDataURL('image/png'),
        'PNG',
        (pageW - drawW) / 2,
        (pageH - drawH) / 2,
        drawW,
        drawH,
      );
    });
    blob = pdf.output('blob');
    mimeType = 'application/pdf';
    fileName = `whiteboard-${input.sessionId}-pages.pdf`;
  }

  const caption = (input.caption ?? `共用白板${pageLabel}${mimeType === 'application/pdf' ? '板書 PDF' : '板書 PNG'}`).slice(0, 200);
  const ticket = await apiClient.createMediaUpload(
    {
      sessionId: input.sessionId,
      fileName,
      mimeType,
      sizeBytes: blob.size,
      purpose: 'whiteboard_export',
      caption,
    },
    input.token,
  );
  const upload = await fetch(ticket.uploadUrl, {
    method: 'PUT',
    headers: { 'content-type': mimeType },
    body: blob,
  });
  if (!upload.ok) throw new Error('板書上傳失敗，請稍後再試');
  await apiClient.finalizeMedia(ticket.assetId, input.token);
  return { assetId: ticket.assetId };
}
