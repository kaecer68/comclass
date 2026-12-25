import { afterEach, describe, expect, it, vi } from 'vitest';
import { jwtVerify } from 'jose';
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
    expect(url).toBe('https://media.example.test/livekit/twirp/livekit.RoomService/UpdateParticipant');
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({
      room: 'comclass-session',
      identity: 'user-1',
      permission: { can_publish: false, can_subscribe: true },
    });
    const token = (new Headers(init.headers).get('authorization') ?? '').replace('Bearer ', '');
    const { payload } = await jwtVerify(
      token,
      new TextEncoder().encode('secret-must-be-long-enough-for-test'),
    );
    expect(payload.video).toMatchObject({ roomAdmin: true, room: 'comclass-session' });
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
    expect(calls[0]![0]).toBe('https://media.example.test/livekit/twirp/livekit.RoomService/DeleteRoom');
    expect(JSON.parse(calls[0]![1].body as string)).toEqual({ room: 'comclass-session' });
    const token = (new Headers(calls[0]![1].headers).get('authorization') ?? '').replace('Bearer ', '');
    const { payload } = await jwtVerify(
      token,
      new TextEncoder().encode('secret-must-be-long-enough-for-test'),
    );
    expect(payload.video).toMatchObject({ roomCreate: true, room: 'comclass-session' });
  });
});
