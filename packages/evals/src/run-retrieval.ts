#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  buildIndex,
  CachingEmbedder,
  FileVectorStore,
  OpenAIEmbedder,
  retrieve,
  type Chunk,
  type Embedder,
} from '@ask-my-blog/core';
import { HashingEmbedder } from './lib/hashing-embedder.js';
import {
  checkThresholds,
  scoreQuestion,
  summarize,
  type EvalQuestion,
  type QuestionResult,
  type RetrievalSummary,
  type Thresholds,
} from './lib/retrieval-metrics.js';

try {
  process.loadEnvFile('.env');
} catch {
  // no .env: rely on the environment
}

const DATA_DIR = resolve(process.env['ASK_MY_BLOG_DATA'] ?? 'data');

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

function report(
  summary: RetrievalSummary,
  results: QuestionResult[],
  meta: { model: string; k: number },
): string {
  const lines = [
    `# Retrieval eval`,
    ``,
    `Embedding model: \`${meta.model}\` · top ${meta.k} chunks (what the agent sees) · ${summary.questions} scored questions`,
    ``,
    `| Metric | Value |`,
    `| --- | --- |`,
    `| hit@1 | ${pct(summary.hitAt1)} |`,
    `| hit@3 | ${pct(summary.hitAt3)} |`,
    `| hit@5 | ${pct(summary.hitAt5)} |`,
    `| MRR | ${summary.mrr.toFixed(3)} |`,
    `| recall@5 | ${pct(summary.recallAt5)} |`,
    ``,
    `| Kind | Questions | hit@5 | MRR |`,
    `| --- | --- | --- | --- |`,
    ...Object.entries(summary.byKind).map(
      ([k, v]) =>
        `| ${k} | ${v.questions} | ${pct(v.hitAt5)} | ${v.mrr.toFixed(3)} |`,
    ),
    ``,
    `Top similarity: in-scope min ${summary.topScore.inScopeMin.toFixed(3)}, median ${summary.topScore.inScopeMedian.toFixed(3)}; out-of-scope max ${summary.topScore.outOfScopeMax?.toFixed(3) ?? 'n/a'}`,
    ``,
  ];
  const misses = results.filter(
    (r) => r.kind !== 'out-of-scope' && (r.firstRelevantRank ?? 99) > 1,
  );
  if (misses.length) {
    lines.push(
      `## Not ranked first`,
      ``,
      `| id | rank | question | expected | got first |`,
      `| --- | --- | --- | --- | --- |`,
    );
    for (const r of misses) {
      lines.push(
        `| ${r.id} | ${r.firstRelevantRank ?? 'miss'} | ${r.question} | ${r.relevant.join(', ')} | ${r.rankedPosts[0] ?? '-'} |`,
      );
    }
  }
  return lines.join('\n') + '\n';
}

async function main() {
  const { values } = parseArgs({
    options: {
      questions: { type: 'string', default: 'evals/questions.json' },
      thresholds: { type: 'string', default: 'evals/thresholds.json' },
      k: { type: 'string', default: '6' },
      embedder: { type: 'string', default: 'openai' },
      report: { type: 'string' },
    },
  });
  const k = Number(values.k);
  const reportPath =
    values.report ??
    (values.embedder === 'hashing'
      ? 'evals/results/retrieval-hashing.md'
      : 'evals/results/retrieval.md');
  const { questions } = JSON.parse(
    await readFile(values.questions!, 'utf8'),
  ) as { questions: EvalQuestion[] };
  const thresholds = JSON.parse(await readFile(values.thresholds!, 'utf8')) as {
    retrieval: Thresholds;
  };

  let embedder: Embedder;
  let store: FileVectorStore;
  if (values.embedder === 'hashing') {
    // Lexical baseline: builds its own index from chunks.json, no API needed.
    embedder = new HashingEmbedder();
    store = new FileVectorStore(`${DATA_DIR}/index.hashing.json`);
    const chunks = JSON.parse(
      await readFile(`${DATA_DIR}/chunks.json`, 'utf8'),
    ) as Chunk[];
    await buildIndex(chunks, embedder, store);
  } else {
    if (!process.env['OPENAI_API_KEY'])
      throw new Error('OPENAI_API_KEY is not set (or use --embedder hashing)');
    store = new FileVectorStore(`${DATA_DIR}/index.json`);
    await store.load();
    if (!store.all().length)
      throw new Error(
        `${DATA_DIR}/index.json is empty. Run "npm run blog -- index" first.`,
      );
    const inner = new OpenAIEmbedder({ model: store.model });
    embedder = new CachingEmbedder(
      inner,
      `${DATA_DIR}/eval-question-embeddings.json`,
    );
  }

  const results: QuestionResult[] = [];
  for (const q of questions) {
    const hits = await retrieve(q.question, embedder, store, { k });
    results.push(
      scoreQuestion(
        q,
        hits.map((h) => ({ postId: h.chunk.postId, score: h.score })),
      ),
    );
  }
  const summary = summarize(results);
  const markdown = report(summary, results, { model: embedder.model, k });

  await mkdir(dirname(reportPath), { recursive: true });
  await writeFile(reportPath, markdown);
  await writeFile(
    `${DATA_DIR}/eval-retrieval-${embedder.model}.json`,
    JSON.stringify({ summary, results }, null, 2),
  );
  console.log(markdown);
  if (embedder instanceof CachingEmbedder)
    console.log(
      `question embeddings: ${embedder.hits} cached, ${embedder.misses} new`,
    );

  const failures =
    values.embedder === 'hashing'
      ? []
      : checkThresholds(summary, thresholds.retrieval);
  if (failures.length) {
    console.error(`\nFAILED thresholds: ${failures.join('; ')}`);
    process.exitCode = 1;
  } else if (values.embedder !== 'hashing') {
    console.log('All retrieval thresholds met.');
  }
}

main().catch((e: Error) => {
  console.error(`Error: ${e.message}`);
  process.exit(1);
});
