import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useToast } from '@comclass/ui';
import type { ErrorNotebookEntry } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { MAX_HINT_LEVEL } from '../../lib/learning-blocks-labels.js';
import { AppIcon } from '../AppIcon.js';
import { AppButton } from '../ui/AppButton.js';
import { Card } from '../ui/Card.js';
import { StatusPill } from '../ui/Chip.js';

interface HintStep {
  level: number;
  reply: string;
}

export function StepHintPanel({ entry }: { entry: ErrorNotebookEntry | null }) {
  const toast = useToast();
  const [message, setMessage] = useState('');
  const [steps, setSteps] = useState<HintStep[]>([]);
  const [fallback, setFallback] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [variant, setVariant] = useState<string | null>(null);
  const [variantLoading, setVariantLoading] = useState(false);
  const [announce, setAnnounce] = useState('');

  useEffect(() => {
    setMessage('');
    setSteps([]);
    setFallback(false);
    setError(null);
    setVariant(null);
    setAnnounce('');
  }, [entry?.id]);

  const nextLevel = Math.min(MAX_HINT_LEVEL, steps.length + 1);
  const limitReached = steps.length >= MAX_HINT_LEVEL;

  async function requestHint() {
    if (!entry) return;
    const token = getToken();
    setError(null);
    setLoading(true);
    try {
      const result = await apiClient.requestErrorNotebookHint(
        entry.id,
        { message: message.trim() || '我需要下一步提示', hintLevel: nextLevel },
        token,
      );
      setSteps((current) => [...current, { level: nextLevel, reply: result.reply }]);
      if (result.mode === 'fallback') setFallback(true);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  async function requestVariant() {
    if (!entry) return;
    const token = getToken();
    setVariantLoading(true);
    try {
      const result = await apiClient.requestErrorNotebookVariant(entry.id, token);
      setVariant(result.question);
      setAnnounce('已換一題');
    } catch (caught) {
      toast.show({ title: '變式練習載入失敗', description: getErrorMessage(caught), variant: 'error' });
    } finally {
      setVariantLoading(false);
    }
  }

  return (
    <aside aria-label="逐步提示助教" className="min-w-0">
    <Card className="grid min-w-0 content-start gap-3">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h2 className="text-h2 font-bold text-text-primary">逐步提示助教</h2>
        <StatusPill tone="neutral">只給方向・不直接給答案</StatusPill>
      </div>
      <p className="break-words text-body text-text-secondary">
        針對目前選取的錯題提供最多 3 階引導問題，確認你真正動手算出來。
      </p>
      <div className="break-words rounded-tile border border-border-subtle bg-surface-panel p-3 text-body text-text-primary">
        {entry ? `目前題目：${entry.title}` : '請先從左側錯題卡選擇要練習的題目。'}
      </div>

      {entry ? (
        <>
          <div aria-live="polite" className="sr-only">
            {announce}
          </div>
          <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
            說說你卡在哪裡（選填）
            <textarea
              rows={2}
              className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary"
              value={message}
              maxLength={500}
              onChange={(event) => setMessage(event.target.value)}
            />
          </label>
          {error ? (
            <p role="alert" className="break-words text-body font-semibold text-text-primary">
              {error}
            </p>
          ) : null}
          {fallback ? (
            <p
              role="status"
              className="rounded-tile border border-dashed border-border-control bg-surface-panel p-3 text-body text-text-primary"
            >
              目前未啟用 AI 模型，請先依課本或老師的提示自己推導。
            </p>
          ) : null}
          <ol className="grid min-w-0 gap-2">
            {steps.map((step) => (
              <li
                key={step.level}
                className="grid min-w-0 gap-1 rounded-tile border border-border-subtle bg-surface-panel p-3"
              >
                <p className="text-title font-bold text-text-primary">第 {step.level} 階提示：</p>
                <p className="break-words text-body text-text-primary">{step.reply}</p>
              </li>
            ))}
          </ol>
          <div className="flex min-w-0 flex-wrap gap-2">
            <AppButton
              variant="secondary"
              loading={loading}
              disabled={limitReached}
              aria-describedby={limitReached ? 'hint-limit-hint' : undefined}
              onClick={() => void requestHint()}
            >
              給我下一步提示（第 {nextLevel} / 3 階）
            </AppButton>
            <AppButton
              variant="outline"
              icon={<AppIcon icon={RefreshCw} />}
              loading={variantLoading}
              onClick={() => void requestVariant()}
            >
              換數字再練一題
            </AppButton>
          </div>
          {limitReached ? (
            <p id="hint-limit-hint" className="text-meta text-text-secondary">
              已提供最多 3 階提示，請先動手算算看。
            </p>
          ) : null}

          {variant !== null ? (
            <div className="grid min-w-0 gap-2 rounded-tile border border-dashed border-border-control bg-surface-panel p-3">
              <p className="text-title font-bold text-text-primary">同概念變式練習題</p>
              <p className="break-words text-body text-text-primary">{variant}</p>
              <p className="break-words text-body text-text-secondary">
                請在紙上或筆記本算一次，再回頭核對原題解法。
              </p>
              <div className="flex min-w-0 flex-wrap">
                <AppButton
                  variant="ghost"
                  icon={<AppIcon icon={RefreshCw} />}
                  loading={variantLoading}
                  onClick={() => void requestVariant()}
                >
                  再換一題
                </AppButton>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </Card>
    </aside>
  );
}
