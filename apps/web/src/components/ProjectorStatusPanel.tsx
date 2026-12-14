import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, GlassPanel } from '@comclass/ui';
import type {
  ProjectedRoomState,
  ProjectorView,
  WhiteboardDocumentsResponse,
} from '@comclass/contracts';
import { ProjectorView as ProjectorScreen } from './ProjectorView.js';
import { isProjecting, projectorContentLabel, projectorPreviewState } from './projector-status.js';

export interface ProjectorStatusPanelProps {
  state: ProjectedRoomState;
  /** 切換大屏投影內容。 */
  onSetView: (view: ProjectorView) => void;
  /** 課堂已結束時停用控制。 */
  disabled?: boolean;
  /** 白板預覽需要連線資訊。 */
  whiteboardToken?: string;
  whiteboards?: WhiteboardDocumentsResponse | null;
}

/**
 * 教師端的大屏投影狀態：隨時顯示「大屏正在投影：<目前內容>」，
 * 並提供停止投影與預覽大屏。這個區塊放在分區頁籤之外，
 * 切到其他分頁時仍然看得到目前投影狀態。
 */
export function ProjectorStatusPanel({
  state,
  onSetView,
  disabled = false,
  whiteboardToken,
  whiteboards = null,
}: ProjectorStatusPanelProps) {
  const [previewing, setPreviewing] = useState(false);
  const projecting = isProjecting(state);

  return (
    <GlassPanel className="rounded-2xl p-3">
      <div
        className="flex flex-wrap items-center justify-between gap-2"
        role="status"
        aria-live="polite"
      >
        <div className="min-w-0">
          <p className="font-semibold">
            {projecting ? '大屏正在投影：' : '大屏已停止投影：'}
            {projectorContentLabel(state)}
          </p>
          <p className="text-sm text-text-secondary">
            {projecting
              ? '大屏正在播放上面的內容；切換分頁不會影響投影。'
              : '大屏目前是空白畫面，學生端看不到任何課堂內容。'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            className="min-h-12"
            onClick={() => setPreviewing(true)}
          >
            預覽大屏
          </Button>
          {projecting ? (
            <Button
              variant="danger"
              className="min-h-12"
              disabled={disabled}
              onClick={() => onSetView('blank')}
            >
              停止投影
            </Button>
          ) : (
            <Button
              className="min-h-12"
              disabled={disabled}
              onClick={() => onSetView('block')}
            >
              開始投影
            </Button>
          )}
        </div>
      </div>
      {previewing ? (
        <ProjectorPreviewDialog
          state={state}
          whiteboardToken={whiteboardToken}
          whiteboards={whiteboards}
          onClose={() => setPreviewing(false)}
        />
      ) : null}
    </GlassPanel>
  );
}

/**
 * 大屏預覽：把大屏畫面縮放後放在對話框裡，
 * 不用離開教師目前的工作區，也不會影響真正的投影。
 */
export function ProjectorPreviewDialog({
  state,
  whiteboardToken,
  whiteboards = null,
  onClose,
}: {
  state: ProjectedRoomState;
  whiteboardToken?: string;
  whiteboards?: WhiteboardDocumentsResponse | null;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  // GlassPanel 有 backdrop-filter，會成為 fixed 定位的包含區塊，
  // 所以預覽對話框要 portal 到 body 才會蓋住整個畫面。
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="大屏預覽"
      className="fixed inset-0 z-50 grid place-items-center bg-surface-glass p-4 backdrop-blur-[20px]"
    >
      <div className="flex max-h-[90vh] w-full max-w-6xl flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">大屏預覽</h2>
          <Button
            variant="secondary"
            className="min-h-12"
            ref={closeRef}
            onClick={onClose}
          >
            關閉預覽
          </Button>
        </div>
        <div className="relative h-[60vh] w-full overflow-hidden rounded-2xl border border-border-subtle bg-surface-canvas">
          <div className="absolute left-0 top-0 h-[200%] w-[200%] origin-top-left scale-50 overflow-hidden">
            <ProjectorScreen
              state={projectorPreviewState(state)}
              variant="preview"
              whiteboardToken={whiteboardToken}
              whiteboards={whiteboards}
            />
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
