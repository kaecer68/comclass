import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import { apiClient, getErrorMessage } from '../lib/api-client.js';
import { useAuth } from '../lib/auth-context.js';

const WAITING_POLL_MS = 2000;

type JoinPhase = 'idle' | 'joining' | 'waiting' | 'admitted' | 'rejected' | 'error';

/**
 * 學生遠距加入頁：/?token= 一次性邀請 → 進入等候室 → 核准後取得課堂 wsToken。
 * 邀請 token 只從網址讀取，不寫入 console 或其他儲存位置。
 */
export function RemoteJoinPage() {
  const [searchParams] = useSearchParams();
  const inviteToken = searchParams.get('token') ?? '';
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [phase, setPhase] = useState<JoinPhase>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const waitingIdRef = useRef<string | null>(null);
  const joinedRef = useRef(false);
  const pollFailureRef = useRef(0);

  const returnTo = `/remote/join${searchParams.toString() ? `?${searchParams.toString()}` : ''}`;

  const join = useCallback(async () => {
    if (!inviteToken || joinedRef.current) return;
    joinedRef.current = true;
    setPhase('joining');
    setBusy(true);
    try {
      const result = await apiClient.joinRemote(inviteToken);
      waitingIdRef.current = result.waitingId;
      if (result.status === 'rejected') {
        setPhase('rejected');
        setMessage('教師已拒絕您的遠距參與申請。');
        return;
      }
      setPhase('waiting');
      setMessage(
        result.status === 'admitted'
          ? '已核准，正在重新進入課堂…'
          : '已送出遠距參與申請，等待教師核准。',
      );
    } catch (error) {
      setPhase('error');
      setMessage(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }, [inviteToken]);

  useEffect(() => {
    if (loading) return;
    if (!user) return;
    if (user.role !== 'student') return;
    void join();
  }, [join, loading, user]);

  // 等候室每 2 秒輪詢一次；核准後把 wsToken 存入既有 student session slot 並跳堂。
  useEffect(() => {
    if (phase !== 'waiting') return;
    let cancelled = false;
    const poll = () => {
      const waitingId = waitingIdRef.current;
      if (!waitingId) return;
      void apiClient
        .getRemoteWaiting(waitingId)
        .then((detail) => {
          if (cancelled) return;
          pollFailureRef.current = 0;
          if (detail.status === 'admitted') {
            if (!detail.wsToken) {
              setPhase('error');
              setMessage('教師已核准，但系統無法取得課堂連線憑證，請重新整理頁面後再試一次。');
              return;
            }
            setPhase('admitted');
            setMessage('教師已核准您的遠距參與，正在進入課堂…');
            sessionStorage.setItem(
              `comclass.student.${detail.sessionId}`,
              JSON.stringify({ sessionId: detail.sessionId, token: detail.wsToken, remote: true }),
            );
            navigate(`/sessions/${detail.sessionId}/student`, { replace: true });
          } else if (detail.status === 'rejected') {
            setPhase('rejected');
            setMessage('教師已拒絕您的遠距參與申請。');
          }
        })
        .catch((error) => {
          if (cancelled) return;
          pollFailureRef.current += 1;
          if (pollFailureRef.current >= 5) {
            setPhase('error');
            setMessage('無法取得等候狀態，請確認網路後重新整理頁面。');
            return;
          }
          if (pollFailureRef.current === 1) {
            toast.show({
              title: '等候狀態更新失敗',
              description: getErrorMessage(error),
              variant: 'error',
            });
          }
        });
    };
    poll();
    const timer = window.setInterval(poll, WAITING_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [navigate, phase, toast]);

  if (!inviteToken) {
    return (
      <main className="grid min-h-screen place-items-center bg-surface-canvas p-4">
        <GlassPanel className="w-full max-w-lg rounded-3xl p-6">
          <h1 className="text-2xl font-bold">遠距參與連結不完整</h1>
          <p className="mt-2 text-text-secondary">
            這個連結缺少邀請碼，請向授課教師索取新的遠距參與連結。
          </p>
        </GlassPanel>
      </main>
    );
  }

  if (loading) {
    return (
      <main className="grid min-h-screen place-items-center bg-surface-canvas p-4">
        <GlassPanel className="w-full max-w-lg rounded-3xl p-6">正在確認您的登入狀態…</GlassPanel>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="grid min-h-screen place-items-center bg-surface-canvas p-4">
        <GlassPanel className="w-full max-w-lg rounded-3xl p-6">
          <h1 className="text-2xl font-bold">請先以學生帳號登入</h1>
          <p className="mt-2 text-text-secondary">
            遠距參與需要先確認您的學生身分，登入後會自動回到這個邀請連結。
          </p>
          <Link
            className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-accent-primary px-5 font-semibold text-on-accent"
            to={`/login?role=student&returnTo=${encodeURIComponent(returnTo)}`}
          >
            前往學生登入
          </Link>
        </GlassPanel>
      </main>
    );
  }

  if (user.role !== 'student') {
    return (
      <main className="grid min-h-screen place-items-center bg-surface-canvas p-4">
        <GlassPanel className="w-full max-w-lg rounded-3xl p-6">
          <h1 className="text-2xl font-bold">此連結僅限學生帳號使用</h1>
          <p className="mt-2 text-text-secondary">
            目前登入的是教師帳號，請改用學生帳號登入後再開啟邀請連結。
          </p>
        </GlassPanel>
      </main>
    );
  }

  return (
    <main className="grid min-h-screen place-items-center bg-surface-canvas p-4">
      <GlassPanel className="w-full max-w-lg rounded-3xl p-6">
        <h1 className="text-2xl font-bold">遠距參與</h1>
        <p aria-live="polite" className="mt-2 text-text-secondary">
          {message ?? '正在送出遠距參與申請…'}
        </p>
        {phase === 'waiting' ? (
          <p className="mt-1 text-sm text-text-secondary">等候中，教師核准後會自動進入課堂。</p>
        ) : null}
        {phase === 'error' ? (
          <Button
            className="mt-4"
            onClick={() => {
              pollFailureRef.current = 0;
              if (waitingIdRef.current) {
                setPhase('waiting');
                setMessage('已恢復等候狀態，教師核准後會自動進入課堂。');
                return;
              }
              joinedRef.current = false;
              void join();
            }}
          >
            重新嘗試
          </Button>
        ) : null}
        {phase === 'rejected' ? (
          <p className="mt-4 text-sm text-text-secondary">
            如有疑問，請直接聯絡授課教師。
          </p>
        ) : null}
        {busy ? <p className="mt-3 text-sm text-text-secondary">處理中…</p> : null}
      </GlassPanel>
    </main>
  );
}
