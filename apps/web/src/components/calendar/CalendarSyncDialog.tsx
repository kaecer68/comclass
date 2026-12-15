import { useState } from 'react';
import { Modal } from '../ui/Modal.js';
import { AppButton } from '../ui/AppButton.js';

/**
 * 同步到手機日曆（M7.8 R3 視覺規格 §5.4）。
 *
 * - .ics 一律由後端產生，前端不自行組字串。
 * - 訂閱網址不含任何個資；簽名網址不顯示在畫面上。
 */
export function CalendarSyncDialog({
  open,
  onDownloadPublicIcs,
  onDownloadInternalIcs,
  onClose,
}: {
  open: boolean;
  onDownloadPublicIcs: () => void;
  onDownloadInternalIcs: () => void;
  onClose: () => void;
}) {
  const [error, setError] = useState<string | null>(null);

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      setError('複製失敗，請手動選取網址');
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="同步到手機日曆"
      description="把校務活動同步到手機的日曆 App，學校調整活動後手機會自動更新。"
      footer={
        <>
          <AppButton variant="ghost" onClick={onClose}>
            關閉
          </AppButton>
        </>
      }
    >
      <div className="grid gap-3">
        {error ? (
          <p role="alert" className="text-body text-accent-warn">
            {error}
          </p>
        ) : null}

        <section className="rounded-tile border border-border-subtle p-3">
          <h3 className="text-title font-bold text-text-primary">iPhone／iPad（Apple 行事曆）</h3>
          <p className="mt-1 text-body text-text-secondary">
            用 Safari 點擊下方連結，或複製後到「行事曆 → 加入訂閱行事曆」；學校調整活動後手機會自動更新。
          </p>
          <div className="mt-2">
            <AppButton variant="secondary" onClick={() => void copy(`webcal://${window.location.host}/api/v1/public/calendar/feed.ics`)}>
              複製 iPhone 訂閱網址
            </AppButton>
          </div>
        </section>

        <section className="rounded-tile border border-border-subtle p-3">
          <h3 className="text-title font-bold text-text-primary">Android（Google 日曆）</h3>
          <p className="mt-1 text-body text-text-secondary">
            複製下方網址 → 到網頁版 Google 日曆「其他日曆 → 透過網址加入」貼上。
          </p>
          <div className="mt-2">
            <AppButton
              variant="secondary"
              onClick={() => void copy(`${window.location.origin}/api/v1/public/calendar/feed.ics`)}
            >
              複製 Google 日曆訂閱網址
            </AppButton>
          </div>
        </section>

        <section className="rounded-tile border border-border-subtle p-3">
          <h3 className="text-title font-bold text-text-primary">單次匯入（.ics）</h3>
          <p className="mt-1 text-body text-text-secondary">
            直接下載標準 .ics 檔，在手機點開即可一次匯入目前活動。
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <AppButton variant="primary" onClick={onDownloadPublicIcs}>
              下載 .ics
            </AppButton>
            <AppButton variant="secondary" onClick={onDownloadInternalIcs}>
              下載校內 .ics
            </AppButton>
          </div>
        </section>

        <p className="rounded-tile bg-accent-lock-bg p-3 text-body font-semibold text-accent-lock-strong">
          校務活動與課程時間只會同步到手機的日曆 App；班聯網不會把電話或 Email 匯出到手機通訊錄。
        </p>
      </div>
    </Modal>
  );
}
