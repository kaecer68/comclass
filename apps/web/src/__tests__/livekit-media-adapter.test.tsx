import { beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LiveKitMediaAdapter } from '../lib/media-transport/livekit-adapter.js';
import { FakeRoom, installFakeMediaDevices } from './media-room-fixtures.js';

vi.mock('livekit-client', async () => {
  const fixtures = await import('./media-room-fixtures.js');
  return {
    Room: fixtures.FakeRoom,
    RoomEvent: fixtures.FakeRoomEvent,
    Track: fixtures.FakeTrack,
  };
});

beforeEach(() => {
  FakeRoom.instances.length = 0;
  FakeRoom.switchFails = false;
  installFakeMediaDevices();
});

describe('LiveKitMediaAdapter 狀態機', () => {
  it('連線、裝置切換、降級、權限撤銷與斷線都會更新快照', async () => {
    const adapter = new LiveKitMediaAdapter();
    const snapshots: string[] = [];
    const unsubscribe = adapter.subscribe((snapshot) => snapshots.push(snapshot.stage));

    await adapter.connect({
      url: 'ws://example.test',
      token: 'issued-token',
      canPublish: true,
      micEnabled: true,
      cameraEnabled: true,
    });
    const room = FakeRoom.instances[0]!;
    expect(room.connectCalls).toBe(1);
    expect(adapter.getSnapshot()).toMatchObject({
      stage: 'joined',
      connection: 'connected',
      quality: 'good',
      canPublish: true,
      micEnabled: true,
      cameraEnabled: true,
      degradeMode: 'normal',
    });
    expect(adapter.getSnapshot().participants).toHaveLength(1);
    expect(adapter.getSnapshot().devices.cameras.length).toBeGreaterThan(0);

    adapter.setDegradeMode('audio_priority');
    expect(adapter.getSnapshot().degradeMode).toBe('audio_priority');

    await adapter.setScreenShareEnabled(true);
    expect(adapter.getSnapshot().screenSharing).toBe(true);
    await adapter.switchDevice('camera', 'cam-2');
    expect(adapter.getSnapshot().activeDevices.cameraId).toBe('cam-2');
    expect(room.switchCalls.at(-1)).toEqual({ kind: 'videoinput', deviceId: 'cam-2' });

    room.localParticipant.permissions = { canPublish: false };
    room.emit('participantPermissionsChanged', undefined, room.localParticipant);
    await vi.waitFor(() => expect(adapter.getSnapshot().canPublish).toBe(false));
    expect(adapter.getSnapshot().micEnabled).toBe(false);
    expect(adapter.getSnapshot().cameraEnabled).toBe(false);
    expect(room.localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(false);
    expect(room.localParticipant.setCameraEnabled).toHaveBeenCalledWith(false);

    adapter.disconnect();
    expect(adapter.getSnapshot()).toMatchObject({
      stage: 'idle',
      connection: 'disconnected',
      quality: 'lost',
      canPublish: false,
    });
    expect(snapshots).toContain('joined');
    expect(snapshots.at(-1)).toBe('idle');
    unsubscribe();
    adapter.dispose();
  });
});

function collectSourceFiles(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === '__tests__' || entry === 'node_modules') continue;
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) collectSourceFiles(full, files);
    else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry)) files.push(full);
  }
  return files;
}

describe('livekit-client 隔離守衛', () => {
  it('除 livekit-adapter.ts 外，apps/web/src 沒有直接引用 livekit-client', () => {
    const candidates = [resolve(process.cwd(), 'src'), resolve(process.cwd(), 'apps/web/src')];
    const root = candidates.find((path) => existsSync(path));
    expect(root).toBeTruthy();
    const files = collectSourceFiles(root!);
    expect(files.length).toBeGreaterThan(10);
    const directImport = /(?:from\s+|import\s*\(|require\s*\()\s*['"]livekit-client['"]/;
    const offenders = files
      .filter((file) => !file.endsWith('livekit-adapter.ts'))
      .filter((file) => directImport.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
    const adapter = readFileSync(join(root!, 'lib/media-transport/livekit-adapter.ts'), 'utf8');
    expect(adapter).toMatch(directImport);
  });
});
