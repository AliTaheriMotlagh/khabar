// POST /api/live { guest, post?, view?, name?, ref?, ev? } → { online, chat, today?, total?, views?, viewsToday? }  (chat = newest chat message id)
// Called once per page view (view: true counts the visit) and then as a slow heartbeat while the tab is visible.
// Presence is a sorted set of guest hashes scored by last-seen time; "online" = seen in the last 2 minutes.
// Visits count like views on X: a reader adds one to the site total, and one to a post, at most once per 24 hours
// (a `SET … NX EX` marker per reader, and per reader and post). today = distinct readers on the Tehran calendar day.
// A post's views are also counted per Tehran day (`dv:<day>`, kept DAY_VIEWS_DAYS): viewsToday, and /api/stats.
// A new visit is also counted by Tehran hour (`vh:<day>`) and by where it came from (`ref:<day>`: the referring site,
// or utm_source, as `source()` names it) — for the owner's page (admin.js).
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

  const now = Date.now();
  const post = body.view ? postId(body.post) : null;
  const cmds = [['ZADD', 'online', String(now), gh], ['ZCOUNT', 'online', String(now - ONLINE_WINDOW), '+inf'], ['LINDEX', 'chat', '0']];
  if (Math.random() < 0.05) cmds.push(['ZREMRANGEBYSCORE', 'online', '0', String(now - ONLINE_WINDOW)]);
  cmds.push(...eventCmds(body.ev));
  if (body.view) {
    const [views] = post ? await postViews([post]) : [0]; // before SADD below, so a post's first count doesn't include this visit
    const at = cmds.length;
    cmds.push(['SET', `vs:${gh}`, '1', 'EX', String(VIEW_WINDOW), 'NX'], ['GET', 'visits:total'], ['PFADD', `u:${day()}`, gh], ['PFCOUNT', `u:${day()}`]);
    if (post) cmds.push(['SET', `vw:${post}:${gh}`, '1', 'EX', String(VIEW_WINDOW), 'NX'], ['SADD', `v:${post}`, gh], ['HGET', `dv:${day()}`, post]);
    cmds.push(...nameCmd(gh, cleanText(body.name, 32).replace(/\n/g, ' ')));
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
      ...(newVisit && refreshTtl ? [['EXPIRE', `vh:${day()}`, keep], ['EXPIRE', `ref:${day()}`, keep]] : []),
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
