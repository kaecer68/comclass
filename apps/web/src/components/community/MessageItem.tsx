import { useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Pin, PinOff, Pencil, Trash2, Undo2 } from 'lucide-react';
import type { CommunityAttachment, CommunityMessage } from '@comclass/contracts';
import { AppIcon } from '../AppIcon.js';
import { Chip, RoleBadge, StatusPill } from '../ui/Chip.js';
import { cx } from '../ui/cx.js';
import { VoicePlayer } from './VoicePlayer.js';
import { AttachmentCard } from './AttachmentCard.js';
import { COMMUNITY_DELETED_MESSAGE_TEXT } from '../../lib/community-labels.js';

const LONG_PRESS_MS = 450;
const LONG_PRESS_MOVE_TOLERANCE = 10;

export interface MessageItemProps {
  message: CommunityMessage;
  currentUserId: string | null;
  /** 置頂者姓名（已置頂時顯示） */
  pinnedByName?: string | null;
  canPin: boolean;
  canUnpin: boolean;
  canEdit: boolean;
  canRecall: boolean;
  canRemove: boolean;
  /** 學生置頂數上限已達（說明用） */
  pinLimitReached?: boolean;
  onPin?: (message: CommunityMessage) => void;
  onUnpin?: (message: CommunityMessage) => void;
  onEdit?: (message: CommunityMessage) => void;
  onRecall?: (message: CommunityMessage) => void;
  onRemove?: (message: CommunityMessage) => void;
  onPlayVoice?: (attachment: CommunityAttachment) => void;
  onDownload?: (attachment: CommunityAttachment) => void;
  onLongPress?: (message: CommunityMessage) => void;
  /** 正在播放的語音附件 id */
  playingAttachmentId?: string | null;
  /** 已播放秒數 */
  playedSeconds?: number;
}

/**
 * 訊息列（M8.2 視覺規格 §3.7）。
 *
 * - 文字可選取（使用者需要能複製訊息內容）。
 * - 長按置頂只是加速手段，鍵盤與滑鼠必須走「置頂」按鈕。
 */
