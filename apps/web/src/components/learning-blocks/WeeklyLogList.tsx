import { useState } from 'react';
import { useToast } from '@comclass/ui';
import type { SelfDirectedLog, SelfDirectedPlan } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { openDownloadUrl } from '../../lib/learning-blocks-utils.js';
import { MOOD_LABELS } from '../../lib/learning-blocks-labels.js';
import { AppButton } from '../ui/AppButton.js';
import { StatusPill } from '../ui/Chip.js';
import { EmptyState } from '../ui/StateViews.js';
import { formatDateTime } from '../../lib/assignment-labels.js';

export function WeeklyLogList({ plan }: { plan: SelfDirectedPlan }) {
  const toast = useToast();
  const [expanded, setExpanded] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const logs = [...plan.logs].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  const visible = expanded ? logs : logs.slice(0, 5);

  async function downloadPhoto(log: SelfDirectedLog) {
    const token = getToken();
    setBusyId(log.id);
    try {
      const result = await apiClient.getSelfDirectedLogDownload(log.id, token);
      openDownloadUrl(result.url);
    } catch (caught) {
      toast.show({ title: '照片下載失敗', description: getErrorMessage(caught), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="grid min-w-0 gap-3 border-t border-border-subtle pt-3">
      <h3 className="text-title font-bold text-text-primary">最近每週紀錄</h3>
      {logs.length === 0 ? (
        <EmptyState
          title="還沒有每週紀錄"
          description="填好上方表單，按「送出本週紀錄並累計時數」就完成。"
        />
      ) : (
        <>
          <ul id="weekly-log-list" className="grid min-w-0 gap-3">
            {visible.map((log) => {
              const mood = MOOD_LABELS[log.moodStatus];
              const scanning =
                log.scanStatus === 'pending' || log.scanStatus === 'scanning';
              return (
                <li
                  key={log.id}
                  className="grid min-w-0 gap-1 rounded-tile border border-border-subtle bg-surface-elevated p-3"
                >
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <p className="text-title font-bold tabular-nums text-text-primary">
                      第 {log.weekNo} 週・{log.hoursSpent} 小時
                    </p>
                    <StatusPill tone={mood.tone}>{mood.label}</StatusPill>
                  </div>
                  <p className="break-words text-body text-text-secondary">{log.summary}</p>
                  <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
                    {log.hasPhoto && log.photoReady ? (
                      <StatusPill tone="live">附實作照片 ✓</StatusPill>
                    ) : null}
                    {log.hasPhoto && scanning ? (
                      <StatusPill tone="neutral">安全檢查中…</StatusPill>
                    ) : null}
                    {log.hasPhoto && (log.scanStatus === 'failed' || log.scanStatus === 'quarantined') ? (
                      <StatusPill tone="warn">檔案處理失敗，請重新上傳</StatusPill>
                    ) : null}
                    {log.teacherAcknowledgedAt ? (
                      <StatusPill tone="neutral">老師已看過 ✓</StatusPill>
                    ) : null}
                    {log.hasPhoto && log.photoReady ? (
                      <AppButton
                        variant="ghost"
                        loading={busyId === log.id}
                        onClick={() => void downloadPhoto(log)}
                      >
                        下載照片
                      </AppButton>
                    ) : null}
                    <span className="text-meta tabular-nums text-text-secondary">
                      {formatDateTime(log.createdAt)}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
          {logs.length > 5 ? (
            <div className="flex min-w-0 flex-wrap">
              <AppButton
                variant="ghost"
                aria-expanded={expanded}
                aria-controls="weekly-log-list"
                onClick={() => setExpanded((value) => !value)}
              >
                {expanded ? '收合每週紀錄' : `查看全部每週紀錄（共 ${logs.length} 筆）`}
              </AppButton>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
