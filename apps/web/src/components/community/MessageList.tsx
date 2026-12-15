import { useEffect, useRef, useState } from 'react';
import type { CommunityAttachment, CommunityMessage } from '@comclass/contracts';
import { MessageItem } from './MessageItem.js';

/** 撤回期限（契約 COMMUNITY_ATTACHMENT_LIMITS.withdrawWindowMs） */
const RECALL_WINDOW_MS = 5 * 60 * 1000;

/**
 * 訊息清單（M8.2 視覺規格 §3.7／§3.15）。
 *
 * - lg 以上內部捲動（max-h-[60dvh]）；lg 以下整頁捲動。
 * - 新訊息以獨立 aria-live 區域宣告摘要，不整頁重播。
 */
export function MessageList({
  messages,
  currentUserId,
  canManage,
  hasMore,
  loadingOlder,
  onLoadOlder,
  onPin,
  onUnpin,
  onEdit,
  onRecall,
  onRemove,
  onLongPress,
  onPlayVoice,
  onDownload,
  studentPinCount = 0,
  playingAttachmentId = null,
  playedSeconds = 0,
}: {
  messages: CommunityMessage[];
  currentUserId: string | null;
  canManage: boolean;
  hasMore: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
  onPin?: (message: CommunityMessage) => void;
  onUnpin?: (message: CommunityMessage) => void;
  onEdit?: (message: CommunityMessage) => void;
  onRecall?: (message: CommunityMessage) => void;
  onRemove?: (message: CommunityMessage) => void;
  onLongPress?: (message: CommunityMessage) => void;
  onPlayVoice?: (attachment: CommunityAttachment) => void;
  onDownload?: (attachment: CommunityAttachment) => void;
  studentPinCount?: number;
  playingAttachmentId?: string | null;
  playedSeconds?: number;
}) {
  const [announcement, setAnnouncement] = useState('');
  const lastAnnouncedRef = useRef<string | null>(null);

  useEffect(() => {
    const last = messages[messages.length - 1];
    if (!last || last.id === lastAnnouncedRef.current) return;
    lastAnnouncedRef.current = last.id;
    const preview = last.content.slice(0, 60);
    setAnnouncement(`${last.senderDisplayName}：${preview}`);
  }, [messages]);

  const now = Date.now();

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>

      {hasMore ? (
        <button
          type="button"
          onClick={onLoadOlder}
          disabled={loadingOlder}
          className="inline-flex min-h-12 items-center justify-center gap-2 self-center rounded-control border border-border-control bg-surface-elevated px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loadingOlder ? '載入中…' : '載入較早訊息'}
        </button>
      ) : null}

      <div className="grid min-w-0 gap-3 lg:max-h-[60dvh] lg:overflow-y-auto lg:pr-1">
        {messages.map((message) => {
          const isMine = Boolean(currentUserId) && message.senderUserId === currentUserId;
          const isDeleted = Boolean(message.deletedAt);
          const isPinned = Boolean(message.pinId);
          const withinRecallWindow =
            now - new Date(message.createdAt).getTime() <= RECALL_WINDOW_MS;
          const canPin =
            !isDeleted &&
            message.kind === 'message' &&
            !isPinned &&
            (isMine || canManage);
          const canUnpin = isPinned && (isMine || canManage);
          const canEdit = isMine && message.kind === 'message' && !isDeleted;
          const canRecall = isMine && !isDeleted && withinRecallWindow;
          const canRemove = canManage && !isMine && !isDeleted;
          const pinLimitReached = !canManage && studentPinCount >= 2 && canPin;

          return (
            <MessageItem
              key={message.id}
              message={message}
              currentUserId={currentUserId}
              canPin={canPin}
              canUnpin={canUnpin}
              canEdit={canEdit}
              canRecall={canRecall}
              canRemove={canRemove}
              pinLimitReached={pinLimitReached}
              onPin={onPin}
              onUnpin={onUnpin}
              onEdit={onEdit}
              onRecall={onRecall}
              onRemove={onRemove}
              onLongPress={onLongPress}
              onPlayVoice={onPlayVoice}
              onDownload={onDownload}
              playingAttachmentId={playingAttachmentId}
              playedSeconds={playedSeconds}
            />
          );
        })}
      </div>
    </div>
  );
}
