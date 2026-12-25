import { createHmac } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import {
  AI_PLATFORM_SIGNATURE_HEADER,
  AI_PLATFORM_TIMESTAMP_HEADER,
  AI_PLATFORM_TUTOR_HINT_PATH,
  aiPlatformSigningString,
} from '@comclass/contracts';
import { createAiTutorHintClient } from '../modules/ai/platform-client.js';

const SECRET = 'platform-hmac-secret-at-least-32-chars!!';
const REQUEST = {
  stage: 'junior' as const,
  subject: '數學',
  gradeBand: '國中',
  question: '這題怎麼開始？',
  hintLevel: 1,
  curriculumCodes: ['MA-J-7-1'],
};

function expectedSignature(secret: string, timestamp: string, body: unknown): string {
  return createHmac('sha256', secret)
    .update(aiPlatformSigningString(AI_PLATFORM_TUTOR_HINT_PATH, timestamp, body))
    .digest('hex');
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

async function startFakePlatform(
  handler: (request: IncomingMessage, response: ServerResponse, body: string) => void | Promise<void>,
): Promise<{ url: string; requests: Array<{ headers: IncomingMessage['headers']; body: string }>; close: () => Promise<void> }> {
  const requests: Array<{ headers: IncomingMessage['headers']; body: string }> = [];
  const server = createServer(async (request, response) => {
    const body = await readBody(request);
    requests.push({ headers: request.headers, body });
    try {
      await handler(request, response, body);
    } catch {
      response.statusCode = 500;
      response.end('boom');
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

describe('CE AI 平台 remote adapter（ADR-026 P2）', () => {
  it('送出正確 HMAC 簽章、時間戳與契約欄位，並解析回應', async () => {
    let receivedBody: unknown = null;
    let signatureValid = false;
    let timestampFresh = false;
    const fake = await startFakePlatform((request, response, body) => {
      receivedBody = JSON.parse(body);
      const timestamp = String(request.headers[AI_PLATFORM_TIMESTAMP_HEADER] ?? '');
      const signature = String(request.headers[AI_PLATFORM_SIGNATURE_HEADER] ?? '');
      timestampFresh = Math.abs(Date.now() - Number(timestamp)) < 60_000;
      signatureValid = signature === expectedSignature(SECRET, timestamp, receivedBody);
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ reply: '先想想題目給了哪些已知條件？', model: 'platform-model' }));
    });
    try {
      const client = createAiTutorHintClient({ url: fake.url, hmacSecret: SECRET });
      const result = await client.hint(REQUEST);
      expect(result).toEqual({ reply: '先想想題目給了哪些已知條件？', model: 'platform-model' });
      expect(signatureValid).toBe(true);
      expect(timestampFresh).toBe(true);
      expect(receivedBody).toEqual(REQUEST);
      expect(fake.requests).toHaveLength(1);
    } finally {
      await fake.close();
    }
  });

  it('請求路徑為 /internal/v1/tutor-hint', async () => {
    let path = '';
    const fake = await startFakePlatform((request, response) => {
      path = request.url ?? '';
      response.end(JSON.stringify({ reply: null, model: null }));
    });
    try {
      const client = createAiTutorHintClient({ url: `${fake.url}/`, hmacSecret: SECRET });
      await client.hint(REQUEST);
      expect(path).toBe(AI_PLATFORM_TUTOR_HINT_PATH);
    } finally {
      await fake.close();
    }
  });

  it('簽章不符（服務回 401）→ null 且不重試', async () => {
    const fake = await startFakePlatform((request, response, body) => {
      const timestamp = String(request.headers[AI_PLATFORM_TIMESTAMP_HEADER] ?? '');
      const signature = String(request.headers[AI_PLATFORM_SIGNATURE_HEADER] ?? '');
      const ok = signature === expectedSignature(SECRET, timestamp, JSON.parse(body));
      response.statusCode = ok ? 200 : 401;
      response.end(JSON.stringify(ok ? { reply: 'ok', model: 'm' } : { error: { code: 'UNAUTHORIZED' } }));
    });
    try {
      const client = createAiTutorHintClient({
        url: fake.url,
        hmacSecret: 'wrong-secret-at-least-32-characters!!',
      });
      expect(await client.hint(REQUEST)).toBeNull();
      expect(fake.requests).toHaveLength(1);
    } finally {
      await fake.close();
    }
  });

  it('服務 500 → null 且不重試', async () => {
    const fake = await startFakePlatform((_request, response) => {
      response.statusCode = 500;
      response.end('internal error');
    });
    try {
      const client = createAiTutorHintClient({ url: fake.url, hmacSecret: SECRET });
      expect(await client.hint(REQUEST)).toBeNull();
      expect(fake.requests).toHaveLength(1);
    } finally {
      await fake.close();
    }
  });

  it('逾時 → null（沿用既有 timeout 量級設定）', async () => {
    const fake = await startFakePlatform(async (_request, response) => {
      await new Promise((resolve) => setTimeout(resolve, 300));
      response.end(JSON.stringify({ reply: 'too late', model: 'm' }));
    });
    try {
      const client = createAiTutorHintClient({
        url: fake.url,
        hmacSecret: SECRET,
        timeoutMs: 50,
      });
      expect(await client.hint(REQUEST)).toBeNull();
      expect(fake.requests).toHaveLength(1);
    } finally {
      await fake.close();
    }
  });

  it('回應格式錯誤 → null', async () => {
    const fake = await startFakePlatform((_request, response) => {
      response.end(JSON.stringify({ unexpected: true }));
    });
    try {
      const client = createAiTutorHintClient({ url: fake.url, hmacSecret: SECRET });
      expect(await client.hint(REQUEST)).toBeNull();
    } finally {
      await fake.close();
    }
  });
});
