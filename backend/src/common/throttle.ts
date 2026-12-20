import { HttpException } from '@nestjs/common';

/** Slows down guessing: after `max` failures within `windowMs`, a caller has to wait. Kept in memory, per process. */
export class Throttle {
  private readonly seen = new Map<string, { n: number; until: number }>();
  constructor(private readonly max: number, private readonly windowMs: number) {}

  /** Runs `fn`; a throw counts as a failure, success clears the count. */
  guard<T>(key: string, fn: () => T): T {
    this.check(key);
    try { const r = fn(); this.seen.delete(key); return r; }
    catch (e) { this.hit(key); throw e; }
  }

  check(key: string) {
    const s = this.seen.get(key);
    if (s && s.until > Date.now() && s.n >= this.max) throw new HttpException('Too many tries. Wait a few minutes.', 429);
  }

  hit(key: string) {
    const t = Date.now(), s = this.seen.get(key);
    if (s && s.until > t) { s.n++; return; }
    if (this.seen.size > 5000) for (const [k, v] of this.seen) if (v.until <= t) this.seen.delete(k);
    this.seen.set(key, { n: 1, until: t + this.windowMs });
  }
}
