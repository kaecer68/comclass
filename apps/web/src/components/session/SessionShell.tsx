import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@comclass/ui';

/** 課堂即時連線狀態 */
export type SessionConnectionStatus = 'connected' | 'connecting' | 'offline';

const CONNECTION_LABELS: Record<SessionConnectionStatus, string> = {
  connected: '已連線',
  connecting: '連線中',
  offline: '連線中斷',
};

const CONNECTION_BADGE_CLASSES: Record<SessionConnectionStatus, string> = {
  connected: 'bg-accent-live text-on-accent',
  connecting: 'bg-surface-panel text-text-secondary',
  offline: 'bg-accent-warn text-on-accent',
};

export interface SessionShellProps {
  /** 課堂名稱（頁首主標） */
  courseName: string;
  /** 角色標籤，例如「教師」「學生」 */
  roleLabel: string;
  /** 即時連線狀態 */
  connectionStatus?: SessionConnectionStatus;
  /** 學生人數；未提供則不顯示 */
  studentCount?: number;
  /** 返回工作台 */
  onBackToWorkspace?: () => void;
  /** 離開課堂（需二次確認） */
  onLeaveSession?: () => void;
  /** 返回按鈕文字 */
  backLabel?: string;
  /** 離開按鈕文字 */
  leaveLabel?: string;
  /** 離開前的說明文字 */
  leaveHint?: string;
  /** 離開動作停用（例如課堂已結束） */
  leaveDisabled?: boolean;
  /** 頁首額外資訊 */
  headerExtra?: ReactNode;
  /** 頁首右側動作（放在離開按鈕左側，例如唯一【班班相聯】按鈕） */
  headerActions?: ReactNode;
  /** 教室主題：一般教室淺色、線上教室深色 */
  theme?: 'general' | 'online';
  /** 主內容（白板／教材） */
  primary?: ReactNode;
  /** 側欄（學生／發言） */
  aside?: ReactNode;
  /** 媒體區（課堂視訊） */
  media?: ReactNode;
  /**
   * 媒體區版面：
   * - stacked：媒體在上方（舊的單欄版面）
   * - split：桌面右欄、手機上方精簡條，教材與視訊同時存在
   */
  mediaLayout?: 'stacked' | 'split';
  /** 頁尾 */
  footer?: ReactNode;
  children?: ReactNode;
}

/**
 * 課堂外殼：所有課堂頁面共用的頁首與版面骨架。
 * 頁首固定顯示課程名稱、角色、連線狀態與學生人數，並固定提供
 * 「返回工作台」與「離開課堂」兩個動作；離開課堂需要二次確認。
 */
export function SessionShell({
  courseName,
  roleLabel,
  connectionStatus = 'connected',
  studentCount,
  onBackToWorkspace,
  onLeaveSession,
  backLabel = '返回工作台',
  leaveLabel = '離開課堂',
  leaveHint = '離開後需要重新進入課堂。',
  leaveDisabled = false,
  headerExtra,
  headerActions,
  theme = 'general',
  primary,
  aside,
  media,
  mediaLayout = 'stacked',
  footer,
  children,
}: SessionShellProps) {
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const leaveConfirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (confirmingLeave) leaveConfirmRef.current?.focus();
  }, [confirmingLeave]);

  useEffect(() => {
    if (!confirmingLeave) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setConfirmingLeave(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmingLeave]);

  function confirmLeave() {
    setConfirmingLeave(false);
    onLeaveSession?.();
  }

  const body = primary ?? children;
  const mediaBlock = media ? <div className="min-w-0">{media}</div> : null;

  return (
    <div
      data-theme={theme === 'online' ? 'online' : undefined}
      className="min-h-screen bg-surface-canvas text-text-primary"
    >
      <header className="sticky top-0 z-30 border-b border-border-subtle bg-surface-glass backdrop-blur-[20px]">
        <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-2 px-3 py-2 min-[480px]:flex-row min-[480px]:flex-wrap min-[480px]:items-center min-[480px]:justify-between lg:flex-nowrap lg:px-4">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-bold lg:text-xl">{courseName}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-text-secondary">
              <span className="whitespace-nowrap rounded-full bg-surface-panel px-2 py-1">{roleLabel}</span>
              <span
                className={`whitespace-nowrap rounded-full px-2 py-1 ${CONNECTION_BADGE_CLASSES[connectionStatus]}`}
              >
                {CONNECTION_LABELS[connectionStatus]}
              </span>
              {studentCount === undefined ? null : (
                <span className="whitespace-nowrap rounded-full bg-surface-panel px-2 py-1">
                  學生 {studentCount} 人
                </span>
              )}
              {headerExtra}
            </div>
          </div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2">
            {headerActions}
            {onBackToWorkspace ? (
              <Button
                variant="ghost"
                className="min-h-12"
                aria-label={backLabel}
                onClick={onBackToWorkspace}
              >
                <span className="min-[480px]:hidden">返回</span>
                <span className="hidden min-[480px]:inline">{backLabel}</span>
              </Button>
            ) : null}
            {onLeaveSession ? (
              <Button
                variant="danger"
                className="min-h-12"
                disabled={leaveDisabled}
                onClick={() => setConfirmingLeave(true)}
              >
                {leaveLabel}
              </Button>
            ) : null}
          </div>
        </div>
        {confirmingLeave ? (
          <div
            role="alertdialog"
            aria-label={`確認${leaveLabel}`}
            className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-2 border-t border-border-subtle bg-surface-panel px-3 py-2 lg:px-4"
          >
            <p className="text-sm font-semibold text-text-primary">{leaveHint}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="ghost"
                className="min-h-12"
                onClick={() => setConfirmingLeave(false)}
              >
                取消
              </Button>
              <Button
                variant="danger"
                className="min-h-12"
                ref={leaveConfirmRef}
                onClick={confirmLeave}
              >
                確定{leaveLabel}
              </Button>
            </div>
          </div>
        ) : null}
      </header>

      <main className="relative mx-auto w-full max-w-[1600px] px-3 py-3 lg:px-4">
        {mediaLayout === 'split' ? (
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_22rem]">
            {/* 桌面：教材在左、視訊在右；手機：視訊精簡條在上、教材在下。 */}
            <div className="order-2 min-w-0 lg:order-1 lg:col-start-1 lg:row-start-1">
              {body}
              {aside ? <div className="mt-3 min-w-0">{aside}</div> : null}
            </div>
            <div className="order-1 min-w-0 lg:order-2 lg:col-start-2 lg:row-start-1">
              {mediaBlock}
            </div>
          </div>
        ) : (
          <>
            {media ? <div className="mb-3">{media}</div> : null}
            <div className={aside ? 'grid gap-3 lg:grid-cols-[minmax(0,1fr)_20rem]' : undefined}>
              <div className="min-w-0">{body}</div>
              {aside ? <div className="min-w-0">{aside}</div> : null}
            </div>
          </>
        )}
        {footer ? <div className="mt-3">{footer}</div> : null}
      </main>
    </div>
  );
}
