#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { askBlog, FileVectorStore, OpenAIEmbedder } from '@ask-my-blog/core';
import { createApp, type Answerer } from './lib/app.js';
import { toPublicAnswer } from './lib/public-answer.js';

try {
  process.loadEnvFile('.env');
} catch {
  // no .env: App Service settings or the shell provide the environment
}

const env = (name: string, fallback?: string): string => {
  const v = process.env[name] ?? fallback;
  if (v === undefined) throw new Error(`${name} is not set`);
  return v;
};
const num = (name: string, fallback: number) =>
  Number(process.env[name] ?? fallback);

async function main() {
  // Next to the bundle in production, in data/ during development.
  const indexPath =
    process.env['INDEX_PATH'] ??
    (existsSync('index.json') ? 'index.json' : 'data/index.json');
  const store = new FileVectorStore(indexPath);
  await store.load();
  if (!store.all().length)
    throw new Error(`No chunks in ${indexPath}. Build the index first.`);
  env('OPENAI_API_KEY');
  const embedder = new OpenAIEmbedder({ model: store.model });

  const answer: Answerer = async (question) => {
    const result = await askBlog(question, { embedder, store });
    return {
      answer: toPublicAnswer(result),
      stats: {
        searches: result.searches.length,
        retrieved: result.retrieved.length,
        invalidSourceIds: result.invalidSourceIds.length,
      },
    };
  };

  const app = createApp({
    answer,
    allowedOrigins: env(
      'ALLOWED_ORIGINS',
      'https://offering.solutions,http://localhost:4200,http://localhost:5173',
    )
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    token: process.env['ASK_API_TOKEN'] || undefined,
    perMinute: num('RATE_PER_MINUTE', 6),
    perDay: num('RATE_PER_DAY', 40),
    dailyBudget: num('DAILY_BUDGET', 1000),
    maxConcurrent: num('MAX_CONCURRENT', 4),
    logQuestions: process.env['LOG_QUESTIONS'] === 'true',
  });

  const port = num('PORT', 3000);
  serve({ fetch: app.fetch, port }, () => {
    console.log(
      JSON.stringify({
        msg: 'ask-my-blog api listening',
        port,
        chunks: store.all().length,
        model: store.model,
      }),
    );
  });
}

main().catch((e: Error) => {
  console.error(`Error: ${e.message}`);
  process.exit(1);
});
