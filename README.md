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
2. Angular chat UI (+ a small HTTP API over `askBlog`)
3. Evals in CI: 30–50 questions with known source posts; retrieval hit@k / MRR, answer correctness (LLM-graded against a reference), citation validity
4. Postgres + pgvector behind `VectorStore`
