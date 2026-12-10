import { describe, expect, it } from 'vitest';
import type { Post } from '../types.js';
import {
  chunkPost,
  cleanProse,
  embeddingInput,
  parseBlocks,
} from './markdown-chunker.js';

const post = (markdown: string): Post => ({
  id: 'p',
  slug: 'p',
  title: 'Test Post',
  url: 'https://example.com/p/',
  date: '2026-01-01',
  description: '',
  categories: [],
  markdown,
});

const para = (words: number, word = 'lorem') =>
  Array.from({ length: words }, () => word).join(' ') + '.';

describe('parseBlocks', () => {
  it('does not treat # lines inside code fences as headings', () => {
    const blocks = parseBlocks(
      '## Real\n\n```bash\n# not a heading\nnpm i\n```\n\ntext',
    );
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'code', 'text']);
    expect(blocks[1].text).toContain('# not a heading');
  });

  it('keeps blank lines inside code fences', () => {
    const code = '```ts\nconst a = 1;\n\n\nconst b = 2;\n```';
    expect(parseBlocks(code)).toEqual([{ kind: 'code', text: code }]);
  });

  it('handles ~~~ and longer fences, and ignores shorter closers', () => {
    const md = '````md\n```ts\ninner\n```\n````\nafter';
    const blocks = parseBlocks(md);
    expect(blocks[0]).toEqual({
      kind: 'code',
      text: '````md\n```ts\ninner\n```\n````',
    });
    expect(blocks[1]).toEqual({ kind: 'text', text: 'after' });
  });

  it('treats an unclosed fence as code to the end', () => {
    expect(parseBlocks('```ts\nconst a = 1;')).toEqual([
      { kind: 'code', text: '```ts\nconst a = 1;' },
    ]);
  });
});

describe('cleanProse', () => {
  it('keeps image alt text, drops URLs and HTML comments', () => {
    expect(cleanProse('See ![a diagram](/img.png) <!-- todo --> here')).toBe(
      'See [Image: a diagram]  here',
    );
    expect(cleanProse('![](/img.png)')).toBe('');
  });

  it('collapses links whose text is the URL', () => {
    expect(cleanProse('[https://x.dev/a](https://x.dev/a)')).toBe(
      'https://x.dev/a',
    );
  });
});

describe('chunkPost', () => {
  it('splits by headings and records the heading path', () => {
    const md = `${para(100)}\n\n## Setup\n\n${para(100)}\n\n### Install\n\n${para(100)}\n\n## Usage\n\n${para(100)}`;
    const chunks = chunkPost(post(md));
    expect(chunks.map((c) => c.headingPath)).toEqual([
      [],
      ['Setup'],
      ['Setup', 'Install'],
      ['Usage'],
    ]);
    expect(chunks.map((c) => c.id)).toEqual(['p#0', 'p#1', 'p#2', 'p#3']);
  });

  it('never splits a code block, even when it exceeds maxTokens', () => {
    const bigCode =
      '```ts\n' +
      Array.from({ length: 200 }, (_, i) => `const v${i} = ${i};`).join('\n') +
      '\n```';
    const chunks = chunkPost(
      post(`## Code\n\n${para(50)}\n\n${bigCode}\n\n${para(50)}`),
      { maxTokens: 300 },
    );
    const withCode = chunks.filter((c) => c.text.includes('```'));
    expect(withCode).toHaveLength(1);
    expect(withCode[0].text).toContain(bigCode);
    for (const c of chunks)
      expect((c.text.match(/```/g) ?? []).length % 2).toBe(0);
  });

  it('splits long sections between blocks under maxTokens', () => {
    const md =
      '## Long\n\n' + Array.from({ length: 10 }, () => para(150)).join('\n\n');
    const chunks = chunkPost(post(md), { maxTokens: 400 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.tokens).toBeLessThanOrEqual(400);
      expect(c.headingPath).toEqual(['Long']);
    }
  });

  it('merges tiny sections into the previous chunk', () => {
    const md = `## A\n\n${para(100)}\n\n## B\n\nShort one.`;
    const chunks = chunkPost(post(md), { minTokens: 80 });
    expect(chunks).toHaveLength(1);
    expect(chunks[0].text).toContain('## B');
    expect(chunks[0].text).toContain('Short one.');
  });

  it('loses no prose or code', () => {
    const md = `Intro.\n\n## One\n\n${para(120, 'alpha')}\n\n\`\`\`js\nx()\n\`\`\`\n\n## Two\n\n${para(120, 'beta')}`;
    const joined = chunkPost(post(md))
      .map((c) => c.text)
      .join('\n');
    expect(joined).toContain('Intro.');
    expect(joined).toContain('x()');
    expect(joined.match(/alpha/g)).toHaveLength(120);
    expect(joined.match(/beta/g)).toHaveLength(120);
  });
});

describe('embeddingInput', () => {
  it('prefixes title and heading path', () => {
    const [c] = chunkPost(post(`## Testing\n\n${para(100)}`));
    expect(embeddingInput(c).startsWith('Test Post > Testing\n\n')).toBe(true);
  });
});
