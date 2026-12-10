import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Embedder } from './embedder.js';
import { contentHash } from './vector-store.js';

/**
 * Wraps an embedder with a JSON file cache keyed by model + text, so eval
 * reruns don't pay for (or wait on) embedding the same questions again.
 */
export class CachingEmbedder implements Embedder {
  private cache: Record<string, number[]> | undefined;
  hits = 0;
  misses = 0;

  constructor(
    private readonly inner: Embedder,
    private readonly path: string,
  ) {}

  get model() {
    return this.inner.model;
  }

  private key(text: string) {
    return `${this.inner.model}:${contentHash(text)}`;
  }

  private async load() {
    if (this.cache) return this.cache;
    try {
      this.cache = JSON.parse(await readFile(this.path, 'utf8')) as Record<
        string,
        number[]
      >;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      this.cache = {};
    }
    return this.cache;
  }

  async embed(texts: string[]): Promise<number[][]> {
    const cache = await this.load();
    const missing = [...new Set(texts.filter((t) => !cache[this.key(t)]))];
    this.hits += texts.length - missing.length;
    this.misses += missing.length;
    if (missing.length) {
      const vectors = await this.inner.embed(missing);
      missing.forEach((t, i) => (cache[this.key(t)] = vectors[i]));
      await mkdir(dirname(this.path), { recursive: true });
      await writeFile(this.path, JSON.stringify(cache));
    }
    return texts.map((t) => cache[this.key(t)]);
  }
}
