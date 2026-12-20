/** Sliding-window limiter per key (e.g. client IP). In memory: fine for one instance. */
export class RateLimiter {
  private hits = new Map<string, number[]>();

  constructor(
    private readonly rules: { windowMs: number; max: number }[],
    private readonly now: () => number = Date.now,
  ) {}

  /** Records a hit and returns 0 if allowed, otherwise the seconds until the next slot frees up. */
  take(key: string): number {
    const t = this.now();
    const longest = Math.max(...this.rules.map((r) => r.windowMs));
    const list = (this.hits.get(key) ?? []).filter((h) => t - h < longest);
    for (const { windowMs, max } of this.rules) {
      const inWindow = list.filter((h) => t - h < windowMs);
      if (inWindow.length >= max) {
        this.hits.set(key, list);
        return Math.max(1, Math.ceil((inWindow[0] + windowMs - t) / 1000));
      }
    }
    list.push(t);
    this.hits.set(key, list);
    if (this.hits.size > 10_000) this.prune(t, longest);
    return 0;
  }

  private prune(t: number, longest: number) {
    for (const [key, list] of this.hits) {
      if (!list.some((h) => t - h < longest)) this.hits.delete(key);
    }
  }
}

/** Caps the total number of paid model calls per UTC day, across all users. */
export class DailyBudget {
  private day = '';
  private used = 0;

  constructor(
    private readonly maxPerDay: number,
    private readonly now: () => number = Date.now,
  ) {}

  tryUse(): boolean {
    const today = new Date(this.now()).toISOString().slice(0, 10);
    if (today !== this.day) {
      this.day = today;
      this.used = 0;
    }
    if (this.used >= this.maxPerDay) return false;
    this.used++;
    return true;
  }

  get remaining() {
    return Math.max(0, this.maxPerDay - this.used);
  }
}

/** Small TTL + LRU cache for answers to repeated questions. */
export class AnswerCache<T> {
  private entries = new Map<string, { value: T; expires: number }>();

  constructor(
    private readonly maxEntries: number,
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  static key(question: string): string {
    return question
      .toLowerCase()
      .replace(/[\s?!.]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  get(question: string): T | undefined {
    const k = AnswerCache.key(question);
    const e = this.entries.get(k);
    if (!e) return undefined;
    if (e.expires < this.now()) {
      this.entries.delete(k);
      return undefined;
    }
    // refresh LRU position
    this.entries.delete(k);
    this.entries.set(k, e);
    return e.value;
  }

  set(question: string, value: T) {
    const k = AnswerCache.key(question);
    this.entries.delete(k);
    this.entries.set(k, { value, expires: this.now() + this.ttlMs });
    while (this.entries.size > this.maxEntries) {
      this.entries.delete(this.entries.keys().next().value!);
    }
  }
}

/**
 * Client IP behind Azure App Service, which sets X-Forwarded-For to
 * "ip:port" (IPv4) or "[ip]:port" (IPv6), possibly followed by proxies.
 */
export function clientIp(
  forwardedFor: string | undefined,
  fallback = 'unknown',
): string {
  const first = forwardedFor?.split(',')[0]?.trim();
  if (!first) return fallback;
  const v6 = /^\[([^\]]+)\](?::\d+)?$/.exec(first);
  if (v6) return v6[1];
  const v4 = /^(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?$/.exec(first);
  if (v4) return v4[1];
  return first;
}
