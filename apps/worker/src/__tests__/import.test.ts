import { describe, expect, it, vi } from 'vitest';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { draftPage, mapWithConcurrency } from '../import.js';

async function makeImage(): Promise<string> {
  const file = join(tmpdir(), `import-test-${randomUUID()}.png`);
  await writeFile(file, Buffer.from('fake-png'));
  return file;
}

describe('M5-C import draftPage', () => {
  it('無 AI 端點時明確降級並標記待校對', async () => {
    const file = await makeImage();
    const draft = await draftPage(file, 3, { db: {} as never, store: {} as never });
    expect(draft.ok).toBe(false);
    expect(draft.title).toBe('第 3 頁');
    expect(draft.markdown).toContain('待校對');
  });

  it('AI 回 JSON 時解析出標題與 Markdown', async () => {
    const file = await makeImage();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: 'stop',
              message: { content: '前言\n{"title":"水循環","subject":"自然","markdown":"- 蒸發、降水"}' },
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const draft = await draftPage(file, 1, {
      db: {} as never,
      store: {} as never,
      aiBaseUrl: 'http://ai.test/v1',
      visionModel: 'fake-vision',
    });
    expect(draft.ok).toBe(true);
    expect(draft.title).toBe('水循環');
    expect(draft.subject).toBe('自然');
    expect(draft.markdown).toContain('蒸發');
    fetchMock.mockRestore();
  });

  it('AI 非 200 時降級且不拋錯', async () => {
    const file = await makeImage();
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('quota', { status: 429 }));
    const draft = await draftPage(file, 2, {
      db: {} as never,
      store: {} as never,
      aiBaseUrl: 'http://ai.test/v1',
      visionModel: 'fake-vision',
    });
    expect(draft.ok).toBe(false);
    expect(draft.markdown).toContain('待校對');
    fetchMock.mockRestore();
  });

  it('mapWithConcurrency 嚴守並發上限', async () => {
    let active = 0;
    let peak = 0;
    const results = await mapWithConcurrency([1, 2, 3, 4, 5, 6, 7], 3, async (value) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return value * 2;
    });
    expect(peak).toBeLessThanOrEqual(3);
    expect(results).toEqual([2, 4, 6, 8, 10, 12, 14]);
  });
});
