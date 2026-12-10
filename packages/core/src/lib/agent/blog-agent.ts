import { Agent, run, tool } from '@openai/agents';
import { z } from 'zod';
import type { ScoredChunk } from '../types.js';
import type { Embedder } from '../retrieval/embedder.js';
import { retrieve } from '../retrieval/indexer.js';
import type { VectorStore } from '../retrieval/vector-store.js';

export const AnswerSchema = z.object({
  answerable: z
    .boolean()
    .describe('false if the retrieved posts do not contain the answer'),
  answer: z
    .string()
    .describe(
      'Markdown answer. Every factual sentence ends with source markers like [S1] or [S1][S3].',
    ),
  citedSourceIds: z
    .array(z.string())
    .describe('Every source id used in the answer, e.g. ["S1","S3"]'),
});

export interface Citation {
  sourceId: string;
  title: string;
  url: string;
  section: string;
}

export interface AskResult {
  question: string;
  answerable: boolean;
  answer: string;
  /** Posts the answer is based on, deduplicated by URL. */
  citations: Citation[];
  /** Everything the agent retrieved, in order (for evals and debugging). */
  retrieved: (ScoredChunk & { sourceId: string })[];
  /** Source ids the model cited that were never retrieved: a grounding failure. */
  invalidSourceIds: string[];
  searches: string[];
}

export interface BlogAgentOptions {
  embedder: Embedder;
  store: VectorStore;
  /** Model for answering. Defaults to the Agents SDK default (override with OPENAI_MODEL). */
  model?: string;
  k?: number;
  maxSearches?: number;
}

const INSTRUCTIONS = `You answer questions about Fabian Gosebrink's blog (offering.solutions): Angular, Nx, NgRx, ASP.NET Core, testing, and a few personal posts.

Rules:
- Always call search_blog before answering. You may search again with a rephrased or narrower query (max {maxSearches} searches) if the first results are off.
- Answer ONLY from the search results. Do not add facts from general knowledge, even if you know them.
- After every sentence that states something from a source, add its marker, e.g. [S2]. Use only ids you got from search_blog.
- If the results don't answer the question, set answerable=false and say briefly that the blog doesn't cover it; you may name the closest related posts.
- Keep code snippets short and only quote code that appears in the sources.
- Answer in the language of the question (some posts are German).`;

function formatSource(sourceId: string, hit: ScoredChunk): string {
  const c = hit.chunk;
  const section = c.headingPath.join(' > ') || '(intro)';
  return `<source id="${sourceId}" title="${c.postTitle}" date="${c.date}" section="${section}">\n${c.text}\n</source>`;
}

/** Answers one question with citations. A fresh agent per question keeps source ids scoped to the run. */
export async function askBlog(
  question: string,
  options: BlogAgentOptions,
): Promise<AskResult> {
  const { embedder, store, k = 6, maxSearches = 3 } = options;
  const model = options.model ?? process.env['OPENAI_MODEL'];
  const retrieved: AskResult['retrieved'] = [];
  const byChunkId = new Map<string, string>();
  const searches: string[] = [];

  const searchBlog = tool({
    name: 'search_blog',
    description:
      'Semantic search over all blog posts. Returns the most relevant passages with source ids.',
    parameters: z.object({
      query: z
        .string()
        .describe('What to look for, phrased like the content you expect'),
    }),
    execute: async ({ query }) => {
      if (searches.length >= maxSearches)
        return 'Search limit reached. Answer with the sources you have.';
      searches.push(query);
      const hits = await retrieve(query, embedder, store, { k });
      return hits
        .map((hit) => {
          let id = byChunkId.get(hit.chunk.id);
          if (!id) {
            id = `S${byChunkId.size + 1}`;
            byChunkId.set(hit.chunk.id, id);
            retrieved.push({ ...hit, sourceId: id });
          }
          return formatSource(id, hit);
        })
        .join('\n\n');
    },
  });

  const agent = new Agent({
    name: 'ask-my-blog',
    instructions: INSTRUCTIONS.replace('{maxSearches}', String(maxSearches)),
    tools: [searchBlog],
    outputType: AnswerSchema,
    ...(model ? { model } : {}),
  });

  const result = await run(agent, question, { maxTurns: maxSearches + 3 });
  const output = result.finalOutput;
  if (!output) throw new Error('Agent returned no output');

  // Ground-truth the citations: ids in the text and in citedSourceIds must exist.
  const known = new Map(retrieved.map((r) => [r.sourceId, r] as const));
  const idsInText = [...output.answer.matchAll(/\[(S\d+)\]/g)].map((m) => m[1]);
  const usedIds = [...new Set([...output.citedSourceIds, ...idsInText])];
  const invalidSourceIds = usedIds.filter((id) => !known.has(id));

  const citations: Citation[] = [];
  const seenUrls = new Set<string>();
  for (const id of usedIds) {
    const hit = known.get(id);
    if (!hit || seenUrls.has(hit.chunk.url)) continue;
    seenUrls.add(hit.chunk.url);
    citations.push({
      sourceId: id,
      title: hit.chunk.postTitle,
      url: hit.chunk.url,
      section: hit.chunk.headingPath.join(' > '),
    });
  }

  return {
    question,
    answerable: output.answerable && citations.length > 0,
    answer: output.answer,
    citations,
    retrieved,
    invalidSourceIds,
    searches,
  };
}