export function MessageItem({
  message,
  currentUserId,
  pinnedByName,
  canPin,
  canUnpin,
  canEdit,
  canRecall,
  canRemove,
  pinLimitReached = false,
  onPin,
  onUnpin,
  onEdit,
  onRecall,
  onRemove,
  onPlayVoice,
  onDownload,
  onLongPress,
  playingAttachmentId = null,
  playedSeconds = 0,
}: MessageItemProps) {
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressOrigin = useRef<{ x: number; y: number } | null>(null);

  const isMine = Boolean(currentUserId) && message.senderUserId === currentUserId;
  const isSystem = message.kind === 'system';
  const isAnnouncement = message.kind === 'announcement';
  const isDeleted = Boolean(message.deletedAt);
  const isPinned = Boolean(message.pinId);

  function clearPress() {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
    pressOrigin.current = null;
  }

  function onPointerDown(event: ReactPointerEvent<HTMLElement>) {
    if (!onLongPress) return;
    if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
    const target = event.target as HTMLElement;
    if (target.closest('button')) return;
    pressOrigin.current = { x: event.clientX, y: event.clientY };
    pressTimer.current = setTimeout(() => {
      pressTimer.current = null;
      pressOrigin.current = null;
      navigator.vibrate?.(10);
      onLongPress(message);
    }, LONG_PRESS_MS);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLElement>) {
    const origin = pressOrigin.current;
    if (!origin) return;
    const moved =
      Math.abs(event.clientX - origin.x) > LONG_PRESS_MOVE_TOLERANCE ||
      Math.abs(event.clientY - origin.y) > LONG_PRESS_MOVE_TOLERANCE;
    if (moved) clearPress();
  }

  if (isSystem) {
    return (
      <div className="flex justify-center">
        <StatusPill tone="neutral" className="max-w-[92%]">
          {message.content}
        </StatusPill>
      </div>
    );
  }

  /**
   * 自己訊息的氣泡依實際發言者角色分色（教師＝role-teacher、學生＝role-student），
   * 不用「自己就一定是教師」的假設。
   */
  const ownBubbleClass =
    message.senderRole === 'student' ? 'bg-role-student text-on-accent' : 'bg-role-teacher text-on-accent';

  const bubbleClass = cx(
    'min-w-0 max-w-[88%] rounded-tile px-3.5 py-3 text-name leading-relaxed break-words',
    isAnnouncement
      ? 'w-full border border-accent-lock-strong/30 bg-accent-lock-bg text-text-primary'
      : isDeleted
        ? 'w-full border border-dashed border-border-subtle bg-surface-canvas text-text-secondary italic'
        : isMine
          ? ownBubbleClass
          : 'bg-surface-panel text-text-primary',
  );

  const avatarRole =
    message.senderRole === 'teacher' ? 'teacher' : message.senderRole === 'student' ? 'student' : 'school';
  const avatarClass =
    avatarRole === 'teacher'
      ? 'bg-role-teacher'
      : avatarRole === 'student'
        ? 'bg-role-student'
        : 'bg-role-school';

  /**
   * 操作列的出現條件以「實際可做的動作」為準：
   * 教師對學生訊息也要能置頂／撤銷置頂／移除，否則權限列有按鈕卻無動作。
   */
  const hasActions = !isDeleted && (canPin || canUnpin || canEdit || canRecall || canRemove);

  return (
    <article
      className={cx(
        'flex min-w-0 items-start gap-2.5',
        isMine ? 'flex-row-reverse' : 'self-start',
        isAnnouncement ? 'w-full' : '',
      )}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={clearPress}
      onPointerCancel={clearPress}
      onPointerLeave={clearPress}
      aria-label={isDeleted ? COMMUNITY_DELETED_MESSAGE_TEXT : undefined}
    >
      <span
        className={cx(
          'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-name font-bold text-on-accent',
          avatarClass,
        )}
        aria-hidden="true"
      >
        {message.senderDisplayName.slice(0, 1)}
      </span>

      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-name font-bold text-text-primary">{message.senderDisplayName}</span>
          <RoleBadge role={message.senderRole} label={message.senderRole === 'teacher' ? '教師' : '學生'} />
          <span className="text-meta text-text-secondary tabular-nums">
            {new Date(message.createdAt).toLocaleTimeString('zh-TW', {
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            })}
          </span>
          {message.editedAt ? <Chip>已編輯</Chip> : null}
          {isPinned && pinnedByName ? (
            <StatusPill tone="neutral">{pinnedByName} 置頂</StatusPill>
          ) : null}
        </div>

        <div className={cx('mt-1', isMine ? 'flex justify-end' : '')}>
          <div className={bubbleClass}>
            {isDeleted ? (
              <p>{COMMUNITY_DELETED_MESSAGE_TEXT}</p>
            ) : (
              <>
                {message.content ? <p className="whitespace-pre-wrap">{message.content}</p> : null}
                {message.attachments.length > 0 ? (
                  <div className="mt-2 grid gap-2">
                    {message.attachments.map((attachment) =>
                      attachment.kind === 'voice' ? (
                        <VoicePlayer
                          key={attachment.id}
                          attachment={attachment}
                          isPlaying={playingAttachmentId === attachment.id}
                          playedSeconds={playingAttachmentId === attachment.id ? playedSeconds : 0}
                          onToggle={onPlayVoice}
                        />
                      ) : (
                        <AttachmentCard
                          key={attachment.id}
                          attachment={attachment}
                          onDownload={onDownload}
                        />
                      ),
                    )}
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>

        {hasActions ? (
          <div className="mt-2 flex flex-wrap gap-2">
            {canPin ? (
              <button
                type="button"
                onClick={() => onPin?.(message)}
                disabled={pinLimitReached}
                aria-describedby={pinLimitReached ? 'community-pin-limit' : undefined}
                aria-label="置頂此訊息"
                className={cx(
                  'inline-flex min-h-12 min-w-12 items-center justify-center gap-1.5 rounded-full border border-border-control bg-surface-canvas px-3 text-meta font-bold text-text-primary',
                  'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                  pinLimitReached && 'cursor-not-allowed opacity-50',
                )}
              >
                <AppIcon icon={Pin} className="h-4 w-4" />
                置頂
              </button>
            ) : null}
            {canUnpin ? (
              <button
                type="button"
                onClick={() => onUnpin?.(message)}
                aria-label="撤銷此訊息的置頂"
                className="inline-flex min-h-12 min-w-12 items-center justify-center gap-1.5 rounded-full border border-border-control bg-surface-canvas px-3 text-meta font-bold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
              >
                <AppIcon icon={PinOff} className="h-4 w-4" />
                撤銷置頂
              </button>
            ) : null}
            {canEdit ? (
              <button
                type="button"
                onClick={() => onEdit?.(message)}
                aria-label="編輯此訊息"
                className="inline-flex min-h-12 min-w-12 items-center justify-center gap-1.5 rounded-full border border-border-control bg-surface-canvas px-3 text-meta font-bold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
              >
                <AppIcon icon={Pencil} className="h-4 w-4" />
                編輯
              </button>
            ) : null}
            {canRecall ? (
              <button
                type="button"
                onClick={() => onRecall?.(message)}
                aria-label="撤回此訊息"
                className="inline-flex min-h-12 min-w-12 items-center justify-center gap-1.5 rounded-full border border-border-control bg-surface-canvas px-3 text-meta font-bold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
              >
                <AppIcon icon={Undo2} className="h-4 w-4" />
                撤回
              </button>
            ) : null}
            {canRemove ? (
              <button
                type="button"
                onClick={() => onRemove?.(message)}
                aria-label="移除此訊息（保留稽核紀錄）"
                className="inline-flex min-h-12 min-w-12 items-center justify-center gap-1.5 rounded-full border border-border-control bg-surface-canvas px-3 text-meta font-bold text-accent-warn focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
              >
                <AppIcon icon={Trash2} className="h-4 w-4" />
                移除（留稽核）
              </button>
            ) : null}
          </div>
        ) : null}
        {pinLimitReached && canPin ? (
          <p id="community-pin-limit" className="mt-1 text-meta text-text-secondary">
            同一群組最多置頂 2 則，請先撤銷舊置頂
          </p>
        ) : null}
      </div>
    </article>
  );
}
