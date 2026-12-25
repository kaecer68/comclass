import { describe, expect, it } from 'vitest';
import { createPublicKey, generateKeyPairSync, verify as cryptoVerify } from 'node:crypto';
import { renderAttestationHtml, signPayload, stableStringify } from '../impact.js';
import type { AttestationPayload } from '../impact.js';

const payload: AttestationPayload = {
  version: 1,
  attestationId: '00000000-0000-4000-8000-000000000001',
  issuedAt: '2026-12-09T00:00:00.000Z',
  period: { start: '2026-09-01T00:00:00.000Z', end: '2026-12-01T00:00:00.000Z' },
  teacher: '王老師',
  organization: '示範國中',
  metrics: {
    countedSessions: 12,
    distinctStudents: 240,
    distinctLessons: 5,
    totalMinutes: 720,
    crossOrgForks: 3,
  },
};

describe('M5-D 影響力證明簽章', () => {
  it('stableStringify 對鍵序不敏感', () => {
    expect(stableStringify({ b: 1, a: { d: 2, c: [3, { f: 4, e: 5 }] } })).toBe(
      '{"a":{"c":[3,{"e":5,"f":4}],"d":2},"b":1}',
    );
  });

  it('Ed25519 簽章可用公開金鑰驗證', () => {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    const result = signPayload(
      payload,
      privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
    );
    const spki = Buffer.from(result.publicKey, 'base64');
    expect(spki.equals(Buffer.from(publicKey.export({ format: 'der', type: 'spki' })))).toBe(true);
    const ok = cryptoVerify(
      null,
      Buffer.from(result.canonical, 'utf8'),
      createPublicKey({ key: spki, format: 'der', type: 'spki' }),
      Buffer.from(result.signature, 'base64'),
    );
    expect(ok).toBe(true);
    expect(result.canonical).toContain('"countedSessions":12');
  });

  it('PDF HTML 含中文指標並跳脫 HTML', () => {
    const html = renderAttestationHtml(
      { ...payload, teacher: '<script>alert(1)</script>' },
      { signature: 'sig', publicKey: 'pk', verifyUrl: 'https://example.test/verify' },
    );
    expect(html).toContain('影響力證明');
    expect(html).toContain('有效課堂次數');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
  });
});
