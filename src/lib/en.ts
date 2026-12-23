// The English edition (/en/): the same news told with the real source text — the post's tweet, the article it links,
// the quoted post — never Gholam's Persian. A post whose source has no English text isn't in it. The headline is the
// model's English one (`ai.en`, pipeline/ai_en.py) when it has written it, else the linked article's own title, else
// the source's first sentence. Topics, types and statuses keep the Persian site's (the same data), named in English.
import { abs, englishDigests, getStories, url, type Link, type Post } from './posts';
import { cleanUrl, citedLinks, langOf, publisherOf, sourceKind } from './source';
import { SITE } from '../site';

export const TOPIC_EN: Record<string, [string, string]> = {
  'آنتروپیک': ['Anthropic', 'anthropic'], 'اوپن‌ای‌آی': ['OpenAI', 'openai'], 'ایجنت': ['AI Agents', 'agents'], 'کدنویسی': ['Coding', 'coding'],
  'چین': ['China', 'china'], 'گوگل': ['Google', 'google'], 'امنیت': ['Security', 'security'], 'متن‌باز': ['Open Source', 'open-source'],
  'استارتاپ': ['Startups', 'startups'], 'رباتیک': ['Robotics', 'robotics'], 'علم': ['Science', 'science'], 'انویدیا': ['NVIDIA', 'nvidia'],
  'تراشه': ['Chips', 'chips'], 'کسب‌وکار': ['Business', 'business'], 'سلامت': ['Health', 'health'], 'ایلان ماسک': ['Elon Musk', 'elon-musk'],
  'متا': ['Meta', 'meta'], 'صدا و موسیقی': ['Voice & Music', 'voice-music'], 'سیاست و قانون': ['Policy & Law', 'policy'], 'اپل': ['Apple', 'apple'],
  'تصویر و ویدیو': ['Image & Video', 'image-video'], 'مایکروسافت': ['Microsoft', 'microsoft'], 'اشتغال': ['Jobs', 'jobs'], 'آمازون': ['Amazon', 'amazon'],
  'آموزش': ['Education', 'education'], 'گجت': ['Gadgets', 'gadgets'], 'فضا': ['Space', 'space'], 'شبکه‌های اجتماعی': ['Social Media', 'social-media'],
  'سرگرمی': ['Entertainment', 'entertainment'], 'رمزارز': ['Crypto', 'crypto'], 'کوانتوم': ['Quantum', 'quantum'], 'سامسونگ': ['Samsung', 'samsung'],
  'هوش مصنوعی': ['AI', 'ai'],
};
export const TYPE_EN: Record<string, string> = {
  'خبر': 'News', 'ابزار و محصول': 'Tools & Products', 'پژوهش و مقاله': 'Research', 'آموزش': 'Tutorials', 'نظر و تحلیل': 'Opinion & Analysis', 'ویدیوی مهرزاد': "Mehrzad's Videos",
};
export const STATUS_EN: Record<string, { label: string; title: string; cls: string }> = {
  'رسمی': { label: 'Official', title: 'Announced by the company or maker itself', cls: 'is-official' },
  'گزارش': { label: 'Reported', title: 'Reported by a newsroom or analyst; the maker has not said it yet', cls: 'is-report' },
  'شایعه': { label: 'Unconfirmed', title: 'A leak or a claim nobody has officially confirmed yet', cls: 'is-rumor' },
};
const PUBLISHER_EN: Record<string, string> = { 'BBC فارسی': 'BBC Persian', 'ایسنا': 'ISNA', 'ایرنا': 'IRNA', 'زومیت': 'Zoomit', 'دیجیاتو': 'Digiato' };
/** A publisher as an English page names it (src/lib/source.ts names Iranian ones in Persian). */
export const publisherEn = (name: string) => PUBLISHER_EN[name] ?? name;
export const enTopic = (fa: string) => (TOPIC_EN[fa] ? { fa, en: TOPIC_EN[fa][0], slug: TOPIC_EN[fa][1] } : null);
export const enTopicHref = (slug: string) => url(`en/topic/${slug}/`);

