import fs from 'node:fs';
import path from 'node:path';
import { SITE } from '../site';
import { dropCompanions, lastDays, tehranDay } from './time';
import { settleStatus } from './source';
import { findEntity, ownTerm, relatedFile, slugify, threadText, type EntityKind } from './knowledge';

// ---- data written by the crawler (pipeline/run.py) ----
export type Media = {
  type: 'image' | 'video';
  src?: string | null;
  poster?: string | null;
  ratio?: number | null; // height / width
  duration?: number | string | null;
  gif?: boolean;
};
export type Author = { name?: string; handle?: string; avatar?: string | null };
export type Tweet = { author?: Author; text?: string; date?: number; media?: Media[]; links?: string[] };
export type Link = Tweet & {
  kind: 'tweet' | 'link' | 'youtube';
  url: string;
  domain: string;
  title?: string;
  description?: string;
  site?: string;
  image?: string | null;
  video_id?: string;
  quote?: Tweet;
  article?: { title?: string; image?: string | null };
};
export type RawPost = {
  id: number;
  url: string;
  date: string;
  text: string;
  forwarded_from?: string | null;
  digest?: boolean;
  gholam?: { text: string; date?: string | null } | null;
  links?: Link[];
  media?: Media[];
  preview?: { url?: string; site?: string; title?: string; description?: string; image?: string | null; small?: boolean } | null;
  article: { title: string; source_title?: string | null; body: string[]; why?: string | null; why_label?: string | null; tags: string[] };
  updated?: string | null;
  /** Written by a small LLM (pipeline/ai.py); absent or failed → Gholam's first sentence and the rules' topics. */
  ai?: {
    title?: string;
    short?: string;
    topics?: string[];
    type?: StoryType;
    failed?: boolean;
    model?: string;
    /** pipeline/ai.py PROMPT_V the answer was made with. */
    v?: number;
    /** The second call (pipeline/ai_more.py, PLAN.md P2): what the site builds its extras from. */
    x?: AiExtras | null;
    /** A Persian story by the model when Gholam never wrote one (P2-1), shown as «ترجمه‌ی خودکار». */
    story?: { body: string[]; why?: string | null; model?: string } | null;
  } | null;
};
export type Quiz = { q: string; options: string[]; answer: number };
export type AiExtras = {
  failed?: boolean;
  /** 1 (small) … 5 (a big lab release, policy, large money). */
  importance?: number;
  entities?: { name_en: string; name_fa: string; kind: EntityKind }[];
  terms?: { term: string; fa?: string; def: string }[];
  /** Two plain sentences for a technical story, else null. */
  simple?: string | null;
  quiz?: Quiz | null;
  /** The short video (src/scripts/video.ts): a hook, three points, why it matters. */
  video?: { hook: string; points: string[]; why: string } | null;
  /** A caption to share the story or its video with. */
  share?: string | null;
  /** v2+: where the news stands, the AI models it's about (scores checked against the text), dated events ahead. */
  status?: NewsStatus | null;
  models?: ModelFact[];
  events?: { date: string; what: string }[];
  v?: number;
};
export type NewsStatus = 'رسمی' | 'گزارش' | 'شایعه';
export type ModelFact = { name: string; maker: string; scores: { bench: string; value: string }[] };
/** A story told over days or weeks (data/related.json threads), oldest first; its name and background by the model. */
export type Thread = { key: number; ids: number[]; title: string | null; summary: string | null };
export const STORY_TYPES = ['خبر', 'ابزار و محصول', 'پژوهش و مقاله', 'آموزش', 'نظر و تحلیل', 'ویدیوی مهرزاد'] as const;
export type StoryType = (typeof STORY_TYPES)[number];

