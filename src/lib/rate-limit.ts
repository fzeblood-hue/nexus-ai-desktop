/**
 * In-memory sliding-window rate limiter.
 * Per-instance only — for multi-instance deployments swap the store for Redis/Upstash.
 */
type Bucket = { hits: number[]; };

const store = new Map<string, Bucket>();
const MAX_KEYS = 10000;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

export function rateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  const cutoff = now - windowMs;

  if (store.size > MAX_KEYS) {
    // opportunistic cleanup
    for (const [k, v] of store) {
      if (!v.hits.length || v.hits[v.hits.length - 1] < cutoff) store.delete(k);
      if (store.size <= MAX_KEYS / 2) break;
    }
  }

  let bucket = store.get(key);
  if (!bucket) {
    bucket = { hits: [] };
    store.set(key, bucket);
  }
  bucket.hits = bucket.hits.filter((t) => t > cutoff);

  if (bucket.hits.length >= limit) {
    const resetAt = bucket.hits[0] + windowMs;
    return { allowed: false, remaining: 0, resetAt };
  }

  bucket.hits.push(now);
  return { allowed: true, remaining: limit - bucket.hits.length, resetAt: now + windowMs };
}
