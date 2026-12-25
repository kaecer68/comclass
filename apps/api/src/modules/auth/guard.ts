import type { FastifyRequest } from 'fastify';
import type { AuthClaims } from './jwt.js';
import { isLtiTicketToken, verifyToken } from './jwt.js';
export { isLtiTicketToken } from './jwt.js';
import { AppError } from '../../errors.js';

export function isSessionScopedToken(auth: AuthClaims): boolean {
  return Boolean(auth.sessionId) || auth.nodeRole === 'observer';
}

export function isCommunityScopedToken(auth: AuthClaims): boolean {
  return auth.scope === 'community';
}

async function verifyBearer(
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

export async function requireAuth(
  request: FastifyRequest,
  jwtSecret: string,
): Promise<AuthClaims> {
  const auth = await verifyBearer(request, jwtSecret);
  if (isLtiTicketToken(auth)) {
    throw new AppError('FORBIDDEN', 'LTI 啟動票券不可直接存取一般／課堂 API', 403);
  }
  if (isCommunityScopedToken(auth)) {
    throw new AppError('FORBIDDEN', '社群即時憑證不可存取一般 API', 403);
  }
  if (isSessionScopedToken(auth)) {
    throw new AppError('FORBIDDEN', '課堂憑證不可存取校內 API', 403);
  }
  return auth;
}

export async function requireSessionAuth(
  request: FastifyRequest,
  jwtSecret: string,
  sessionId?: string,
  options: { allowUserToken?: boolean; allowObserver?: boolean } = {},
): Promise<AuthClaims> {
  const auth = await verifyBearer(request, jwtSecret);
  if (isLtiTicketToken(auth)) {
    throw new AppError('FORBIDDEN', 'LTI 啟動票券不可直接存取一般／課堂 API', 403);
  }
  if (isCommunityScopedToken(auth)) {
    throw new AppError('FORBIDDEN', '社群即時憑證不可存取課堂 API', 403);
  }
  if (auth.nodeRole === 'observer' && !options.allowObserver) {
    throw new AppError('FORBIDDEN', '旁聽憑證不可存取此課堂 API', 403);
  }
  if (auth.sessionId) {
    if (sessionId && auth.sessionId !== sessionId) {
      throw new AppError('FORBIDDEN', '此憑證不屬於這個課堂', 403);
    }
    return auth;
  }
  if (!options.allowUserToken) {
    throw new AppError('FORBIDDEN', '此端點需使用課堂憑證', 403);
  }
  return auth;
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
