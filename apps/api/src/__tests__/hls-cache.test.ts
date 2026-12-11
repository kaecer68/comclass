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
});
