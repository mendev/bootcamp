// Cache-aside with TTL jitter and an optional lock against cache stampedes.
import type { Redis } from './redis.ts';

export const cacheStats = { hits: 0, misses: 0, lockWaits: 0 };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Adds 0-10 % to a TTL so keys written together do not expire together.
export const withJitter = (ttl: number) => ttl + Math.floor(Math.random() * Math.max(1, ttl * 0.1));

export interface CacheOptions { ttl: number; lock: boolean }

export async function cacheAside<T>(
  redis: Redis,
  key: string,
  loader: () => Promise<T>,
  { ttl, lock }: CacheOptions,
): Promise<{ value: T; source: 'cache' | 'db' }> {
  const cached = await redis.get(key);
  if (cached !== null) {
    cacheStats.hits++;
    return { value: JSON.parse(cached) as T, source: 'cache' };
  }
  cacheStats.misses++;

  const lockKey = `shop:lock:${key}`;
  let holdsLock = false;
  if (lock) {
    // Only one caller refills the key; the lock expires by itself after 5 s.
    holdsLock = (await redis.set(lockKey, '1', { NX: true, EX: 5 })) === 'OK';
    if (!holdsLock) {
      cacheStats.lockWaits++;
      for (let i = 0; i < 40; i++) {
        await sleep(25);
        const filled = await redis.get(key);
        if (filled !== null) return { value: JSON.parse(filled) as T, source: 'cache' };
      }
      // The holder is too slow or died: fall through and load it ourselves.
    }
  }

  try {
    const value = await loader();
    await redis.set(key, JSON.stringify(value), { EX: withJitter(ttl) });
    return { value, source: 'db' };
  } finally {
    if (holdsLock) await redis.del(lockKey);
  }
}
