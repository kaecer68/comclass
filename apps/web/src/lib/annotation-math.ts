/**
 * M8.5-A 手寫照片標記的座標換算（純函式）。
 *
 * - 標記一律存在 .preview-sheet 內部，座標用紙張局部百分比（0–100），
 *   旋轉（0/90/180/270）與縮放都不會跑位。
 * - UI 護欄：百分比夾制 5–95（避免標記被舞台邊緣裁切）；契約仍允許 0–100。
 */

/** DB CHECK 約束允許的旋轉角 */
export type RotationDeg = 0 | 90 | 180 | 270;

export const ROTATION_STEPS: readonly RotationDeg[] = [0, 90, 180, 270];

export const ZOOM_MIN = 0.7;
export const ZOOM_MAX = 1.45;
export const ZOOM_STEP = 0.15;

/** UI 護欄：標記百分比夾制範圍 */
export const PIN_PERCENT_MIN = 5;
export const PIN_PERCENT_MAX = 95;

/** 把任意角度正規化為 0/90/180/270 */
export function normalizeRotation(value: number): RotationDeg {
  const step = Math.round(value / 90) * 90;
  const normalized = ((step % 360) + 360) % 360;
  return normalized as RotationDeg;
}

/** 左轉 90 度 */
export function rotateLeft(rotation: RotationDeg): RotationDeg {
  return normalizeRotation(rotation - 90);
}

/** 右轉 90 度 */
export function rotateRight(rotation: RotationDeg): RotationDeg {
  return normalizeRotation(rotation + 90);
}

/** 夾制百分比 */
export function clampPercent(value: number, min = PIN_PERCENT_MIN, max = PIN_PERCENT_MAX): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/** 夾制縮放倍率 */
export function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value));
}

/** 放大一階 */
export function zoomIn(zoom: number): number {
  return clampZoom(Math.round((zoom + ZOOM_STEP) * 100) / 100);
}

/** 縮小一階 */
export function zoomOut(zoom: number): number {
  return clampZoom(Math.round((zoom - ZOOM_STEP) * 100) / 100);
}

/** 紙張幾何資訊 */
export interface SheetGeometry {
  /** getBoundingClientRect().left */
  rectLeft: number;
  /** getBoundingClientRect().top */
  rectTop: number;
  /** getBoundingClientRect().width（含旋轉與縮放後的外接矩形寬度） */
  rectWidth: number;
  /** getBoundingClientRect().height */
  rectHeight: number;
  /** offsetWidth（未受 transform 影響的版面寬度） */
  sheetWidth: number;
  /** offsetHeight */
  sheetHeight: number;
}

export interface SheetPercent {
  xPct: number;
  yPct: number;
}

/**
 * 點擊座標 → 紙張局部百分比座標。
 *
 * 公式與視覺規格 §6.3 一致：以紙張外接矩形中心為原點，先扣除縮放，
 * 再依反向旋轉角轉回紙張座標系，最後換算成百分比並夾制。
 */
export function pointerToSheetPercent(input: {
  clientX: number;
  clientY: number;
  geometry: SheetGeometry;
  zoom: number;
  rotationDeg: number;
}): SheetPercent {
  const { clientX, clientY, geometry, zoom, rotationDeg } = input;
  const centerX = geometry.rectLeft + geometry.rectWidth / 2;
  const centerY = geometry.rectTop + geometry.rectHeight / 2;
  const scale = zoom > 0 ? zoom : 1;
  const dx = (clientX - centerX) / scale;
  const dy = (clientY - centerY) / scale;
  const rad = (-rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const localX = dx * cos - dy * sin + geometry.sheetWidth / 2;
  const localY = dx * sin + dy * cos + geometry.sheetHeight / 2;
  const xPct = clampPercent((localX / geometry.sheetWidth) * 100);
  const yPct = clampPercent((localY / geometry.sheetHeight) * 100);
  return { xPct: Math.round(xPct), yPct: Math.round(yPct) };
}

/**
 * 紙張局部百分比座標 → 未旋轉、未縮放的紙張中心點（像素）。
 * 供鍵盤微調與往返驗證使用。
 */
export function sheetPercentToLocalPoint(
  percent: SheetPercent,
  geometry: Pick<SheetGeometry, 'sheetWidth' | 'sheetHeight'>,
): { x: number; y: number } {
  const x = (percent.xPct / 100) * geometry.sheetWidth;
  const y = (percent.yPct / 100) * geometry.sheetHeight;
  return { x, y };
}

/** 方向鍵微調：每次 1%，Shift + 方向鍵 5% */
export function nudgePercent(
  percent: SheetPercent,
  direction: 'left' | 'right' | 'up' | 'down',
  large = false,
): SheetPercent {
  const step = large ? 5 : 1;
  const deltaX = direction === 'left' ? -step : direction === 'right' ? step : 0;
  const deltaY = direction === 'up' ? -step : direction === 'down' ? step : 0;
  return {
    xPct: clampPercent(percent.xPct + deltaX, 0, 100),
    yPct: clampPercent(percent.yPct + deltaY, 0, 100),
  };
}
