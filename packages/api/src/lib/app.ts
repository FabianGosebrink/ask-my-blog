import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { AnswerCache, clientIp, DailyBudget, RateLimiter } from './limits.js';
import type { PublicAnswer } from './public-answer.js';

export interface AskStats {
  searches: number;
  retrieved: number;
  invalidSourceIds: number;
}

/** The one thing the API does. Injected so tests and local runs need no OpenAI key. */
export type Answerer = (
  question: string,
) => Promise<{ answer: PublicAnswer; stats: AskStats }>;

export interface ApiOptions {
  answer: Answerer;
  allowedOrigins: string[];
  /**
   * When set, questions need it in the X-Ask-Token header. Only the website knows it, so nobody can
   * call the API directly with a made-up X-Forwarded-For and dodge the per-visitor limit.
   */
  token?: string;
  perMinute?: number;
  perDay?: number;
  dailyBudget?: number;
  maxConcurrent?: number;
  timeoutMs?: number;
  cacheTtlMs?: number;
  /** Log question text. Off by default: questions can contain personal data. */
  logQuestions?: boolean;
  log?: (entry: Record<string, unknown>) => void;
  now?: () => number;
}

export const QUESTION_MIN = 3;
export const QUESTION_MAX = 500;

type ErrorCode =
  | 'unauthorized'
  | 'invalid_question'
  | 'rate_limited'
  | 'daily_limit'
  | 'busy'
  | 'timeout'
  | 'internal';

/** Compares hashes, so neither content nor length leaks through timing. */
function sameToken(a: string, b: string): boolean {
  const hash = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(hash(a), hash(b));
}

export function createApp(options: ApiOptions) {
  const now = options.now ?? Date.now;
  const log = options.log ?? ((e) => console.log(JSON.stringify(e)));
  const limiter = new RateLimiter(
    [
      { windowMs: 60_000, max: options.perMinute ?? 6 },
      { windowMs: 86_400_000, max: options.perDay ?? 40 },
    ],
    now,
  );
  const budget = new DailyBudget(options.dailyBudget ?? 1000, now);
  const cache = new AnswerCache<PublicAnswer>(
    500,
    options.cacheTtlMs ?? 86_400_000,
    now,
  );
  const maxConcurrent = options.maxConcurrent ?? 4;
  const timeoutMs = options.timeoutMs ?? 45_000;
  let inFlight = 0;

  const app = new Hono();

  app.use(
    '/api/*',
    cors({
      origin: (origin) =>
        options.allowedOrigins.includes(origin) ? origin : null,
      allowMethods: ['POST', 'OPTIONS'],
      allowHeaders: ['Content-Type'],
      maxAge: 86_400,
    }),
  );

  app.get('/health', (c) =>
    c.json({ ok: true, budgetRemainingToday: budget.remaining }),
  );

  app.post('/api/ask', bodyLimit({ maxSize: 4 * 1024 }), async (c) => {
    const id = randomUUID().slice(0, 8);
    const started = now();
    const fail = (
      status: 400 | 401 | 429 | 500 | 503 | 504,
      error: ErrorCode,
      message: string,
      extra: Record<string, unknown> = {},
    ) => {
      log({
        t: new Date(started).toISOString(),
        id,
        status,
        error,
        ms: now() - started,
        ...extra,
      });
      return c.json({ error, message }, status);
    };

    if (
      options.token &&
      !sameToken(c.req.header('x-ask-token') ?? '', options.token)
    ) {
      return fail(
        401,
        'unauthorized',
        'Please ask your question at https://offering.solutions/blog/ask/',
      );
    }

    let question: unknown;
    try {
      question = ((await c.req.json()) as { question?: unknown }).question;
    } catch {
      return fail(
        400,
        'invalid_question',
        'Send JSON like {"question": "..."}.',
      );
    }
    if (typeof question !== 'string')
      return fail(
        400,
        'invalid_question',
        'Send JSON like {"question": "..."}.',
      );
    question = question.trim();
    const q = question as string;
    if (q.length < QUESTION_MIN || q.length > QUESTION_MAX) {
      return fail(
        400,
        'invalid_question',
        `Questions must be ${QUESTION_MIN}–${QUESTION_MAX} characters long.`,
      );
    }

    const ip = clientIp(c.req.header('x-forwarded-for'), 'local');
    const retryAfter = limiter.take(ip);
    if (retryAfter) {
      c.header('Retry-After', String(retryAfter));
      return fail(
        429,
        'rate_limited',
        'Too many questions. Please wait a moment and try again.',
      );
    }

    const logQuestion = options.logQuestions ? { question: q } : {};
    const cached = cache.get(q);
    if (cached) {
      log({
        t: new Date(started).toISOString(),
        id,
        status: 200,
        cached: true,
        ms: now() - started,
        answerable: cached.answerable,
        citations: cached.citations.length,
        chars: q.length,
        ...logQuestion,
      });
      return c.json(cached);
    }

    if (inFlight >= maxConcurrent)
      return fail(
        503,
        'busy',
        'Lots of questions right now. Please try again in a few seconds.',
      );
    if (!budget.tryUse())
      return fail(
        503,
        'daily_limit',
        'The daily question limit is reached. Please come back tomorrow.',
      );

    inFlight++;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      });
      const { answer, stats } = await Promise.race([
        options.answer(q),
        timeout,
      ]);
      cache.set(q, answer);
      log({
        t: new Date(started).toISOString(),
        id,
        status: 200,
        cached: false,
        ms: now() - started,
        answerable: answer.answerable,
        citations: answer.citations.length,
        chars: q.length,
        ...stats,
        ...logQuestion,
      });
      return c.json(answer);
    } catch (e) {
      if ((e as Error).message === 'timeout')
        return fail(504, 'timeout', 'That took too long. Please try again.');
      return fail(
        500,
        'internal',
        'Something went wrong. Please try again later.',
        { detail: (e as Error).message.slice(0, 200) },
      );
    } finally {
      clearTimeout(timer);
      inFlight--;
    }
  });

  return app;
}
