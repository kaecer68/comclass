import { useState } from 'react';
import { Check, Copy, Network } from 'lucide-react';
import type { ProjectedRoomState } from '@comclass/contracts';
import { SESSION_STATUS_LABELS } from '../../lib/status-labels.js';
import { Modal } from '../ui/Modal.js';
import { AppButton } from '../ui/AppButton.js';
import { AppIcon } from '../AppIcon.js';

/**
 * 【班班相聯】按鈕：一般教室與線上教室頂部列右側的唯一對聯入口。
 * 兩類教室都放在「下課／離開」按鈕左側的相同位置。
 */
export function ClassLinkButton({ onClick }: { onClick: () => void }) {
  return (
    <AppButton
      variant="outline"
      icon={<AppIcon icon={Network} className="h-5 w-5" />}
      aria-haspopup="dialog"
      aria-label="班班相聯：跨班跨校對聯共學"
      onClick={onClick}
      className="shrink-0"
    >
      班班相聯
    </AppButton>
  );
}

/**
 * 【班班相聯】對聯彈窗（R2 視覺規格 §5）。
 * 只呈現本班真實課堂代碼與對聯說明；跨校即時影音橋接屬 M8.5，誠實標示即將推出，不偽造連線。
 */
export function ClassLinkDialog({
  open,
  onClose,
  state,
  auditCode,
}: {
  open: boolean;
  onClose: () => void;
  state: ProjectedRoomState;
  auditCode?: string | null;
}) {
  const [copied, setCopied] = useState(false);
  const isTeacher = state.viewerRole === 'lead' || state.viewerRole === 'co_teacher';

  async function copyJoinCode() {
    if (!state.joinCode) return;
    try {
      await navigator.clipboard.writeText(state.joinCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="班班相聯"
      description="跨班、跨校對聯共學；兩班各自保留教學活動進度。"
    >
      <div className="grid gap-4">
        <section aria-labelledby="class-link-local-heading" className="grid gap-2">
          <h3 id="class-link-local-heading" className="text-title font-bold text-text-primary">
            本班課堂資訊
          </h3>
          <dl className="grid gap-2 rounded-tile bg-surface-panel p-3 text-body">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="text-text-secondary">課堂狀態</dt>
              <dd className="font-semibold text-text-primary">
                {SESSION_STATUS_LABELS[state.status]}
              </dd>
            </div>
            {state.joinCode ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-text-secondary">課堂代碼</dt>
                <dd className="flex items-center gap-2">
                  <span className="font-mono text-title font-bold tracking-widest text-text-primary">
                    {state.joinCode}
                  </span>
                  <AppButton
                    variant="ghost"
                    iconOnly
                    aria-label={copied ? '已複製課堂代碼' : '複製課堂代碼'}
                    icon={<AppIcon icon={copied ? Check : Copy} className="h-4 w-4" />}
                    onClick={() => void copyJoinCode()}
                  />
                </dd>
              </div>
            ) : null}
            {isTeacher && state.pairingCode ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-text-secondary">投影配對碼</dt>
                <dd className="font-mono text-title font-bold tracking-widest text-text-primary">
                  {state.pairingCode}
                </dd>
              </div>
            ) : null}
            {isTeacher && auditCode ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-text-secondary">旁聽碼</dt>
                <dd className="font-mono text-title font-bold tracking-widest text-text-primary">
                  {auditCode}
                </dd>
              </div>
            ) : null}
          </dl>
          <span className="sr-only" aria-live="polite">
            {copied ? '已複製課堂代碼' : ''}
          </span>
        </section>

        <section aria-labelledby="class-link-how-heading" className="grid gap-1">
          <h3 id="class-link-how-heading" className="text-title font-bold text-text-primary">
            對聯方式
          </h3>
          <p className="text-body text-text-secondary">
            邀請對方班級的教師登入班聯網，在課堂清單輸入本班課堂代碼即可共同授課；學生也可依本班開放條件進班或旁聽。
          </p>
        </section>

        <div className="rounded-tile bg-accent-lock-soft p-3">
          <p className="flex items-center gap-2 text-title font-bold text-text-primary">
            <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-accent-lock" />
            跨校即時橋接即將推出
          </p>
          <p className="mt-1 text-body text-text-primary">
            目前可透過課堂代碼邀請跨班教師共同授課；跨校多班即時影音橋接與斷線自動續課將於後續版本開放，尚未建立跨校橋接連線。
          </p>
        </div>
      </div>
    </Modal>
  );
}
