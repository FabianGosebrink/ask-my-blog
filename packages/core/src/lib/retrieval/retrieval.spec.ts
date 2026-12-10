import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Chunk } from '../types.js';
import type { Embedder } from './embedder.js';
import { buildIndex, retrieve } from './indexer.js';
import { FileVectorStore } from './vector-store.js';

/** Deterministic fake: one dimension per keyword. */
const KEYWORDS = ['signal', 'rxjs', 'nx', 'cypress'];
class KeywordEmbedder implements Embedder {
  readonly model = 'fake-keywords';
  calls: string[][] = [];
  async embed(texts: string[]) {
    this.calls.push(texts);
    return texts.map((t) =>
      KEYWORDS.map((k) => (t.toLowerCase().includes(k) ? 1 : 0) + 0.01),
    );
  }
}

const chunk = (postId: string, i: number, text: string): Chunk => ({
  id: `${postId}#${i}`,
  postId,
  postTitle: postId,
  url: `https://x.dev/${postId}/`,
  date: '2026-01-01',
  headingPath: [],
  text,
  tokens: 10,
});

const chunks = [
  chunk('signals', 0, 'signal basics'),
  chunk('signals', 1, 'signal effects'),
  chunk('signals', 2, 'signal store'),
  chunk('signals', 3, 'signal inputs'),
  chunk('nx', 0, 'nx workspaces'),
  chunk('testing', 0, 'cypress e2e'),
];

describe('index and retrieve', () => {
  it('finds the right post and caps chunks per post', async () => {
    const store = new FileVectorStore(
      join(await mkdtemp(join(tmpdir(), 'amb-')), 'index.json'),
    );
    const embedder = new KeywordEmbedder();
    await buildIndex(chunks, embedder, store);

    const hits = await retrieve('how do signals work', embedder, store, {
      k: 5,
      perPost: 2,
    });
    expect(hits[0].chunk.postId).toBe('signals');
    expect(hits.filter((h) => h.chunk.postId === 'signals')).toHaveLength(2);

    const nx = await retrieve('nx', embedder, store, { k: 1 });
    expect(nx[0].chunk.postId).toBe('nx');
  });

  it('re-embeds only changed chunks and survives a reload from disk', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'amb-')), 'index.json');
    const first = new KeywordEmbedder();
    expect(
      await buildIndex(chunks, first, new FileVectorStore(path)),
    ).toMatchObject({ embedded: 6, reused: 0 });

    const edited = chunks.map((c) =>
      c.id === 'nx#0' ? { ...c, text: 'nx and cypress' } : c,
    );
    const second = new KeywordEmbedder();
    expect(
      await buildIndex(edited, second, new FileVectorStore(path)),
    ).toMatchObject({ embedded: 1, reused: 5 });
    expect(second.calls.flat()).toHaveLength(1);
  });
});
