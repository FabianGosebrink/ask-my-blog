import { describe, expect, it } from 'vitest';
import { createApp, type Answerer } from './app.js';
import type { PublicAnswer } from './public-answer.js';

const ORIGIN = 'https://offering.solutions';
const answerFor = (q: string): PublicAnswer => ({
  answerable: true,
  answer: `About ${q} [1].`,
  citations: [
    {
      n: 1,
      title: 'Post',
      url: 'https://offering.solutions/blog/articles/2026/01/01/post/',
      section: '',
    },
  ],
});

function setup(overrides: Partial<Parameters<typeof createApp>[0]> = {}) {
  let calls = 0;
  const logs: Record<string, unknown>[] = [];
  let clock = Date.parse('2026-12-19T10:00:00Z');
  const answer: Answerer = async (q) => {
    calls++;
    return {
      answer: answerFor(q),
      stats: { searches: 1, retrieved: 6, invalidSourceIds: 0 },
    };
  };
  const app = createApp({
    answer,
    allowedOrigins: [ORIGIN],
    log: (e) => logs.push(e),
    now: () => clock,
    ...overrides,
  });
  const ask = (question: unknown, ip = '1.2.3.4:5555', origin = ORIGIN) =>
    app.request('/api/ask', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        'x-forwarded-for': ip,
      },
      body: JSON.stringify({ question }),
    });
  return {
    app,
    ask,
    logs,
    calls: () => calls,
    tick: (ms: number) => (clock += ms),
  };
}

describe('POST /api/ask', () => {
  it('answers with citations and CORS for the blog origin', async () => {
    const { ask } = setup();
    const res = await ask('How do signals work?');
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(await res.json()).toEqual(answerFor('How do signals work?'));
  });

  it('answers only callers with the token when one is set', async () => {
    const { app, calls } = setup({ token: 'secret' });
    const ask = (headers: Record<string, string>) =>
      app.request('/api/ask', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ question: 'How do signals work?' }),
      });
    expect((await ask({})).status).toBe(401);
    expect((await ask({ 'x-ask-token': 'wrong' })).status).toBe(401);
    expect(calls()).toBe(0);
    expect((await ask({ 'x-ask-token': 'secret' })).status).toBe(200);
    expect((await app.request('/health')).status).toBe(200);
  });

  it('does not allow other origins', async () => {
    const { ask } = setup();
    const res = await ask(
      'How do signals work?',
      '1.2.3.4',
      'https://evil.example',
    );
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it.each([[''], ['hi'], ['x'.repeat(501)], [42], [null]])(
    'rejects invalid question %#',
    async (q) => {
      const { ask, calls } = setup();
      const res = await ask(q);
      expect(res.status).toBe(400);
      expect(calls()).toBe(0);
    },
  );

  it('serves repeated questions from the cache, ignoring case and trailing "?"', async () => {
    const { ask, calls, logs } = setup();
    await ask('How do signals work?');
    const res = await ask('how do SIGNALS work');
    expect(res.status).toBe(200);
    expect(calls()).toBe(1);
    expect(logs.at(-1)).toMatchObject({ cached: true });
  });

  it('rate-limits per IP, with Retry-After, and resets after the window', async () => {
    const { ask, tick } = setup({ perMinute: 2 });
    expect((await ask('question one', '9.9.9.9:1')).status).toBe(200);
    expect((await ask('question two', '9.9.9.9:2')).status).toBe(200);
    const limited = await ask('question three', '9.9.9.9:3');
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await ask('question three', '8.8.8.8:1')).status).toBe(200);
    tick(61_000);
    expect((await ask('question four', '9.9.9.9:4')).status).toBe(200);
  });

  it('stops paid calls when the daily budget is used up, and resets the next day', async () => {
    const { ask, tick } = setup({ dailyBudget: 1 });
    expect((await ask('first question', '1.1.1.1')).status).toBe(200);
    const res = await ask('second question', '2.2.2.2');
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: 'daily_limit' });
    // cached answers still work when the budget is gone
    expect((await ask('first question', '3.3.3.3')).status).toBe(200);
    tick(86_400_000);
    expect((await ask('second question', '2.2.2.2')).status).toBe(200);
  });

  it('times out slow answers', async () => {
    const { ask } = setup({
      timeoutMs: 20,
      answer: () => new Promise(() => undefined),
    });
    const res = await ask('a slow question');
    expect(res.status).toBe(504);
  });

  it('hides internal errors from the client but logs them', async () => {
    const { ask, logs } = setup({
      answer: async () => {
        throw new Error('OpenAI 429: no credits');
      },
    });
    const res = await ask('any question');
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('OpenAI');
    expect(logs.at(-1)).toMatchObject({
      status: 500,
      detail: 'OpenAI 429: no credits',
    });
  });

  it('does not log question text unless enabled', async () => {
    const off = setup();
    await off.ask('my private question');
    expect(JSON.stringify(off.logs)).not.toContain('private');

    const on = setup({ logQuestions: true });
    await on.ask('my private question');
    expect(on.logs.at(-1)).toMatchObject({ question: 'my private question' });
  });
});

describe('GET /health', () => {
  it('reports the remaining budget', async () => {
    const { app } = setup({ dailyBudget: 5 });
    expect(await (await app.request('/health')).json()).toEqual({
      ok: true,
      budgetRemainingToday: 5,
    });
  });
});
