import Redis from 'ioredis';

export interface RoomLease {
  acquire(sessionId: string, ownerId: string, ttlMs: number): Promise<boolean>;
  renew(sessionId: string, ownerId: string, ttlMs: number): Promise<boolean>;
  release(sessionId: string, ownerId: string): Promise<void>;
  close?(): Promise<void>;
}

export class InMemoryRoomLease implements RoomLease {
  private readonly owners = new Map<string, { ownerId: string; expiresAtMs: number }>();

  async acquire(sessionId: string, ownerId: string, ttlMs: number): Promise<boolean> {
    const current = this.owners.get(sessionId);
    const now = Date.now();
    if (current && current.expiresAtMs > now && current.ownerId !== ownerId) return false;
    this.owners.set(sessionId, { ownerId, expiresAtMs: now + ttlMs });
    return true;
  }

  async renew(sessionId: string, ownerId: string, ttlMs: number): Promise<boolean> {
    const current = this.owners.get(sessionId);
    if (!current || current.ownerId !== ownerId) return false;
    current.expiresAtMs = Date.now() + ttlMs;
    return true;
  }

  async release(sessionId: string, ownerId: string): Promise<void> {
    const current = this.owners.get(sessionId);
    if (current?.ownerId === ownerId) this.owners.delete(sessionId);
  }

  async close(): Promise<void> {
    this.owners.clear();
  }
}

const RENEW_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("pexpire", KEYS[1], ARGV[2])
end
return 0
`;

const RELEASE_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
end
return 0
`;

function leaseKey(sessionId: string): string {
  return `comclass:room-lease:${sessionId}`;
}

export class RedisRoomLease implements RoomLease {
  private readonly redis: Redis;

  constructor(redisUrl: string) {
    this.redis = new Redis(redisUrl);
  }

  async acquire(sessionId: string, ownerId: string, ttlMs: number): Promise<boolean> {
    const key = leaseKey(sessionId);
    const acquired = await this.redis.set(key, ownerId, 'PX', ttlMs, 'NX');
    if (acquired === 'OK') return true;
    const current = await this.redis.get(key);
    if (current !== ownerId) return false;
    await this.redis.pexpire(key, ttlMs);
    return true;
  }

  async renew(sessionId: string, ownerId: string, ttlMs: number): Promise<boolean> {
    const result = await this.redis.eval(RENEW_SCRIPT, 1, leaseKey(sessionId), ownerId, ttlMs);
    return Number(result) === 1;
  }

  async release(sessionId: string, ownerId: string): Promise<void> {
    await this.redis.eval(RELEASE_SCRIPT, 1, leaseKey(sessionId), ownerId);
  }

  async close(): Promise<void> {
    await this.redis.quit();
  }
}

export class RoomLeaseUnavailableError extends Error {
  constructor(sessionId: string) {
    super(`Room ${sessionId} is owned by another realtime node`);
    this.name = 'RoomLeaseUnavailableError';
  }
}
