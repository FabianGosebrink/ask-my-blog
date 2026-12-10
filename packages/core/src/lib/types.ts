/** A blog post after import, independent of where it came from. */
export interface Post {
  /** Stable id: the slug. */
  id: string;
  slug: string;
  title: string;
  /** Canonical public URL, used for citations. */
  url: string;
  /** ISO date (YYYY-MM-DD). */
  date: string;
  description: string;
  categories: string[];
  /** Post body as Markdown, frontmatter removed. */
  markdown: string;
}

/** A retrievable piece of a post. */
export interface Chunk {
  /** `${postId}#${index}` */
  id: string;
  postId: string;
  postTitle: string;
  url: string;
  date: string;
  /** Headings above this chunk, outermost first (H2, H3, ...). */
  headingPath: string[];
  /** Chunk body as Markdown (code fences intact). */
  text: string;
  /** Rough token count (chars / 4). */
  tokens: number;
}

export interface ScoredChunk {
  chunk: Chunk;
  score: number;
}
