import { createHash } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';

export interface EgressClient {
  startRoomComposite(input: {
    roomName: string;
    orgId: string;
    recordingId: string;
  }): Promise<{ egressId: string }>;
  stop(egressId: string): Promise<void>;
}

export interface LiveKitConfig {
  url: string;
  apiKey: string;
  apiSecret: string;
  localPrefix: string;
}

async function accessToken(config: LiveKitConfig, grant: Record<string, unknown>): Promise<string> {
  return new SignJWT({ video: grant })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(config.apiKey)
    .setSubject(config.apiKey)
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(new TextEncoder().encode(config.apiSecret));
}

export function createEgressClient(config: LiveKitConfig | null): EgressClient | null {
  if (!config) return null;
  const base = config.url.replace(/\/$/, '');

  return {
    async startRoomComposite({ roomName, orgId, recordingId }) {
      const token = await accessToken(config, { roomRecord: true });
      const response = await fetch(`${base}/twirp/livekit.Egress/StartRoomCompositeEgress`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          room_name: roomName,
          segment_outputs: [
            {
              filename_prefix: `${config.localPrefix}/${orgId}/${recordingId}/index`,
              playlist_name: 'index.m3u8',
              segment_duration: 4,
            },
          ],
        }),
      });
      if (!response.ok) {
        throw new Error(`Egress 啟動失敗：${response.status} ${await response.text()}`);
      }
      const data = (await response.json()) as { egress_id?: string };
      if (!data.egress_id) throw new Error('Egress 未回傳 egress_id');
      return { egressId: data.egress_id };
    },
    async stop(egressId) {
      const token = await accessToken(config, { roomRecord: true });
      const response = await fetch(`${base}/twirp/livekit.Egress/StopEgress`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ egress_id: egressId }),
      });
      if (!response.ok && response.status !== 404) {
        throw new Error(`Egress 停止失敗：${response.status} ${await response.text()}`);
      }
    },
  };
}

/** 驗證 LiveKit webhook JWT；sha256 必須等於原始 body 的 base64 digest。 */
export async function verifyLiveKitWebhook(
  rawBody: Buffer,
  authorization: string | undefined,
  apiKey: string,
  apiSecret: string,
): Promise<Record<string, unknown> | null> {
  if (!authorization) return null;
  const token = authorization.startsWith('Bearer ')
    ? authorization.slice('Bearer '.length)
    : authorization;
  try {
    const { payload } = await jwtVerify(
      token,
      new TextEncoder().encode(apiSecret),
      { issuer: apiKey, algorithms: ['HS256'] },
    );
    const claimed = payload.sha256;
    const actual = createHash('sha256').update(rawBody).digest('base64');
    if (claimed !== actual) return null;
    return payload as Record<string, unknown>;
  } catch {
    return null;
  }
}
