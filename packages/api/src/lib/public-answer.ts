import type { AskResult } from '@ask-my-blog/core';

export interface PublicCitation {
  /** 1-based number used in the answer text, e.g. [1]. */
  n: number;
  title: string;
  url: string;
  section: string;
}

export interface PublicAnswer {
  answerable: boolean;
  /** Markdown with citation markers like [1], [2]. */
  answer: string;
  citations: PublicCitation[];
}

/**
 * Turns the agent's internal result into the public shape: source ids like
 * [S3] become [1], [2] ... in order of first appearance, markers that point
 * at nothing retrieved are removed, and several chunks of the same post
 * share one number.
 */
export function toPublicAnswer(result: AskResult): PublicAnswer {
  const bySourceId = new Map(
    result.retrieved.map((r) => [r.sourceId, r.chunk] as const),
  );
  const numberByUrl = new Map<string, number>();
  const citations: PublicCitation[] = [];

  const numberFor = (sourceId: string): number | undefined => {
    const chunk = bySourceId.get(sourceId);
    if (!chunk) return undefined;
    let n = numberByUrl.get(chunk.url);
    if (n === undefined) {
      n = citations.length + 1;
      numberByUrl.set(chunk.url, n);
      citations.push({
        n,
        title: chunk.postTitle,
        url: chunk.url,
        section: chunk.headingPath.join(' > '),
      });
    }
    return n;
  };

  const answer = result.answer
    .replace(/\[(S\d+)\]/g, (_, id: string) => {
      const n = numberFor(id);
      return n === undefined ? '' : `[${n}]`;
    })
    // [1][1] -> [1] when two chunks of the same post were cited side by side
    .replace(/(\[\d+\])(?:\1)+/g, '$1')
    .replace(/[ \t]+([.,;:!?])/g, '$1')
    .trim();

  // Sources the model listed but never marked in the text still count.
  for (const c of result.citations) numberFor(c.sourceId);

  return {
    answerable: result.answerable && citations.length > 0,
    answer,
    citations,
  };
}
