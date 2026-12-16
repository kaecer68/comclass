import { describe, expect, it } from 'vitest';
import {
  clampPercent,
  clampZoom,
  normalizeRotation,
  nudgePercent,
  pointerToSheetPercent,
  rotateLeft,
  rotateRight,
  sheetPercentToLocalPoint,
  zoomIn,
  zoomOut,
} from '../lib/annotation-math.js';

const sheetWidth = 400;
const sheetHeight = 600;

/**
 * 幾何：未旋轉時，外接矩形等於版面尺寸；
 * 旋轉 90/270 時寬高互換；縮放同時放大外接矩形。
 */
function geometry(rotationDeg: number, zoom: number) {
  // offsetWidth／offsetHeight 不受 CSS transform 影響（永遠是未旋轉的版面尺寸）；
  // getBoundingClientRect 才會因旋轉而寬高互換並被縮放放大。
  const swapped = rotationDeg === 90 || rotationDeg === 270;
  return {
    rectLeft: 100,
    rectTop: 50,
    rectWidth: (swapped ? sheetHeight : sheetWidth) * zoom,
    rectHeight: (swapped ? sheetWidth : sheetHeight) * zoom,
    sheetWidth,
    sheetHeight,
  };
}

describe('M8.5-A 標記座標換算', () => {
  it('旋轉一律正規化為 0/90/180/270', () => {
    expect(normalizeRotation(0)).toBe(0);
    expect(normalizeRotation(90)).toBe(90);
    expect(normalizeRotation(-90)).toBe(270);
    expect(normalizeRotation(450)).toBe(90);
    expect(rotateLeft(0)).toBe(270);
    expect(rotateRight(270)).toBe(0);
    expect(rotateRight(180)).toBe(270);
  });

  it('百分比夾制在 5–95，縮放夾制在 0.7–1.45', () => {
    expect(clampPercent(0)).toBe(5);
    expect(clampPercent(100)).toBe(95);
    expect(clampPercent(50)).toBe(50);
    expect(clampZoom(0.2)).toBe(0.7);
    expect(clampZoom(9)).toBe(1.45);
    expect(zoomIn(1)).toBe(1.15);
    expect(zoomOut(1)).toBe(0.85);
    expect(zoomIn(1.45)).toBe(1.45);
  });

  it('中心點在四種旋轉與三種縮放下都換算為 50% / 50%', () => {
    for (const rotationDeg of [0, 90, 180, 270]) {
      for (const zoom of [0.7, 1, 1.45]) {
        const geo = geometry(rotationDeg, zoom);
        const centerX = geo.rectLeft + geo.rectWidth / 2;
        const centerY = geo.rectTop + geo.rectHeight / 2;
        const percent = pointerToSheetPercent({
          clientX: centerX,
          clientY: centerY,
          geometry: geo,
          zoom,
          rotationDeg,
        });
        expect(percent.xPct).toBe(50);
        expect(percent.yPct).toBe(50);
      }
    }
  });

  it('未旋轉時四角落點對應 5–95 的夾制邊界', () => {
    const geo = geometry(0, 1);
    const topLeft = pointerToSheetPercent({
      clientX: geo.rectLeft,
      clientY: geo.rectTop,
      geometry: geo,
      zoom: 1,
      rotationDeg: 0,
    });
    expect(topLeft.xPct).toBe(5);
    expect(topLeft.yPct).toBe(5);

    const bottomRight = pointerToSheetPercent({
      clientX: geo.rectLeft + geo.rectWidth,
      clientY: geo.rectTop + geo.rectHeight,
      geometry: geo,
      zoom: 1,
      rotationDeg: 0,
    });
    expect(bottomRight.xPct).toBe(95);
    expect(bottomRight.yPct).toBe(95);
  });

  it('旋轉 90 度後，畫面右側對應紙張上緣、畫面上側對應紙張左緣', () => {
    const rotationDeg = 90;
    const zoom = 1.15;
    const geo = geometry(rotationDeg, zoom);
    const centerX = geo.rectLeft + geo.rectWidth / 2;
    const centerY = geo.rectTop + geo.rectHeight / 2;
    const right = pointerToSheetPercent({
      clientX: centerX + geo.rectWidth / 2,
      clientY: centerY,
      geometry: geo,
      zoom,
      rotationDeg,
    });
    // 順時針旋轉 90 度後，畫面右緣對應紙張上緣（0% → 夾制為 5%）
    expect(right.yPct).toBe(5);
    expect(right.xPct).toBe(50);

    const top = pointerToSheetPercent({
      clientX: centerX,
      clientY: centerY - geo.rectHeight / 2,
      geometry: geo,
      zoom,
      rotationDeg,
    });
    // 畫面上緣對應紙張左緣（0% → 夾制為 5%），垂直方向落在紙張中線
    expect(top.xPct).toBe(5);
    expect(top.yPct).toBe(50);
  });

  it('百分比可逆推回紙張局部座標', () => {
    const local = sheetPercentToLocalPoint({ xPct: 64, yPct: 38 }, { sheetWidth, sheetHeight });
    expect(local.x).toBeCloseTo((64 / 100) * sheetWidth, 5);
    expect(local.y).toBeCloseTo((38 / 100) * sheetHeight, 5);
  });

  it('方向鍵微調每次 1%，Shift 時 5%', () => {
    const start = { xPct: 50, yPct: 50 };
    expect(nudgePercent(start, 'right')).toEqual({ xPct: 51, yPct: 50 });
    expect(nudgePercent(start, 'down', true)).toEqual({ xPct: 50, yPct: 55 });
    expect(nudgePercent({ xPct: 0, yPct: 0 }, 'left')).toEqual({ xPct: 0, yPct: 0 });
  });
});
