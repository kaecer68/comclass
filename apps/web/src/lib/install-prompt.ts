/** PWA 主畫面安裝引導：攔截 beforeinstallprompt，提供安裝按鈕（iOS 顯示引導文字）。 */
export interface InstallPromptState {
  canInstall: boolean;
  isIos: boolean;
  prompt: () => Promise<void>;
}

export function setupInstallPrompt(): InstallPromptState {
  let deferred: { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> } | null =
    null;
  let canInstall = false;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event as unknown as typeof deferred;
    canInstall = true;
  });
  const isIos = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
  return {
    get canInstall() {
      return canInstall;
    },
    isIos,
    async prompt() {
      if (!deferred) return;
      await deferred.prompt();
      await deferred.userChoice;
      deferred = null;
      canInstall = false;
    },
  };
}
