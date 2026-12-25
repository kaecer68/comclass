import { describe, expect, it } from 'vitest';
import { HlsObjectCache } from '../modules/video/hls-cache.js';
import type { VideoObject } from '../modules/video/storage.js';

function object(bytes: number): VideoObject {
  return { body: new Uint8Array(bytes).fill(1), contentType: 'video/mp2t' };
}

describe('HlsObjectCache', () => {
  it('命中後不再呼叫 loader', async () => {
    const cache = new HlsObjectCache();
    let loads = 0;
    const loader = async () => {
      loads += 1;
      return object(4);
    };
    const first = await cache.get('a', loader);
    const second = await cache.get('a', loader);
    expect(first).toBe(second);
    expect(loads).toBe(1);
  });

  it('同一 key 的並行請求只載入一次', async () => {
    const cache = new HlsObjectCache();
    let loads = 0;
    const loader = async () => {
      loads += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return object(4);
    };
    const results = await Promise.all(Array.from({ length: 20 }, () => cache.get('a', loader)));
    expect(loads).toBe(1);
    expect(results.every((result) => result === results[0])).toBe(true);
  });

  it('超過容量時淘汰最久未使用項目', async () => {
    const cache = new HlsObjectCache(10, 8);
    await cache.get('a', async () => object(6));
    await cache.get('b', async () => object(6));
    expect(cache.size).toBe(1);
    expect(cache.bytes).toBe(6);
  });

  it('過大物件不快取', async () => {
    const cache = new HlsObjectCache(100, 5);
    let loads = 0;
    const loader = async () => {
      loads += 1;
      return object(6);
    };
    await cache.get('a', loader);
    await cache.get('a', loader);
    expect(loads).toBe(2);
    expect(cache.size).toBe(0);
  });

  it('deleteByPrefix 只清除指定錄影前綴', async () => {
    const cache = new HlsObjectCache();
    const loads = new Map<string, number>();
    const loaderFor = (key: string) => async () => {
      loads.set(key, (loads.get(key) ?? 0) + 1);
      return object(4);
    };
    const prefixA = 'recordings/org/0193f900-0000-7000-8000-000000000001/hls/';
    const prefixB = 'recordings/org/0193f900-0000-7000-8000-000000000002/hls/';
    await cache.get(`${prefixA}index.m3u8`, loaderFor(`${prefixA}index.m3u8`));
    await cache.get(`${prefixA}segment-1.ts`, loaderFor(`${prefixA}segment-1.ts`));
    await cache.get(`${prefixB}index.m3u8`, loaderFor(`${prefixB}index.m3u8`));

    const removed = cache.deleteByPrefix('recordings/org/0193f900-0000-7000-8000-000000000001/');

    expect(removed).toBe(2);
    expect(cache.size).toBe(1);
    expect(cache.bytes).toBe(4);
    await cache.get(`${prefixB}index.m3u8`, loaderFor(`${prefixB}index.m3u8`));
    expect(loads.get(`${prefixB}index.m3u8`)).toBe(1);
    await cache.get(`${prefixA}index.m3u8`, loaderFor(`${prefixA}index.m3u8`));
    expect(loads.get(`${prefixA}index.m3u8`)).toBe(2);
  });

  it('載入期間 deleteByPrefix 的結果不會寫回快取', async () => {
    const cache = new HlsObjectCache();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let loads = 0;
    const loader = async () => {
      loads += 1;
      await gate;
      return object(4);
    };

    const pending = cache.get('recordings/org/1/hls/index.m3u8', loader);
    cache.deleteByPrefix('recordings/org/1/');
    release();
    await pending;

    expect(cache.size).toBe(0);
    await cache.get('recordings/org/1/hls/index.m3u8', loader);
    expect(loads).toBe(2);
    expect(cache.size).toBe(1);
  });
});
