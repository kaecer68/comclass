/**
 * 課堂視訊的版面模式。
 *
 * 教材（白板／簡報／測驗）與視訊必須同時存在，不能互相蓋死：
 * - side-by-side：桌面右欄（手機上方精簡條），教材與視訊並排
 * - pip：浮動小窗，切到其他分區或學生作答時仍看得到老師／發言學生
 * - fullscreen：全螢幕討論／問答畫面
 */
export type MediaLayout = 'side-by-side' | 'pip' | 'fullscreen';

/** 全螢幕模式內的兩種看法：演講者大畫面或格狀畫面。 */
export type MediaView = 'speaker' | 'grid';

export const MEDIA_LAYOUT_LABELS: Record<MediaLayout, string> = {
  'side-by-side': '並排教學',
  pip: '浮動小窗',
  fullscreen: '全螢幕視訊',
};

export const MEDIA_LAYOUT_HINTS: Record<MediaLayout, string> = {
  'side-by-side': '教材與視訊並排，視訊不會蓋住教材。',
  pip: '視訊縮成小窗浮在角落，切到其他分區也看得到老師與發言學生。',
  fullscreen: '視訊佔滿畫面，適合討論與問答。',
};

export const MEDIA_LAYOUT_SHORT_LABELS: Record<MediaLayout, string> = {
  'side-by-side': '並排',
  pip: '小窗',
  fullscreen: '全螢幕',
};

export const MEDIA_LAYOUT_ORDER: MediaLayout[] = ['side-by-side', 'pip', 'fullscreen'];

export const MEDIA_VIEW_LABELS: Record<MediaView, string> = {
  speaker: '主講者畫面',
  grid: '所有人畫面',
};

/** 依序循環版面模式（控制列的「切換版面」按鈕）。 */
export function nextMediaLayout(current: MediaLayout): MediaLayout {
  const index = MEDIA_LAYOUT_ORDER.indexOf(current);
  const next = MEDIA_LAYOUT_ORDER[(index + 1) % MEDIA_LAYOUT_ORDER.length];
  return next ?? 'side-by-side';
}