export type EnPost = {
  id: number;
  href: string;
  /** The Persian page of the same post. */
  faHref: string;
  title: string;
  short: string;
  body: string[];
  quote: { author: string; text: string } | null;
  excerpt: string;
  /** Who said it: the tweet's author («Reuters (@Reuters)») or the publisher. */
  by: string;
  publisher: string;
  /** The original post or article. */
  sourceUrl: string;
  cited: string[];
  lang: string;
  date: string;
  post: Post;
  topics: { fa: string; en: string; slug: string }[];
  type: string | null;
  status: (typeof STATUS_EN)[string] | null;
  minutes: number;
};

const WALL = /^\s*(?:-\s*)?YouTube\s*$|^Before you continue|^X - The Everything App|^(Log in|Sign up) /i;
const URLS = /https?:\/\/\S+/g;
const clean = (s: string) => s.replace(URLS, '').replace(/[ \t]+/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim();
const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '').replace(/[\s,;:–—-]+$/, '') + '…');
const latin = (s: string) => {
  const letters = s.match(/\p{L}/gu) ?? [];
  return letters.length ? letters.filter((c) => /\p{Script=Latin}/u.test(c)).length / letters.length : 0;
};
/** Paragraphs of a post's text: its lines, links dropped (they're listed under the story), handles kept. */
const paragraphs = (text: string) =>
  text
    .split(/\n+/)
    .map(clean)
    .filter((l) => (l.match(/\p{L}/gu) ?? []).length >= 2 && !/^(Quoting|Read more:?|Link:?|🔗)$/i.test(l));
