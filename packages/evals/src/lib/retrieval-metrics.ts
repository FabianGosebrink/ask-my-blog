export type QuestionKind =
  'single' | 'multi' | 'cross-lingual' | 'out-of-scope';

export interface EvalQuestion {
  id: string;
  kind: QuestionKind;
  lang: string;
  question: string;
  /** Slugs of posts that answer the question. Empty for out-of-scope. */
  relevant: string[];
}

export interface QuestionResult {
  id: string;
  kind: QuestionKind;
  question: string;
  relevant: string[];
  /** Retrieved posts in rank order (deduplicated from chunks). */
  rankedPosts: string[];
  /** 1-based rank of the first relevant post, or null if none was retrieved. */
  firstRelevantRank: number | null;
  /** Share of relevant posts found in the top 5 (capped at 5 relevant). */
  recallAt5: number;
  topScore: number;
}

export interface RetrievalSummary {
  questions: number;
  hitAt1: number;
  hitAt3: number;
  hitAt5: number;
  mrr: number;
  recallAt5: number;
  byKind: Record<string, { questions: number; hitAt5: number; mrr: number }>;
  /** Top similarity for in-scope vs out-of-scope questions: input for a refusal threshold. */
  topScore: {
    inScopeMin: number;
    inScopeMedian: number;
    outOfScopeMax: number | null;
  };
}

/** Turns chunk hits (post id per hit, in rank order) into unique posts in rank order. */
export function rankPosts(postIdsInHitOrder: string[]): string[] {
  return [...new Set(postIdsInHitOrder)];
}

export function scoreQuestion(
  q: EvalQuestion,
  hits: { postId: string; score: number }[],
): QuestionResult {
  const rankedPosts = rankPosts(hits.map((h) => h.postId));
  const idx = rankedPosts.findIndex((p) => q.relevant.includes(p));
  const top5 = new Set(rankedPosts.slice(0, 5));
  const wanted = Math.min(q.relevant.length, 5);
  return {
    id: q.id,
    kind: q.kind,
    question: q.question,
    relevant: q.relevant,
    rankedPosts,
    firstRelevantRank: idx === -1 ? null : idx + 1,
    recallAt5: wanted
      ? q.relevant.filter((r) => top5.has(r)).length / wanted
      : 0,
    topScore: hits[0]?.score ?? 0,
  };
}

const mean = (xs: number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const hitAt = (r: QuestionResult, k: number) =>
  r.firstRelevantRank !== null && r.firstRelevantRank <= k ? 1 : 0;
const rr = (r: QuestionResult) =>
  r.firstRelevantRank ? 1 / r.firstRelevantRank : 0;

export function summarize(results: QuestionResult[]): RetrievalSummary {
  const scored = results.filter((r) => r.kind !== 'out-of-scope');
  const oos = results.filter((r) => r.kind === 'out-of-scope');
  const byKind: RetrievalSummary['byKind'] = {};
  for (const kind of [...new Set(scored.map((r) => r.kind))]) {
    const rs = scored.filter((r) => r.kind === kind);
    byKind[kind] = {
      questions: rs.length,
      hitAt5: mean(rs.map((r) => hitAt(r, 5))),
      mrr: mean(rs.map(rr)),
    };
  }
  const inScores = scored.map((r) => r.topScore);
  return {
    questions: scored.length,
    hitAt1: mean(scored.map((r) => hitAt(r, 1))),
    hitAt3: mean(scored.map((r) => hitAt(r, 3))),
    hitAt5: mean(scored.map((r) => hitAt(r, 5))),
    mrr: mean(scored.map(rr)),
    recallAt5: mean(scored.map((r) => r.recallAt5)),
    byKind,
    topScore: {
      inScopeMin: inScores.length ? Math.min(...inScores) : 0,
      inScopeMedian: median(inScores),
      outOfScopeMax: oos.length
        ? Math.max(...oos.map((r) => r.topScore))
        : null,
    },
  };
}

export interface Thresholds {
  hitAt5?: number;
  mrr?: number;
  recallAt5?: number;
}

/** Returns a human-readable failure per threshold that was not met. */
export function checkThresholds(
  summary: RetrievalSummary,
  thresholds: Thresholds,
): string[] {
  const failures: string[] = [];
  for (const key of ['hitAt5', 'mrr', 'recallAt5'] as const) {
    const min = thresholds[key];
    if (min !== undefined && summary[key] < min) {
      failures.push(`${key} ${summary[key].toFixed(3)} < ${min}`);
    }
  }
  return failures;
}
