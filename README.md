# ask-my-blog

Question answering over the ~128 posts of [offering.solutions](https://offering.solutions/blog/), with every answer citing the posts it is based on.

Built with Node + TypeScript, the [OpenAI Agents SDK](https://github.com/openai/openai-agents-js) and OpenAI embeddings, in an Nx workspace. Retrieval is hand-rolled (no framework) so every step is visible and testable.

## How it works

```
Analog Markdown ──import──▶ posts.json ──chunk──▶ chunks.json ──index──▶ index.json
 (src/content/blog)                                               (embeddings)
                                                                       │
                          question ──▶ agent ──search_blog tool──▶ retrieve (cosine, top-k)
                                         │
                                         ▼
                                answer with [S1] markers + validated citations
```

- **Import**: reads the site's Analog content files (YAML frontmatter + Markdown) and builds each post's public URL from date and slug. `--feed` cross-checks every URL against the live RSS feed, so citations can't point at pages that don't exist.
- **Chunk**: splits by heading (H2/H3 path kept as metadata), targets ≤500 tokens, never splits a fenced code block, merges tiny sections, and keeps image alt text. The embedded text is prefixed with `Post title > Section > Subsection` so short sections still have context.
- **Index**: `text-embedding-3-small`, batched. Chunks are content-hashed, so re-indexing after editing one post only embeds the changed chunks. Storage sits behind a `VectorStore` interface: a JSON file today, pgvector later.
- **Ask**: an Agents SDK agent with one tool, `search_blog`. It may refine its query (max 3 searches), must answer only from retrieved passages, and returns structured output (`answerable`, `answer`, `citedSourceIds`). The code then checks every cited id against what was actually retrieved and reports any id that wasn't (`invalidSourceIds`), which is a grounding failure the evals will count. Retrieval caps chunks per post so one long post can't crowd out the others.

## Run it

```bash
npm install
cp .env.example .env            # add OPENAI_API_KEY

npm run blog -- import --content ../offering-solutions-website/src/content/blog
npm run blog -- chunk
npm run blog -- index
npm run blog -- search "signal store custom feature"     # retrieval only
npm run blog -- ask "How do I extend the NgRx Signal Store with a custom feature?"
npm run blog -- ask "..." --json                           # full result incl. retrieved chunks
```

Generated files go to `data/` (git-ignored).

## Evals

`evals/questions.json` holds 52 questions with the post(s) that should answer them: single-post, multi-post, German and cross-lingual (German question / English post and vice versa), plus out-of-scope questions the blog doesn't cover. Questions are phrased like a reader would ask, not copied from headings.

```bash
npm run eval:retrieval            # OpenAI embeddings, fails if below evals/thresholds.json
npm run eval:retrieval:baseline   # lexical bag-of-words baseline, offline, no API
```

Retrieval is scored on what the agent actually sees (top 6 chunks, max 3 per post), ranked by post: hit@1/3/5, MRR and recall@5 for multi-post questions. Question embeddings are cached, so reruns cost nothing. The report (`evals/results/retrieval.md`) lists every question whose expected post wasn't ranked first. It also compares top similarity scores for in-scope and out-of-scope questions, which is the input for a refusal threshold.

## Layout

| Package         | What                                                         |
| --------------- | ------------------------------------------------------------ |
| `packages/core` | import, chunking, embeddings, vector store, retrieval, agent |
| `packages/cli`  | `import` / `chunk` / `index` / `search` / `ask` commands     |

```bash
npx nx run-many -t test typecheck
```

## Roadmap

1. ~~Import, chunk, embed, CLI~~
2. ~~Retrieval evals~~ · answer evals: correctness graded by an LLM against reference answers, citation validity, refusals
3. Evals in CI
4. Angular chat UI (+ a small HTTP API over `askBlog`)
5. Postgres + pgvector behind `VectorStore`
