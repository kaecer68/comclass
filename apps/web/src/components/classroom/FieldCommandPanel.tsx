import { useEffect, useState } from 'react';
import { Images, Map as MapIcon, Presentation } from 'lucide-react';
import { Button, GlassPanel } from '@comclass/ui';
import type { FieldAssetItem, ProjectedRoomState } from '@comclass/contracts';
import { apiClient, getToken } from '../../lib/api-client.js';
import { AppIcon } from '../AppIcon.js';

export function FieldCommandPanel({
  state,
  onSendCommand,
}: {
  state: ProjectedRoomState;
  onSendCommand: (type: string, payload: unknown) => void;
}) {
  const [taskText, setTaskText] = useState('');
  const [assets, setAssets] = useState<FieldAssetItem[]>([]);
  const sessionId = state.sessionId;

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
      <div className="mt-3 flex flex-wrap gap-2">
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
