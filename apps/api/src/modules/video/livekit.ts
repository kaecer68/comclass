import { SignJWT } from 'jose';

export interface LiveKitTokenConfig {
  url: string;
  apiKey: string;
  apiSecret: string;
  /** 是否已設定 TURN over TLS（僅非敏感旗標）。 */
  turnTlsEnabled?: boolean;
}

const DEFAULT_LIVEKIT_TTL_SECONDS = 2 * 60 * 60;
/** 外景訪客憑證 TTL 硬上限（30 分鐘）。 */
export const FIELD_GUEST_MAX_TTL_SECONDS = 30 * 60;

export async function createLiveKitToken(
  config: LiveKitTokenConfig,
  input: {
    roomName: string;
    identity: string;
    name: string;
    role: 'lead' | 'co_teacher' | 'projector' | 'student' | 'field' | 'observer';
    canPublish: boolean;
    /** 選填 TTL（秒）；未提供時沿用 2 小時。 */
    ttlSeconds?: number;
  },
): Promise<{ token: string; expiresAt: string }> {
  const requestedTtl =
    input.ttlSeconds === undefined
      ? DEFAULT_LIVEKIT_TTL_SECONDS
      : Math.min(Math.max(1, Math.floor(input.ttlSeconds)), DEFAULT_LIVEKIT_TTL_SECONDS);
  const expiresAt = new Date(Date.now() + requestedTtl * 1000);
  const token = await new SignJWT({
    name: input.name,
    metadata: JSON.stringify({ role: input.role }),
    video: {
      roomJoin: true,
      room: input.roomName,
      canPublish: input.canPublish,
      canSubscribe: true,
      canPublishData: false,
    },
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(config.apiKey)
    .setSubject(input.identity)
    .setIssuedAt()
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .sign(new TextEncoder().encode(config.apiSecret));
  return { token, expiresAt: expiresAt.toISOString() };
}

export async function updateLiveKitParticipantPublish(
  config: LiveKitTokenConfig,
  roomName: string,
  identity: string,
  canPublish: boolean,
): Promise<void> {
  const token = await new SignJWT({
    video: { roomAdmin: true, room: roomName },
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(config.apiKey)
    .setSubject(config.apiKey)
    .setIssuedAt()
    .setExpirationTime('1m')
    .sign(new TextEncoder().encode(config.apiSecret));
  const base = config.url.replace(/^ws/, 'http').replace(/\/$/, '');
  const response = await fetch(`${base}/twirp/livekit.RoomService/UpdateParticipant`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      room: roomName,
      identity,
      permission: {
        can_publish: canPublish,
        can_subscribe: true,
        can_publish_data: false,
      },
    }),
  });
  if (!response.ok) {
    throw new Error(`LiveKit UpdateParticipant 失敗：${response.status} ${await response.text()}`);
  }
}

export async function deleteLiveKitRoom(
  config: LiveKitTokenConfig,
  roomName: string,
): Promise<void> {
  const token = await new SignJWT({
    video: { roomCreate: true, room: roomName },
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(config.apiKey)
    .setSubject(config.apiKey)
    .setIssuedAt()
    .setExpirationTime('1m')
    .sign(new TextEncoder().encode(config.apiSecret));
  const base = config.url.replace(/^ws/, 'http').replace(/\/$/, '');
  const response = await fetch(`${base}/twirp/livekit.RoomService/DeleteRoom`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ room: roomName }),
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok && response.status !== 404) {
    throw new Error(`LiveKit DeleteRoom 失敗：${response.status} ${await response.text()}`);
  }
}
