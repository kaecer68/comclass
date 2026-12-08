import { describe, expect, it } from 'vitest';
import { InMemoryRoomLease } from '../room-lease.js';

describe('InMemoryRoomLease', () => {
  it('grants a room to one owner and renews/releases only for that owner', async () => {
    const lease = new InMemoryRoomLease();
    expect(await lease.acquire('room-1', 'node-a', 5000)).toBe(true);
    expect(await lease.acquire('room-1', 'node-b', 5000)).toBe(false);
    expect(await lease.renew('room-1', 'node-b', 5000)).toBe(false);
    expect(await lease.renew('room-1', 'node-a', 5000)).toBe(true);
    await lease.release('room-1', 'node-a');
    expect(await lease.acquire('room-1', 'node-b', 5000)).toBe(true);
  });

  it('lets a new owner acquire after the previous lease expires', async () => {
    const lease = new InMemoryRoomLease();
    expect(await lease.acquire('room-2', 'node-a', 1)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await lease.acquire('room-2', 'node-b', 5000)).toBe(true);
  });
});
