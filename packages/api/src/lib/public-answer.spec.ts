import type { AskResult, Chunk } from '@ask-my-blog/core';
import { describe, expect, it } from 'vitest';
import { clientIp } from './limits.js';
import { toPublicAnswer } from './public-answer.js';

const chunk = (post: string, section: string[] = []): Chunk => ({
  id: `${post}#0`,
  postId: post,
  postTitle: `Title ${post}`,
  url: `https://x.dev/${post}/`,
  date: '2026-01-01',
  headingPath: section,
  text: '',
  tokens: 1,
});

const result = (
  answer: string,
  retrieved: [string, Chunk][],
  citedIds: string[] = [],
): AskResult => ({
  question: 'q',
  answerable: true,
  answer,
  citations: citedIds.map((sourceId) => {
    const c = retrieved.find(([id]) => id === sourceId)![1];
    return { sourceId, title: c.postTitle, url: c.url, section: '' };
  }),
  retrieved: retrieved.map(([sourceId, c]) => ({
    sourceId,
    chunk: c,
    score: 1,
  })),
  invalidSourceIds: [],
  searches: ['q'],
});

describe('toPublicAnswer', () => {
  it('renumbers source ids in order of first appearance', () => {
    const r = toPublicAnswer(
      result('First [S3]. Second [S1].', [
        ['S1', chunk('a')],
        ['S3', chunk('b', ['Setup'])],
      ]),
    );
    expect(r.answer).toBe('First [1]. Second [2].');
    expect(r.citations.map((c) => [c.n, c.url, c.section])).toEqual([
      [1, 'https://x.dev/b/', 'Setup'],
      [2, 'https://x.dev/a/', ''],
    ]);
  });

  it('gives chunks of the same post one number and collapses duplicates', () => {
    const r = toPublicAnswer(
      result('Fact [S1][S2].', [
        ['S1', chunk('a')],
        ['S2', { ...chunk('a'), id: 'a#1' }],
      ]),
    );
    expect(r.answer).toBe('Fact [1].');
    expect(r.citations).toHaveLength(1);
  });

  it('drops markers that point at nothing retrieved', () => {
    const r = toPublicAnswer(
      result('Made up [S9]. Real [S1].', [['S1', chunk('a')]]),
    );
    expect(r.answer).toBe('Made up. Real [1].');
  });

  it('is not answerable without any citation', () => {
    expect(
      toPublicAnswer(result('No idea.', [['S1', chunk('a')]])).answerable,
    ).toBe(false);
  });

  it('keeps sources listed but not marked in the text', () => {
    const r = toPublicAnswer(
      result('Text without markers.', [['S1', chunk('a')]], ['S1']),
    );
    expect(r.citations).toHaveLength(1);
  });
});

describe('clientIp', () => {
  it.each([
    ['1.2.3.4:5678', '1.2.3.4'],
    ['1.2.3.4', '1.2.3.4'],
    ['[2001:db8::1]:443', '2001:db8::1'],
    ['5.6.7.8:1, 10.0.0.1', '5.6.7.8'],
    [undefined, 'fallback'],
  ])('%s -> %s', (header, ip) => {
    expect(clientIp(header, 'fallback')).toBe(ip);
  });
});
