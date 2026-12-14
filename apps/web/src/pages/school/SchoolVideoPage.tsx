import { useEffect, useState } from 'react';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { OrgVideoPolicy } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';

export function SchoolVideoPage() {
  const toast = useToast();
  const [policy, setPolicy] = useState<OrgVideoPolicy | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let active = true;
    void apiClient
      .getVideoPolicy(token)
      .then((result) => {
        if (active) setPolicy(result.policy);
      })
      .catch((cause) => {
        if (active) setError(getErrorMessage(cause));
      });
    return () => {
      active = false;
    };
  }, []);

  async function save() {
    const token = getToken();
    if (!token || !policy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await apiClient.updateVideoPolicy(
        {
          recordingDefault: policy.recordingDefault,
          recordingRetentionDays: policy.recordingRetentionDays,
          storageTarget: policy.storageTarget,
          hubPublishMode: policy.hubPublishMode,
        },
        token,
      );
      setPolicy(result.policy);
      toast.show({ title: '影音政策已儲存', variant: 'success' });
    } catch (cause) {
      setError(getErrorMessage(cause));
      toast.show({ title: '儲存失敗', description: getErrorMessage(cause), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <RoleShell>
      <div className="grid gap-4">
        <GlassPanel className="rounded-3xl p-6">
          <p className="text-sm font-bold text-accent-primary">學校工作台</p>
          <h1 className="mt-1 text-3xl font-bold">影音與錄影政策</h1>
          <p className="mt-2 text-sm text-text-secondary">
            平台初始預設關閉錄影。學校開啟後，教師可在進行中的課堂開始錄影；校內預設可播放，教師可逐件關閉或撤回。
          </p>
          {error ? <p className="mt-2 text-sm text-accent-danger">{error}</p> : null}
        </GlassPanel>

        {policy ? (
          <GlassPanel className="rounded-2xl p-5">
            <div className="grid gap-4 md:grid-cols-2">
              <label className="grid gap-1 text-sm">
                <span className="font-semibold">課堂錄影預設</span>
                <select
                  className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                  value={policy.recordingDefault}
                  onChange={(event) =>
                    setPolicy({
                      ...policy,
                      recordingDefault: event.target.value as OrgVideoPolicy['recordingDefault'],
                    })
                  }
                >
                  <option value="off">關閉（教師不可錄影）</option>
                  <option value="on">開啟（教師可錄影）</option>
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-semibold">保留天數</span>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                  value={policy.recordingRetentionDays}
                  onChange={(event) =>
                    setPolicy({
                      ...policy,
                      recordingRetentionDays: Number(event.target.value),
                    })
                  }
                />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-semibold">儲存位置</span>
                <select
                  className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                  value={policy.storageTarget}
                  onChange={(event) =>
                    setPolicy({
                      ...policy,
                      storageTarget: event.target.value as OrgVideoPolicy['storageTarget'],
                    })
                  }
                >
                  <option value="platform">平台儲存</option>
                  <option value="byos">學校自有儲存（M9A）</option>
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-semibold">Hub 發佈模式（M8 尚未生效）</span>
                <select
                  className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                  disabled
                  value={policy.hubPublishMode}
                  onChange={(event) =>
                    setPolicy({
                      ...policy,
                      hubPublishMode: event.target.value as OrgVideoPolicy['hubPublishMode'],
                    })
                  }
                >
                  <option value="teacher_decides">教師自主決定</option>
                  <option value="all_open">預設全開</option>
                  <option value="all_closed">全部關閉</option>
                  <option value="custom">依機構規則</option>
                </select>
              </label>
            </div>
            <p className="mt-4 rounded-xl bg-surface-panel px-3 py-2 text-sm text-text-secondary">
              校內發佈：預設全開；教師可逐件關閉。Hub 發佈與旁聽將於 M8 啟用；目前設定僅保存，不會對外發佈。
            </p>
            <div className="mt-4 flex justify-end">
              <Button className="min-h-12" disabled={busy} onClick={() => void save()}>
                儲存政策
              </Button>
            </div>
          </GlassPanel>
        ) : (
          <GlassPanel className="rounded-2xl p-6">
            <p className="text-sm text-text-secondary">載入政策中…</p>
          </GlassPanel>
        )}
      </div>
    </RoleShell>
  );
}
