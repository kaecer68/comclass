import { useEffect, useState } from 'react';
import { useToast } from '@comclass/ui';
import type { LearningBlockUploadBinding, SelfDirectedMood, SelfDirectedPlan } from '@comclass/contracts';
import { apiClient, getErrorMessage } from '../../lib/api-client.js';
import { MOOD_LABELS, WEEKLY_HOURS_MAX, WEEKLY_HOURS_MIN } from '../../lib/learning-blocks-labels.js';
import { cx } from '../ui/cx.js';
import { AppButton } from '../ui/AppButton.js';
import { Chip } from '../ui/Chip.js';
import { LearningBlocksPhotoUploader } from './LearningBlocksPhotoUploader.js';

const INPUT_CLASS =
  'min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary';

function currentWeekOf(plan: SelfDirectedPlan): number {
  const created = new Date(plan.createdAt).getTime();
  if (Number.isNaN(created)) return 1;
  const weeks = Math.floor((Date.now() - created) / (7 * 24 * 60 * 60 * 1000)) + 1;
  return Math.min(36, Math.max(1, weeks));
}

function maxWeekOf(plan: SelfDirectedPlan): number {
  const latest = plan.logs.reduce((max, log) => Math.max(max, log.weekNo), 0);
  const current = currentWeekOf(plan);
  return Math.min(36, Math.max(1, 18, latest, current));
}

export function WeeklyLogForm({ plan, onPlanUpdated }: { plan: SelfDirectedPlan; onPlanUpdated: (plan: SelfDirectedPlan) => void }) {
  const toast = useToast();
  const [mood, setMood] = useState<SelfDirectedMood | null>(null);
  const [weekNo, setWeekNo] = useState(() => currentWeekOf(plan));
  const [hours, setHours] = useState('');
  const [summary, setSummary] = useState('');
  const [binding, setBinding] = useState<LearningBlockUploadBinding | null>(null);
  const [uploading, setUploading] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setWeekNo(currentWeekOf(plan));
  }, [plan.id]);

  const maxWeek = maxWeekOf(plan);
  const loggedByWeek = new Map<number, number>();
  for (const log of plan.logs) {
    loggedByWeek.set(log.weekNo, (loggedByWeek.get(log.weekNo) ?? 0) + log.hoursSpent);
  }

  async function submit() {
    setError(null);
    if (!mood) {
      setError('請選擇本週執行狀態');
      return;
    }
    const hoursNumber = Number(hours);
    if (
      !Number.isFinite(hoursNumber) ||
      hoursNumber < WEEKLY_HOURS_MIN ||
      hoursNumber > WEEKLY_HOURS_MAX ||
      Math.round(hoursNumber * 2) !== hoursNumber * 2
    ) {
      setError('請輸入 0.5 到 12 之間的時數（以 0.5 小時為單位）');
      return;
    }
    if (!summary.trim()) {
      setError('請填寫一句話紀錄');
      return;
    }
    setSubmitting(true);
    try {
      const response = await apiClient.createSelfDirectedLog(plan.id, {
        weekNo,
        hoursSpent: hoursNumber,
        moodStatus: mood,
        summary: summary.trim(),
        photo: binding ?? undefined,
      });
      toast.show({
        title: `已紀錄第 ${weekNo} 週（累計 ${response.plan.totalHours} 小時）`,
        variant: 'success',
      });
      setMood(null);
      setHours('');
      setSummary('');
      setBinding(null);
      setResetKey((value) => value + 1);
      setUploading(false);
      onPlanUpdated(response.plan);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setSubmitting(false);
    }
  }

  const photoBlocks = uploading;

  return (
    <div className="grid min-w-0 gap-4">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h2 className="text-h2 font-bold text-text-primary">每週 30 秒微紀錄（隨手記・不補寫）</h2>
        <Chip>目前第 {currentWeekOf(plan)} 週</Chip>
      </div>

      {error ? (
        <p id="weekly-log-error" role="alert" className="break-words text-body font-semibold text-text-primary">
          {error}
        </p>
      ) : null}

      <div role="group" aria-label="本週執行狀態" className="grid min-w-0 gap-2">
        <p className="text-title font-semibold text-text-primary">本週執行狀態</p>
        <div className="flex min-w-0 flex-wrap gap-2">
          {(Object.keys(MOOD_LABELS) as SelfDirectedMood[]).map((key) => {
            const active = mood === key;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => setMood(key)}
                className={cx(
                  'inline-flex min-h-12 min-w-12 items-center rounded-full border border-border-control px-4 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                  active && 'border-role-student bg-surface-elevated font-bold text-role-student-strong',
                )}
              >
                {MOOD_LABELS[key].label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid min-w-0 gap-3 min-[900px]:grid-cols-2">
        <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
          週次
          <select
            className={INPUT_CLASS}
            value={weekNo}
            onChange={(event) => setWeekNo(Number(event.target.value))}
          >
            {Array.from({ length: maxWeek }, (_, index) => index + 1).map((value) => {
              const logged = loggedByWeek.get(value);
              return (
                <option key={value} value={value}>
                  第 {value} 週{logged ? `（已紀錄 ${logged} 小時）` : ''}
                </option>
              );
            })}
          </select>
        </label>
        <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
          本次時數（小時）
          <input
            type="number"
            inputMode="decimal"
            min={WEEKLY_HOURS_MIN}
            max={WEEKLY_HOURS_MAX}
            step={0.5}
            className={INPUT_CLASS}
            value={hours}
            aria-invalid={error === '請輸入 0.5 到 12 之間的時數（以 0.5 小時為單位）' || undefined}
            aria-describedby={error ? 'weekly-log-error' : undefined}
            onChange={(event) => setHours(event.target.value)}
          />
        </label>
      </div>

      <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
        一句話記錄本週完成或卡住的地方（必填）
        <textarea
          rows={3}
          className={INPUT_CLASS}
          value={summary}
          aria-invalid={error === '請填寫一句話紀錄' || undefined}
          aria-describedby={error ? 'weekly-log-error' : undefined}
          placeholder="例：順利畫出近七天溫度變化圖，但日期文字重疊待調整。"
          onChange={(event) => setSummary(event.target.value)}
        />
      </label>

      <div className="grid min-w-0 gap-2">
        <p className="text-title font-semibold text-text-primary">實作照片（選填）</p>
        <LearningBlocksPhotoUploader
          scope="self-directed"
          onBindingChange={setBinding}
          onUploadingChange={setUploading}
          rotationDeg={0}
          resetKey={resetKey}
          buttonLabel="上傳實作照片（手機直傳）"
        />
      </div>

      <div className="grid min-w-0 gap-2">
        <div>
          <AppButton
            variant="primary"
            role="student"
            loading={submitting}
            disabled={photoBlocks}
            aria-describedby={photoBlocks ? 'weekly-log-photo-hint' : undefined}
            onClick={() => void submit()}
          >
            送出本週紀錄並累計時數
          </AppButton>
        </div>
        {photoBlocks ? (
          <p id="weekly-log-photo-hint" className="text-meta text-text-secondary">
            照片安全檢查完成後才能送出
          </p>
        ) : null}
      </div>
      <p className="text-meta text-text-secondary">每週紀錄只有你和指導老師看得到。</p>
    </div>
  );
}
