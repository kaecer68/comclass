import { useEffect, useState } from 'react';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { AiTutorResponse, AiTutorSettings } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../lib/api-client.js';

interface AiTutorMessage {
  role: 'student' | 'tutor';
  text: string;
  flagged?: boolean;
  citations?: string[];
}

const HINT_LABELS = ['一般引導', '小幅提示', '明確提示', '步驟拆解'] as const;
const SCAFFOLD_PROMPTS = [
  '為什麼水溫低溶氧高？',
  '請檢查我們圖表缺了什麼',
  '我不確定下一步要從哪裡開始',
] as const;

/** 學生課堂 AI 助教側板：僅登入學生且教師開啟時顯示；提示式、不給最終答案。 */
export function AiTutorPanel({
  sessionId,
  active,
}: {
  sessionId: string;
  active: boolean;
}) {
  const [settings, setSettings] = useState<AiTutorSettings | null>(null);
  const [messages, setMessages] = useState<AiTutorMessage[]>([]);
  const [input, setInput] = useState('');
  const [hintLevel, setHintLevel] = useState(0);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let cancelled = false;
    void apiClient
      .getAiTutorSettings(sessionId, token)
      .then((next) => {
        if (!cancelled) setSettings(next);
      })
      .catch(() => {
        if (!cancelled) setSettings(null);
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  if (!settings?.enabled || !active) return null;

  async function send() {
    const token = getToken();
    const message = input.trim();
    if (!token || !message || busy) return;
    setBusy(true);
    setMessages((current) => [...current, { role: 'student', text: message }]);
    setInput('');
    try {
      const response: AiTutorResponse = await apiClient.askAiTutor(
        { sessionId, message, hintLevel },
        token,
      );
      setMessages((current) => [
        ...current,
        {
          role: 'tutor',
          text: response.reply,
          flagged: response.flagged,
          citations: response.citations,
        },
      ]);
    } catch (error) {
      toast.show({ title: 'AI 助教暫時無法回應', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <GlassPanel className="mx-auto mt-4 max-w-3xl rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">蘇格拉底 AI 助教（只引導思考）</h2>
        <label className="flex min-h-12 items-center gap-2 text-sm font-semibold">
          提示層級
          <select
            className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-2"
            value={hintLevel}
            onChange={(event) => setHintLevel(Number(event.target.value))}
          >
            {Array.from({ length: settings.maxHintLevel + 1 }, (_, level) => (
              <option key={level} value={level}>
                {HINT_LABELS[level] ?? `層級 ${level}`}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="mt-1 text-xs text-text-secondary">
        助教不會直接給答案；請先寫下你的想法，再用提示往下推進。
      </p>
      <div className="mt-3 max-h-72 space-y-2 overflow-y-auto" aria-live="polite">
        {messages.length === 0 ? (
          <p className="rounded-xl bg-surface-panel p-3 text-sm text-text-secondary">
            告訴助教你卡在哪一個步驟，或先說說你的想法。
          </p>
        ) : null}
        {messages.map((message, index) => (
          <div
            key={`${message.role}-${index}`}
            className={`rounded-xl px-3 py-2 text-sm ${
              message.role === 'student' ? 'bg-surface-panel' : 'bg-surface-elevated'
            }`}
          >
            <p className="whitespace-pre-wrap">{message.text}</p>
            {message.flagged ? (
              <p className="mt-1 text-xs font-semibold text-accent-danger">此回覆已依安全規則調整</p>
            ) : null}
            {message.citations && message.citations.length > 0 ? (
              <p className="mt-1 text-xs text-text-secondary">課綱：{message.citations.join('、')}</p>
            ) : null}
          </div>
        ))}
        {busy ? <p className="text-xs text-text-secondary">助教正在想一個問題…</p> : null}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {SCAFFOLD_PROMPTS.map((prompt) => (
          <Button
            key={prompt}
            variant="secondary"
            className="min-h-12"
            type="button"
            onClick={() => setInput(prompt)}
          >
            {prompt}
          </Button>
        ))}
      </div>
      <label className="mt-3 grid gap-1 text-sm font-semibold">
        你的想法或卡住的地方
        <textarea
          className="min-h-24 w-full rounded-xl border border-border-subtle bg-surface-canvas p-3"
          maxLength={2000}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="輸入你想問的問題…"
        />
      </label>
      <Button className="mt-2 min-h-12" disabled={busy || input.trim().length === 0} onClick={() => void send()}>
        {busy ? '送出中…' : '問助教'}
      </Button>
    </GlassPanel>
  );
}
