import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

declare global {
  interface Window {
    SupportHub?: {
      appId?: string;
      open?: () => void;
      showLauncher?: () => void;
      hideLauncher?: () => void;
    };
  }
}

/**
 * 判斷目前路由是否應自動隱藏外部浮動客服鈕（教室大屏、課堂中與外景推流頁須保持零干擾）。
 */
export function shouldHideSupportWidget(pathname: string): boolean {
  const path = pathname.toLowerCase();
  return (
    path === '/projector' ||
    path.startsWith('/projector/') ||
    path.startsWith('/sessions/') ||
    path === '/join' ||
    path.startsWith('/join/') ||
    path === '/field-guest' ||
    path.startsWith('/field-guest/')
  );
}

/**
 * 依路由動態控制外部客服浮動鈕（同時設定 body dataset 與呼叫官方 API，防止載入順序閃爍）。
 */
export function SupportWidgetGuard() {
  const { pathname } = useLocation();

  useEffect(() => {
    const hidden = shouldHideSupportWidget(pathname);
    document.body.dataset.hideSupportWidget = hidden ? 'true' : 'false';
    if (hidden) {
      window.SupportHub?.hideLauncher?.();
    } else {
      window.SupportHub?.showLauncher?.();
    }
    return () => {
      delete document.body.dataset.hideSupportWidget;
    };
  }, [pathname]);

  return null;
}
