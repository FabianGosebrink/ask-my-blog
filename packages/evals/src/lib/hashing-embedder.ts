import { createHash } from 'node:crypto';
import type { Embedder } from '@ask-my-blog/core';

/**
 * Lexical baseline: bag of words hashed into a fixed number of dimensions,
 * with log term frequency. No API, no cost, deterministic. Useful to show
 * how much semantic embeddings actually add, and to run the pipeline offline.
 */
export class HashingEmbedder implements Embedder {
  readonly model: string;

  constructor(private readonly dims = 1024) {
    this.model = `hashing-bow-${dims}`;
  }

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => {
      const v = new Array<number>(this.dims).fill(0);
      const counts = new Map<string, number>();
      for (const token of text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ??
        []) {
        counts.set(token, (counts.get(token) ?? 0) + 1);
      }
      for (const [token, n] of counts) {
        const h = createHash('md5').update(token).digest();
        const i = h.readUInt32BE(0) % this.dims;
        v[i] += (h[4] & 1 ? 1 : -1) * (1 + Math.log(n));
      }
      return v;
    });
  }
}
