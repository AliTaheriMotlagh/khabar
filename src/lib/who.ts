// The people, companies, models and products the stories are about (pipeline/ai_more.py, data/entities.json): which
// stories name each, for /who/ and /who/<slug>/. A name with fewer than MIN stories has no page of its own (a thin
// page helps no one, search engines included); /who/ links it to its story instead.
import { getFeed, getTags, url, type Post } from './posts';
import { entities, type Entity, type EntityKind } from './knowledge';

export const MIN = 2;
export const KIND_FA: Record<EntityKind, string> = { person: 'آدم‌ها', company: 'شرکت‌ها و نهادها', model: 'مدل‌ها', product: 'محصول‌ها و ابزارها' };
export const KIND_ONE: Record<EntityKind, string> = { person: 'شخص', company: 'شرکت', model: 'مدل هوش مصنوعی', product: 'محصول' };

let cache: { e: Entity; posts: Post[] }[] | null = null;
/** Every entity with its listed stories, most stories first. */
export function whoList() {
  if (cache) return cache;
  const by = new Map<string, Post[]>();
  for (const p of getFeed()) for (const e of p.entities) by.set(e.slug, [...(by.get(e.slug) ?? []), p]);
  const known = new Map(entities().map((e) => [e.slug, e]));
  // A name the model gave that isn't in data/entities.json yet (it's added on the next AI run): from the story itself.
  for (const p of getFeed()) for (const e of p.entities) if (!known.has(e.slug)) known.set(e.slug, { ...e });
  cache = [...by]
    .map(([slug, posts]) => ({ e: known.get(slug)!, posts }))
    .filter((x) => x.e)
    .sort((a, b) => b.posts.length - a.posts.length || a.e.name_fa.localeCompare(b.e.name_fa, 'fa'));
  return cache;
}
export const whoHref = (slug: string) => `who/${slug}/`;

let withPage: Set<string> | null = null;
/** Whether /who/<slug>/ exists (MIN stories or more). Story pages link a name only then: a link to a page that
 *  was never built is a 404 for readers and for search engines (Search Console: "Not found (404)"). */
export function hasWhoPage(slug: string) {
  withPage ??= new Set(whoList().filter((x) => x.posts.length >= MIN).map((x) => x.e.slug));
  return withPage.has(slug);
}

let canon: Map<string, string> | null = null;
/** The page that stands for /who/<slug>/ in search (a url() path for Base's `canonical`), or null for the page itself:
 *  - the topic page when the name is also a topic (/tag/گوگل/ and /who/google/ list the same news under one title);
 *  - else the busiest of the names written the same in Persian (the model's mistral / mistral-ai, codex / codecox).
 *  One indexed page per subject: Search Console's "Duplicate, Google chose different canonical than user". */
export function whoCanonical(slug: string): string | null {
  if (!canon) {
    canon = new Map();
    const tags = new Set(getTags().map((t) => t.tag));
    const key = (s: string) => s.replace(/[\s‌]+/g, ' ').trim();
    const first = new Map<string, string>();
    // whoList is busiest first: the first page of a Persian name is the one the others point to.
    for (const { e } of whoList().filter((x) => x.posts.length >= MIN)) {
      const name = key(e.name_fa);
      const tag = [...tags].find((t) => key(t) === name);
      if (tag) canon.set(e.slug, url(`tag/${encodeURIComponent(tag)}/`));
      else if (first.has(name)) canon.set(e.slug, url(whoHref(first.get(name)!)));
      else first.set(name, e.slug);
    }
  }
  return canon.get(slug) ?? null;
}
