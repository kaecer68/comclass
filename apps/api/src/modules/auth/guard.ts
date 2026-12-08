import type { FastifyRequest } from 'fastify';
import type { AuthClaims } from './jwt.js';
import { verifyToken } from './jwt.js';
import { AppError } from '../../errors.js';

export async function requireAuth(
  request: FastifyRequest,
  jwtSecret: string,
): Promise<AuthClaims> {
  const header = request.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    throw new AppError('UNAUTHORIZED', '請先登入', 401);
  }
  try {
    return await verifyToken(header.slice('Bearer '.length), jwtSecret);
  } catch {
    throw new AppError('UNAUTHORIZED', '登入憑證無效或已過期', 401);
  }
}
