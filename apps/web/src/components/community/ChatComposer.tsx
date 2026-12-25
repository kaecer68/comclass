import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Paperclip, Send, Mic } from 'lucide-react';
import { COMMUNITY_ATTACHMENT_LIMITS } from '@comclass/contracts';
import { AppIcon } from '../AppIcon.js';
import { VoiceRecorder } from './VoiceRecorder.js';

/**
 * 群組輸入列（M8.2 視覺規格 §3.10）。
 *
 * - 一般狀態：檔案／語音留言／文字輸入／送出。
 * - 唯讀狀態（關閉或公告模式）只顯示說明，不顯示送出控制項。
 * - 版面（2026-12-16 修正）：
 *   - `<lg`（手機）維持 sticky bottom，底部留白 = 底欄高度＋安全區，
 *     輸入列浮在底欄之上，不被底欄裁切；輸入列仍在文件流內，
 *     捲到最後時最後一則訊息會完整露出。
 *   - `>=lg`（桌機）改為 `lg:static`：輸入列不再浮在對話之上，
 *     不會壓住訊息列與訊息旁的操作鈕。
 */
export function ChatComposer({
  disabled,
  disabledReason,
  onSend,
  onAttachRequest,
  onVoiceStart,
  recording,
  onRecordingCancel,
  onRecordingSubmit,
}: {
  disabled: boolean;
  disabledReason?: string;
  onSend: (content: string) => void;
  /** 開啟附件上傳彈窗 */
  onAttachRequest: () => void;
  onVoiceStart: () => void;
  recording: boolean;
  onRecordingCancel: () => void;
  onRecordingSubmit: (blob: Blob, durationMs: number) => void;
}) {
  const [content, setContent] = useState('');
  const maxLength = COMMUNITY_ATTACHMENT_LIMITS.maxContentLength;
  const remaining = maxLength - content.length;
  const showCounter = remaining <= 200;

  function submit() {
    const text = content.trim();
    if (!text) return;
    onSend(text);
    setContent('');
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter') return;
    const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    if (event.shiftKey || isTouch) return;
    event.preventDefault();
    submit();
  }

  if (recording) {
    return (
      <div className="sticky bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom)+12px)] z-10 bg-surface-elevated p-3 lg:static lg:z-auto">
        <VoiceRecorder onCancel={onRecordingCancel} onSubmit={onRecordingSubmit} />
      </div>
    );
  }

  if (disabled) {
    return (
      <div className="sticky bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom)+12px)] z-10 bg-surface-elevated p-3 lg:static lg:z-auto">
        <p
          role="status"
          className="rounded-tile border border-accent-warn/30 bg-accent-warn-soft p-3 text-body font-semibold text-accent-warn"
        >
          {disabledReason}
        </p>
      </div>
    );
  }

  return (
    <div className="sticky bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom)+12px)] z-10 bg-surface-elevated p-3 lg:static lg:z-auto">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onAttachRequest}
          aria-label="附加檔案"
          className="inline-flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-control border border-border-control bg-transparent px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
        >
          <AppIcon icon={Paperclip} className="h-5 w-5" />
          檔案
        </button>
        <button
          type="button"
          onClick={onVoiceStart}
          aria-label="錄製語音留言"
          className="inline-flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-control border border-border-control bg-transparent px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
        >
          <AppIcon icon={Mic} className="h-5 w-5" />
          語音留言
        </button>

        <label className="sr-only" htmlFor="community-message-input">
          輸入群組訊息
        </label>
        <textarea
          id="community-message-input"
          aria-label="輸入群組訊息"
          rows={1}
          value={content}
          maxLength={maxLength}
          onChange={(event) => setContent(event.target.value)}
          onKeyDown={onKeyDown}
          className="min-h-12 w-full flex-1 min-w-[10rem] resize-y rounded-control border border-border-control bg-surface-canvas px-3 py-2 text-title text-text-primary"
        />

        <button
          type="button"
          onClick={submit}
          disabled={content.trim().length === 0}
          aria-label="送出訊息"
          className="inline-flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-control bg-role-teacher px-4 text-title font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary disabled:cursor-not-allowed disabled:opacity-50"
        >
          <AppIcon icon={Send} className="h-5 w-5" />
          送出
        </button>
      </div>

      {showCounter ? (
        <p className="mt-1 text-meta text-text-secondary tabular-nums" aria-live="polite">
          尚可輸入 {remaining} 字
        </p>
      ) : null}
      <p className="mt-1 text-meta text-text-secondary">
        檔案上限：文件 25 MB／影音 50 MB（通過安全掃描後 365 天內有效）。
      </p>
    </div>
  );
}
