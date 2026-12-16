// POST /api/live { guest, post?, view?, name?, ref?, ev?, path?, first?, app? } → { online, chat, today?, total?, views?, viewsToday? }  (chat = newest chat message id)
// Called once per page view (view: true counts the visit) and then as a slow heartbeat while the tab is visible.
// Presence is a sorted set of guest hashes scored by last-seen time; "online" = seen in the last 2 minutes.
// Visits count like views on X: a reader adds one to the site total, and one to a post, at most once per 24 hours
// (a `SET … NX EX` marker per reader, and per reader and post). today = distinct readers on the Tehran calendar day.
// A post's views are also counted per Tehran day (`dv:<day>`, kept DAY_VIEWS_DAYS): viewsToday, and /api/stats.
// A new visit is also counted by Tehran hour (`vh:<day>`) and by where it came from (`ref:<day>`: the referring site,
// or utm_source, as `source()` names it) — for the owner's page (admin.js).
// Visitors, for the owner's page: one hash per Tehran day `vm:<day>` (kept DAY_VIEWS_DAYS) — page views by kind of page
// (`pv:<kind>`, every view), heartbeats (`beats`: ×75 s ≈ time on the site), and per new visit the device/system/browser
// (`ua:<device>/<os>/<browser>`), country (`geo:<CC>`, Cloudflare's/Vercel's header), landing page (`land:<kind>`),
// first visit on this device (`new`) and the installed app (`pwa`). Crawlers that run the page's script (Googlebot's
// renderer, headless Chrome) and scripts are never counted as readers: `bot:<name>` only (`botOf`).
import { POINTS, VIEW_WINDOW, award, cleanText, configured, day, fail, guestId, hash, json, limited, nameCmd, postId, postViews, preflight, readBody, redis } from './_lib.js';

const ONLINE_WINDOW = 120_000;
// The site's first day: the total starts as the sum of each day's distinct readers since then (see seedTotal).
const SINCE = Date.UTC(2026, 9, 23);
export const DAY_VIEWS_DAYS = 32;

