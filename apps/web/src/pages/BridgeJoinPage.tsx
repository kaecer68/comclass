import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import { apiClient, getErrorMessage, getToken } from '../lib/api-client.js';

export function BridgeJoinPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [inviteCode, setInviteCode] = useState('');
  const [classLabel, setClassLabel] = useState('');
  const [busy, setBusy] = useState(false);

  async function joinBridge() {
    const token = getToken();
    const code = inviteCode.trim();
    if (!token || !code || busy) return;
    setBusy(true);
    try {
      const result = await apiClient.joinBridge(
        {
          inviteCode: code,
          classLabel: classLabel.trim() || undefined,
        },
        token,
      );
      sessionStorage.setItem(
        `comclass.lead.${result.sessionId}`,
        JSON.stringify({ token: result.wsToken }),
      );
      navigate(`/sessions/${result.sessionId}/lead`);
    } catch (cause) {
      toast.show({ title: '加入聯網失敗', description: getErrorMessage(cause), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main data-theme="general" className="grid min-h-screen place-items-center bg-surface-canvas p-6">
      <GlassPanel className="w-full max-w-xl rounded-3xl p-6">
        <h1 className="text-2xl font-bold text-text-primary">加入跨班共學聯網</h1>
        <p className="mt-2 text-text-secondary">
          輸入主講教師提供的聯網邀請碼，即可用本班協同教師身分加入同一堂課；最多 6 班同時共學。
        </p>
        <div className="mt-4 grid gap-3">
          <label className="grid gap-1 text-sm font-semibold">
            聯網邀請碼
            <input
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
              value={inviteCode}
              onChange={(event) => setInviteCode(event.target.value)}
              placeholder="例如 ABCD1234"
              autoComplete="off"
            />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            本班名稱（選填）
            <input
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
              value={classLabel}
              onChange={(event) => setClassLabel(event.target.value)}
              placeholder="例如 五年甲班"
            />
          </label>
          <Button
            variant="primary"
            className="min-h-12"
            disabled={!inviteCode.trim() || busy}
            onClick={() => void joinBridge()}
          >
            {busy ? '正在加入聯網…' : '加入聯網'}
          </Button>
          <Button
            variant="ghost"
            className="min-h-12"
            onClick={() => navigate('/teacher')}
          >
            返回教師工作台
          </Button>
        </div>
      </GlassPanel>
    </main>
  );
}
