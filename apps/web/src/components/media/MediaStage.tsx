import { Maximize2 } from 'lucide-react';
import { Button } from '@comclass/ui';
import { AppIcon } from '../AppIcon.js';
import { MediaParticipantCard } from './MediaParticipantCard.js';
import {
  findScreenShareParticipant,
  selectStageParticipants,
  type MediaParticipantView,
} from './media-participant.js';
import { MEDIA_LAYOUT_LABELS, type MediaLayout, type MediaView } from './media-layout.js';

/**
 * 三種版面的容器樣式。
 *
 * 同一個 DOM 節點只換 class，不會重新掛載房間，
 * 因此切換模式不會重連、畫面也不會黑掉。
 */
const CONTAINER_CLASSES: Record<MediaLayout, string> = {
  'side-by-side':
    'flex gap-2 overflow-x-auto pb-1 lg:grid lg:grid-cols-1 lg:overflow-visible',
  // 浮動小窗要避開底部控制列（高度由控制列量測後寫進 CSS 變數）。
  pip: 'fixed bottom-[calc(var(--media-control-bar-height,72px)_+_12px)] right-3 z-50 flex w-72 max-w-[85vw] flex-col gap-2 rounded-2xl border border-border-subtle bg-surface-canvas p-2 shadow-lg',
  // 全螢幕要留出底部控制列的高度，否則最後一排畫面會被控制列蓋住。
  fullscreen:
    'fixed inset-0 z-50 flex flex-col gap-2 overflow-auto bg-surface-canvas p-3 pb-[calc(var(--media-control-bar-height,72px)_+_16px)]',
};

const TILE_CLASSES: Record<MediaLayout, string> = {
  'side-by-side': 'w-60 shrink-0 lg:w-full',
  pip: 'w-full',
  fullscreen: 'w-full',
};

export interface MediaStageProps {
  layout: MediaLayout;
  view: MediaView;
  participants: MediaParticipantView[];
  /** 浮動小窗的「放大」動作（切到全螢幕）。 */
  onExpand?: () => void;
}

/**
 * 課堂視訊舞台：並排教學、浮動小窗、全螢幕三種版面共用同一份房間連線。
 */
export function MediaStage({ layout, view, participants, onExpand }: MediaStageProps) {
  const tiles = selectStageParticipants(participants, layout, view);
  const screenShare = findScreenShareParticipant(participants);
  const primary = tiles[0];
  const rest = tiles.slice(1);

  if (layout === 'fullscreen') {
    return (
      <div
        role="region"
        aria-label="課堂視訊畫面"
        className={CONTAINER_CLASSES.fullscreen}
      >
        {view === 'grid' ? (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {tiles.map((participant) => (
              <MediaParticipantCard
                key={participant.identity}
                participant={participant}
                highlighted={participant.identity === screenShare?.identity}
              />
            ))}
          </div>
        ) : (
          <>
            {primary ? (
              <div className="min-h-0 flex-1">
                <MediaParticipantCard
                  participant={primary}
                  highlighted={primary.identity === screenShare?.identity}
                  className="h-full"
                />
              </div>
            ) : null}
            {rest.length > 0 ? (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {rest.map((participant) => (
                  <div key={participant.identity} className="w-48 shrink-0">
                    <MediaParticipantCard
                      participant={participant}
                      highlighted={participant.identity === screenShare?.identity}
                    />
                  </div>
                ))}
              </div>
            ) : null}
          </>
        )}
      </div>
    );
  }

  if (layout === 'pip') {
    return (
      <div role="region" aria-label="課堂視訊畫面" className={CONTAINER_CLASSES.pip}>
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-sm font-semibold text-text-primary">
            {MEDIA_LAYOUT_LABELS.pip}
          </span>
          {onExpand ? (
            <Button variant="ghost" className="min-h-12" onClick={onExpand}>
              <AppIcon icon={Maximize2} />
              放大視訊
            </Button>
          ) : null}
        </div>
        {primary ? (
          <MediaParticipantCard
            participant={primary}
            highlighted={primary.identity === screenShare?.identity}
          />
        ) : (
          <p className="rounded-xl bg-surface-panel px-3 py-2 text-sm text-text-secondary">
            還沒有人出現在視訊中。
          </p>
        )}
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="課堂視訊畫面"
      className={CONTAINER_CLASSES['side-by-side']}
    >
      {tiles.length === 0 ? (
        <p className="w-full rounded-xl bg-surface-panel px-3 py-2 text-sm text-text-secondary">
          還沒有人出現在視訊中。
        </p>
      ) : null}
      {tiles.map((participant) => (
        <div key={participant.identity} className={TILE_CLASSES['side-by-side']}>
          <MediaParticipantCard
            participant={participant}
            highlighted={participant.identity === screenShare?.identity}
          />
        </div>
      ))}
    </div>
  );
}
