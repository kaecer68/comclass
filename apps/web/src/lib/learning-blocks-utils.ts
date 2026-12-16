/** 開啟後端簽發的短效下載網址（不把網址顯示在畫面上）。 */
export function openDownloadUrl(url: string): void {
  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}
