import { lazy, Suspense } from 'react';
import type { MediaRoomPanelProps } from './MediaRoomPanel.js';

export type {
  MediaRoomControls,
  MediaRoomPanelProps,
  MediaRoomStatus,
  MediaStage,
} from './MediaRoomPanel.js';

const MediaRoomPanelImpl = lazy(() =>
  import('./MediaRoomPanel.js').then((module) => ({
    default: module.MediaRoomPanel,
  })),
);

/**
 * 課堂視訊面板延遲載入：livekit-client 體積大，
 * 只有真正掛載視訊面板時才下載對應 chunk。
 */
export function LazyMediaRoomPanel(props: MediaRoomPanelProps) {
  return (
    <Suspense
      fallback={
        <div
          className="grid min-h-32 place-items-center rounded-2xl bg-surface-panel p-4 text-sm text-text-secondary"
          role="status"
          aria-live="polite"
        >
          視訊元件載入中…
        </div>
      }
    >
      <MediaRoomPanelImpl {...props} />
    </Suspense>
  );
}
