import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CachingEmbedder } from './caching-embedder.js';
import type { Embedder } from './embedder.js';

class CountingEmbedder implements Embedder {
  readonly model = 'counting';
  calls = 0;
  async embed(texts: string[]) {
    this.calls += texts.length;
    return texts.map((t) => [t.length]);
  }
}

describe('CachingEmbedder', () => {
  it('only embeds unseen texts and persists across instances', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'amb-')), 'cache.json');
    const inner = new CountingEmbedder();

    const first = new CachingEmbedder(inner, path);
    expect(await first.embed(['a', 'bb', 'a'])).toEqual([[1], [2], [1]]);
    expect(inner.calls).toBe(2);

    const second = new CachingEmbedder(inner, path);
    expect(await second.embed(['bb', 'ccc'])).toEqual([[2], [3]]);
    expect(inner.calls).toBe(3);
    expect(second.hits).toBe(1);
  });
});
