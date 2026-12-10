#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  askBlog,
  buildIndex,
  chunkPosts,
  compareWithFeed,
  FileVectorStore,
  importAnalogPosts,
  OpenAIEmbedder,
  parseRssFeed,
  retrieve,
  type Chunk,
  type Post,
} from '@ask-my-blog/core';

try {
  process.loadEnvFile('.env');
} catch {
  // no .env: rely on the environment
}

const DATA_DIR = resolve(process.env['ASK_MY_BLOG_DATA'] ?? 'data');
const paths = {
  posts: `${DATA_DIR}/posts.json`,
  chunks: `${DATA_DIR}/chunks.json`,
  index: `${DATA_DIR}/index.json`,
};

const HELP = `ask-my-blog

  import --content <dir> [--base-url <url>] [--feed <feed.xml>]
        Read Analog Markdown posts into ${paths.posts}. With --feed, check
        every post URL against the published RSS feed.
  chunk [--max-tokens 500] [--min-tokens 80]
        Split posts into heading-based chunks -> ${paths.chunks}
  index Embed chunks (only new/changed ones) -> ${paths.index}
  search "<query>" [-k 6]
        Retrieval only, no LLM call. Handy for debugging.
  ask "<question>" [--json]
        Answer with citations.

Env: OPENAI_API_KEY (index, search, ask), OPENAI_MODEL, EMBEDDING_MODEL, ASK_MY_BLOG_DATA`;

async function readJson<T>(path: string): Promise<T> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(
        `${path} not found. Run the previous step first (import -> chunk -> index).`,
      );
    }
    throw e;
  }
}

async function writeJson(path: string, data: unknown) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(data, null, 2));
}

const embedder = () => {
  if (!process.env['OPENAI_API_KEY']) {
    throw new Error('OPENAI_API_KEY is not set (put it in .env)');
  }
  return new OpenAIEmbedder({ model: process.env['EMBEDDING_MODEL'] });
};

async function openStore() {
  const store = new FileVectorStore(paths.index);
  await store.load();
  if (!store.all().length)
    throw new Error(`${paths.index} is empty. Run "index" first.`);
  return store;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      content: { type: 'string' },
      'base-url': { type: 'string', default: 'https://offering.solutions' },
      feed: { type: 'string' },
      'max-tokens': { type: 'string', default: '500' },
      'min-tokens': { type: 'string', default: '80' },
      k: { type: 'string', short: 'k', default: '6' },
      json: { type: 'boolean', default: false },
    },
  });

  switch (command) {
    case 'import': {
      if (!values.content)
        throw new Error(
          '--content <dir> is required (your Analog src/content/blog folder)',
        );
      const posts = await importAnalogPosts(resolve(values.content), {
        baseUrl: values['base-url']!,
      });
      await writeJson(paths.posts, posts);
      console.log(`Imported ${posts.length} posts -> ${paths.posts}`);
      if (values.feed) {
        const check = compareWithFeed(
          posts.map((p) => p.url),
          parseRssFeed(await readFile(values.feed, 'utf8')),
        );
        console.log(
          `Feed check: ${check.missingFromFeed.length} URLs not in feed, ${check.missingFromImport.length} feed items not imported`,
        );
        for (const u of check.missingFromFeed)
          console.log(`  not in feed: ${u}`);
        for (const u of check.missingFromImport)
          console.log(`  not imported: ${u}`);
        if (check.missingFromFeed.length || check.missingFromImport.length)
          process.exitCode = 1;
      }
      break;
    }
    case 'chunk': {
      const posts = await readJson<Post[]>(paths.posts);
      const chunks = chunkPosts(posts, {
        maxTokens: Number(values['max-tokens']),
        minTokens: Number(values['min-tokens']),
      });
      await writeJson(paths.chunks, chunks);
      const sizes = chunks.map((c) => c.tokens).sort((a, b) => a - b);
      const pct = (p: number) => sizes[Math.floor((sizes.length - 1) * p)];
      console.log(
        `${posts.length} posts -> ${chunks.length} chunks -> ${paths.chunks}`,
      );
      console.log(
        `tokens/chunk: p10 ${pct(0.1)}, median ${pct(0.5)}, p90 ${pct(0.9)}, max ${sizes.at(-1)}; total ~${sizes.reduce((a, b) => a + b, 0)}`,
      );
      break;
    }
    case 'index': {
      const chunks = await readJson<Chunk[]>(paths.chunks);
      const e = embedder();
      const result = await buildIndex(
        chunks,
        e,
        new FileVectorStore(paths.index),
      );
      console.log(
        `Indexed ${result.total} chunks with ${e.model} (${result.embedded} embedded, ${result.reused} reused) -> ${paths.index}`,
      );
      break;
    }
    case 'search': {
      const query = positionals.join(' ');
      if (!query) throw new Error('search "<query>"');
      const hits = await retrieve(query, embedder(), await openStore(), {
        k: Number(values.k),
      });
      for (const h of hits) {
        console.log(
          `${h.score.toFixed(3)}  ${h.chunk.postTitle}${h.chunk.headingPath.length ? ' > ' + h.chunk.headingPath.join(' > ') : ''}\n       ${h.chunk.url}`,
        );
      }
      break;
    }
    case 'ask': {
      const question = positionals.join(' ');
      if (!question) throw new Error('ask "<question>"');
      const result = await askBlog(question, {
        embedder: embedder(),
        store: await openStore(),
      });
      if (values.json) {
        console.log(JSON.stringify(result, null, 2));
        break;
      }
      console.log(`\n${result.answer}\n`);
      const ids = new Map(result.citations.map((c) => [c.sourceId, c]));
      if (result.citations.length) {
        console.log('Sources:');
        for (const c of ids.values())
          console.log(
            `  [${c.sourceId}] ${c.title}${c.section ? ` (${c.section})` : ''}\n       ${c.url}`,
          );
      }
      if (result.invalidSourceIds.length)
        console.warn(
          `\n! Cited unknown sources: ${result.invalidSourceIds.join(', ')}`,
        );
      console.log(
        `\n(searches: ${result.searches.map((s) => `"${s}"`).join(', ')})`,
      );
      break;
    }
    default:
      console.log(HELP);
      if (command && command !== 'help') process.exitCode = 1;
  }
}

main().catch((e: Error) => {
  console.error(`Error: ${e.message}`);
  process.exit(1);
});
