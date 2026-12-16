import type { SelfDirectedMilestone } from '@comclass/contracts';
import { Chip, StatusPill } from '../ui/Chip.js';

const STAGE_NUMERALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * 4 階段里程碑（唯讀，學生端與教師端共用）。
 *
 * 契約沒有每階段完成狀態欄位；這裡只用 API 的計畫累計時數與各階段預計時數
 * 推導顯示狀態，不寫死階段筆數或時數。
 */
export function MilestoneList({
  milestones,
  totalHours,
  showProgress = true,
}: {
  milestones: SelfDirectedMilestone[];
  totalHours: number;
  showProgress?: boolean;
}) {
  if (milestones.length === 0) {
    return (
      <p className="text-body text-text-secondary">
        這份計畫書還沒有階段進度，請使用「申請微調計畫」補上。
      </p>
    );
  }
  let cumulative = 0;
  return (
    <ol className="grid min-w-0 gap-3">
      {milestones.map((milestone, index) => {
        const planned = typeof milestone.hours === 'number' ? milestone.hours : null;
        const prevCumulative = cumulative;
        if (planned !== null) cumulative += planned;
        let statusLabel = '待進行';
        let tone: 'live' | 'neutral' = 'neutral';
        let stageHours = 0;
        if (planned !== null && planned > 0) {
          if (totalHours >= cumulative) {
            statusLabel = `已完成・${planned} 小時`;
            tone = 'live';
            stageHours = planned;
          } else if (totalHours > prevCumulative) {
            stageHours = Math.min(planned, roundOne(totalHours - prevCumulative));
            statusLabel = `進行中・${stageHours} / ${planned} 小時`;
          } else {
            statusLabel = `待進行・預計 ${planned} 小時`;
          }
        }
        const numeral = STAGE_NUMERALS[index] ?? String(index + 1);
        const hasStagePrefix = milestone.title.trimStart().startsWith('階段');
        const heading = hasStagePrefix
          ? `${milestone.weeks ? `${milestone.weeks}：` : ''}${milestone.title}`
          : `階段${numeral}${milestone.weeks ? `｜${milestone.weeks}` : ''}：${milestone.title}`;
        return (
          <li
            key={`${milestone.title}-${index}`}
            className="min-w-0 rounded-tile border border-border-subtle bg-surface-panel p-3"
          >
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
              <p className="min-w-0 break-words text-title font-bold text-text-primary">
                {heading}
              </p>
              <StatusPill tone={tone} className="shrink-0">
                {statusLabel}
              </StatusPill>
            </div>
            {milestone.description ? (
              <p className="mt-1 break-words text-body text-text-secondary">
                {milestone.description}
              </p>
            ) : null}
            {showProgress && planned !== null && planned > 0 && totalHours > prevCumulative ? (
              <div className="mt-2 grid min-w-0 gap-1">
                <p className="text-meta tabular-nums text-text-secondary">
                  本階段 {stageHours} / {planned} 小時
                </p>
                <div
                  role="progressbar"
                  aria-label={`階段${numeral}時數`}
                  aria-valuemin={0}
                  aria-valuemax={planned}
                  aria-valuenow={stageHours}
                  aria-valuetext={`本階段 ${stageHours} 小時，預計 ${planned} 小時`}
                  className="h-2 w-full rounded-full border border-border-subtle bg-surface-panel"
                >
                  <div
                    className="h-full rounded-full bg-role-student"
                    style={{ width: `${planned > 0 ? Math.min(100, (stageHours / planned) * 100) : 0}%` }}
                  />
                </div>
              </div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/** 階段進度區塊標題（共用）。 */
export function MilestoneSectionHeader({ count }: { count: number }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
      <h2 className="text-h2 font-bold text-text-primary">階段里程碑</h2>
      <Chip>{count} 階段進度・可隨時微調</Chip>
    </div>
  );
}