/** Where a visit came from, in a few words: telegram, google, x, direct, or the referring site. */
export function source(ref) {
  const s = String(ref ?? '').toLowerCase().trim();
  if (!s || s === 'direct' || s === 'internal') return 'direct';
  const host = s.replace(/^[a-z-]+:\/\//, '').split(/[/?#]/)[0].replace(/^(www|m|l|lm)\./, '');
  if (/telegram|(^|\.)t\.me$/.test(host)) return 'telegram';
  if (/(^|\.)google\./.test(host) || host.startsWith('com.google')) return 'google';
  if (/(^|\.)(x\.com|twitter\.com|t\.co)$/.test(host)) return 'x';
  if (/instagram/.test(host)) return 'instagram';
  if (/(^|\.)(bing\.com|duckduckgo\.com|yandex\.\w+|yahoo\.com)$/.test(host)) return 'search';
  if (/(^|\.)(feedly\.com|inoreader\.com)$/.test(host) || s === 'rss') return 'rss';
  return /^[a-z0-9.-]{1,60}$/.test(host) ? host : 'other';
}
// What readers use, counted per Tehran day for the owner's page (`ev:<day>`): a fixed list of names (src/scripts/core.ts
// EVENTS), at most 50 each per beat. Sent with a beat, so they cost a command each, never a request.
export const EVENTS = new Set(['listen', 'playlist', 'share', 'save', 'video-made-v', 'video-made-h', 'video-made-s', 'video-shared', 'quiz-right', 'quiz-wrong', 'push-on', 'install', 'term', 'simple', 'today', 'week-listen', 'brief60', 'ad-view', 'ad-click', 'lang-en', 'investigate', 'calendar', 'film-published', 'cinema', 'lesson']);
export function eventCmds(ev) {
  if (!ev || typeof ev !== 'object') return [];
  const out = Object.entries(ev)
    .filter(([k, n]) => EVENTS.has(k) && Number.isInteger(n) && n > 0)
    .slice(0, 8)
    .map(([k, n]) => ['HINCRBY', `ev:${day()}`, k, String(Math.min(50, n))]);
  if (out.length && Math.random() < 0.1) out.push(['EXPIRE', `ev:${day()}`, String(DAY_VIEWS_DAYS * 86400)]);
  return out;
}
/** A crawler, a headless browser or a script, by its user agent (none at all: not a browser). */
export function botOf(ua) {
  const s = String(ua ?? '');
  if (!s.trim()) return 'no-agent';
  const m = s.match(/googlebot|google-inspectiontool|googleother|adsbot|mediapartners|bingbot|bingpreview|yandex\w*bot|baiduspider|duckduckbot|applebot|petalbot|bytespider|amazonbot|gptbot|chatgpt-user|oai-searchbot|claudebot|claude-web|perplexitybot|ccbot|facebookexternalhit|meta-externalagent|twitterbot|telegrambot|whatsapp|slackbot|discordbot|semrushbot|ahrefsbot|mj12bot|dotbot|headlesschrome|chrome-lighthouse|lighthouse|pagespeed|gtmetrix|phantomjs|puppeteer|playwright|electron|python|curl|wget|axios|node-fetch|undici|go-http-client|okhttp|java\/|libwww|httpclient|scrapy|\bbot\b|crawler|spider|preview/i);
  return m ? m[0].toLowerCase().replace(/[^a-z0-9-]/g, '') || 'bot' : null;
}
/** A visit's device, system and browser, in a few words each: `mobile/android/chrome`. */
export function deviceOf(ua) {
  const s = String(ua ?? '');
  const os = /iphone|ipad|ipod/i.test(s) ? 'ios' : /android/i.test(s) ? 'android' : /windows/i.test(s) ? 'windows' : /cros/i.test(s) ? 'chromeos' : /mac os x|macintosh/i.test(s) ? 'macos' : /linux/i.test(s) ? 'linux' : 'other';
  const device = /ipad|tablet/i.test(s) || (os === 'android' && !/mobile/i.test(s)) ? 'tablet' : /mobi|iphone|ipod|android/i.test(s) ? 'mobile' : 'desktop';
  const browser = /telegram/i.test(s) ? 'telegram'
    : /instagram/i.test(s) ? 'instagram'
    : /edg(e|a|ios)?\//i.test(s) ? 'edge'
    : /samsungbrowser/i.test(s) ? 'samsung'
    : /opr\/|opera|opt\//i.test(s) ? 'opera'
    : /yabrowser/i.test(s) ? 'yandex'
    : /firefox|fxios/i.test(s) ? 'firefox'
    : /; wv\)|\bwv\b/i.test(s) ? 'webview'
    : /chrome|crios/i.test(s) ? 'chrome'
    : /safari/i.test(s) ? 'safari'
    : 'other';
  return `${device}/${os}/${browser}`;
}
/** What kind of page a path is (a fixed list, so a reader can't fill the hash with names): `story`, `en-story`, … */
export function pageKind(path) {
  const p = String(path ?? '').toLowerCase().replace(/^https?:\/\/[^/]+/, '').split(/[?#]/)[0];
  const en = /^\/en(\/|$)/.test(p);
  const rest = en ? p.slice(3) || '/' : p;
  const first = rest.split('/')[1] ?? '';
  const KINDS = { '': 'home', p: 'story', page: 'home', daily: 'daily', today: 'today', week: 'week', weekly: 'week', videos: 'videos', cinema: 'cinema', podcast: 'podcast', tag: 'topic', topic: 'topic', tags: 'topic', topics: 'topic', who: 'who', search: 'search', investigate: 'search', archive: 'archive', glossary: 'glossary', models: 'models', calendar: 'calendar', saved: 'saved', stats: 'stats', about: 'about', me: 'me', feeds: 'feeds', offline: 'offline', admin: 'admin' };
  const kind = Object.hasOwn(KINDS, first) ? KINDS[first] : 'other';
  return en ? `en-${kind}` : kind;
}
/** The reader's country, from the edge's header (Cloudflare, else Vercel): two letters, or `??`. */
export function countryOf(request) {
  const c = request.cf?.country || request.headers.get('cf-ipcountry') || request.headers.get('x-vercel-ip-country') || '';
  return /^[A-Z]{2}$/i.test(c) && c.toUpperCase() !== 'XX' ? c.toUpperCase() : '??';
}
const hourIn = (at = Date.now()) => new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Tehran', hour: '2-digit', hourCycle: 'h23' }).format(at);

export const OPTIONS = preflight;

/** visits:total didn't exist before the 24-hour rule (the old counter went up on every page load): start it from the
 *  distinct readers of every day so far, which is what it would have counted. */
async function seedTotal() {
  const days = [];
  for (let t = SINCE; t <= Date.now() + 864e5; t += 864e5) days.push(new Date(t).toISOString().slice(0, 10), day(t));
  const counts = await redis(...[...new Set(days)].map((d) => ['PFCOUNT', `u:${d}`]));
  const sum = counts.reduce((n, c) => n + (Number(c) || 0), 0);
  await redis(['SET', 'visits:total', String(sum), 'NX']);
}

export async function POST(request) {
  if (!configured()) return fail(request, 503, 'not configured');
  const body = await readBody(request);
  const guest = guestId(body?.guest);
  if (!guest) return fail(request, 400, 'bad request');
  const gh = hash(guest);
  // Per guest only: this is the hottest route, and presence/view counters are low stakes.
  if (await limited(request, ['live', 20, 60, gh])) return fail(request, 429, 'slow down');
  const ua = request.headers.get('user-agent');
  const bot = botOf(ua);
  if (bot) {
    // Not a reader: counted apart (so the owner sees what was left out), never in presence, visits or views.
    if (body.view) await redis(['HINCRBY', `vm:${day()}`, `bot:${bot}`, '1']);
    return json(request, { online: 1, chat: null });
  }

  const now = Date.now();
  const post = body.view ? postId(body.post) : null;
  const cmds = [['ZADD', 'online', String(now), gh], ['ZCOUNT', 'online', String(now - ONLINE_WINDOW), '+inf'], ['LINDEX', 'chat', '0']];
  if (Math.random() < 0.05) cmds.push(['ZREMRANGEBYSCORE', 'online', '0', String(now - ONLINE_WINDOW)]);
  cmds.push(...eventCmds(body.ev));
  const vm = `vm:${day()}`;
  if (!body.view) cmds.push(['HINCRBY', vm, 'beats', '1']);
  if (body.view) {
    const [views] = post ? await postViews([post]) : [0]; // before SADD below, so a post's first count doesn't include this visit
    const at = cmds.length;
    cmds.push(['SET', `vs:${gh}`, '1', 'EX', String(VIEW_WINDOW), 'NX'], ['GET', 'visits:total'], ['PFADD', `u:${day()}`, gh], ['PFCOUNT', `u:${day()}`]);
    if (post) cmds.push(['SET', `vw:${post}:${gh}`, '1', 'EX', String(VIEW_WINDOW), 'NX'], ['SADD', `v:${post}`, gh], ['HGET', `dv:${day()}`, post]);
    cmds.push(...nameCmd(gh, cleanText(body.name, 32).replace(/\n/g, ' ')));
    const kind = pageKind(body.path);
    cmds.push(['HINCRBY', vm, `pv:${kind}`, '1']);
    const res = await redis(...cmds);
    const [newVisit, stored, , today] = res.slice(at, at + 4);
    const [newView, firstRead, dayViews] = post ? res.slice(at + 4, at + 7) : [];
    if (stored == null) await seedTotal(); // today's readers, this one included: nothing to add on top
    const dv = `dv:${day()}`;
    const keep = String(DAY_VIEWS_DAYS * 86400);
    // The day's counts expire a month on: set now and then, not on every view (Upstash bills each command).
    const refreshTtl = Math.random() < 0.1;
    const [total, viewed, viewedToday] = await redis(
      newVisit && stored != null ? ['INCR', 'visits:total'] : ['GET', 'visits:total'],
      ...(newView ? [['HINCRBY', 'h:uviews', post, '1'], ['HINCRBY', dv, post, '1']] : []),
      ...(newView && refreshTtl ? [['EXPIRE', dv, keep]] : []),
      ...(newVisit ? [['HINCRBY', `vh:${day()}`, hourIn(), '1'], ['HINCRBY', `ref:${day()}`, source(body.ref), '1']] : []),
      ...(newVisit ? [['HINCRBY', vm, `ua:${deviceOf(ua)}`, '1'], ['HINCRBY', vm, `geo:${countryOf(request)}`, '1'], ['HINCRBY', vm, `land:${kind}`, '1']] : []),
      ...(newVisit && body.first === true ? [['HINCRBY', vm, 'new', '1']] : []),
      ...(newVisit && body.app === true ? [['HINCRBY', vm, 'pwa', '1']] : []),
      ...(newVisit && refreshTtl ? [['EXPIRE', `vh:${day()}`, keep], ['EXPIRE', `ref:${day()}`, keep]] : []),
      ...(refreshTtl ? [['EXPIRE', vm, keep]] : []),
      ...(firstRead ? award(gh, POINTS.read) : []), // first time this guest opened this post
    );
    const out = { online: Math.max(1, Number(res[1]) || 0), chat: res[2] ? JSON.parse(res[2]).id : null, total: Number(total) || 0, today: Number(today) || 0 };
    if (post) {
      out.views = newView ? Number(viewed) || 0 : views;
      out.viewsToday = newView ? Number(viewedToday) || 0 : Number(dayViews) || 0;
    }
    return json(request, out);
  }
  const res = await redis(...cmds);
  return json(request, { online: Math.max(1, Number(res[1]) || 0), chat: res[2] ? JSON.parse(res[2]).id : null });
}
