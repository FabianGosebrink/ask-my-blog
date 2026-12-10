import { embeddingInput } from '../chunking/markdown-chunker.js';
import type { Chunk, ScoredChunk } from '../types.js';
import type { Embedder } from './embedder.js';
import {
  contentHash,
  type IndexedChunk,
  type VectorStore,
} from './vector-store.js';

export interface IndexResult {
  total: number;
  embedded: number;
  reused: number;
}

/**
 * Embeds chunks and writes them to the store. Chunks whose text did not
 * change since the last run keep their vector, so re-indexing after editing
 * one post only costs that post's chunks.
 */
export async function buildIndex(
  chunks: Chunk[],
  embedder: Embedder,
  store: VectorStore,
): Promise<IndexResult> {
  await store.load();
  const sameModel = store.model === embedder.model;
  const previous = new Map(
    sameModel ? store.all().map((i) => [i.contentHash, i.vector] as const) : [],
  );

  const inputs = chunks.map(embeddingInput);
  const hashes = inputs.map(contentHash);
  const todo = chunks.map((_, i) => i).filter((i) => !previous.has(hashes[i]));
  const vectors = await embedder.embed(todo.map((i) => inputs[i]));
  const fresh = new Map(todo.map((i, n) => [hashes[i], vectors[n]] as const));

  const items: IndexedChunk[] = chunks.map((chunk, i) => ({
    chunk,
    contentHash: hashes[i],
    vector: fresh.get(hashes[i]) ?? previous.get(hashes[i])!,
  }));
  await store.replaceAll(items, { model: embedder.model });
  return {
    total: chunks.length,
    embedded: todo.length,
    reused: chunks.length - todo.length,
  };
}

export interface RetrieveOptions {
  k?: number;
  /** At most this many chunks from one post, so one long post can't crowd out the rest. */
  perPost?: number;
}

export async function retrieve(
  question: string,
  embedder: Embedder,
  store: VectorStore,
  { k = 6, perPost = 3 }: RetrieveOptions = {},
): Promise<ScoredChunk[]> {
  const [vector] = await embedder.embed([question]);
  const candidates = await store.search(vector, k * 4);
  const perPostCount = new Map<string, number>();
  const out: ScoredChunk[] = [];
  for (const hit of candidates) {
    const n = perPostCount.get(hit.chunk.postId) ?? 0;
    if (n >= perPost) continue;
    perPostCount.set(hit.chunk.postId, n + 1);
    out.push(hit);
    if (out.length === k) break;
  }
  return out;
}
