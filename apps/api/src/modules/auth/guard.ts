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

const TEACHER_ROLES = new Set<AuthClaims['role']>([
  'teacher',
  'org_admin',
  'super_admin',
]);

export function requireTeacher(auth: AuthClaims): void {
  if (!TEACHER_ROLES.has(auth.role)) {
    throw new AppError('FORBIDDEN', '僅教師可執行此操作', 403);
  }
}

const ORG_ADMIN_ROLES = new Set<AuthClaims['role']>(['org_admin', 'super_admin']);

export function requireOrgAdmin(auth: AuthClaims): void {
  if (!ORG_ADMIN_ROLES.has(auth.role)) {
    throw new AppError('FORBIDDEN', '僅機構管理員可執行此操作', 403);
  }
}

const SUPER_ADMIN_ROLES = new Set<AuthClaims['role']>(['super_admin']);

export function requireSuperAdmin(auth: AuthClaims): void {
  if (!SUPER_ADMIN_ROLES.has(auth.role)) {
    throw new AppError('FORBIDDEN', '僅平台治理員可執行此操作', 403);
  }
}

export function requireSessionScope(auth: AuthClaims, sessionId: string): void {
  if (auth.sessionId !== sessionId) {
    throw new AppError('FORBIDDEN', '此憑證不屬於這個課堂', 403);
  }
}
