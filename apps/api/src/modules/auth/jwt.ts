import { SignJWT, jwtVerify } from 'jose';
import { z } from 'zod';
import type { NodeRole } from '@comclass/contracts';

const AuthClaimsSchema = z.object({
  sub: z.string().min(1),
  orgId: z.string().min(1),
  role: z.enum(['super_admin', 'org_admin', 'teacher', 'student', 'parent', 'projector']),
  participantId: z.string().min(1).optional(),
  nodeRole: z
    .enum(['lead', 'co_teacher', 'projector', 'student', 'field', 'observer'])
    .optional(),
  sessionId: z.string().min(1).optional(),
  displayName: z.string().min(1).optional(),
  anonAlias: z.string().min(1).optional(),
  inPhysicalRoom: z.boolean().optional(),
  scope: z.enum(['community', 'lti_ticket']).optional(),
  groupId: z.string().min(1).optional(),
  classGroupId: z.string().min(1).optional(),
  memberOrgId: z.string().min(1).optional(),
});

export type AuthClaims = {
  sub: string;
  orgId: string;
  role: 'super_admin' | 'org_admin' | 'teacher' | 'student' | 'parent' | 'projector';
  participantId?: string;
  nodeRole?: NodeRole;
  sessionId?: string;
  displayName?: string;
  anonAlias?: string;
  inPhysicalRoom?: boolean;
  scope?: 'community' | 'lti_ticket';
  groupId?: string;
  classGroupId?: string;
  memberOrgId?: string;
};

export function isLtiTicketToken(auth: Pick<AuthClaims, 'scope'>): boolean {
  return auth.scope === 'lti_ticket';
}

export async function signToken(
  claims: AuthClaims,
  secret: string,
  expiresIn: string | number = '12h',
): Promise<string> {
  const { sub, ...payload } = claims;
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(new TextEncoder().encode(secret));
}

export async function verifyToken(token: string, secret: string): Promise<AuthClaims> {
  const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), { algorithms: ['HS256'] });
  return AuthClaimsSchema.parse(payload);
}
