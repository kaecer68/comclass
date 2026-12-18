import { useEffect, useState } from 'react';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import { HubShell, useHubAuth } from '../../components/hub/HubShell.js';
import { hubApi } from '../../lib/hub-api-client.js';

function HubAdminPageContent() {
  const toast = useToast();
  const { user, loading: authLoading, openAuth } = useHubAuth();
  const [cases, setCases] = useState<Array<Record<string, unknown>>>([]);
  const [applications, setApplications] = useState<Array<Record<string, unknown>>>([]);
  const [counterDetails, setCounterDetails] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const allowed = user?.role === 'admin' || user?.role === 'moderator';

  async function load() {
    if (!allowed) return;
    setLoading(true);
    try {
      const [caseResult, applicationResult] = await Promise.all([
        hubApi.listTakedownCases(),
        hubApi.listPartnerApplications(),
      ]);
      setCases(caseResult.cases ?? []);
      setApplications(applicationResult.applications ?? []);
    } catch (cause) {
      toast.show({ title: '後台載入失敗', description: cause instanceof Error ? cause.message : '請稍後再試', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [user?.id, user?.role]);

  async function takeDown(id: string) {
    try {
      const result = await hubApi.takeDownCase(id);
      const author = result.author as { infringementStrikes?: number; publishingSuspended?: boolean } | undefined;
      setMessage(
        author
          ? `已取下；作者累計取下 ${author.infringementStrikes ?? 0} 次${author.publishingSuspended ? '，已凍結公開發佈' : ''}`
          : '已取下',
      );
      await load();
    } catch (cause) {
      toast.show({ title: '取下失敗', description: cause instanceof Error ? cause.message : '請稍後再試', variant: 'error' });
    }
  }

  async function counterNotice(id: string) {
    const detail = (counterDetails[id] ?? '').trim() || '已收到作者反通知';
    try {
      await hubApi.counterNotice(id, { counterDetail: detail });
      toast.show({ title: '已登記反通知', variant: 'success' });
      await load();
    } catch (cause) {
      toast.show({ title: '登記失敗', description: cause instanceof Error ? cause.message : '請稍後再試', variant: 'error' });
    }
  }

  if (authLoading) {
    return (
      <>
        <p className="text-text-secondary">後台載入中…</p>
      </>
    );
  }

  if (!user) {
    return (
      <>
        <GlassPanel className="mx-auto max-w-xl rounded-3xl p-8 text-center">
          <h1 className="text-2xl font-bold">平台內容把關後台</h1>
          <p className="mt-2 text-body text-text-secondary">請先登入具把關權限的帳號。</p>
          <Button variant="primary" className="mt-4 min-h-12" onClick={() => openAuth('login')}>
            登入
          </Button>
        </GlassPanel>
      </>
    );
  }

  if (!allowed) {
    return (
      <>
        <GlassPanel className="mx-auto max-w-xl rounded-3xl p-8 text-center">
          <h1 className="text-2xl font-bold">沒有後台權限</h1>
          <p className="mt-2 text-body text-text-secondary">這個頁面僅供平台內容把關人員使用。</p>
        </GlassPanel>
      </>
    );
  }

  return (
    <>
      <div className="grid gap-6">
        <div>
          <h1 className="text-3xl font-bold">平台內容把關後台</h1>
          <p className="mt-2 text-body text-text-secondary">
            處理內容檢舉、登記反通知與共創聯盟申請；同一案件重複取下會被系統阻擋，作者累計 3 次取下會凍結公開發佈。
          </p>
        </div>
        {message ? (
          <p role="status" className="rounded-xl bg-accent-lock-soft p-3 font-semibold text-text-primary">{message}</p>
        ) : null}
        {loading ? <p className="text-text-secondary">載入中…</p> : null}

        <GlassPanel className="rounded-2xl p-4">
          <h2 className="text-xl font-bold">內容檢舉案件</h2>
          <div className="mt-3 grid gap-3">
            {cases.length === 0 ? <p className="text-body text-text-secondary">目前沒有案件。</p> : null}
            {cases.map((item) => {
              const id = String(item.id);
              const status = String(item.status ?? 'open');
              return (
                <div key={id} className="grid gap-2 rounded-xl bg-surface-panel p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-text-primary">
                      {String(item.caseType ?? '')}・資源 {String(item.resourceId ?? '').slice(0, 8)}…
                    </p>
                    <span className="rounded-full bg-surface-elevated px-3 py-1 text-xs font-semibold text-text-secondary">
                      {status}
                    </span>
                  </div>
                  <p className="text-sm text-text-secondary">{String(item.claimDetail ?? '')}</p>
                  <p className="text-xs text-text-secondary">
                    檢舉人：{String(item.reporterName ?? '')}（{String(item.reporterEmail ?? '')}）
                  </p>
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
                    <input
                      className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                      value={counterDetails[id] ?? ''}
                      onChange={(event) => setCounterDetails((current) => ({ ...current, [id]: event.target.value }))}
                      placeholder="反通知說明（選填）"
                      aria-label="反通知說明"
                    />
                    <Button variant="danger" className="min-h-12" disabled={status === 'taken_down'} onClick={() => void takeDown(id)}>
                      立即取下
                    </Button>
                    <Button variant="secondary" className="min-h-12" onClick={() => void counterNotice(id)}>
                      登記反通知
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </GlassPanel>

        <GlassPanel className="rounded-2xl p-4">
          <h2 className="text-xl font-bold">共創聯盟申請</h2>
          <div className="mt-3 grid gap-2">
            {applications.length === 0 ? <p className="text-body text-text-secondary">目前沒有申請。</p> : null}
            {applications.map((item) => (
              <div key={String(item.id)} className="rounded-xl bg-surface-panel p-3">
                <p className="font-bold text-text-primary">
                  {String(item.orgName ?? '')}・{String(item.partnerType ?? '')}
                </p>
                <p className="mt-1 text-sm text-text-secondary">
                  {String(item.contactName ?? '')}（{String(item.contactEmail ?? '')}）・{String(item.status ?? 'pending')}
                </p>
              </div>
            ))}
          </div>
        </GlassPanel>
      </div>
    </>
  );
}
export function HubAdminPage() {
  return (
    <HubShell>
      <HubAdminPageContent />
    </HubShell>
  );
}
