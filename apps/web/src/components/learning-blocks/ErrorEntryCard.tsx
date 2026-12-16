import { useEffect, useState } from 'react';
import { EyeOff, RotateCw } from 'lucide-react';
import { useToast } from '@comclass/ui';
import type { ErrorNotebookEntry } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { rotateRight } from '../../lib/annotation-math.js';
import { AppIcon } from '../AppIcon.js';
import { AppButton } from '../ui/AppButton.js';
import { Card } from '../ui/Card.js';
import { Chip, StatusPill } from '../ui/Chip.js';
import { ModuleGate } from '../ui/ModuleGate.js';

const ROTATE_CLASS: Record<number, string> = {
  0: '',
  90: 'rotate-90',
  180: 'rotate-180',
  270: 'rotate-[270deg]',
};

export function ErrorEntryCard({
  entry,
  onUpdated,
  onSelectHint,
  hintSelected,
}: {
  entry: ErrorNotebookEntry;
  onUpdated: (entry: ErrorNotebookEntry) => void;
  onSelectHint: (entry: ErrorNotebookEntry) => void;
  hintSelected: boolean;
}) {
  const toast = useToast();
  const [revealed, setRevealed] = useState(false);
  const [note, setNote] = useState(entry.solutionNote);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    setNote(entry.solutionNote);
  }, [entry.solutionNote]);

  useEffect(() => {
    if (!entry.hasPhoto || !entry.photoReady) {
      setPhotoUrl(null);
      return;
    }
    const token = getToken();
    if (!token) return;
    let active = true;
    void apiClient
      .getErrorNotebookPhotoDownload(entry.id, token)
      .then((result) => {
        if (active) setPhotoUrl(result.url);
      })
      .catch(() => {
        if (active) setPhotoUrl(null);
      });
    return () => {
      active = false;
    };
  }, [entry.id, entry.hasPhoto, entry.photoReady]);

  async function rotate() {
    const next = rotateRight(entry.rotationDeg);
    setBusy('rotate');
    try {
      const updated = await apiClient.updateErrorNotebookEntry(entry.id, { rotationDeg: next });
      onUpdated(updated);
      setAnnouncement(`已旋轉至 ${next} 度`);
    } catch (caught) {
      toast.show({ title: '旋轉失敗', description: getErrorMessage(caught), variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function saveNote() {
    setBusy('note');
    try {
      const updated = await apiClient.updateErrorNotebookEntry(entry.id, {
        solutionNote: note.trim(),
      });
      onUpdated(updated);
      toast.show({ title: '已儲存筆記', variant: 'success' });
    } catch (caught) {
      toast.show({ title: '儲存失敗', description: getErrorMessage(caught), variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function review(outcome: 'mastered' | 'needs_practice') {
    setBusy(outcome);
    try {
      const result = await apiClient.reviewErrorNotebookEntry(entry.id, outcome);
      onUpdated(result.entry);
      if (outcome === 'mastered') {
        toast.show({ title: '太棒了！已克服次數更新 ✓', variant: 'success' });
      } else {
        setRevealed(false);
        toast.show({ title: '已保留在考前衝刺清單中', variant: 'success' });
      }
    } catch (caught) {
      toast.show({ title: '更新失敗', description: getErrorMessage(caught), variant: 'error' });
    } finally {
      setBusy(null);
    }
  }

  const scanning = entry.hasPhoto && (entry.scanStatus === 'pending' || entry.scanStatus === 'scanning');
  const photoFailed =
    entry.hasPhoto && (entry.scanStatus === 'failed' || entry.scanStatus === 'quarantined');
  const solutionId = `solution-${entry.id}`;

  return (
    <Card className="grid min-w-0 gap-3">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Chip>
            {entry.subject}｜{entry.unitName}
          </Chip>
          {entry.causes.map((cause) => (
            <StatusPill key={cause} tone="neutral">
              {cause}
            </StatusPill>
          ))}
        </div>
        <StatusPill tone={entry.masteredCount > 0 ? 'live' : 'neutral'}>
          已克服 {entry.masteredCount} 次
        </StatusPill>
      </div>

      <h3 className="break-words text-h2 font-bold text-text-primary">{entry.title}</h3>

      {entry.questionText ? (
        <p className="break-words text-body text-text-primary">{entry.questionText}</p>
      ) : null}

      {entry.hasPhoto ? (
        <div className="grid min-w-0 gap-2 rounded-tile border border-border-subtle bg-surface-panel p-3">
          {scanning ? (
            <p aria-busy="true" className="text-body text-text-primary">
              安全檢查中…
            </p>
          ) : null}
          {entry.scanStatus === 'failed' ? (
            <p role="alert" className="text-body font-semibold text-text-primary">
              檔案處理失敗，請重新上傳
            </p>
          ) : null}
          {entry.scanStatus === 'quarantined' ? (
            <div role="alert" className="grid gap-1">
              <p className="text-body font-semibold text-text-primary">
                未通過安全檢查，已隔離
              </p>
              <p className="text-body text-text-secondary">請確認檔案內容後重新上傳</p>
            </div>
          ) : null}
          {entry.photoReady && photoUrl ? (
            <>
              <img
                src={photoUrl}
                alt={`${entry.subject} ${entry.unitName} 錯題照片`}
                className={`mx-auto h-auto min-w-0 max-w-full rounded-tile ${ROTATE_CLASS[entry.rotationDeg] ?? ''}`}
              />
              <div
                role="toolbar"
                aria-label="題目照片檢視工具"
                className="flex min-w-0 flex-wrap items-center gap-2"
              >
                <AppButton
                  variant="secondary"
                  icon={<AppIcon icon={RotateCw} />}
                  aria-label="旋轉照片 90 度"
                  loading={busy === 'rotate'}
                  onClick={() => void rotate()}
                >
                  旋轉 90°
                </AppButton>
                <span aria-live="polite" className="text-meta text-text-secondary">
                  {announcement}
                </span>
              </div>
            </>
          ) : null}
          {!scanning && !photoFailed && !entry.photoReady ? (
            <p className="text-body text-text-secondary">照片準備中…</p>
          ) : null}
        </div>
      ) : null}

      {!revealed ? (
        <div className="grid min-w-0 gap-3 rounded-tile border border-dashed border-border-control bg-surface-panel p-3">
          <p className="break-words text-body text-text-secondary">
            為避免只看解答產生「以為學會」的錯覺，預設先遮蔽詳解。
          </p>
          <div className="flex min-w-0 flex-wrap gap-2">
            <AppButton
              variant="secondary"
              icon={<AppIcon icon={EyeOff} />}
              aria-expanded={false}
              aria-controls={solutionId}
              onClick={() => setRevealed(true)}
            >
              我已自己重算，核對解法
            </AppButton>
            <ModuleGate flag="aiTutor">
              <AppButton
                variant="outline"
                aria-pressed={hintSelected}
                onClick={() => onSelectHint(entry)}
              >
                向助教要逐步提示
              </AppButton>
            </ModuleGate>
          </div>
        </div>
      ) : (
        <div
          id={solutionId}
          className="grid min-w-0 gap-3 rounded-tile border border-border-subtle bg-surface-elevated p-3"
        >
          <p role="status" className="sr-only">
            已展開詳解
          </p>
          <h4 className="text-title font-bold text-text-primary">正確解法與自我筆記</h4>
          <p className="whitespace-pre-wrap break-words text-body text-text-primary">
            {entry.solutionNote.trim() || '尚未填寫解法筆記。'}
          </p>
          <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
            我的解題筆記（選填）
            <textarea
              rows={2}
              className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary"
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <div className="flex min-w-0 flex-wrap gap-2">
            <AppButton variant="ghost" loading={busy === 'note'} onClick={() => void saveNote()}>
              儲存筆記
            </AppButton>
            <AppButton
              variant="secondary"
              loading={busy === 'mastered'}
              onClick={() => void review('mastered')}
            >
              這次自己寫對了（已克服 +1）
            </AppButton>
            <AppButton
              variant="outline"
              loading={busy === 'needs_practice'}
              onClick={() => void review('needs_practice')}
            >
              還需要再練一次
            </AppButton>
          </div>
        </div>
      )}
    </Card>
  );
}
