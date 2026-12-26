import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  importAnalogPosts,
  parseAnalogPost,
  swissDate,
} from './analog-markdown.js';
import { compareWithFeed, parseRssFeed } from './feed.js';

const source = `---
title: Angular Signals vs RxJS
slug: angular-signals-vs-rxjs
date: '2025-06-14'
description: When to use what.
categories:
  - Angular
  - Signals
readingTime: 10
---

## Intro

Body text.
`;

describe('parseAnalogPost', () => {
  it('maps frontmatter and builds the public URL from date and slug', () => {
    const post = parseAnalogPost(source, 'angular-signals-vs-rxjs.md', {
      baseUrl: 'https://offering.solutions',
    });
    expect(post).toMatchObject({
      id: 'angular-signals-vs-rxjs',
      title: 'Angular Signals vs RxJS',
      date: '2025-06-14',
      url: 'https://offering.solutions/blog/articles/2025/06/14/angular-signals-vs-rxjs/',
      categories: ['Angular', 'Signals'],
    });
    expect(post.markdown).toBe('## Intro\n\nBody text.');
  });

  it('accepts unquoted YAML dates', () => {
    const post = parseAnalogPost(
      source.replace("'2025-06-14'", '2025-06-14'),
      'x.md',
      { baseUrl: 'https://x.dev' },
    );
    expect(post.date).toBe('2025-06-14');
  });

  it('falls back to the file name for the slug', () => {
    const post = parseAnalogPost(
      source.replace(/slug: .*\n/, ''),
      'my-file.md',
      { baseUrl: 'https://x.dev' },
    );
    expect(post.slug).toBe('my-file');
  });

  it('fails loudly on missing title or date', () => {
    expect(() =>
      parseAnalogPost('---\ndate: 2025-01-01\n---\nx', 'a.md', {
        baseUrl: 'https://x.dev',
      }),
    ).toThrow(/title/);
    expect(() =>
      parseAnalogPost('---\ntitle: T\n---\nx', 'a.md', {
        baseUrl: 'https://x.dev',
      }),
    ).toThrow(/date/);
  });
});

describe('feed check', () => {
  const xml = `<rss><channel>
    <item><title>A &amp; B</title><link>https://x.dev/a/</link></item>
    <item><title><![CDATA[C]]></title><link>https://x.dev/c/</link></item>
  </channel></rss>`;

  it('parses items and finds mismatches in both directions', () => {
    const feed = parseRssFeed(xml);
    expect(feed).toEqual([
      { title: 'A & B', url: 'https://x.dev/a/' },
      { title: 'C', url: 'https://x.dev/c/' },
    ]);
    expect(
      compareWithFeed(['https://x.dev/a/', 'https://x.dev/b/'], feed),
    ).toEqual({
      missingFromFeed: ['https://x.dev/b/'],
      missingFromImport: ['https://x.dev/c/'],
    });
  });
});

describe('importAnalogPosts', () => {
  it('skips scheduled posts until their date has come', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'amb-posts-'));
    for (const [slug, date] of [
      ['past', '2026-01-01'],
      ['today', '2026-01-02'],
      ['future', '2026-01-03'],
    ]) {
      await writeFile(
        join(dir, `${slug}.md`),
        `---\ntitle: ${slug}\nslug: ${slug}\ndate: '${date}'\n---\nText`,
      );
    }
    const slugs = async (today: string) =>
      (await importAnalogPosts(dir, { baseUrl: 'https://x.dev', today })).map(
        (p) => p.slug,
      );
    expect(await slugs('2026-01-02')).toEqual(['today', 'past']);
    expect(await slugs('2026-01-03')).toEqual(['future', 'today', 'past']);
  });

  it('uses the Swiss calendar day', () => {
    expect(swissDate(new Date('2026-01-01T23:30:00Z'))).toBe('2026-01-02');
  });
});
