import { useEffect, useRef, useState } from 'react';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';
import type { ImpactAttestationStatus } from '@comclass/contracts';

function isoDate(offsetDays: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

export function TeacherImpactPage() {
  const [periodStart, setPeriodStart] = useState(() => isoDate(-90));
  const [periodEnd, setPeriodEnd] = useState(() => isoDate(0));
  const [status, setStatus] = useState<ImpactAttestationStatus | null>(null);
  const [history, setHistory] = useState<ImpactAttestationStatus[]>([]);
  const [busy, setBusy] = useState(false);
  const abortRef = useRef(false);
  const toast = useToast();

  useEffect(() => {
    abortRef.current = false;
    const token = getToken();
    if (token) {
      void apiClient
        .listImpactAttestations(token)
        .then(setHistory)
        .catch(() => undefined);
    }
    return () => {
      abortRef.current = true;
    };
  }, []);

  function remember(next: ImpactAttestationStatus) {
    setHistory((current) => [next, ...current.filter((item) => item.id !== next.id)]);
  }

  async function generate() {
    const token = getToken();
    if (!token || busy) return;
    setBusy(true);
    setStatus(null);
    try {
      const created = await apiClient.createImpactAttestation(
        { periodStart: `${periodStart}T00:00:00.000Z`, periodEnd: `${periodEnd}T23:59:59.000Z` },
        token,
      );
      setStatus(created);
      remember(created);
      let settled = false;
      for (let attempt = 0; attempt < 90; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        if (abortRef.current) return;
        const next = await apiClient.getImpactAttestation(created.id, token);
        setStatus(next);
        remember(next);
        if (next.status === 'ready' || next.status === 'failed') {
          settled = true;
          break;
        }
      }
      if (!settled && !abortRef.current) {
        toast.show({ title: '產生逾時', description: '請稍後重新整理查看', variant: 'error' });
      }
    } catch (error) {
      toast.show({ title: '產生影響力證明失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  const metrics =
    status?.payload && typeof status.payload === 'object' && 'metrics' in status.payload
      ? (status.payload.metrics as Record<string, number>)
      : null;
  const absolute = (path: string) => new URL(path, window.location.origin).toString();

  return (
    <RoleShell>
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <header>
        <p className="text-sm font-semibold text-accent-primary">教師工具</p>
        <h1 className="mt-1 text-3xl font-bold">影響力證明</h1>
        <p className="mt-2 text-sm text-text-secondary">
          依防灌水規則統計有效課堂，產生含 Ed25519 簽章的 PDF 證明；任何人可用驗證網址核對。
        </p>
      </header>

      <GlassPanel className="space-y-4 p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-semibold">
            起始日期
            <input
              type="date"
              className="min-h-12 w-full rounded-xl border border-surface-border bg-surface-panel px-3"
              value={periodStart}
              max={periodEnd}
              onChange={(event) => setPeriodStart(event.target.value)}
            />
          </label>
          <label className="space-y-1 text-sm font-semibold">
            結束日期
            <input
              type="date"
              className="min-h-12 w-full rounded-xl border border-surface-border bg-surface-panel px-3"
              value={periodEnd}
              min={periodStart}
              max={isoDate(0)}
              onChange={(event) => setPeriodEnd(event.target.value)}
            />
          </label>
        </div>
        <Button className="min-h-12" disabled={busy} onClick={() => void generate()}>
          {busy ? '產生中…' : '產生影響力證明'}
        </Button>
        <p className="text-xs text-text-secondary">
          有效課堂：≥15 分鐘、≥5 名實際參與學生（非訪客且有課堂事件）；同教師同教案 24 小時內只計一次。每小時最多產生 3 份。
        </p>
      </GlassPanel>

      {status ? (
        <GlassPanel className="space-y-4 p-6">
          <h2 className="text-xl font-bold">
            證明狀態：{status.status === 'ready' ? '已簽章' : status.status === 'failed' ? '失敗' : '處理中'}
          </h2>
          {status.error ? <p className="text-sm text-accent-danger">{status.error}</p> : null}
          {metrics ? (
            <dl className="grid gap-3 sm:grid-cols-2">
              {[
                ['有效課堂次數', `${metrics.countedSessions} 次`],
                ['不重複學生人數', `${metrics.distinctStudents} 人`],
                ['使用教案數', `${metrics.distinctLessons} 份`],
                ['累計有效時長', `${metrics.totalMinutes} 分鐘`],
                ['跨機構 Fork 次數', `${metrics.crossOrgForks} 次`],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl border border-surface-border p-3">
                  <dt className="text-xs text-text-secondary">{label}</dt>
                  <dd className="text-lg font-bold">{value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {status.status === 'ready' ? (
            <div className="flex flex-wrap gap-3">
              <a
                className="inline-flex min-h-12 items-center rounded-xl bg-accent-primary px-4 font-semibold text-on-accent"
                href={absolute(status.downloadUrl ?? '')}
                target="_blank"
                rel="noreferrer"
              >
                下載 PDF 證明
              </a>
              <a
                className="inline-flex min-h-12 items-center rounded-xl border border-surface-border px-4 font-semibold"
                href={absolute(`/verify/impact/${status.id}`)}
                target="_blank"
                rel="noreferrer"
              >
                公開驗證頁
              </a>
            </div>
          ) : null}
        </GlassPanel>
      ) : null}

      {history.length > 0 ? (
        <GlassPanel className="space-y-3 p-6">
          <h2 className="text-xl font-bold">歷史證明</h2>
          <ul className="space-y-2">
            {history.map((item) => (
              <li
                key={item.id}
                className="flex min-h-12 flex-wrap items-center justify-between gap-2 rounded-xl border border-surface-border px-3 py-2"
              >
                <span className="text-sm">
                  {item.periodStart.slice(0, 10)} 至 {item.periodEnd.slice(0, 10)}・
                  {item.status === 'ready'
                    ? '已簽章'
                    : item.status === 'failed'
                      ? '失敗'
                      : '處理中'}
                </span>
                <span className="flex gap-3 text-sm font-semibold">
                  {item.status === 'ready' ? (
                    <a className="text-accent-primary" href={absolute(item.downloadUrl ?? '')} target="_blank" rel="noreferrer">
                      下載 PDF
                    </a>
                  ) : null}
                  <a className="text-accent-primary" href={absolute(`/verify/impact/${item.id}`)} target="_blank" rel="noreferrer">
                    公開驗證
                  </a>
                </span>
              </li>
            ))}
          </ul>
        </GlassPanel>
      ) : null}
    </div>
    </RoleShell>
  );
}
