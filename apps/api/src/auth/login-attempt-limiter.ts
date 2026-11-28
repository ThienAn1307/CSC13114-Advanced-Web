import { createHash } from 'node:crypto';

const WINDOW_MS = 15 * 60 * 1000;
const MAX_KEYS = 10_000;

interface Bucket {
  attempts: number;
  expiresAt: number;
}

/** Per-process fixed windows; pending requests reserve capacity before any async work. */
export class LoginAttemptLimiter {
  private readonly buckets = new Map<string, Bucket>();

  reserve(email: string, peer: string): (() => void) | null {
    const now = Date.now();
    const digest = (value: string): string => createHash('sha256').update(value).digest('hex');
    const keys = [`email-peer:${digest(JSON.stringify([email, peer]))}`, `peer:${digest(peer)}`];
    const limits = [5, 100];

    for (const key of keys) {
      const bucket = this.buckets.get(key);
      if (bucket && bucket.expiresAt <= now) this.buckets.delete(key);
    }
    if (keys.some((key, index) => (this.buckets.get(key)?.attempts ?? 0) >= limits[index]!)) {
      return null;
    }
    const missing = keys.filter((key) => !this.buckets.has(key)).length;
    if (this.buckets.size + missing > MAX_KEYS) {
      for (const [key, bucket] of this.buckets) {
        if (bucket.expiresAt <= now) this.buckets.delete(key);
      }
      if (this.buckets.size + missing > MAX_KEYS) return null;
    }

    const reserved = keys.map((key) => {
      const bucket = this.buckets.get(key) ?? { attempts: 0, expiresAt: now + WINDOW_MS };
      bucket.attempts++;
      this.buckets.set(key, bucket);
      return bucket;
    });
    return () => {
      keys.forEach((key, index) => {
        const bucket = reserved[index]!;
        if (this.buckets.get(key) !== bucket) return;
        if (--bucket.attempts === 0) this.buckets.delete(key);
      });
    };
  }
}
