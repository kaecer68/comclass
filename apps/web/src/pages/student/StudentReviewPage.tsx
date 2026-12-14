import { useEffect, useState } from 'react';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { MakeupAssignment, VideoRecording } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';
import { VideoPlayer } from '../../components/VideoPlayer.js';

const STATUS_LABELS: Record<MakeupAssignment['status'], string> = {
  assigned: '待補課',
  watched: '觀看中',
  completed: '已完成',
};

export function StudentReviewPage() {
  const toast = useToast();
  const [recordings, setRecordings] = useState<VideoRecording[]>([]);
  const [makeup, setMakeup] = useState<MakeupAssignment[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let active = true;
    void Promise.all([apiClient.listMyRecordings(token), apiClient.listMyMakeup(token)])
      .then(([recordingResult, makeupResult]) => {
        if (!active) return;
        setRecordings(recordingResult.recordings);
        setMakeup(makeupResult.assignments);
        setSelectedId((current) => current ?? recordingResult.recordings[0]?.id ?? null);
      })
      .catch((cause) => {
        if (!active) return;
        setError(getErrorMessage(cause));
        toast.show({ title: '載入課後回放失敗', description: getErrorMessage(cause), variant: 'error' });
      });
    return () => {
      active = false;
    };
  }, []);

  const selected = recordings.find((recording) => recording.id === selectedId) ?? null;
  const selectedMakeup = makeup.find((assignment) => assignment.recordingId === selectedId) ?? null;
  // 徽章與播放器都用「錄影長度」為基準，兩處數字才會一致
  const makeupBase =
    selected && selectedMakeup
      ? selected.durationSeconds > 0
        ? selected.durationSeconds
        : Math.max(1, selectedMakeup.requiredSeconds)
      : 1;
  const makeupWatchedPercent = selectedMakeup
    ? Math.min(100, Math.round((selectedMakeup.watchedSeconds / makeupBase) * 100))
    : 0;

  return (
    <RoleShell>
      <div className="grid gap-4">
        <GlassPanel className="rounded-3xl p-6">
          <p className="text-sm font-bold text-accent-primary">學生工作台</p>
          <h1 className="mt-1 text-3xl font-bold">課後回放與補課</h1>
          <p className="mt-2 text-sm text-text-secondary">
            老師發布的課堂錄影會出現在這裡；缺席補課會顯示完成進度。
          </p>
          {error ? <p className="mt-2 text-sm text-accent-danger">{error}</p> : null}
        </GlassPanel>

        {selected ? (
          <GlassPanel className="rounded-3xl p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xl font-bold">{selected.title}</h2>
                <p className="text-sm text-text-secondary">
                  {Math.round(selected.durationSeconds / 60)} 分鐘
                  {selectedMakeup ? ` · 補課 ${STATUS_LABELS[selectedMakeup.status]}` : ''}
                </p>
              </div>
              {selectedMakeup ? (
                <span className="rounded-full bg-surface-panel px-3 py-1 text-sm">
                  已看 {makeupWatchedPercent}%
                </span>
              ) : null}
            </div>
            <VideoPlayer
              recordingId={selected.id}
              title={selected.title}
              initialSeconds={selectedMakeup?.watchedSeconds ?? 0}
              trackProgress={Boolean(selectedMakeup)}
              makeup={
                selectedMakeup
                  ? {
                      watchedSeconds: selectedMakeup.watchedSeconds,
                      requiredSeconds: selectedMakeup.requiredSeconds,
                      durationSeconds: selected.durationSeconds,
                      completed: selectedMakeup.status === 'completed',
                    }
                  : undefined
              }
            />
          </GlassPanel>
        ) : (
          <GlassPanel className="rounded-3xl p-6">
            <p className="text-sm text-text-secondary">目前沒有可播放的課堂錄影。</p>
          </GlassPanel>
        )}

        <div className="grid gap-3">
          {recordings.map((recording) => {
            const assignment = makeup.find((row) => row.recordingId === recording.id);
            return (
              <GlassPanel key={recording.id} className="rounded-2xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-lg font-bold">{recording.title}</h3>
                    <p className="text-sm text-text-secondary">
                      {new Date(recording.createdAt).toLocaleDateString('zh-TW')}
                      {assignment ? ` · ${STATUS_LABELS[assignment.status]}` : ''}
                    </p>
                  </div>
                  <Button
                    variant={recording.id === selectedId ? 'primary' : 'secondary'}
                    className="min-h-12"
                    onClick={() => setSelectedId(recording.id)}
                  >
                    播放
                  </Button>
                </div>
              </GlassPanel>
            );
          })}
        </div>
      </div>
    </RoleShell>
  );
}
