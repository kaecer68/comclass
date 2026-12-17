import { SignJWT, jwtVerify } from 'jose';
import type { FastifyRequest } from 'fastify';
import { HubAppError } from './errors.js';

export interface HubClaims {
  sub: string;
  email: string;
  role: 'creator' | 'learner' | 'moderator' | 'admin';
  scope: 'hub';
  displayName: string;
}

const key = (secret: string) => new TextEncoder().encode(secret);

export async function signHubToken(
  claims: Omit<HubClaims, 'scope'>,
  secret: string,
): Promise<string> {
  return new SignJWT({ ...claims, scope: 'hub' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(key(secret));
}

export async function verifyHubToken(token: string, secret: string): Promise<HubClaims> {
  try {
    const result = await jwtVerify(token, key(secret));
    const payload = result.payload as Partial<HubClaims>;
    if (payload.scope !== 'hub' || !payload.sub || !payload.role) {
      throw new Error('invalid hub claims');
    }
    return {
      sub: payload.sub,
      email: payload.email ?? '',
      role: payload.role,
      scope: 'hub',
      displayName: payload.displayName ?? '',
    };
  } catch {
    throw new HubAppError('UNAUTHORIZED', 'Hub 登入憑證無效或已過期', 401);
  }
}

export function bearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;
  return header.slice('Bearer '.length);
}

export async function requireHubAuth(
  request: FastifyRequest,
  secret: string,
): Promise<HubClaims> {
  const token = bearerToken(request);
  if (!token) throw new HubAppError('UNAUTHORIZED', '請先登入 Learn Hub', 401);
  return verifyHubToken(token, secret);
}

export async function optionalHubAuth(
  request: FastifyRequest,
  secret: string,
): Promise<HubClaims | null> {
  const token = bearerToken(request);
  if (!token) return null;
  try {
    return await verifyHubToken(token, secret);
  } catch {
    return null;
  }
}

export function requireModerator(claims: HubClaims): void {
  if (claims.role !== 'admin' && claims.role !== 'moderator') {
    throw new HubAppError('FORBIDDEN', '僅管理員或內容把關員可執行此操作', 403);
  }
}
