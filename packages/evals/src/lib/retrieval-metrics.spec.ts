import { describe, expect, it } from 'vitest';
import {
  checkThresholds,
  rankPosts,
  scoreQuestion,
  summarize,
  type EvalQuestion,
} from './retrieval-metrics.js';

const q = (
  id: string,
  relevant: string[],
  kind: EvalQuestion['kind'] = 'single',
): EvalQuestion => ({
  id,
  kind,
  lang: 'en',
  question: id,
  relevant,
});
const hits = (...postIds: string[]) =>
  postIds.map((postId, i) => ({ postId, score: 1 - i * 0.1 }));

describe('rankPosts', () => {
  it('deduplicates chunks of the same post, keeping first-seen order', () => {
    expect(rankPosts(['a', 'a', 'b', 'a', 'c'])).toEqual(['a', 'b', 'c']);
  });
});

describe('scoreQuestion', () => {
  it('ranks by post, not by chunk', () => {
    const r = scoreQuestion(q('1', ['b']), hits('a', 'a', 'a', 'b'));
    expect(r.firstRelevantRank).toBe(2);
  });

  it('counts any relevant post as a hit and computes recall for multi-post questions', () => {
    const r = scoreQuestion(
      q('1', ['x', 'c', 'y', 'z'], 'multi'),
      hits('a', 'c', 'x'),
    );
    expect(r.firstRelevantRank).toBe(2);
    expect(r.recallAt5).toBe(0.5);
  });

  it('reports a miss as null', () => {
    expect(
      scoreQuestion(q('1', ['z']), hits('a', 'b')).firstRelevantRank,
    ).toBeNull();
  });
});

describe('summarize', () => {
  const results = [
    scoreQuestion(q('rank1', ['a']), hits('a', 'b')),
    scoreQuestion(q('rank2', ['b']), hits('a', 'b')),
    scoreQuestion(q('miss', ['z']), hits('a', 'b')),
    scoreQuestion(q('oos', [], 'out-of-scope'), [{ postId: 'a', score: 0.3 }]),
  ];
  const s = summarize(results);

  it('excludes out-of-scope questions from scoring', () => {
    expect(s.questions).toBe(3);
  });

  it('computes hit@k and MRR', () => {
    expect(s.hitAt1).toBeCloseTo(1 / 3);
    expect(s.hitAt5).toBeCloseTo(2 / 3);
    expect(s.mrr).toBeCloseTo((1 + 0.5 + 0) / 3);
  });

  it('reports the out-of-scope top score for a later refusal threshold', () => {
    expect(s.topScore.outOfScopeMax).toBe(0.3);
    expect(s.topScore.inScopeMin).toBe(1);
  });

  it('fails thresholds that are not met', () => {
    expect(checkThresholds(s, { hitAt5: 0.9, mrr: 0.1 })).toEqual([
      'hitAt5 0.667 < 0.9',
    ]);
    expect(checkThresholds(s, { hitAt5: 0.5 })).toEqual([]);
  });
});
