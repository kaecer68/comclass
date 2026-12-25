import { Lock, LockOpen } from 'lucide-react';
import { Button, GlassPanel } from '@comclass/ui';
import type { AiTutorSettings, ProjectedRoomState } from '@comclass/contracts';
import { SESSION_STATUS_LABELS } from '../../lib/status-labels.js';
import { AppIcon } from '../AppIcon.js';

function statusLabel(status: ProjectedRoomState['status']): string {
  const base = SESSION_STATUS_LABELS[status];
  return status === 'ended' ? `${base} · 唯讀` : base;
}

export function LeadLmsControls({
  state,
  readOnly,
  countdown,
  aiSettings,
  aiBusy,
  onUpdateAiSettings,
  onSendCommand,
  onOpenWhiteboard,
  lockLabel,
  onToggleLock,
}: {
  state: ProjectedRoomState;
  readOnly: boolean;
  countdown: string | null;
  aiSettings: AiTutorSettings | null;
  aiBusy: boolean;
  onUpdateAiSettings: (patch: { enabled?: boolean; maxHintLevel?: number }) => void;
  onSendCommand: (type: string, payload: unknown) => void;
  onOpenWhiteboard: () => void;
  /** 班班相聯時隨班數同步的鎖屏文案。 */
  lockLabel?: string;
  /** 自訂鎖屏切換（單班沿用 control.set_lock，多班走 bridge.set_class_lock）。 */
  onToggleLock?: () => void;
}) {
  return (
    <GlassPanel className="rounded-2xl p-3">
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2" aria-label="核心課堂控制">
            <Button
              variant={state.screenLocked ? 'lock' : 'primary'}
              className="min-h-12"
              disabled={readOnly}
              onClick={() =>
                onToggleLock
                  ? onToggleLock()
                  : onSendCommand('control.set_lock', { locked: !state.screenLocked })
              }
            >
              <AppIcon icon={state.screenLocked ? LockOpen : Lock} />
              {lockLabel ?? (state.screenLocked ? '解除鎖定' : '鎖定學生畫面')}
            </Button>
            <Button
              variant="secondary"
              className="min-h-12"
              disabled={readOnly}
              onClick={() =>
                onSendCommand('control.set_anonymous', {
                  anonymous: !state.projectorAnonymous,
                })
              }
            >
              {state.projectorAnonymous ? '匿名開關：開' : '匿名開關：關'}
            </Button>
            <Button variant="secondary" className="min-h-12" disabled={readOnly} onClick={onOpenWhiteboard}>
              開白板
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-semibold" aria-label="課堂狀態資訊">
            {countdown ? <span>倒數 {countdown}</span> : null}
            <span>{statusLabel(state.status)}</span>
            <span>投影配對碼 {state.pairingCode}</span>
            <span>課堂代碼 {state.joinCode}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-2">
          <div className="flex flex-wrap items-center gap-2" aria-label="計時控制">
            <span className="text-sm font-semibold text-text-secondary">計時</span>
            {[1, 3, 5].map((minutes) => (
              <Button
                key={minutes}
                variant="ghost"
                className="min-h-12"
                disabled={readOnly}
                onClick={() =>
                  onSendCommand('control.set_timer', {
                    durationSeconds: minutes * 60,
                    running: true,
                  })
                }
              >
                {minutes} 分
              </Button>
            ))}
            <Button
              variant="ghost"
              className="min-h-12"
              disabled={readOnly}
              onClick={() => onSendCommand('control.set_timer', { endsAtMs: null, running: false })}
            >
              停止計時
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2" aria-label="AI 助教與課堂狀態控制">
            {aiSettings ? (
              <>
                <label className="flex min-h-12 items-center gap-2 rounded-xl bg-surface-panel px-3 text-sm font-semibold">
                  <input
                    type="checkbox"
                    checked={aiSettings.enabled}
                    disabled={readOnly || aiBusy}
                    onChange={(event) => void onUpdateAiSettings({ enabled: event.target.checked })}
                  />
                  AI 助教
                </label>
                <label className="flex min-h-12 items-center gap-2 rounded-xl bg-surface-panel px-3 text-sm font-semibold">
                  提示上限
                  <select
                    className="min-h-12 rounded-lg border border-border-subtle bg-surface-canvas px-2"
                    value={aiSettings.maxHintLevel}
                    disabled={readOnly || aiBusy}
                    onChange={(event) =>
                      void onUpdateAiSettings({ maxHintLevel: Number(event.target.value) })
                    }
                  >
                    {[0, 1, 2, 3].map((level) => (
                      <option key={level} value={level}>
                        {level}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : null}
            {state.status === 'scheduled' ? (
              <Button
                variant="secondary"
                className="min-h-12"
                onClick={() => onSendCommand('control.open_pre_class', {})}
              >
                開放課前預習
              </Button>
            ) : null}
            {state.status === 'scheduled' || state.status === 'pre_class' ? (
              <Button className="min-h-12" onClick={() => onSendCommand('control.start_session', {})}>
                開始上課
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </GlassPanel>
  );
}
