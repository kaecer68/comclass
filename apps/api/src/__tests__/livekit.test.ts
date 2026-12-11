import { afterEach, describe, expect, it, vi } from 'vitest';
import { deleteLiveKitRoom, updateLiveKitParticipantPublish } from '../modules/video/livekit.js';

describe('LiveKit participant permission', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('撤銷發言權會呼叫 UpdateParticipant 並關閉 canPublish', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await updateLiveKitParticipantPublish(
      {
        url: 'https://media.example.test/livekit',
        apiKey: 'key',
        apiSecret: 'secret-must-be-long-enough-for-test',
      },
      'comclass-session',
      'user-1',
      false,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>;
    const [url, init] = calls[0]!;
    expect(url).toBe('https://media.example.test/livekit/twirp/livekit.Room/UpdateParticipant');
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({
      room: 'comclass-session',
      identity: 'user-1',
      permission: { can_publish: false, can_subscribe: true },
    });
  });

  it('課堂結束會刪除 LiveKit 房間', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await deleteLiveKitRoom(
      {
        url: 'https://media.example.test/livekit',
        apiKey: 'key',
        apiSecret: 'secret-must-be-long-enough-for-test',
      },
      'comclass-session',
    );
    const calls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>;
    expect(calls[0]![0]).toBe('https://media.example.test/livekit/twirp/livekit.Room/DeleteRoom');
    expect(JSON.parse(calls[0]![1].body as string)).toEqual({ room: 'comclass-session' });
  });
});
