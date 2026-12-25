import { beforeAll, describe, expect, it } from 'vitest';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import {
  createOidcService,
  type OidcProvider,
  type OidcRuntime,
} from '../modules/auth/oidc.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';
const CLIENT_ID = 'comclass-test';

describe('OIDC ID token email verification', () => {
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
  let publicJwk: Record<string, unknown>;
  let service: ReturnType<typeof createOidcService>;

  beforeAll(async () => {
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    publicJwk = { ...(await exportJWK(pair.publicKey)), kid: 'test-key', alg: 'RS256' };
    const fetchImpl = (async (input: string | URL) => {
      const url = input.toString();
      if (url.endsWith('/.well-known/openid-configuration')) {
        const issuer = url.includes('microsoft')
          ? 'https://login.microsoftonline.com/tenant-id/v2.0'
          : 'https://issuer.example';
        return new Response(
          JSON.stringify({
            issuer,
            authorization_endpoint: `${issuer}/authorize`,
            token_endpoint: `${issuer}/token`,
            jwks_uri: 'https://issuer.example/jwks',
          }),
        );
      }
      if (url === 'https://issuer.example/jwks') {
        return new Response(JSON.stringify({ keys: [publicJwk] }));
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;
    const runtime: OidcRuntime = {
      providers: new Map(),
      redirectBaseUrl: 'http://127.0.0.1:3000',
      defaultOrgSlug: 'demo',
      allowedEmailDomains: ['edu.tw'],
      defaultRole: 'student',
      jwtSecret: SECRET,
      fetchImpl,
    };
    service = createOidcService(runtime);
  });

  async function token(input: {
    issuer: string;
    email?: string;
    preferredUsername?: string;
    emailVerified?: boolean;
    tid?: string;
  }): Promise<string> {
    const payload: Record<string, unknown> = {
      nonce: 'nonce-1',
      ...(input.email ? { email: input.email } : {}),
      ...(input.preferredUsername ? { preferred_username: input.preferredUsername } : {}),
      ...(input.emailVerified === undefined ? {} : { email_verified: input.emailVerified }),
      ...(input.tid ? { tid: input.tid } : {}),
    };
    return new SignJWT(payload)
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuer(input.issuer)
      .setAudience(CLIENT_ID)
      .setSubject('subject-1')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);
  }

  function provider(id: 'microsoft' | 'generic'): OidcProvider {
    return {
      id,
      label: id,
      issuer:
        id === 'microsoft'
          ? 'https://login.microsoftonline.com/common/v2.0'
          : 'https://issuer.example',
      clientId: CLIENT_ID,
      clientSecret: 'secret',
      scopes: 'openid email profile',
      redirectUri: 'http://127.0.0.1:3000/callback',
    };
  }

  it('accepts Microsoft email without email_verified when iss/tid are valid', async () => {
    const identity = await service.verifyIdToken(
      provider('microsoft'),
      await token({
        issuer: 'https://login.microsoftonline.com/tenant-id/v2.0',
        email: 'Teacher@EDU.TW',
        tid: 'tenant-id',
      }),
      'nonce-1',
    );
    expect(identity.email).toBe('teacher@edu.tw');
  });

  it('accepts Microsoft preferred_username as the email source', async () => {
    const identity = await service.verifyIdToken(
      provider('microsoft'),
      await token({
        issuer: 'https://login.microsoftonline.com/tenant-id/v2.0',
        preferredUsername: 'teacher@edu.tw',
        tid: 'tenant-id',
      }),
      'nonce-1',
    );
    expect(identity.email).toBe('teacher@edu.tw');
  });

  it('rejects Microsoft without tid when email_verified is absent', async () => {
    await expect(
      service.verifyIdToken(
        provider('microsoft'),
        await token({
          issuer: 'https://login.microsoftonline.com/tenant-id/v2.0',
          email: 'teacher@edu.tw',
        }),
        'nonce-1',
      ),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('still rejects generic email without email_verified', async () => {
    await expect(
      service.verifyIdToken(
        provider('generic'),
        await token({
          issuer: 'https://issuer.example',
          email: 'teacher@edu.tw',
          emailVerified: false,
        }),
        'nonce-1',
      ),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});
