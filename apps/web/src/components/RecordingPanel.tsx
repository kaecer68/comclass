import { useCallback, useEffect, useRef, useState } from 'react';
import { Captions, Circle, RotateCcw, Square, Trash2 } from 'lucide-react';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { VideoRecording } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../lib/api-client.js';
import { AppIcon } from './AppIcon.js';
import { RecordingRemixModal } from './RecordingRemixModal.js';

const STATUS_LABELS: Record<VideoRecording['status'], string> = {
  requested: '準備中',
  recording: '錄影中',
  processing: '處理中',
  ready: '可播放',
  failed: '失敗',
  withdrawn: '已撤回',
  deleted: '已刪除',
};

const CAPTION_LABELS: Record<VideoRecording['captionsStatus'], string> = {
  pending: '待產生',
  processing: '產生中',
  ready: '已就緒',
  failed: '失敗',
};

interface RecordingPanelProps {
  sessionId: string;
  sessionStatus: string;
  /**
   * 錄影狀態改變時回報（教師端的視訊控制列快捷鈕使用）。
   * 只回報後端真的給的狀態，不自行猜測。
   */
  onStatusChange?: (status: { active: boolean; startedAt: number | null }) => void;
}

export function RecordingPanel({
  sessionId,
  sessionStatus,
  onStatusChange,
}: RecordingPanelProps) {
  const toast = useToast();
  const [recordings, setRecordings] = useState<VideoRecording[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [captionTarget, setCaptionTarget] = useState<VideoRecording | null>(null);
  const [captionText, setCaptionText] = useState('');
  const [captionStatus, setCaptionStatus] = useState<string | null>(null);
  const [captionError, setCaptionError] = useState<string | null>(null);
  /** 撤回錄影的二次確認（內嵌 alertdialog，不用 window.confirm）。 */
  const [withdrawTarget, setWithdrawTarget] = useState<VideoRecording | null>(null);
  const [remixTarget, setRemixTarget] = useState<VideoRecording | null>(null);
  const withdrawConfirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (withdrawTarget) withdrawConfirmRef.current?.focus();
  }, [withdrawTarget]);

  useEffect(() => {
    if (!withdrawTarget) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setWithdrawTarget(null);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [withdrawTarget]);

  const load = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    try {
      const result = await apiClient.listSessionRecordings(sessionId, token);
      setRecordings(result.recordings);
    } catch (error) {
      toast.show({ title: '載入錄影失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [sessionId, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (sessionStatus !== 'live' && sessionStatus !== 'paused') return;
    const timer = setInterval(() => void load(), 10_000);
    return () => clearInterval(timer);
  }, [sessionStatus, load]);

  async function start() {
    const token = getToken();
    if (!token) return;
    setBusyId('start');
    try {
      await apiClient.startSessionRecording(sessionId, undefined, token);
      toast.show({ title: '已開始錄影', variant: 'success' });
      await load();
    } catch (error) {
      toast.show({ title: '無法開始錄影', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  async function stop(recording: VideoRecording) {
    const token = getToken();
    if (!token) return;
    setBusyId(recording.id);
    try {
      await apiClient.stopRecording(recording.id, token);
      toast.show({ title: '已停止錄影，處理中', variant: 'success' });
      await load();
    } catch (error) {
      toast.show({ title: '停止錄影失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  async function togglePublish(recording: VideoRecording) {
    const token = getToken();
    if (!token) return;
    setBusyId(recording.id);
    try {
      await apiClient.updateRecording(
        recording.id,
        { publishedSchool: !recording.publishedSchool },
        token,
      );
      await load();
    } catch (error) {
      toast.show({ title: '更新發布失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  async function withdraw(recording: VideoRecording) {
    const token = getToken();
    if (!token) return;
    setBusyId(recording.id);
    try {
      const receipt = await apiClient.withdrawRecording(recording.id, token);
      toast.show({
        title: receipt.status === 'deleted' ? '已撤回並刪除' : '已撤回，24 小時內完成刪除',
        variant: 'success',
      });
      setWithdrawTarget(null);
      await load();
    } catch (error) {
      toast.show({ title: '撤回失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  async function retryDelete(recording: VideoRecording) {
    const token = getToken();
    if (!token) return;
    setBusyId(recording.id);
    try {
      await apiClient.retryRecordingDeletion(recording.id, token);
      toast.show({ title: '已重新排入刪除佇列', variant: 'success' });
    } catch (error) {
      toast.show({ title: '重試刪除失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  async function openCaption(recording: VideoRecording) {
    const token = getToken();
    if (!token) return;
    setBusyId(recording.id);
    try {
      const source = await apiClient.getRecordingCaptionSource(recording.id, 'zh-TW', token);
      setCaptionTarget(recording);
      setCaptionText(source.vtt ?? '');
      setCaptionStatus(source.status);
      setCaptionError(source.error);
    } catch (error) {
      toast.show({ title: '載入字幕失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  async function saveCaption() {
    if (!captionTarget) return;
    const token = getToken();
    if (!token) return;
    setBusyId(captionTarget.id);
    try {
      await apiClient.updateRecordingCaption(captionTarget.id, 'zh-TW', captionText, token);
      toast.show({ title: '字幕已儲存', variant: 'success' });
      setCaptionTarget(null);
      await load();
    } catch (error) {
      toast.show({ title: '儲存字幕失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  const active = recordings.find(
    (recording) => recording.status === 'recording' || recording.status === 'requested',
  );

  const statusCallbackRef = useRef(onStatusChange);
  statusCallbackRef.current = onStatusChange;

  useEffect(() => {
    statusCallbackRef.current?.({
      active: Boolean(active),
      startedAt: active ? Date.parse(active.createdAt) : null,
    });
  }, [active?.id, active?.createdAt]);

  return (
    <GlassPanel className="rounded-2xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">課堂錄影</h2>
        {sessionStatus === 'live' || sessionStatus === 'paused' ? (
          active ? (
            <Button
              variant="danger"
              className="min-h-12"
              disabled={busyId === active.id || active.status === 'requested'}
              onClick={() => void stop(active)}
            >
              <AppIcon icon={Square} />
              停止錄影
            </Button>
          ) : (
            <Button className="min-h-12" disabled={busyId === 'start'} onClick={() => void start()}>
              <AppIcon icon={Circle} />
              開始錄影
            </Button>
          )
        ) : null}
      </div>
      <p className="mt-2 text-sm text-text-secondary">
        錄影與字幕處理完成後，校內預設可播放；老師可逐件關閉或撤回。
      </p>
      {loading ? <p className="mt-3 text-sm text-text-secondary">載入中…</p> : null}
      {!loading && recordings.length === 0 ? (
        <p className="mt-3 text-sm text-text-secondary">尚無錄影。</p>
      ) : null}
      <div className="mt-3 grid gap-2">
        {recordings.map((recording) => (
          <div key={recording.id} className="rounded-xl bg-surface-panel px-3 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold">{recording.title}</p>
                <p className="text-sm text-text-secondary">
                  {STATUS_LABELS[recording.status]}
                  {recording.durationSeconds > 0
                    ? ` · ${Math.round(recording.durationSeconds / 60)} 分鐘`
                    : ''}
                  {recording.status === 'ready'
                    ? ` · ${recording.publishedSchool ? '校內可播放' : '已關閉'} · 字幕${CAPTION_LABELS[recording.captionsStatus]}`
                    : ''}
                </p>
                {recording.error ? <p className="text-xs text-accent-danger">{recording.error}</p> : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {recording.status === 'ready' ? (
                  <Button
                    variant="secondary"
                    className="min-h-12"
                    disabled={busyId === recording.id}
                    onClick={() => void togglePublish(recording)}
                  >
                    {recording.publishedSchool ? '關閉播放' : '開放播放'}
                  </Button>
                ) : null}
                {recording.status === 'ready' ? (
                  <Button
                    variant="secondary"
                    className="min-h-12"
                    onClick={() => setRemixTarget(recording)}
                  >
                    二度編排／轉存互動課
                  </Button>
                ) : null}
                {recording.status === 'ready' ? (
                  <Button
                    variant="ghost"
                    className="min-h-12"
                    disabled={busyId === recording.id}
                    onClick={() => void openCaption(recording)}
                  >
                    <AppIcon icon={Captions} />
                    編輯字幕（繁體中文）
                  </Button>
                ) : null}
                {recording.status !== 'withdrawn' && recording.status !== 'deleted' ? (
                  <Button
                    variant="ghost"
                    className="min-h-12"
                    disabled={busyId === recording.id}
                    onClick={() => setWithdrawTarget(recording)}
                  >
                    <AppIcon icon={Trash2} />
                    撤回
                  </Button>
                ) : null}
                {recording.status === 'withdrawn' ? (
                  <Button
                    variant="ghost"
                    className="min-h-12"
                    disabled={busyId === recording.id}
                    onClick={() => void retryDelete(recording)}
                  >
                    <AppIcon icon={RotateCcw} />
                    重試刪除
                  </Button>
                ) : null}
              </div>
            </div>
            {withdrawTarget?.id === recording.id ? (
              <div
                role="alertdialog"
                aria-label="確認撤回錄影"
                className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-subtle bg-surface-panel p-3"
              >
                <p className="text-sm font-semibold text-text-primary">
                  撤回後學生立即無法播放，並會刪除線上檔案。確定要撤回這支錄影嗎？
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="ghost"
                    className="min-h-12"
                    onClick={() => setWithdrawTarget(null)}
                  >
                    取消
                  </Button>
                  <Button
                    variant="danger"
                    className="min-h-12"
                    ref={withdrawConfirmRef}
                    disabled={busyId === recording.id}
                    onClick={() => void withdraw(recording)}
                  >
                    確定撤回
                  </Button>
                </div>
              </div>
            ) : null}
            {captionTarget?.id === recording.id ? (
              <div className="mt-3 rounded-xl border border-border-subtle bg-surface-panel p-3">
                <p className="text-sm font-semibold">
                  編輯字幕（繁體中文）
                  {captionStatus
                    ? ` · ${CAPTION_LABELS[captionStatus as VideoRecording['captionsStatus']]}`
                    : ''}
                </p>
                {captionError ? <p className="text-xs text-accent-danger">{captionError}</p> : null}
                <textarea
                  className="mt-2 min-h-48 w-full rounded-lg border border-border-subtle bg-surface-canvas p-3 font-mono text-sm"
                  value={captionText}
                  onChange={(event) => setCaptionText(event.target.value)}
                  placeholder={'WEBVTT\n\n00:00:00.000 --> 00:00:04.000\n字幕文字'}
                  spellCheck={false}
                />
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button
                    className="min-h-12"
                    disabled={busyId === recording.id || !captionText.trim()}
                    onClick={() => void saveCaption()}
                  >
                    儲存字幕
                  </Button>
                  <Button
                    variant="ghost"
                    className="min-h-12"
                    onClick={() => setCaptionTarget(null)}
                  >
                    取消
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        ))}
      </div>
      <RecordingRemixModal
        open={remixTarget !== null}
        recording={remixTarget}
        onClose={() => setRemixTarget(null)}
      />
    </GlassPanel>
  );
}
