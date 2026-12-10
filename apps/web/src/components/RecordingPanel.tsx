import { useCallback, useEffect, useState } from 'react';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { VideoRecording } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../lib/api-client.js';

const STATUS_LABELS: Record<VideoRecording['status'], string> = {
  requested: '準備中',
  recording: '錄影中',
  processing: '處理中',
  ready: '可播放',
  failed: '失敗',
  withdrawn: '已撤回',
  deleted: '已刪除',
};

interface RecordingPanelProps {
  sessionId: string;
  sessionStatus: string;
}

export function RecordingPanel({ sessionId, sessionStatus }: RecordingPanelProps) {
  const toast = useToast();
  const [recordings, setRecordings] = useState<VideoRecording[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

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
      toast.show({ title: '更新發佈失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  async function withdraw(recording: VideoRecording) {
    if (!window.confirm('撤回後學生立即無法播放，並會刪除線上檔案。確定？')) return;
    const token = getToken();
    if (!token) return;
    setBusyId(recording.id);
    try {
      const receipt = await apiClient.withdrawRecording(recording.id, token);
      toast.show({
        title: receipt.status === 'deleted' ? '已撤回並刪除' : '已撤回，刪除待重試',
        variant: receipt.status === 'deleted' ? 'success' : 'error',
      });
      await load();
    } catch (error) {
      toast.show({ title: '撤回失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  const active = recordings.find(
    (recording) => recording.status === 'recording' || recording.status === 'requested',
  );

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
              停止錄影
            </Button>
          ) : (
            <Button className="min-h-12" disabled={busyId === 'start'} onClick={() => void start()}>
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
                    ? ` · ${recording.publishedSchool ? '校內可播放' : '已關閉'}`
                    : ''}
                </p>
                {recording.error ? <p className="text-xs text-danger">{recording.error}</p> : null}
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
                {recording.status !== 'withdrawn' && recording.status !== 'deleted' ? (
                  <Button
                    variant="ghost"
                    className="min-h-12"
                    disabled={busyId === recording.id}
                    onClick={() => void withdraw(recording)}
                  >
                    撤回
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        ))}
      </div>
    </GlassPanel>
  );
}
