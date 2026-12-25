import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Users, Video, X } from 'lucide-react';
import type { ProjectedRoomState } from '@comclass/contracts';
import { RemoteParticipationPanel } from '../RemoteParticipationPanel.js';
import { LazyMediaRoomPanel } from '../LazyMediaRoomPanel.js';
import { AppButton } from '../ui/AppButton.js';
import { AppIcon } from '../AppIcon.js';

/**
 * 一般教室右下角的輕量「遠距 N 人」氣泡（R2 視覺規格 §3.1）。
 * 收合時不佔版面；展開後才顯示遠距名冊、等候室、發言權，並可按需開啟課堂視訊（不拉全員視訊格）。
 *
 * 版位：
 * - >= 1024px（lg）：浮動在視窗右下角（`fixed`），收合時只佔一小塊。
 * - < 1024px：改為主區內的靜態列（`relative`），避免浮動氣泡遮蓋卡片或按鈕。
 */
export function RemoteAttendanceBubble({
  state,
  sessionToken,
}: {
  state: ProjectedRoomState;
  sessionToken?: string;
}) {
  const [open, setOpen] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const remoteStudents = state.participants.filter((p) => p.role === 'student');
  const speakingRequests = remoteStudents.filter((p) => p.speakingRequested).length;
  const totalRemote = remoteStudents.length + state.observerCount;

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <div className="pointer-events-none relative z-40 flex flex-col items-stretch gap-2 lg:fixed lg:inset-x-auto lg:bottom-4 lg:right-4 lg:items-end">
      {open ? (
        <div
          ref={panelRef}
          role="region"
          aria-label="遠距參與管理"
          className="pointer-events-auto flex max-h-[72dvh] w-full flex-col gap-3 overflow-y-auto rounded-hero border border-border-subtle bg-surface-elevated p-4 shadow-overlay lg:w-[380px]"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-title font-bold text-text-primary">遠距參與</h2>
            <AppButton
              variant="ghost"
              iconOnly
              aria-label="收合遠距參與"
              icon={<AppIcon icon={X} className="h-5 w-5" />}
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
              }}
            />
          </div>

          {remoteStudents.length > 0 ? (
            <ul className="grid gap-1" aria-label="線上學生">
              {remoteStudents.map((student) => (
                <li
                  key={student.participantId}
                  className="flex min-h-12 items-center justify-between gap-2 rounded-tile bg-surface-panel px-3 py-2"
                >
                  <span className="min-w-0 truncate text-body font-semibold text-text-primary">
                    {student.displayName}
                  </span>
                  <span className="flex shrink-0 items-center gap-1 text-meta text-text-secondary">
                    {student.connected ? '線上' : '離線'}
                    {student.handRaised ? '・舉手' : ''}
                    {student.speakingRequested ? '・申請發言' : ''}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-body text-text-secondary">目前沒有學生在線上。</p>
          )}

          <AppButton
            variant={videoOpen ? 'secondary' : 'outline'}
            icon={<AppIcon icon={Video} className="h-5 w-5" />}
            aria-expanded={videoOpen}
            onClick={() => setVideoOpen((value) => !value)}
          >
            {videoOpen ? '收合課堂視訊' : '開啟課堂視訊'}
          </AppButton>
          {videoOpen ? (
            <LazyMediaRoomPanel sessionId={state.sessionId} sessionStatus={state.status} sessionToken={sessionToken} />
          ) : null}

          <RemoteParticipationPanel sessionId={state.sessionId} sessionStatus={state.status} />
        </div>
      ) : null}

      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-label={
          speakingRequests > 0
            ? `遠距 ${totalRemote} 人，${speakingRequests} 人申請發言`
            : `遠距 ${totalRemote} 人`
        }
        onClick={() => setOpen((value) => !value)}
        className="pointer-events-auto inline-flex min-h-12 items-center justify-center gap-2 self-end rounded-full border border-border-subtle bg-surface-glass-strong px-4 text-body font-bold text-text-primary shadow-raised backdrop-blur-[20px] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
      >
        <AppIcon icon={open ? ChevronDown : Users} className="h-5 w-5 text-role-teacher" />
        遠距 {totalRemote} 人
        {speakingRequests > 0 ? (
          <span className="inline-flex min-w-6 items-center justify-center rounded-full bg-accent-lock-soft px-1.5 text-meta font-bold text-text-primary">
            {speakingRequests}
          </span>
        ) : null}
      </button>
    </div>
  );
}
