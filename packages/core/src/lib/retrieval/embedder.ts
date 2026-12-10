import OpenAI from 'openai';

export interface Embedder {
  readonly model: string;
  embed(texts: string[]): Promise<number[][]>;
}

export interface OpenAIEmbedderOptions {
  model?: string;
  batchSize?: number;
  client?: OpenAI;
}

/** OpenAI embeddings, batched. Vectors come back L2-normalised from the API. */
export class OpenAIEmbedder implements Embedder {
  readonly model: string;
  private readonly batchSize: number;
  private readonly client: OpenAI;

  constructor(options: OpenAIEmbedderOptions = {}) {
    this.model = options.model ?? 'text-embedding-3-small';
    this.batchSize = options.batchSize ?? 96;
    this.client = options.client ?? new OpenAI();
  }

  async embed(texts: string[]): Promise<number[][]> {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += this.batchSize) {
      const batch = texts.slice(i, i + this.batchSize);
      const res = await this.client.embeddings.create({
        model: this.model,
        input: batch,
      });
      // The API returns items with an index; sort to be safe.
      for (const item of [...res.data].sort((a, b) => a.index - b.index))
        out.push(item.embedding);
    }
    return out;
  }
}
