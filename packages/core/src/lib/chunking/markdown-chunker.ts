import type { Chunk, Post } from '../types.js';

export interface ChunkOptions {
  /** Soft upper bound per chunk. Code blocks may exceed it (they are never split). */
  maxTokens?: number;
  /** Chunks smaller than this are merged into the previous chunk when possible. */
  minTokens?: number;
}

const DEFAULTS: Required<ChunkOptions> = { maxTokens: 500, minTokens: 80 };

export const estimateTokens = (text: string): number =>
  Math.ceil(text.length / 4);

type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'text'; text: string };

const FENCE_OPEN = /^\s{0,3}(`{3,}|~{3,})/;

/** Cleans prose (never applied inside code fences). */
export function cleanProse(text: string): string {
  return (
    text
      .replace(/<!--[\s\S]*?-->/g, '')
      // images: keep alt text, drop the URL
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt: string) =>
        alt.trim() ? `[Image: ${alt.trim()}]` : '',
      )
      // links whose text is the URL itself: keep just the URL
      .replace(/\[(https?:\/\/[^\]]+)\]\(\1\)/g, '$1')
      // inline HTML tags around prose (<br>, <div>, ...)
      .replace(
        /<\/?(br|div|span|p|center|figure|figcaption)(\s[^>]*)?\/?>/gi,
        '',
      )
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

/** Splits Markdown into headings, fenced code blocks and prose paragraphs. */
export function parseBlocks(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let prose: string[] = [];

  const flushProse = () => {
    const raw = prose.join('\n');
    prose = [];
    for (const para of raw.split(/\n\s*\n/)) {
      const text = cleanProse(para);
      if (text) blocks.push({ kind: 'text', text });
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const open = FENCE_OPEN.exec(line);
    if (open) {
      flushProse();
      const marker = open[1];
      const fence = [line];
      let j = i + 1;
      for (; j < lines.length; j++) {
        fence.push(lines[j]);
        const close = new RegExp(
          `^\\s{0,3}${marker[0] === '`' ? '`' : '~'}{${marker.length},}\\s*$`,
        );
        if (close.test(lines[j])) break;
      }
      // Unclosed fence: treat the rest of the document as code, like CommonMark does.
      blocks.push({ kind: 'code', text: fence.join('\n') });
      i = j;
      continue;
    }
    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      flushProse();
      blocks.push({
        kind: 'heading',
        level: heading[1].length,
        text: cleanProse(heading[2]),
      });
      continue;
    }
    prose.push(line);
  }
  flushProse();
  return blocks;
}

interface Section {
  headingPath: string[];
  blocks: Block[];
}

function toSections(blocks: Block[]): Section[] {
  const sections: Section[] = [{ headingPath: [], blocks: [] }];
  const stack: { level: number; text: string }[] = [];
  for (const block of blocks) {
    if (block.kind === 'heading') {
      while (stack.length && stack[stack.length - 1].level >= block.level)
        stack.pop();
      stack.push({ level: block.level, text: block.text });
      sections.push({ headingPath: stack.map((h) => h.text), blocks: [] });
    } else {
      sections[sections.length - 1].blocks.push(block);
    }
  }
  return sections.filter((s) => s.blocks.length > 0);
}

/** Splits an oversized prose paragraph at sentence boundaries. */
function splitProse(text: string, maxTokens: number): string[] {
  if (estimateTokens(text) <= maxTokens) return [text];
  const sentences = text.match(/[^.!?]+[.!?]+(\s+|$)|[^.!?]+$/g) ?? [text];
  const parts: string[] = [];
  let current = '';
  for (const s of sentences) {
    if (current && estimateTokens(current + s) > maxTokens) {
      parts.push(current.trim());
      current = '';
    }
    current += s;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

/**
 * Chunks a post by headings. Each chunk stays inside one section; a section
 * that is too long is split between blocks. Fenced code blocks are never split.
 */
export function chunkPost(post: Post, options: ChunkOptions = {}): Chunk[] {
  const { maxTokens, minTokens } = { ...DEFAULTS, ...options };
  const pieces: { headingPath: string[]; text: string }[] = [];

  for (const section of toSections(parseBlocks(post.markdown))) {
    let current: string[] = [];
    const flush = () => {
      if (current.length)
        pieces.push({
          headingPath: section.headingPath,
          text: current.join('\n\n'),
        });
      current = [];
    };
    for (const block of section.blocks) {
      const units =
        block.kind === 'code'
          ? [block.text]
          : splitProse(block.text, maxTokens);
      for (const unit of units) {
        const size = estimateTokens([...current, unit].join('\n\n'));
        if (current.length && size > maxTokens) flush();
        current.push(unit);
      }
    }
    flush();
  }

  // Merge tiny pieces into their predecessor when it still fits.
  const merged: typeof pieces = [];
  for (const piece of pieces) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      estimateTokens(piece.text) < minTokens &&
      estimateTokens(prev.text + piece.text) <= maxTokens
    ) {
      const heading = piece.headingPath.length
        ? `\n\n${'#'.repeat(Math.min(piece.headingPath.length + 1, 6))} ${piece.headingPath.at(-1)}`
        : '';
      prev.text += `${heading}\n\n${piece.text}`;
    } else {
      merged.push({ ...piece });
    }
  }

  return merged.map((p, index) => ({
    id: `${post.id}#${index}`,
    postId: post.id,
    postTitle: post.title,
    url: post.url,
    date: post.date,
    headingPath: p.headingPath,
    text: p.text,
    tokens: estimateTokens(p.text),
  }));
}

export function chunkPosts(posts: Post[], options?: ChunkOptions): Chunk[] {
  return posts.flatMap((p) => chunkPost(p, options));
}

/**
 * The text that gets embedded: title and heading path give a chunk its
 * context, so "How do I test it?" style sections still retrieve well.
 */
export function embeddingInput(chunk: Chunk): string {
  const path = [chunk.postTitle, ...chunk.headingPath].join(' > ');
  return `${path}\n\n${chunk.text}`;
}
