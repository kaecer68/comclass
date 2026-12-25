import { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Images, Map as MapIcon, Presentation, Radio, ShieldAlert } from 'lucide-react';
import { Button, GlassPanel } from '@comclass/ui';
import type {
  CreateFieldGuestInviteResponse,
  FieldAssetItem,
  FieldGuestInvite,
  FieldGuestStreamItem,
  ProjectedRoomState,
} from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { AppIcon } from '../AppIcon.js';

function inviteUrlOf(invite: CreateFieldGuestInviteResponse): string {
  if (typeof window === 'undefined') return invite.invitePath;
  return `${window.location.origin}${invite.invitePath}`;
}

export function FieldCommandPanel({
  state,
  onSendCommand,
}: {
  state: ProjectedRoomState;
  onSendCommand: (type: string, payload: unknown) => void;
}) {
  const [taskText, setTaskText] = useState('');
  const [assets, setAssets] = useState<FieldAssetItem[]>([]);
  const [invites, setInvites] = useState<FieldGuestInvite[]>([]);
  const [guests, setGuests] = useState<FieldGuestStreamItem[]>([]);
  const [createdInvite, setCreatedInvite] = useState<CreateFieldGuestInviteResponse | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const sessionId = state.sessionId;

  const loadFieldGuestState = useCallback(() => {
    const token = getToken();
    if (!token) return;
    void apiClient
      .listFieldGuestState(sessionId, token)
      .then((data) => {
        setInvites(data.invites);
        setGuests(data.guests);
      })
      .catch(() => undefined);
  }, [sessionId]);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let cancelled = false;
    const load = () =>
      void apiClient
        .listFieldAssets(sessionId, token)
        .then((rows) => {
          if (!cancelled) setAssets(rows);
        })
        .catch(() => undefined);
    load();
    const timer = window.setInterval(load, 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [sessionId, state.version]);

  useEffect(() => {
    loadFieldGuestState();
  }, [loadFieldGuestState, state.version]);

  const waitingGuests = useMemo(() => {
    const seen = new Set<string>();
    const items: Array<{ guestId: string; guestLabel: string }> = [];
    for (const guest of guests) {
      if (guest.status !== 'waiting_preview') continue;
      seen.add(guest.guestId);
      items.push({ guestId: guest.guestId, guestLabel: guest.guestLabel });
    }
    for (const guest of state.fieldGuest?.waiting ?? []) {
      if (seen.has(guest.guestId)) continue;
      seen.add(guest.guestId);
      items.push({ guestId: guest.guestId, guestLabel: guest.guestLabel });
    }
    return items;
  }, [guests, state.fieldGuest?.waiting]);

  const approvedGuest = useMemo(() => {
    const fromList = guests.find((guest) => guest.status === 'approved_on_stage');
    if (fromList) {
      return { guestId: fromList.guestId, guestLabel: fromList.guestLabel };
    }
    const projected = state.fieldGuest?.approved;
    if (projected) {
      return {
        guestId: projected.guestId ?? guests.find((guest) => guest.guestLabel === projected.guestLabel)?.guestId,
        guestLabel: projected.guestLabel,
      };
    }
    return null;
  }, [guests, state.fieldGuest?.approved]);

  const activeInvite = createdInvite ?? invites[0] ?? null;

  async function createInvite() {
    const token = getToken();
    if (!token) return;
    setBusy('invite');
    setNotice(null);
    try {
      const created = await apiClient.createFieldGuestInvite(sessionId, {}, token);
      setCreatedInvite(created);
      setInvites((previous) => [
        {
          id: created.id,
          code: created.code,
          expiresAt: created.expiresAt,
          revokedAt: created.revokedAt,
          createdAt: created.createdAt,
        },
        ...previous.map((item) => ({ ...item, revokedAt: item.revokedAt ?? new Date().toISOString() })),
      ]);
      setNotice('已產生新的 6 碼邀請與邀請連結。');
    } catch (error) {
      setNotice(getErrorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function revokeInvite() {
    const token = getToken();
    if (!token || !activeInvite) return;
    setBusy(`revoke-${activeInvite.id}`);
    setNotice(null);
    try {
      await apiClient.revokeFieldGuestInvite(sessionId, activeInvite.id, token);
      setInvites((previous) => previous.filter((item) => item.id !== activeInvite.id));
      if (createdInvite?.id === activeInvite.id) setCreatedInvite(null);
      setNotice('已撤銷外景邀請。');
      loadFieldGuestState();
    } catch (error) {
      setNotice(getErrorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function copyInvite() {
    if (!activeInvite) return;
    const text =
      'invitePath' in activeInvite
        ? inviteUrlOf(activeInvite as CreateFieldGuestInviteResponse)
        : `${window.location.origin}/field-guest?code=${activeInvite.code}`;
    try {
      await navigator.clipboard?.writeText(text);
      setNotice('已複製邀請連結。');
    } catch {
      setNotice(text);
    }
  }

  async function approveGuest(guestId: string) {
    const token = getToken();
    if (!token) return;
    setBusy(`approve-${guestId}`);
    setNotice(null);
    try {
      const updated = await apiClient.approveFieldGuest(sessionId, guestId, token);
      setGuests((previous) => {
        const rest = previous.filter((guest) => guest.guestId !== guestId);
        return [...rest, updated];
      });
      setNotice('已核准外景投放大屏。');
      loadFieldGuestState();
    } catch (error) {
      setNotice(getErrorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function disconnectGuest() {
    const token = getToken();
    const guestId = approvedGuest?.guestId;
    if (!token || !guestId) return;
    setBusy('disconnect');
    setNotice(null);
    try {
      await apiClient.disconnectFieldGuest(sessionId, guestId, token);
      setGuests((previous) =>
        previous.map((guest) =>
          guest.guestId === guestId
            ? { ...guest, status: 'disconnected', disconnectedAt: new Date().toISOString() }
            : guest,
        ),
      );
      setNotice('已立即切斷外景直播。');
      loadFieldGuestState();
    } catch (error) {
      setNotice(getErrorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <GlassPanel className="rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">外景指揮</h2>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => onSendCommand('control.set_view', { view: 'field_stream' })}
          >
            <AppIcon icon={Images} />
            投影切換：照片牆
          </Button>
          <Button
            variant="secondary"
            onClick={() => onSendCommand('control.set_view', { view: 'field_map' })}
          >
            <AppIcon icon={MapIcon} />
            投影切換：地圖
          </Button>
          <Button
            variant="ghost"
            onClick={() => onSendCommand('control.set_view', { view: 'block' })}
          >
            <AppIcon icon={Presentation} />
            投影切換：簡報
          </Button>
          <a href={`/field/${sessionId}`} target="_blank" rel="noreferrer">
            <Button variant="ghost">開啟外景端</Button>
          </a>
        </div>
      </div>

      <section className="mt-4 grid gap-3 rounded-2xl bg-surface-panel p-3" aria-label="邀請外景直播">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-bold">邀請外景直播</h3>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={busy === 'invite'}
              onClick={() => void createInvite()}
            >
              {activeInvite ? '重新產生邀請' : '產生 6 碼邀請'}
            </Button>
            {activeInvite ? (
              <>
                <Button variant="ghost" onClick={() => void copyInvite()}>
                  <AppIcon icon={Copy} />
                  一鍵複製
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy === `revoke-${activeInvite.id}`}
                  onClick={() => void revokeInvite()}
                >
                  撤銷
                </Button>
              </>
            ) : null}
          </div>
        </div>
        {activeInvite ? (
          <div className="grid gap-2">
            <p className="text-3xl font-bold tracking-[0.3em]" data-testid="field-guest-code">
              {activeInvite.code}
            </p>
            {'invitePath' in activeInvite ? (
              <p className="break-all rounded-xl bg-surface-canvas px-3 py-2 text-sm">
                {inviteUrlOf(activeInvite as CreateFieldGuestInviteResponse)}
              </p>
            ) : (
              <p className="text-sm text-text-secondary">
                有效期限至 {new Date(activeInvite.expiresAt).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })}
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-text-secondary">
            尚未產生邀請。外景訪客可用 6 碼邀請碼或邀請連結免登入加入。
          </p>
        )}
        {notice ? (
          <p role="status" className="text-sm font-semibold text-text-secondary">
            {notice}
          </p>
        ) : null}
      </section>

      <section className="mt-4 grid gap-3" aria-label="外景預覽等待區">
        <h3 className="text-lg font-bold">外景預覽等待區（{waitingGuests.length}）</h3>
        {waitingGuests.length === 0 ? (
          <p className="text-sm text-text-secondary">目前沒有等待核准的外景訪客。</p>
        ) : (
          <div className="grid gap-2 md:grid-cols-2">
            {waitingGuests.map((guest) => (
              <article key={guest.guestId} className="grid gap-2 rounded-2xl bg-surface-panel p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold">{guest.guestLabel}</p>
                  <span className="rounded-full bg-surface-canvas px-2 py-1 text-xs font-semibold">
                    預覽等待中
                  </span>
                </div>
                <p className="text-sm text-text-secondary">僅主講教師可見，訪客尚未上大屏。</p>
                <Button
                  disabled={busy === `approve-${guest.guestId}`}
                  onClick={() => void approveGuest(guest.guestId)}
                >
                  核准投放大屏
                </Button>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="mt-4 grid gap-2 rounded-2xl bg-surface-panel p-3" aria-label="目前直播中">
        <h3 className="text-lg font-bold">目前直播中</h3>
        {approvedGuest ? (
          <div className="grid gap-2">
            <p className="flex items-center gap-2 font-bold">
              <AppIcon icon={Radio} />
              {state.projectorView === 'field_live'
                ? `${approvedGuest.guestLabel} 正在教室大屏直播`
                : `${approvedGuest.guestLabel} 已核准，目前大屏切回簡報（可再次投影）`}
            </p>
            <div className="flex flex-wrap gap-2">
              {state.projectorView === 'field_live' ? (
                <Button
                  variant="secondary"
                  aria-label="結束大屏投影"
                  onClick={() => {
                    onSendCommand('control.set_view', { view: 'block' });
                    setNotice('已結束大屏投影，外景連線保持不斷線。');
                  }}
                >
                  結束大屏投影
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  aria-label="投放大屏"
                  onClick={() => {
                    onSendCommand('control.set_view', { view: 'field_live' });
                    setNotice('已將外景重新投放到教室大屏。');
                  }}
                >
                  投放大屏
                </Button>
              )}
              <Button
                variant="ghost"
                disabled={busy === 'disconnect' || !approvedGuest.guestId}
                aria-label="移除此連線"
                onClick={() => void disconnectGuest()}
              >
                <AppIcon icon={ShieldAlert} />
                移除此連線
              </Button>
            </div>
          </div>
        ) : (
          <p className="text-sm text-text-secondary">目前沒有外景訪客直播中。</p>
        )}
      </section>

      <div className="mt-4 flex flex-wrap gap-2">
        <input
          className="min-h-12 min-w-64 flex-1 rounded-xl border border-border-subtle bg-surface-canvas px-3"
          value={taskText}
          onChange={(event) => setTaskText(event.target.value)}
          placeholder="指派外景任務（例如：拍下水生植物與棲地）"
        />
        <Button
          disabled={!taskText.trim()}
          onClick={() => {
            onSendCommand('control.assign_task', { text: taskText.trim() });
            setTaskText('');
          }}
        >
          指派任務
        </Button>
        <Button variant="ghost" onClick={() => onSendCommand('control.clear_task', {})}>
          清除任務
        </Button>
      </div>
      {state.fieldTask ? (
        <p className="mt-2 rounded-xl bg-surface-panel px-3 py-2 text-sm font-semibold">
          目前任務：{state.fieldTask.text}
        </p>
      ) : null}
      <h3 className="mt-4 text-lg font-bold">外景照片牆（{assets.length} 筆就緒）</h3>
      <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4">
        {assets.map((asset) => (
          <figure key={asset.assetId} className="rounded-xl bg-surface-panel p-2">
            {asset.downloadUrl && asset.mimeType.startsWith('image/') ? (
              <img
                src={asset.downloadUrl}
                alt={asset.caption ?? '外景素材'}
                className="h-32 w-full rounded-lg object-cover"
              />
            ) : asset.downloadUrl && asset.mimeType.startsWith('audio/') ? (
              <audio src={asset.downloadUrl} controls className="w-full rounded-lg" />
            ) : (
              <video src={asset.downloadUrl ?? undefined} controls className="h-32 w-full rounded-lg" />
            )}
            <figcaption className="mt-1 text-sm text-text-secondary">
              {asset.caption ?? asset.mimeType}
              {asset.lat !== null && asset.lng !== null
                ? ` · ${asset.lat.toFixed(3)}, ${asset.lng.toFixed(3)}`
                : ''}
            </figcaption>
          </figure>
        ))}
      </div>
    </GlassPanel>
  );
}