// ---- shaped for the templates ----
export type DigestItem = { n: number; text: string; href: string; internal: boolean; id: number };
export type Post = RawPost & {
  /** story: has Gholam's Persian write-up · digest: the channel's 24-hour summary · brief: a short post without one */
  kind: 'story' | 'digest' | 'brief';
  /** What sort of story (pipeline/ai.py): news, a tool, a paper…; null without an AI answer. */
  type: StoryType | null;
  /** A few words for the story circles and notifications (falls back to the headline). */
  short: string;
  href: string;
  /** Always a still image (never a video file), for cards, thumbnails and social previews. */
  cover: Media | null;
  gallery: Media[];
  excerpt: string;
  source: Link | null;
  digestItems: DigestItem[];
  minutes: number;
  /** On the timeline, topics, today and feeds: the channel's own Persian words. An English-only link post (no
   *  Gholam translation) still gets its page, for links that point to it, but stays off the lists. */
  listed: boolean;
  /** The text is the model's translation (ai.story), not Gholam's. */
  translated: boolean;
  importance: number | null;
  entities: { slug: string; name_en: string; name_fa: string; kind: EntityKind }[];
  terms: { term: string; fa?: string; def: string }[];
  simple: string | null;
  quiz: Quiz | null;
  share: string | null;
  videoAi: AiExtras['video'] | null;
  /** Related stories by meaning (data/related.json), newest first; empty without embeddings. */
  relatedIds: number[];
  /** Other posts about the same news within ~2 days (data/related.json clusters), this one excluded. */
  cluster: number[];
  /** The thread this story belongs to (P3-1), or null. */
  thread: Thread | null;
  /** «رسمی» / «گزارش» / «شایعه» by the model (P3-3); null without its answer. */
  status: NewsStatus | null;
  models: ModelFact[];
  events: { date: string; what: string }[];
  /** The «چرا مهمه؟» line is the model's (Gholam wrote none): labelled as such on the page. */
  whyByModel: boolean;
};

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
export const url = (p = '') => `${BASE}/${p.replace(/^\//, '')}`;
/** Absolute URL on the primary domain (canonical, sitemap, social cards). */
export const abs = (p = '') => new URL(p.replace(/^\//, ''), `${SITE.url}/`).href;

/** X/Twitter images come in sizes: ask for a small one in lists, a large one on article pages. */
export function sized(src: string | null | undefined, size: 'small' | 'medium' | 'large' = 'medium') {
  if (!src) return '';
  try {
    const u = new URL(src);
    if (u.hostname === 'pbs.twimg.com' && u.pathname.startsWith('/media/')) {
      u.searchParams.set('name', size);
      return u.href;
    }
  } catch {}
  return src;
}

// Telegram's CDN URLs are signed and expire, and the crawler only re-reads the newest posts: each Telegram image or
// video also gets the address of /api/media, which redirects to the current URL. The page switches to it when the stored
// URL fails (src/scripts/media.ts, data-fresh).
const TG_CDN = /^https:\/\/[\w.-]*telesco\.pe\//;
const freshUrls = new Map<string, string>();
function noteFresh(raw: RawPost) {
  (raw.media ?? []).forEach((m, i) => {
    const at = `${SITE.api}/api/media/?p=${raw.id}&i=${i}`;
    if (m.src && TG_CDN.test(m.src)) freshUrls.set(m.src, at);
    if (m.poster && TG_CDN.test(m.poster)) freshUrls.set(m.poster, `${at}&f=poster`);
  });
  const preview = raw.preview?.image;
  if (preview && TG_CDN.test(preview)) freshUrls.set(preview, `${SITE.api}/api/media/?p=${raw.id}&f=preview`);
}
/** Where to get a fresh copy of a Telegram media URL (undefined for any other URL). */
export const fresh = (src: string | null | undefined) => (src ? freshUrls.get(src) : undefined);

// Most readers are in Iran, where Telegram's and X's CDNs are filtered, and where a browser's connection to other
// foreign hosts stalls once it carries several requests at a time (measured: wsrv.nl and images.weserv.nl, on
// Cloudflare, return nothing to 9 multiplexed requests; the site's own Vercel domain serves them in 2 s). So a picture
// from those CDNs comes through the site itself first (server/img.js: resized to WebP via wsrv.nl server-side, CDN-cached);
// then through wsrv.nl directly; then from the original address (fine with a VPN). Pictures from other sites (link
// previews) go wsrv.nl, then original. src/scripts/media.ts walks the list (data-alt) and moves on when an address
// fails or just hangs. A Telegram picture goes by its post and index: always the current signed URL, and the same
// address forever, so caches keep serving it. Social cards and JSON-LD keep the original URLs (read by crawlers abroad);
// RSS goes through the relay (feedPicture).
const PROXY = 'https://wsrv.nl/';
const WIDTH = { small: 320, medium: 800, large: 1400 }; // server/img.js accepts exactly these
const RELAYED = /^https:\/\/(pbs\.twimg\.com|[\w-]+\.telesco\.pe|i\.ytimg\.com)\//; // and only these hosts
/** Hosts filtered in Iran: a picture there that the relay doesn't take is left out of the feeds. */
const FILTERED = /(^|\.)(twimg\.com|telesco\.pe|ytimg\.com)$/;
/** A site's generic share picture (X's login wall), not a picture of the news. */
// Generic words the model sometimes gives as a name (pipeline/ai_more.py GENERIC): never a /who/ page.
const GENERIC_NAME = /^(ai|a\.i\.|artificial intelligence|llms?|large language models?|gpus?|cpus?|tpus?|npus?|apis?|agi|asi|cloud|robots?|robotics|chatbots?|(ai )?agents?|machine learning|deep learning|neural networks?|data centers?|open source|self-improving ai|benchmarks?|semiconductors?|chips?|smartphones?|internet)$/i;
const PLACEHOLDER = /^https?:\/\/abs\.twimg\.com\//;
// A profile picture is never a story's picture (it would be a 200-px logo stretched across the page, the feeds and
// the notification). X's link previews (FxTwitter, «X (formerly Twitter)») always carry the author's avatar, and
// Telegram shows a small picture beside the preview (`small`, pipeline/telegram.py) for logos and avatars.
// Logos and site icons aren't either (arXiv's logo is many papers' only picture).
const AVATAR = /\/profile_images\/|\/profile_banners\/|arxiv-logo|favicon|apple-touch-icon|gravatar\.com\/(avatar|blavatar)|\/logos\/|[/_-]logo[\w-]*\.(png|svg|ico|gif|webp)(\.|\?|$)/i;
// …unless its name says it's a wide banner (…-logo-…-1920x1080.webp).
const notAPicture = (u: string) => AVATAR.test(u) && !/\b\d{4}x\d{3,4}\b/.test(u);
const avatarPreview = (p: RawPost['preview']) =>
  !!p && (!!p.small || /(^|\W)(FxTwitter|FixupX|vxTwitter|Twitter)(\W|$)|^X(\s|$)/i.test(p.site ?? '') || /^https?:\/\/(www\.)?(x|twitter|fxtwitter|fixupx|vxtwitter)\.com\//.test(p.url ?? ''));
const absolute = (u: string) => (u.startsWith('/') ? `${SITE.api || SITE.url}${u}` : u);
const viaProxy = (u: string, size: keyof typeof WIDTH) => `${PROXY}?url=${encodeURIComponent(absolute(u))}&w=${WIDTH[size]}&we&output=webp&q=80`;
/** The site's own address for a picture from the channel's CDNs (server/img.js), or null for any other picture. */
function relayed(raw: string | null | undefined, src: string, size: keyof typeof WIDTH) {
  const tg = fresh(raw);
  const w = `&w=${WIDTH[size]}`;
  return tg ? tg.replace('/api/media/', '/api/img/') + w : RELAYED.test(src) ? `${SITE.api}/api/img/?u=${encodeURIComponent(src)}${w}` : null;
}
/** An image's addresses, best first: `src` for the HTML and the rest, space-separated, for data-alt. */
export function picture(raw: string | null | undefined, size: keyof typeof WIDTH = 'medium'): { src: string; alt: string | undefined } {
  const src = sized(raw, size);
  if (!/^https:\/\//.test(src)) return { src, alt: undefined };
  const tg = fresh(raw);
  const list = [relayed(raw, src, size), viaProxy(tg ?? src, size), src, tg].filter((u): u is string => !!u);
  return { src: list[0], alt: list.slice(1).join(' ') };
}
/** One lasting address for a picture read elsewhere (RSS): feed readers keep it for good, and many of them read from
 *  Iran, so a Telegram/X picture goes through the site's relay on the primary domain (WebP), anything else as it is. */
export function feedPicture(raw: string | null | undefined, size: keyof typeof WIDTH = 'medium') {
  const src = sized(raw, size);
  if (!/^https:\/\//.test(src)) return null;
  const relay = relayed(raw, src, size);
  if (relay) return { url: abs(relay) };
  return FILTERED.test(new URL(src).hostname) ? null : { url: src };
}
/** A picture's lasting address for search engines and social cards (og:image, JSON-LD, sitemap): a Telegram picture's
 *  own address is signed and expires, so it goes through the relay on the primary domain (robots.txt allows /api/img/);
 *  any other picture as it is — crawlers aren't filtered. */
export function lastingPicture(raw: string | null | undefined, size: keyof typeof WIDTH = 'large') {
  const src = sized(raw, size);
  if (!src) return null;
  if (!/^https:\/\//.test(src) || !TG_CDN.test(src) || !fresh(raw)) return src;
  return abs(relayed(raw, src, size)!);
}
/** Attributes for an <img>: the first address, and the others to fall back to. */
export const pic = (raw: string | null | undefined, size: keyof typeof WIDTH = 'medium') => {
  const p = picture(raw, size);
  return { src: p.src, 'data-alt': p.alt };
};

const clip = (s: string, n: number) => {
  s = s.replace(/\s+/g, ' ').trim();
  return s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '').replace(/[\s.،,:;؛-]+$/, '') + '…';
};
/** The first sentence of a line, whole when it's a reasonable length: titles are never cut mid-thought. */
const firstSentence = (s: string) => {
  const line = s.replace(/\s+/g, ' ').trim();
  const sentence = line.split(/(?<=[.!؟?])\s+/)[0];
  return sentence.length >= 20 && sentence.length <= 200 ? sentence : clip(line, 200);
};
const persianShare = (s: string) => {
  const letters = s.match(/\p{L}/gu) ?? [];
  return letters.length ? letters.filter((c) => /[؀-ۿ]/.test(c)).length / letters.length : 0;
};

// A post that only shares a YouTube video (Mehrzad's own episodes are posted as a bare link, and Gholam doesn't always
// comment on them): listed anyway, its Persian line made from the video's title (Telegram's preview or the oEmbed).
const YOUTUBE = /(?:youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([\w-]{11})/;
const WALL_TITLE = /^\s*(?:-\s*)?YouTube\s*$|^Before you continue/i; // YouTube's answer to a crawler, not a title
export function sharedVideo(raw: RawPost): { id: string; title: string; headline: string; line: string } | null {
  if ((raw.text.replace(/https?:\/\/\S+/g, '').match(/\p{L}/gu) ?? []).length > 40) return null; // a post with words of its own
  const urls = [raw.text, ...(raw.links ?? []).map((l) => l.url), raw.preview?.url ?? ''];
  const id = urls.map((u) => u.match(YOUTUBE)?.[1]).find(Boolean);
  if (!id) return null;
  const titles = [...(raw.links ?? []).filter((l) => l.kind === 'youtube' || YOUTUBE.test(l.url)).map((l) => l.title), raw.preview?.title];
  // YouTube's titles carry invisible direction marks («\u200e53. \u2067…\u2069»): gone before «53.» is looked for.
  const title = titles.find((t): t is string => !!t && !WALL_TITLE.test(t))?.replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();
  if (!title) return null;
  // «51. Beni: Camera Robot [Persian]» is an episode of Mehrzad's series; «Live 1: …» one of his live streams.
  const ep = title.match(/^(\d+)\.\s*(.+?)\s*\[Persian\]\s*$/i);
  if (ep) {
    const n = faNum(ep[1]);
    return { id, title, headline: `قسمت ${n} ویدیوهای مهرزاد: ${ep[2]}`, line: `قسمت ${n} از ویدیوهای فارسی مهرزاد صمدی در یوتیوب منتشر شد: «${ep[2]}».` };
  }
  const live = title.match(/^Live\s+(\d+)\s*:\s*(.+)$/i);
  if (live) {
    const n = faNum(live[1]);
    return { id, title, headline: `لایو ${n} مهرزاد: ${live[2]}`, line: `لایو ${n} مهرزاد صمدی در یوتیوب: «${live[2]}».` };
  }
  return { id, title, headline: `ویدیو: ${title}`, line: `ویدیویی در یوتیوب: «${title}».` };
}

// The whole channel is about AI: a "هوش مصنوعی" tag would sit on every story and say nothing.
const HIDDEN_TAGS = new Set(['هوش مصنوعی']);

// «۱ — text (https://t.me/…/123)» (or «۱. text (…)»), or as the older summaries put it: «۱ (https://t.me/…/123). text»,
// «۱. (…) text».
const DIGEST_LINE = /^[\s‎‏]*([0-9۰-۹]+)\s*[—–.)-]\s*(.+?)\s*\((https?:\/\/t\.me\/\w+\/(\d+))\)[\s.]*$/;
const DIGEST_LINE_OLD = /^[\s‎‏]*([0-9۰-۹]+)[.)]?\s*\((https?:\/\/t\.me\/\w+\/(\d+))\)\s*[.:—–-]?\s*(.+?)\s*$/;
const digestLine = (line: string) => {
  const m = line.match(DIGEST_LINE);
  if (m) return { n: m[1], text: m[2], href: m[3], id: m[4] };
  const o = line.match(DIGEST_LINE_OLD);
  return o ? { n: o[1], text: o[4], href: o[2], id: o[3] } : null;
};
const toLatin = (s: string) => s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));

function digestItems(text: string, ids: Set<number>): DigestItem[] {
  return text
    .split('\n')
    .map(digestLine)
    .filter((m) => !!m)
    .map((m) => {
      const id = Number(m.id);
      const internal = ids.has(id);
      return { n: Number(toLatin(m.n)), text: m.text, href: internal ? url(`p/${id}/`) : m.href, internal, id };
    });
}

/** The model's topics count from its prompt v2 on (`grounded`): v1's put آنتروپیک on stories that never named it. */
export const AI_TOPICS_V = 2;
export const topicsOf = (raw: RawPost) =>
  !raw.digest && raw.ai && !raw.ai.failed && (raw.ai.v ?? 0) >= AI_TOPICS_V && raw.ai.topics?.length ? raw.ai.topics : raw.article.tags;

function shape(raw: RawPost, ids: Set<number>): Post {
  noteFresh(raw);
  const links = raw.links ?? [];
  const own = (raw.media ?? []).filter((m) => m.src || m.poster);
  const linked = links.flatMap((l) => [...(l.media ?? []), ...(l.quote?.media ?? [])]).filter((m) => m.src || m.poster);
  const gallery = own.length ? own : linked;
  // The cover is always a still picture: the first image, a video's poster, or the linked page's image.
  const firstStill = gallery.map((m) => ({ src: m.type === 'video' ? m.poster : m.src, ratio: m.ratio })).find((m) => m.src);
  const pageImage = [...links.map((l) => l.article?.image || l.image), avatarPreview(raw.preview) ? null : raw.preview?.image].find((u) => u && !PLACEHOLDER.test(u) && !notAPicture(u)) || null;
  const cover: Media | null = firstStill ? { type: 'image', ...firstStill } : pageImage ? { type: 'image', src: pageImage } : null;

  // A story needs Gholam's text in the article too: a reply the pipeline didn't take as a translation leaves it empty.
  // Without him, the model's own Persian story (ai.story, P2-1) makes it one, labelled as an automatic translation.
  const auto = !raw.digest && !(raw.gholam?.text && raw.article.body.length) && raw.ai?.story?.body?.length ? raw.ai.story : null;
  if (auto) raw = { ...raw, article: { ...raw.article, body: auto.body, why: auto.why ?? null, why_label: null } };
  const kind: Post['kind'] = raw.digest ? 'digest' : (raw.gholam?.text && raw.article.body.length) || auto ? 'story' : 'brief';
  const items = kind === 'digest' ? digestItems(raw.text, ids) : [];
  const video = kind === 'brief' ? sharedVideo(raw) : null;
  const ai = kind !== 'digest' && raw.ai?.title && !raw.ai.failed ? raw.ai : null;
  const ownLines = raw.text.split(/\n+/).filter((l) => l.trim() && !/^https?:\/\/\S+$/.test(l.trim()));
  const body = raw.article.body.length ? raw.article.body : video ? [video.line] : ownLines;
  const title =
    kind === 'digest'
      ? raw.text.split('\n').find((l) => l.trim())?.trim() || 'خلاصه‌ی خبرها'
      : ai
        ? ai.title!
        : video
        ? video.headline
        : kind === 'brief'
          ? firstSentence(body[0] || raw.article.source_title || raw.preview?.title || raw.article.title)
          : raw.article.title;
  // Topics: the model's (pipeline/ai.py v2: each kept only when the text names it), else the keyword rules'. On the
  // golden set that's precision 76% vs 72%, the right section 29/39 vs 25/39 (2026-11-19).
  const tags = topicsOf(raw).filter((t) => !HIDDEN_TAGS.has(t));
  const words = [...body, raw.article.why ?? ''].join(' ').split(/\s+/).length;
  // The title is the lede's first sentence, so the excerpt picks up where it ends instead of repeating it.
  const lede = body.join(' ').replace(/\s+/g, ' ').trim();
  const at = title.endsWith('…') ? -1 : lede.indexOf(title);
  const rest = at >= 0 && at < 40 ? lede.slice(at + title.length).replace(/^[\s.!؟?،,:;؛]+/, '') : lede;
  const x = kind !== 'digest' && raw.ai?.x && !raw.ai.x.failed ? raw.ai.x : null;
  const rel = relatedFile();
  const cluster = rel.clusters.find((c) => c.includes(raw.id))?.filter((id) => id !== raw.id) ?? [];
  const th = rel.threads?.find((t) => t.includes(raw.id));
  const thread: Thread | null = th ? { key: th[0], ids: th, title: threadText(th[0]).title ?? null, summary: threadText(th[0]).summary ?? null } : null;
  const x2 = x && (x.v ?? 1) >= 2 ? x : null;
  // Gholam closes most stories with «چرا مهمه؟» (or his take); when he didn't, the model's one line keeps every story
  // shaped the same, marked as the model's on the page.
  const whyByModel = kind === 'story' && !raw.article.why && !!x?.video?.why;

  return {
    ...raw,
    links,
    kind,
    type: ai?.type ?? (video && /^(قسمت|لایو) /.test(video.headline) ? 'ویدیوی مهرزاد' : null),
    short: ai?.short || clip(title, 48),
    article: { ...raw.article, title, body, tags, ...(whyByModel && { why: x!.video!.why, why_label: null }) },
    href: url(`p/${raw.id}/`),
    cover,
    gallery,
    excerpt: kind === 'digest' ? items.slice(0, 3).map((i) => i.text).join(' · ') : clip(rest, 220),
    source: links[0] ?? null,
    digestItems: items,
    minutes: Math.max(1, Math.round(words / 200)),
    listed: kind !== 'brief' || !!video || persianShare(body.join(' ')) >= 0.5,
    translated: !!auto,
    importance: x?.importance ?? null,
    entities: (x?.entities ?? []).map((e) => {
      const known = findEntity(e.name_en) ?? findEntity(e.name_fa);
      if (known?.hidden || GENERIC_NAME.test(e.name_en.trim())) return { ...e, slug: '' };
      return known ? { slug: known.slug, name_en: known.name_en, name_fa: known.name_fa, kind: known.kind } : { ...e, slug: slugify(e.name_en) };
    }).filter((e, i, all) => e.slug && all.findIndex((o) => o.slug === e.slug) === i),
    terms: (x?.terms ?? []).map(ownTerm).filter((t, i, all) => all.findIndex((o) => o.term === t.term) === i),
    simple: x?.simple || null,
    quiz: x?.quiz && x.quiz.options?.length === 3 && x.quiz.answer >= 0 && x.quiz.answer < 3 ? x.quiz : null,
    share: x?.share || null,
    videoAi: x?.video?.points?.length ? x.video : null,
    relatedIds: rel.related[String(raw.id)] ?? [],
    cluster,
    thread,
    status: kind === 'digest' ? null : (settleStatus(x2?.status ?? null, links[0], body[0] ?? '') as NewsStatus | null),
    models: x2?.models ?? [],
    events: x2?.events ?? [],
    whyByModel,
  };
}

let cache: Post[] | null = null;

/** Every post that gets a page, newest first. English copies of the daily digest are skipped: the Persian one is published. */
const allRaw = () => Object.values(import.meta.glob<RawPost>('../../data/posts/*.json', { eager: true, import: 'default' }));
/** The channel's English 24-hour summaries (the English edition's morning brief; the Persian site skips them), newest
 *  first: each line's text and the post it points to. */
export function englishDigests(): { id: number; date: string; url: string; title: string; items: { n: number; text: string; id: number }[] }[] {
  return allRaw()
    .filter((p) => p?.digest && !Number.isNaN(Date.parse(p.date)) && persianShare(p.text) < 0.5)
    .sort((a, b) => b.id - a.id)
    .map((p) => ({
      id: p.id,
      date: p.date,
      url: p.url,
      title: p.text.split('\n').find((l) => l.trim())?.trim() ?? '',
      items: p.text.split('\n').map(digestLine).filter((m) => !!m).map((m) => ({ n: Number(toLatin(m.n)), text: m.text, id: Number(m.id) })),
    }))
    .filter((d) => d.items.length);
}

export function getPosts(): Post[] {
  if (cache) return cache;
  const raws = allRaw().filter(
    // A post without a readable date (Telegram's page had no time tag) can't be placed on the timeline.
    (p) => p?.article && !Number.isNaN(Date.parse(p.date)) && !(p.digest && persianShare(p.text) < 0.5),
  );
  const ids = new Set(raws.map((p) => p.id));
  cache = raws.map((p) => shape(p, ids)).sort((a, b) => b.id - a.id);
  return cache;
}

/** What the lists show (home, pages, topics, today, feeds): only the channel's Persian posts. */
export const getFeed = () => getPosts().filter((p) => p.listed);
export const getStories = () => getFeed().filter((p) => p.kind !== 'digest');
/** What a newer build would bring: a newer listed post, or more of them (a brief turns listed once Gholam's Persian
 *  arrives). An open page compares it with /build.json to offer the news without a manual reload. */
export function feedRev() {
  const feed = getFeed();
  return { latest: feed[0]?.id ?? 0, count: feed.length };
}
/** What the player and the story rail carry: the three calendar days up to the newest story, whole days (at least `min`
 *  stories after a quiet spell). */
export function recentPosts(min = 8): Post[] {
  const stories = getStories();
  const recent = lastDays(stories.map((p) => ({ p, id: p.id, at: Date.parse(p.date) }))).map((i) => i.p);
  return recent.length >= min ? recent : stories.slice(0, min);
}
/** The stories, one stream newest first, no topics (a forwarded original a story comments on is left out as its
 *  duplicate, src/lib/time.ts, dropCompanions). The browser keeps only what its reader hasn't seen. */
export function storyItems(): { id: number; at: number; kind: string; p: Post }[] {
  return dropCompanions(recentPosts().map((p) => ({ id: p.id, at: Date.parse(p.date), kind: p.kind, p })));
}
/** A story's still pictures, at most `n`: its images and its videos' posters, else the cover. */
export function stills(p: Post, n = 6): string[] {
  const own = p.gallery.map((m) => (m.type === 'video' ? m.poster : m.src)).filter((s): s is string => !!s);
  const list = own.length ? own : [p.cover?.src || p.cover?.poster].filter((s): s is string => !!s);
  return [...new Set(list)].slice(0, n);
}

/** The story's video (src/scripts/video.ts): a title scene, then chapters, each a heading, the lines it says — indices
 *  into card.json's spoken lines [title, ...body, why], which /api/tts reads — and its pictures. A story or a brief:
 *  its text (lines with links left out, up to about VIDEO_CHARS characters), then «چرا مهمه؟» (or whyLabel); the headline is said
 *  unless the first paragraph already says it. The 24-hour summary: one chapter per item, with the pictures of the
 *  story it points to. */
export type VideoChapter = { head: string | null; say: number[]; pics: string[] };
const VIDEO_CHARS = 2400;
export function videoPlan(p: Post): { title: boolean; chapters: VideoChapter[] } {
  if (p.kind === 'digest') {
    const byId = new Map(getPosts().map((x) => [x.id, x]));
    return {
      title: true,
      chapters: p.digestItems.map((it, k) => {
        const linked = byId.get(it.id);
        return { head: faNum(it.n), say: [k + 1], pics: linked ? stills(linked, 2) : [] };
      }),
    };
  }
  const head = p.article.title.replace(/…$/, '').trim();
  const say: number[] = [];
  let n = 0;
  p.article.body.forEach((raw, k) => {
    const text = raw.trim();
    if (!text || n >= VIDEO_CHARS || /https?:\/\//.test(text)) return;
    say.push(k + 1);
    n += text.length;
  });
  const chapters: VideoChapter[] = say.length ? [{ head: null, say, pics: stills(p) }] : [];
  if (p.article.why) chapters.push({ head: whyLabel(p.article), say: [p.article.body.length + 1], pics: [] });
  return { title: !p.article.body[0]?.includes(head.slice(0, 30)), chapters };
}

/** A story as a short film (src/scripts/film.ts, the video sheet's «فیلم»): shots in a class's order — the hook, the
 *  real post it comes from, the story told over its own pictures, a list built up item by item, «به زبان ساده» and a
 *  hard word explained by Gholam the anchor, the numbers as bars, the story so far, «چرا مهمه؟», a quiz — each with
 *  the lines it says. Everything said or shown is the story's own (Gholam's text, the source post, the model's checked
 *  extras: simple, terms, models' scores, quiz, thread); the sentences joining them are fixed templates, never the
 *  model's. Pictures as raw addresses (card.json.ts turns them into the relay's). Null for a digest or a story too thin
 *  for a film. */
export type FilmShot = {
  shot: 'hook' | 'source' | 'picture' | 'item' | 'points' | 'explain' | 'term' | 'numbers' | 'context' | 'why' | 'quiz';
  head?: string;
  say: string[];
  pics?: string[];
  /** Seconds of silence before each line (the quiz's countdown before its answer). */
  pause?: number[];
  data?: unknown;
  /** Over the source's own video (film.clip) while it lasts, its pictures after. */
  vid?: true;
  /** Written by the model, not Gholam («به زبان ساده», a term's definition, the quiz): the film says so on screen. */
  ai?: true;
};
export type FilmSource = { kind: 'tweet' | 'link' | 'youtube'; name: string; handle?: string; avatar?: string | null; text?: string; title?: string; site: string; date?: string | null };
/** The source's own video for a film: the site's relay (server/clip.js), its still, length (s) and shape (h / w). */
export type FilmClip = { url: string; poster: string | null; dur: number | null; ratio: number | null };
/** What a news film shows around the story: its status (رسمی / گزارش / شایعه), importance 1–5, its type, the Latin
 *  names it's about (the drawn backdrop of a shot with no picture), and the headlines around it (the ticker). */
export type FilmMeta = { status: NewsStatus | null; importance: number | null; type: string | null; names: string[]; ticker: string[] };

/** The story's first video that a film can show: an MP4 on X's or Telegram's CDN, through the relay. */
function filmClip(p: Post): FilmClip | null {
  for (const m of p.gallery) {
    if (m.type !== 'video' || !m.src) continue;
    const dur = Number(m.duration) || null;
    if (dur !== null && dur < 2) continue;
    const tg = fresh(m.src);
    const url = tg ? tg.replace('/api/media/', '/api/clip/') : /^https:\/\/video\.twimg\.com\/.+\.mp4(\?|$)/.test(m.src) ? `${SITE.api}/api/clip/?u=${encodeURIComponent(m.src)}` : null;
    if (url) return { url, poster: m.poster ?? null, dur, ratio: m.ratio ?? null };
  }
  return null;
}
/** The headlines a film's ticker runs: the stories published nearest to it (before and after), newest first — each
 *  story's real headline whole (not the circles' few-word `short`, which reads as a fragment in a ticker). */
let tickerList: { all: Post[]; at: Map<number, number> } | null = null;
function filmTicker(p: Post, n = 6): string[] {
  if (!tickerList) {
    const all = getStories().filter((x) => x.kind === 'story' && x.listed);
    tickerList = { all, at: new Map(all.map((x, i) => [x.id, i])) };
  }
  const { all } = tickerList;
  const at = tickerList.at.get(p.id) ?? -1;
  const from = Math.max(0, (at < 0 ? 0 : at) - Math.floor(n / 2));
  return all
    .slice(from, from + n + 1)
    .filter((x) => x.id !== p.id)
    .slice(0, n)
    .map((x) => clip(x.article.title, 160));
}
export function filmMeta(p: Post): FilmMeta {
  const names = [...new Set(p.entities.map((e) => e.name_en).filter((n) => n && /[A-Za-z]/.test(n) && n.length <= 24))].slice(0, 4);
  return { status: p.status, importance: p.importance, type: p.type, names, ticker: filmTicker(p) };
}
const speakOf = (s: string) => s.replace(/^\s*[•●▪\-–—*]\s*/, '').replace(/https?:\/\/\S+/g, '').trim();
export type FilmPlan = { src: FilmSource | null; clip: FilmClip | null; meta: FilmMeta; shots: FilmShot[] };
/** A bulletin of several stories as a film — the channel's 24-hour summary, the week's recap: the headline over the
 *  first story's picture, an opening line, then each story («خبر ۲ از ۷», shot `item`: always in, whatever parts the
 *  reader left out) over its own pictures, a closing line. Every line is the summary's own text; the ticker runs the
 *  stories' headlines. */
export function roundupFilm(o: { kind: string; title: string; intro?: string | null; items: { say: string; id: number }[]; outro?: string | null; outroHead?: string }): FilmPlan | null {
  const byId = new Map(getPosts().map((x) => [x.id, x]));
  const items = o.items.filter((it) => it.say.trim()).slice(0, 12);
  if (items.length < 2) return null;
  const linked = items.map((it) => byId.get(it.id) ?? null);
  const pics = linked.map((x) => (x ? stills(x, 2) : []));
  const first = pics.find((x) => x.length) ?? [];
  const shots: FilmShot[] = [{ shot: 'hook', head: o.kind, say: [o.title], pics: first.slice(0, 1) }];
  if (o.intro?.trim()) shots.push({ shot: 'picture', say: [o.intro.trim()], pics: pics.flatMap((x) => x.slice(0, 1)).slice(1, 3) });
  items.forEach((it, k) => shots.push({ shot: 'item', head: `خبر ${faNum(k + 1)} از ${faNum(items.length)}`, say: [it.say.trim()], pics: pics[k] }));
  if (o.outro?.trim()) shots.push({ shot: 'why', head: o.outroHead ?? 'جمع‌بندی', say: [o.outro.trim()] });
  const stories = linked.filter((x): x is Post => !!x);
  const names = [...new Set(stories.flatMap((x) => x.entities.map((e) => e.name_en)).filter((n) => n && /[A-Za-z]/.test(n) && n.length <= 24))].slice(0, 6);
  return { src: null, clip: null, meta: { status: null, importance: null, type: o.kind, names, ticker: stories.map((x) => clip(x.article.title, 160)).slice(0, 8) }, shots };
}
export function filmPlan(p: Post): FilmPlan | null {
  // The 24-hour summary: a bulletin of its items (the number is the shot's heading, not said).
  if (p.kind === 'digest') return roundupFilm({ kind: 'خلاصه‌ی ۲۴ ساعت', title: p.article.title, items: p.digestItems.map((it) => ({ say: speakOf(it.text), id: it.id })) });
  if (!p.article.body.length) return null;
  const a = p.article;
  const pics = stills(p, 8);
  const footage = filmClip(p);
  let next = 0;
  const pic = () => (pics.length ? [pics[next++ % pics.length]] : []);
  const shots: FilmShot[] = [{ shot: 'hook', head: p.type ?? (a.tags[0] || 'خبر'), say: [a.title], pics: pics.slice(0, 1) }];
  next = pics.length > 1 ? 1 : 0;
  // The real post: who said it, in their words (a tweet's text, an article's title).
  const l = p.source;
  const src: FilmSource | null =
    l && (l.text || l.title)
      ? {
          kind: l.kind,
          name: l.author?.name || l.site || l.domain,
          handle: l.author?.handle,
          avatar: l.author?.avatar ?? null,
          text: l.text ? clip(l.text.replace(/https?:\/\/\S+/g, '').trim(), 280) : undefined,
          title: l.title,
          site: l.domain.replace(/^www\./, ''),
          date: l.date ? new Date(l.date * 1000).toISOString() : null,
        }
      : null;
  const body = a.body.map(speakOf).filter((t) => t.length > 1);
  const bullets = a.body.map((t) => /^\s*[•●▪*]\s/.test(t));
  let k = 0;
  while (k < a.body.length) {
    const text = speakOf(a.body[k]);
    if (!text) {
      k++;
      continue;
    }
    if (bullets[k]) {
      const items: string[] = [];
      while (k < a.body.length && bullets[k]) items.push(speakOf(a.body[k++]));
      shots.push({ shot: 'points', head: 'نکته‌ها', say: items, pics: pic(), data: { n: items.length } });
      continue;
    }
    // The first paragraph over the real post, when there is one; the rest over the story's pictures.
    shots.push(src && shots.length === 1 ? { shot: 'source', say: [text], pics: pic() } : { shot: 'picture', say: [text], pics: pic() });
    k++;
  }
  if (!body.length) return null;
  if (p.simple) shots.push({ shot: 'explain', head: 'به زبان ساده', say: [p.simple], ai: true });
  const term = p.terms.find((t) => t.def && t.def.length < 200);
  if (term) shots.push({ shot: 'term', head: 'یک اصطلاح', say: [`${term.term} یعنی ${term.def.replace(/[.؟!]+$/, '')}.`], data: { term: term.term, def: term.def }, ai: true });
  // Benchmark scores the text states (pipeline/ai_more.py tidy_models): bars, two said aloud.
  const bars = p.models.flatMap((m) => m.scores.map((s) => ({ model: m.name, bench: s.bench, value: parseFloat(s.value.replace(/[^\d.]/g, '')), label: s.value }))).filter((b) => Number.isFinite(b.value));
  if (bars.length >= 2) {
    const said = bars.slice(0, 2).map((b) => `${b.model} در ${b.bench} ${b.label}`).join(' و ');
    shots.push({ shot: 'numbers', head: 'عددها', say: [`امتیازها: ${said}.`], data: { bars: bars.slice(0, 6) } });
  }
  // The story so far: this story's thread, the ones before it.
  const t = p.thread;
  if (t?.title) {
    const byId = new Map(getPosts().map((x) => [x.id, x]));
    const before = t.ids.filter((id) => id < p.id).slice(-3).map((id) => byId.get(id)).filter((x): x is Post => !!x);
    if (before.length) shots.push({ shot: 'context', head: 'ماجرا تا اینجا', say: [`این خبر ادامه‌ی ماجرای «${t.title.replace(/^\s*ماجرای\s+/, '').replace(/[.،؛]+$/, '')}» است.`], data: { items: before.map((x) => ({ date: x.date, title: x.article.title })) } });
  }
  if (a.why) shots.push({ shot: 'why', head: whyLabel(a), say: [a.why] });
  const q = p.quiz;
  if (q && q.options[q.answer]) shots.push({ shot: 'quiz', head: 'یک سؤال', say: [q.q, `جواب: ${q.options[q.answer]}`], pause: [0, 3], data: q, ai: true });
  // The source's own video under the hook and the story's first pictured shots, as a newscast runs its footage; the
  // film draws it while the clip lasts (src/scripts/film.ts), the pictures after.
  if (footage) shots.filter((s) => s.shot === 'hook' || s.shot === 'source' || s.shot === 'picture').slice(0, 3).forEach((s) => (s.vid = true));
  return { src, clip: footage, meta: filmMeta(p), shots };
}

/** The explainer film (the video sheet's «توضیحی», src/scripts/explainer.ts): the news film's own spoken lines that are
 *  the story — the headline, every paragraph, «چرا مهمه؟» — in order (`line`: their number among the film's lines, so
 *  /api/tts k=film says them and the same clips serve both), each with the scene pipeline/explainer.py directed for it
 *  (data/explainers/<id>.json: a layout and the pieces brought in on their words) or null (the engine draws the
 *  paragraph's own names and numbers). A picture piece points into the shot's `pics`. Null when the model directed
 *  nothing for this story, or for a text that has changed since (`n` parts then, another count now). */
export type ExplainEl = { kind: string; text: string; sub?: string; icon?: string; tone?: string; at?: string; pic?: number };
export type ExplainScene = { layout: string; els: ExplainEl[]; acts?: { do: string; target: number; at: string }[] };
export type ExplainShot = { shot: 'hook' | 'ex'; say: string[]; line: number; pics: string[]; data: ExplainScene | null };
export function explainPlan(p: Post, film: FilmPlan | null): { shots: ExplainShot[] } | null {
  if (!film || p.kind === 'digest') return null;
  let raw: { n?: number; failed?: boolean; scenes?: (ExplainScene & { p: number })[] } | null = null;
  try {
    const file = path.join(process.cwd(), 'data', 'explainers', `${p.id}.json`);
    raw = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  } catch {
    raw = null;
  }
  if (!raw?.scenes?.length || raw.failed) return null;
  // The film's lines that are the story, with the shot each comes from.
  const spoken: { line: number; text: string; pics: string[]; shot: string }[] = [];
  let n = 0;
  for (const s of film.shots) {
    for (const text of s.say) {
      if (['hook', 'source', 'picture', 'points', 'why'].includes(s.shot)) spoken.push({ line: n, text, pics: s.pics ?? [], shot: s.shot });
      n++;
    }
  }
  // A «چرا مهمه؟» the model wrote (Gholam wrote none) is said, but the pipeline directed only his parts.
  const count = raw.n ?? spoken.length;
  if (spoken.length !== count && !(spoken.length === count + 1 && spoken.at(-1)!.shot === 'why')) return null;
  const all = stills(p, 8);
  const byPart = new Map(raw.scenes.map((s) => [s.p, s]));
  return {
    shots: spoken.map((l, i) => {
      const sc = i < count ? byPart.get(i) : undefined;
      const pics: string[] = [];
      const els: ExplainEl[] = [];
      // The model's piece numbers (from 1) → the kept pieces' (a picture the story doesn't have is left out).
      const kept = new Map<number, number>();
      (sc?.els ?? []).forEach((e, k) => {
        if (e.kind === 'image') {
          const src = all[Number(e.text) - 1];
          if (!src) return;
          if (!pics.includes(src)) pics.push(src);
          e = { ...e, pic: pics.indexOf(src) };
        }
        els.push(e);
        kept.set(k + 1, els.length);
      });
      // A scene with no picture of its own keeps the film's for this line (its backdrop when there is little else).
      if (!pics.length) pics.push(...l.pics.slice(0, 1));
      const acts = (sc?.acts ?? []).flatMap((a) => (kept.has(a.target) ? [{ ...a, target: kept.get(a.target)! }] : []));
      const data = sc && els.length ? { layout: sc.layout === 'figure' && !els.some((e) => e.kind === 'image') ? 'focus' : sc.layout, els, ...(acts.length && { acts }) } : null;
      return { shot: i === 0 ? 'hook' : 'ex', say: [l.text], line: l.line, pics, data };
    }),
  };
}

/** The heading over a story's closing paragraph: «چرا مهمه؟», or the pipeline's own label for Gholam's closing take
 *  (`why_label`, pipeline/shape.py split_gholam). */
export const whyLabel = (a: { why_label?: string | null }) => a.why_label || 'چرا مهمه؟';

/** The channel's Persian morning summary (posted ~07:36 Tehran), the home page's brief. */
export const latestDigest = () => getPosts().find((p) => p.kind === 'digest') ?? null;

/** What pipeline/research.py found around a story (data/research/<id>.json), or null. Read when its page is built. */
export function researchOf(id: number): import('./research').Research | null {
  const file = path.join(process.cwd(), 'data', 'research', `${id}.json`);
  try {
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  } catch {
    return null;
  }
}

export function getChannel(): { title?: string; description?: string; avatar?: string | null; subscribers?: string } {
  const file = path.join(process.cwd(), 'data', 'channel.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
}

export function getTags(): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const p of getFeed()) for (const t of p.article.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count);
}

export const tagHref = (tag: string) => url(`tag/${encodeURIComponent(tag)}/`);

export function related(post: Post, n = 4): Post[] {
  // By meaning (embeddings, data/related.json) when the pipeline has them; else by shared topics.
  if (post.relatedIds.length) {
    const byId = new Map(getStories().map((p) => [p.id, p]));
    const list = post.relatedIds.map((id) => byId.get(id)).filter((p): p is Post => !!p && p.id !== post.id && !post.cluster.includes(p.id));
    if (list.length >= Math.min(n, 2)) return list.slice(0, n);
  }
  const tags = new Set(post.article.tags);
  return getStories()
    .filter((p) => p.id !== post.id)
    .map((p) => ({ p, score: p.article.tags.filter((t) => tags.has(t)).length * 10 - Math.abs(p.id - post.id) / 100 }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, n)
    .map((x) => x.p);
}

// ---- formatting (server side; the client re-renders relative times so they never go stale) ----
// A formatter is slow to make and the build formats thousands of dates: one per set of options.
const fmts = new Map<string, Intl.DateTimeFormat>();
const fmt = (opts: Intl.DateTimeFormatOptions) => {
  const key = JSON.stringify(opts);
  let f = fmts.get(key);
  if (!f) fmts.set(key, (f = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { timeZone: SITE.timeZone, ...opts })));
  return f;
};
export const faDate = (iso: string, opts: Intl.DateTimeFormatOptions = { dateStyle: 'long' }) => fmt(opts).format(new Date(iso));
export const faTime = (iso: string) => fmt({ hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
export const dayKey = (iso: string) => tehranDay(iso);
/** A story page's title for search (<title>, og, JSON-LD, the news sitemap): every 24-hour summary starts with the same
 *  line («خلاصه اخبار ۲۴ ساعت گذشته»), so its day makes each one its own — ~100 pages shared one title. */
export const pageTitle = (p: Post) => (p.kind === 'digest' ? `${p.article.title.replace(/[\s.]+$/, '')} — ${faDate(p.date)}` : p.article.title);
export const faNum = (n: number | string) => (typeof n === 'number' ? n.toLocaleString('fa-IR') : n.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]));
export const duration = (s?: number | string | null) => {
  if (s == null || s === '') return '';
  if (typeof s === 'string') return s;
  return `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
};
