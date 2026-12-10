import { useEffect, useState } from 'react';
import { GlassPanel } from '@comclass/ui';

interface VerificationData {
  attestationId: string;
  payload: {
    teacher: string;
    organization: string;
    issuedAt: string;
    period: { start: string; end: string };
    metrics: Record<string, number>;
  };
  signature: string;
  publicKey: string;
  pdfSha256: string;
  algorithm: 'Ed25519';
  canonicalization: string;
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

type SignatureState = 'checking' | 'pass' | 'fail' | 'unavailable';

export function ImpactVerifyPage({ id }: { id: string }) {
  const [data, setData] = useState<VerificationData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signatureState, setSignatureState] = useState<SignatureState>('checking');

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`/api/v1/impact/attestations/${id}/verify`);
        if (!response.ok) {
          if (!cancelled) setError(response.status === 404 ? '找不到可驗證的證明' : '取得驗證資料失敗');
          return;
        }
        const body = (await response.json()) as VerificationData;
        if (cancelled) return;
        setData(body);
        try {
          const subtle = globalThis.crypto?.subtle;
          if (!subtle) throw new Error('no subtle');
          // 部分 TS DOM lib 尚未納入 Ed25519 型別；執行期由瀏覽器支援度決定
          const key = await subtle.importKey(
            'spki',
            base64ToBytes(body.publicKey) as unknown as BufferSource,
            { name: 'Ed25519' } as unknown as AlgorithmIdentifier,
            false,
            ['verify'],
          );
          const ok = await subtle.verify(
            'Ed25519' as unknown as AlgorithmIdentifier,
            key,
            base64ToBytes(body.signature) as unknown as BufferSource,
            new TextEncoder().encode(stableStringify(body.payload)) as unknown as BufferSource,
          );
          if (!cancelled) setSignatureState(ok ? 'pass' : 'fail');
        } catch {
          if (!cancelled) setSignatureState('unavailable');
        }
      } catch {
        if (!cancelled) setError('網路錯誤，請稍後再試');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  const metrics = data?.payload.metrics;

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-10">
      <header>
        <p className="text-sm font-semibold text-accent-primary">ComClass 公開驗證</p>
        <h1 className="mt-1 text-3xl font-bold">數位教案共創與影響力證明</h1>
        <p className="mt-2 text-sm text-text-secondary">
          本頁免登入。簽章以 Ed25519 驗證，PDF 可下載後比對 SHA-256。
        </p>
      </header>

      {error ? (
        <GlassPanel className="p-6">
          <p className="font-semibold text-accent-danger">{error}</p>
        </GlassPanel>
      ) : null}

      {data ? (
        <>
          <GlassPanel className="space-y-4 p-6">
            <div className="flex flex-wrap items-center gap-3">
              <span className="rounded-full bg-surface-panel px-3 py-1 text-sm font-semibold">
                Ed25519 簽章：
                {signatureState === 'pass'
                  ? '通過'
                  : signatureState === 'fail'
                    ? '失敗'
                    : signatureState === 'unavailable'
                      ? '此瀏覽器未支援，請用下方工具驗證'
                      : '驗證中…'}
              </span>
              {signatureState === 'pass' ? (
                <span className="text-sm font-semibold text-accent-success">已驗證</span>
              ) : null}
            </div>
            <dl className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-surface-border p-3">
                <dt className="text-xs text-text-secondary">教師</dt>
                <dd className="font-bold">{data.payload.teacher}</dd>
              </div>
              <div className="rounded-xl border border-surface-border p-3">
                <dt className="text-xs text-text-secondary">機構</dt>
                <dd className="font-bold">{data.payload.organization}</dd>
              </div>
              <div className="rounded-xl border border-surface-border p-3">
                <dt className="text-xs text-text-secondary">證明期間</dt>
                <dd className="font-bold">
                  {data.payload.period.start.slice(0, 10)} 至 {data.payload.period.end.slice(0, 10)}
                </dd>
              </div>
              <div className="rounded-xl border border-surface-border p-3">
                <dt className="text-xs text-text-secondary">簽章時間</dt>
                <dd className="font-bold">{data.payload.issuedAt.slice(0, 19)}</dd>
              </div>
            </dl>
            {metrics ? (
              <dl className="grid gap-3 sm:grid-cols-2">
                {[
                  ['有效課堂次數', `${metrics.countedSessions ?? 0} 次`],
                  ['不重複學生人數', `${metrics.distinctStudents ?? 0} 人`],
                  ['使用教案數', `${metrics.distinctLessons ?? 0} 份`],
                  ['累計有效時長', `${metrics.totalMinutes ?? 0} 分鐘`],
                  ['跨機構 Fork 次數', `${metrics.crossOrgForks ?? 0} 次`],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl border border-surface-border p-3">
                    <dt className="text-xs text-text-secondary">{label}</dt>
                    <dd className="text-lg font-bold">{value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            <div className="flex flex-wrap gap-3">
              <a
                className="inline-flex min-h-12 items-center rounded-xl bg-accent-primary px-4 font-semibold text-on-accent"
                href={`/api/v1/impact/attestations/${data.attestationId}/pdf`}
                target="_blank"
                rel="noreferrer"
              >
                下載 PDF 證明
              </a>
            </div>
          </GlassPanel>

          <GlassPanel className="space-y-2 p-6 text-xs">
            <p className="font-semibold">PDF SHA-256</p>
            <code className="block break-all font-mono">{data.pdfSha256}</code>
            <p className="font-semibold">Ed25519 公開金鑰（SPKI, base64）</p>
            <code className="block break-all font-mono">{data.publicKey}</code>
            <p className="font-semibold">簽章值（base64）</p>
            <code className="block break-all font-mono">{data.signature}</code>
            <p className="text-text-secondary">
              簽章對象：{data.canonicalization}
              也可用 `node scripts/verify-impact.mjs {data.attestationId} {'<pdf-path>'}` 離線驗證。
            </p>
          </GlassPanel>
        </>
      ) : null}
    </main>
  );
}
