import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Chunk, ScoredChunk } from '../types.js';

export interface IndexedChunk {
  chunk: Chunk;
  /** Hash of the embedded text, so unchanged chunks are not re-embedded. */
  contentHash: string;
  vector: number[];
}

/** Storage-agnostic so the file store can be swapped for pgvector later. */
export interface VectorStore {
  load(): Promise<void>;
  /** Replaces the whole index (a re-index is cheap at ~1k chunks). */
  replaceAll(items: IndexedChunk[], meta: { model: string }): Promise<void>;
  search(
    query: number[],
    k: number,
    filter?: (c: Chunk) => boolean,
  ): Promise<ScoredChunk[]>;
  all(): IndexedChunk[];
  readonly model: string | undefined;
}

export const contentHash = (text: string): string =>
  createHash('sha256').update(text).digest('hex').slice(0, 16);

function normalise(v: number[]): number[] {
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

interface FileFormat {
  version: 1;
  model: string;
  createdAt: string;
  items: IndexedChunk[];
}

/** Brute-force cosine search over a JSON file. Plenty fast for a blog. */
export class FileVectorStore implements VectorStore {
  private items: IndexedChunk[] = [];
  private _model: string | undefined;

  constructor(private readonly path: string) {}

  get model() {
    return this._model;
  }

  async load(): Promise<void> {
    try {
      const data = JSON.parse(await readFile(this.path, 'utf8')) as FileFormat;
      this.items = data.items;
      this._model = data.model;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      this.items = [];
    }
  }

  async replaceAll(
    items: IndexedChunk[],
    meta: { model: string },
  ): Promise<void> {
    this.items = items.map((i) => ({ ...i, vector: normalise(i.vector) }));
    this._model = meta.model;
    const data: FileFormat = {
      version: 1,
      model: meta.model,
      createdAt: new Date().toISOString(),
      items: this.items,
    };
    await mkdir(dirname(this.path), { recursive: true });
    await writeFile(this.path, JSON.stringify(data));
  }

  async search(
    query: number[],
    k: number,
    filter?: (c: Chunk) => boolean,
  ): Promise<ScoredChunk[]> {
    const q = normalise(query);
    return this.items
      .filter((i) => !filter || filter(i.chunk))
      .map((i) => ({ chunk: i.chunk, score: dot(q, i.vector) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  }

  all(): IndexedChunk[] {
    return this.items;
  }
}
