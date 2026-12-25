import { describe, expect, it, vi } from 'vitest';

const signedCommands: Array<Record<string, unknown>> = [];
vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: vi.fn(async (_client: unknown, command: { input: Record<string, unknown> }) => {
    signedCommands.push(command.input);
    return `https://s3.test/${String(command.input.Key)}?signed=1`;
  }),
}));
vi.mock('bullmq', () => ({
  Queue: class {
    async add() {}
    async close() {}
  },
}));

import { createMediaService } from '../modules/media/service.js';

describe('media.createDownload 檔名下載', () => {
  it('P1-5 可指定 ResponseContentDisposition 並清理引號與換行', async () => {
    const media = createMediaService({
      endpoint: 'http://127.0.0.1:3900',
      region: 'us-east-1',
      bucket: 'comclass',
      accessKeyId: 'test',
      secretAccessKey: 'test',
      redisUrl: 'redis://127.0.0.1:6379',
    });
    await media.createDownload('assignments/org/version', '作品 #A1.pdf');
    expect(signedCommands[0]?.ResponseContentDisposition).toBe(
      'attachment; filename="作品 #A1.pdf"',
    );
    await media.createDownload('assignments/org/version', 'bad"\r\nname.pdf');
    expect(signedCommands[1]?.ResponseContentDisposition).toBe(
      'attachment; filename="bad___name.pdf"',
    );
    await media.createDownload('assignments/org/version');
    expect(signedCommands[2]?.ResponseContentDisposition).toBeUndefined();
    await media.close();
  });
});
