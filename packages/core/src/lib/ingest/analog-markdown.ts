import { readdir, readFile } from 'node:fs/promises';
import { join, basename } from 'node:path';
import matter from 'gray-matter';
import type { Post } from '../types.js';

export interface AnalogImportOptions {
  /** e.g. https://offering.solutions */
  baseUrl: string;
  /**
   * Builds the public path of a post. Default matches offering.solutions:
   * /blog/articles/YYYY/MM/DD/<slug>/
   */
  pathFor?: (slug: string, date: string) => string;
  /** YYYY-MM-DD. Posts dated later are scheduled and skipped. Default: today in Swiss time, like the site. */
  today?: string;
}

export const defaultPathFor = (slug: string, date: string): string => {
  const [y, m, d] = date.split('-');
  return `/blog/articles/${y}/${m}/${d}/${slug}/`;
};

/** YYYY-MM-DD of a moment in Swiss time, the clock the site publishes by. */
export const swissDate = (moment: Date = new Date()): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Zurich',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(moment);

/** Frontmatter dates may come back as Date objects or strings. */
function toIsoDate(value: unknown, file: string): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value))
    return value.slice(0, 10);
  throw new Error(`${file}: missing or invalid "date" in frontmatter`);
}

function toStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === 'string') return [value];
  return [];
}

/** Parses one Analog content file (Markdown with YAML frontmatter). */
export function parseAnalogPost(
  source: string,
  fileName: string,
  options: AnalogImportOptions,
): Post {
  const { data, content } = matter(source);
  const slug = String(data['slug'] ?? basename(fileName, '.md'));
  const title = data['title'];
  if (typeof title !== 'string' || !title.trim()) {
    throw new Error(`${fileName}: missing "title" in frontmatter`);
  }
  const date = toIsoDate(data['date'], fileName);
  const pathFor = options.pathFor ?? defaultPathFor;
  const url = new URL(pathFor(slug, date), options.baseUrl).toString();

  return {
    id: slug,
    slug,
    title: title.trim(),
    url,
    date,
    description: String(data['description'] ?? '').trim(),
    categories: toStringArray(data['categories']),
    markdown: content.trim(),
  };
}

/** Reads the published *.md posts of an Analog content folder (e.g. src/content/blog). */
export async function importAnalogPosts(
  dir: string,
  options: AnalogImportOptions,
): Promise<Post[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.md')).sort();
  const today = options.today ?? swissDate();
  const posts: Post[] = [];
  for (const file of files) {
    const source = await readFile(join(dir, file), 'utf8');
    const data = matter(source).data;
    if (data['draft'] === true || data['published'] === false) continue;
    const post = parseAnalogPost(source, file, options);
    if (post.date > today) continue;
    posts.push(post);
  }
  const seen = new Set<string>();
  for (const p of posts) {
    if (seen.has(p.slug)) throw new Error(`Duplicate slug: ${p.slug}`);
    seen.add(p.slug);
  }
  return posts.sort((a, b) => b.date.localeCompare(a.date));
}
