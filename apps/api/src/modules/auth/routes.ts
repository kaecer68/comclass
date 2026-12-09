import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { organizations, users, withTenantContext } from '@comclass/db';
import type { Database } from '@comclass/db';
import {
  AuthResponseSchema,
  LoginSchema,
  RegisterSchema,
  createApiError,
} from '@comclass/contracts';
import type { AuthResponse, LoginInput, RegisterInput } from '@comclass/contracts';
import { AppError } from '../../errors.js';
import { signToken } from './jwt.js';

const scryptAsync = promisify(scrypt);

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${salt}:${derived.toString('hex')}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = (await scryptAsync(password, salt, 64)) as Buffer;
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function registerAuthRoutes(
  app: FastifyInstance,
  deps: { db: Database; jwtSecret: string; allowRegistration?: boolean },
) {
  app.post(
    '/api/v1/auth/register',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      schema: { body: RegisterSchema },
    },
    async (request, reply) => {
      if (deps.allowRegistration === false) {
        throw new AppError('FORBIDDEN', '目前未開放公開註冊', 403);
      }

      const body = request.body as RegisterInput;
      const orgId = randomUUID();
      const userId = randomUUID();
      const passwordHash = await hashPassword(body.password);

      try {
        await deps.db.insert(organizations).values({
          id: orgId,
          slug: body.orgSlug,
          name: body.orgName,
          plan: 'free_edu',
          settingsJson: {},
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new AppError('CONFLICT', '機構代號已存在', 409);
        }
        throw error;
      }

      try {
        await withTenantContext(deps.db, { orgId, userId }, async (tx) => {
          await tx.insert(users).values({
            id: userId,
            orgId,
            email: body.email,
            passwordHash,
            displayName: body.displayName,
            role: 'teacher',
          });
        });
      } catch (error) {
        await deps.db.delete(organizations).where(sql`${organizations.id} = ${orgId}`);
        if (isUniqueViolation(error)) {
          throw new AppError('CONFLICT', '電子郵件已存在', 409);
        }
        throw error;
      }

      const token = await signToken(
        { sub: userId, orgId, role: 'teacher' },
        deps.jwtSecret,
      );
      const response: AuthResponse = {
        token,
        user: {
          id: userId,
          orgId,
          email: body.email,
          displayName: body.displayName,
          role: 'teacher',
        },
      };
      return reply.status(201).send(AuthResponseSchema.parse(response));
    },
  );

  app.post(
    '/api/v1/auth/login',
    {
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
      schema: { body: LoginSchema },
    },
    async (request, reply) => {
    const body = request.body as LoginInput;
    const lookup = await deps.db.execute<{
      id: string;
      org_id: string;
      password_hash: string | null;
      display_name: string;
      role: 'teacher' | 'student' | 'parent' | 'org_admin' | 'super_admin';
    }>(sql`SELECT id, org_id, password_hash, display_name, role FROM auth_lookup_user(${body.email})`);
    const row = lookup.rows[0];
    if (!row?.password_hash || !(await verifyPassword(body.password, row.password_hash))) {
      throw new AppError('UNAUTHORIZED', '電子郵件或密碼錯誤', 401);
    }

    const token = await signToken(
      { sub: row.id, orgId: row.org_id, role: row.role },
      deps.jwtSecret,
    );
    const response: AuthResponse = {
      token,
      user: {
        id: row.id,
        orgId: row.org_id,
        email: body.email,
        displayName: row.display_name,
        role: row.role,
      },
    };
    return reply.send(AuthResponseSchema.parse(response));
  });
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === '23505'
  );
}

export function unauthorizedError(requestId: string) {
  return createApiError('UNAUTHORIZED', '請先登入', requestId);
}
