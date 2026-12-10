import { createHmac, timingSafeEqual } from 'node:crypto';

export interface PlaybackClaims {
  videoId: string;
  orgId: string;
  userId: string;
  exp: number;
}

function sign(value: string, secret: string): string {
  return createHmac('sha256', secret).update(value).digest('base64url');
}

export function createPlaybackToken(claims: PlaybackClaims, secret: string): string {
  const body = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  return `${body}.${sign(body, secret)}`;
}

export function verifyPlaybackToken(token: string, secret: string): PlaybackClaims | null {
  const [body, signature] = token.split('.');
  if (!body || !signature) return null;
  const expected = sign(body, secret);
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as PlaybackClaims;
    if (!parsed.videoId || !parsed.orgId || !parsed.userId) return null;
    if (!Number.isFinite(parsed.exp) || parsed.exp <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}