/** A headline from a sentence: the first sentence, joined with the next when it only introduces it («…today:»). */
function headline(lines: string[]): string {
  const text = lines.join(' ');
  // Tweets are often all lower case («another incredible result from oai. matrix multiplication…»), so a sentence may
  // start with any letter; a piece that ends in an abbreviation («e.g.», «vs.», «U.S.»), an initial or a list number («1.») is joined back.
  const sentences: string[] = [];
  for (const piece of text.split(/(?<=[.!?])\s+(?=\S)/)) {
    const prev = sentences.at(-1);
    if (prev && /(?:^|[\s(])(?:e\.g|i\.e|vs|etc|approx|Mr|Ms|Mrs|Dr|Prof|Inc|Corp|Ltd|Jr|Sr|St|No|\d{1,2}|[A-Za-z](?:\.[A-Za-z])*)\.$/.test(prev)) sentences[sentences.length - 1] = `${prev} ${piece}`;
    else sentences.push(piece);
  }
  let h = sentences[0] ?? '';
  if (/:\s*$/.test(h) || h.length < 28) h = sentences.slice(0, 2).join(' ');
  h = h.replace(/[.:;,]\s*$/, '').replace(/\s*[🚀🔥👇🧵✨📢🚨⚡️💥🎉]+\s*/gu, ' ').trim();
  // An all-lower-case first word gets its capital («another» → «Another»; «iPhone», «gpt-5» stay).
  return clip(h.replace(/^\p{Ll}(?=\p{Ll}*(?:[\s,:;!?]|$))/u, (c) => c.toUpperCase()), 120);
}

function shapeEn(p: Post, sharedTitles?: Set<string>): EnPost | null {
  if (p.kind === 'digest') return null;
  const links: Link[] = p.links ?? [];
  const tweet = links.find((l) => l.kind === 'tweet' && l.text);
  const page = links.find((l) => l.kind !== 'tweet' && l.title && !WALL.test(l.title));
  const ai = (p.ai as { en?: { title?: string; short?: string; failed?: boolean } } | null | undefined)?.en;
  const own = p.text && latin(p.text.replace(URLS, '')) > 0.8 ? paragraphs(p.text) : [];
  let body = tweet ? paragraphs(tweet.text ?? '') : own;
  if (page?.description && latin(page.description) > 0.7) {
    const d = clean(page.description);
    if (d.length > 30 && !body.some((b) => b.includes(d.slice(0, 40)))) body = [...body, d];
  }
  if (!body.length && page?.title) body = [clean(page.title)];
  const text = body.join(' ');
  if ((text.match(/\p{L}/gu) ?? []).length < 25 || latin(text) < 0.7) return null;
  const lang = langOf(text)?.code ?? 'en';
  // A linked page's own title is the headline when it's a newsroom's or a maker's (or there's no post text); a code
  // page's («x at main · owner/repo», «GitHub - …») or a generic site name never is.
  const codePage = /( at (main|master) · |^GitHub - | · GitHub$|^huggingface\.co|Hugging Face$)/i.test(page?.title ?? '');
  const known = !!page && !!sourceKind(page);
  let pageTitle = page?.title && !codePage && (known || !tweet) && latin(page.title) > 0.8 && page.title.length >= 20 ? clean(page.title) : '';
  // A linked page's title several different stories share is a profile's or a newsletter's («we all are robots |
  // Lukas Ziegler | Substack»), not the news: the post's own first sentence instead (one title per page for search).
  if (sharedTitles?.has(pageTitle)) pageTitle = '';
  const title = (ai && !ai.failed && ai.title) || pageTitle || headline(body);
  const quoteText = tweet?.quote?.text ? clean(tweet.quote.text) : '';
  const author = tweet?.author;
  const publisher = publisherEn(tweet ? publisherOf(page?.url ?? '') || 'X' : publisherOf(page?.url ?? p.preview?.url ?? '') || p.preview?.site || '');
  const by = author?.name ? `${author.name}${author.handle ? ` (@${author.handle.replace(/^@/, '')})` : ''}` : publisher;
  const rest = body.join(' ');
  const at = rest.indexOf(title.replace(/…$/, ''));
  const excerpt = clip(at === 0 ? rest.slice(title.length).replace(/^[\s.:;,!?]+/, '') || rest : rest, 220);
  const words = (rest + ' ' + quoteText).split(/\s+/).length;
  return {
    id: p.id,
    href: url(`en/p/${p.id}/`),
    faHref: p.href,
    title,
    short: (ai && !ai.failed && ai.short) || clip(title, 48),
    body,
    quote: quoteText && latin(quoteText) > 0.6 ? { author: tweet?.quote?.author?.name || tweet?.quote?.author?.handle || '', text: quoteText } : null,
    excerpt,
    by,
    publisher,
    sourceUrl: cleanUrl(tweet?.url ?? page?.url ?? p.source?.url ?? p.url),
    cited: [...new Set([...(page ? [cleanUrl(page.url)] : []), ...citedLinks(tweet?.text)])].slice(0, 4),
    lang,
    date: p.date,
    post: p,
    topics: p.article.tags.map(enTopic).filter((t): t is NonNullable<ReturnType<typeof enTopic>> => !!t),
    type: p.type ? TYPE_EN[p.type] ?? null : null,
    status: p.status ? STATUS_EN[p.status] ?? null : null,
    minutes: Math.max(1, Math.round(words / 230)),
  };
}

let cache: EnPost[] | null = null;
/** Every story with English source text, newest first. */
export function getEn(): EnPost[] {
  if (!cache) {
    const first = getStories().map((p) => shapeEn(p)).filter((x): x is EnPost => !!x);
    // Titles taken from a linked page (not the model's) that stories with different words share.
    const byTitle = new Map<string, Set<string>>();
    for (const e of first) {
      const ai = (e.post.ai as { en?: { title?: string; failed?: boolean } } | null | undefined)?.en;
      if (ai?.title && !ai.failed) continue;
      byTitle.set(e.title, (byTitle.get(e.title) ?? new Set()).add(e.body.join(' ')));
    }
    const shared = new Set([...byTitle].filter(([, bodies]) => bodies.size > 1).map(([t]) => t));
    cache = shared.size ? getStories().map((p) => shapeEn(p, shared)).filter((x): x is EnPost => !!x) : first;
  }
  return cache;
}
const byId = () => new Map(getEn().map((e) => [e.id, e]));
let ids: Map<number, EnPost> | null = null;
/** The English version of a post, if it has one. */
export const enOf = (id: number) => (ids ??= byId()).get(id) ?? null;

/** Fewer words than this of the source's own text (a short tweet copied whole) and an English page stays out of search:
 *  noindex, follow — a reader still opens it. Search Console's "Crawled – currently not indexed" were mostly these;
 *  thin copies of X's posts weigh on how Google sees the whole site (2026-12: 313 of 2,007 pages). */
export const EN_MIN_WORDS = 30;
/** Whether an English page is one for search engines: its own canonical (enCanonical) and long enough. */
export const enIndexed = (e: EnPost) => !enCanonical(e) && [...e.body, e.quote?.text ?? ''].join(' ').split(/\s+/).filter(Boolean).length >= EN_MIN_WORDS;

let twins: Map<number, EnPost> | null = null;
/** The English page that stands for this one in search, or null for itself: when the channel shares the same source
 *  twice (a tweet, an article), both English pages carry the same words under the same headline — the oldest is the
 *  one indexed, the later ones point to it (the Persian pages differ: each has Gholam's own text). */
export function enCanonical(e: EnPost): EnPost | null {
  if (!twins) {
    twins = new Map();
    const first = new Map<string, EnPost>();
    const key = (x: EnPost) => `${x.title.toLowerCase().replace(/\W+/g, ' ').trim()}|${x.body.join(' ').toLowerCase().replace(/\W+/g, ' ').trim().slice(0, 400)}`;
    // getEn() is newest first: walk it oldest first.
    for (const x of [...getEn()].reverse()) {
      const k = key(x);
      const was = first.get(k);
      if (was) twins.set(x.id, was);
      else first.set(k, x);
    }
  }
  return twins.get(e.id) ?? null;
}

/** The channel's newest English 24-hour summary (the Persian site shows the Persian one), its items linked to English
 *  pages where they have one. */
export function enDigest() {
  const d = englishDigests()[0];
  if (!d) return null;
  return { ...d, items: d.items.map((i) => ({ ...i, href: enOf(i.id)?.href ?? null })) };
}

/** Every English 24-hour summary of the channel, newest first, each item's absolute English page when it has one. */
export const englishDigestsEn = () =>
  englishDigests().map((d) => ({ ...d, items: d.items.map((i) => ({ ...i, href: enOf(i.id) ? abs(`en/p/${i.id}/`) : null })) }));

/** Related English stories: the Persian site's related ids that have an English page, else shared topics. */
export function enRelated(e: EnPost, n = 4): EnPost[] {
  const map = (ids ??= byId());
  const list = e.post.relatedIds.map((id) => map.get(id)).filter((x): x is EnPost => !!x && x.id !== e.id);
  if (list.length >= 2) return list.slice(0, n);
  const tags = new Set(e.topics.map((t) => t.slug));
  return getEn()
    .filter((x) => x.id !== e.id && x.topics.some((t) => tags.has(t.slug)))
    .sort((a, b) => Math.abs(a.id - e.id) - Math.abs(b.id - e.id))
    .slice(0, n);
}

export function enTopics(): { fa: string; en: string; slug: string; count: number }[] {
  const counts = new Map<string, { fa: string; en: string; slug: string; count: number }>();
  for (const e of getEn()) for (const t of e.topics) counts.set(t.slug, { ...t, count: (counts.get(t.slug)?.count ?? 0) + 1 });
  return [...counts.values()].sort((a, b) => b.count - a.count);
}

const fmts = new Map<string, Intl.DateTimeFormat>();
export function enDate(iso: string, opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }) {
  const key = JSON.stringify(opts);
  let f = fmts.get(key);
  if (!f) fmts.set(key, (f = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...opts })));
  return f.format(new Date(iso));
}
export const enTime = (iso: string) => enDate(iso, { hour: '2-digit', minute: '2-digit', hour12: false, timeZoneName: 'short' });
export const EN = {
  name: SITE.nameLatin,
  tagline: 'AI and tech news from the source, as it breaks',
  description: `The latest AI, technology and future news from the "${SITE.nameLatin} with Mehrzad" Telegram channel — every story with its original source, pictures and video, in English and Persian.`,
};

/** schema.org for an English list page: a CollectionPage (WebPage on the home) with its stories. */
export function enListLd(name: string, path: string, items: EnPost[], home = false) {
  const site = SITE.url;
  const abs = (p: string) => new URL(p.replace(/^\//, ''), `${site}/`).href;
  return [
    {
      '@context': 'https://schema.org',
      '@type': home ? 'WebPage' : 'CollectionPage',
      '@id': abs(path),
      url: abs(path),
      name,
      inLanguage: 'en',
      isPartOf: { '@id': `${site}/#website` },
      publisher: { '@id': `${site}/#org` },
      ...(items[0] && { dateModified: items[0].post.updated || items[0].date }),
      mainEntity: {
        '@type': 'ItemList',
        itemListOrder: 'https://schema.org/ItemListOrderDescending',
        numberOfItems: Math.min(items.length, 30),
        itemListElement: items.slice(0, 30).map((e, i) => ({ '@type': 'ListItem', position: i + 1, url: abs(`en/p/${e.id}/`), name: e.title.slice(0, 110) })),
      },
    },
  ];
}
export const EN_PAGE_SIZE = 20;
