/**
 * Minimal RSS reader, used only to cross-check imported posts against the
 * live site (every citation URL must exist in the published feed).
 */
export interface FeedItem {
  title: string;
  url: string;
}

const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();

export function parseRssFeed(xml: string): FeedItem[] {
  const items: FeedItem[] = [];
  for (const m of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)) {
    const block = m[0];
    const title = /<title>([\s\S]*?)<\/title>/.exec(block)?.[1];
    const link = /<link>([\s\S]*?)<\/link>/.exec(block)?.[1];
    if (title && link) items.push({ title: decode(title), url: decode(link) });
  }
  return items;
}

export interface FeedCheck {
  missingFromFeed: string[];
  missingFromImport: string[];
}

export function compareWithFeed(
  postUrls: string[],
  feed: FeedItem[],
): FeedCheck {
  const feedUrls = new Set(feed.map((i) => i.url));
  const imported = new Set(postUrls);
  return {
    missingFromFeed: postUrls.filter((u) => !feedUrls.has(u)),
    missingFromImport: [...feedUrls].filter((u) => !imported.has(u)),
  };
}
