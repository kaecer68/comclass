import { SignJWT } from 'jose';

export interface LiveKitTokenConfig {
  url: string;
  apiKey: string;
  apiSecret: string;
}

export async function createLiveKitToken(
  config: LiveKitTokenConfig,
  input: {
    roomName: string;
    identity: string;
    name: string;
    role: 'lead' | 'co_teacher' | 'projector' | 'student' | 'field' | 'observer';
    canPublish: boolean;
  },
): Promise<{ token: string; expiresAt: string }> {
  const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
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
