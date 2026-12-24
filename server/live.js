// POST /api/live — presence and visits. Four kinds of call, all with { guest }:
//   { load: true, post?, path }           a page opened, nobody seen yet  → { online, chat, today, total, views?, viewsToday?, day }
//   { view: true, by, post?, path, day?, s?, n?, ref?, land?, age?, first?, tz?, lang?, app?, name?, ev? }
//                                          a person is on the page         → the same, counted
//   { ev?, post?, path }                   a slow heartbeat while the tab is on screen → { online, chat }
//   { leave: seconds, end?, path }         the page was left: how long it was really looked at, and the story read to its end
//
// WHO COUNTS (three groups, never mixed; the owner's page shows all three):
//   1. Readers. A browser shows a person's sign first (src/scripts/visit.ts): a touch, the mouse moved, a key, the wheel
//      (`by: input`); or the page stayed on screen 15 seconds (`by: time`) — not enough from a network of servers
//      (`_visitor.js networkOf`: clouds, VPN exits), where only a touch or a key will do —; or a device that showed such a sign
//      before (`by: known`). Only these are readers, views, presence and points.
//   2. Unclear. A page that loaded (`load`) and never showed a sign: crawlers that look like an ordinary Chrome (in December
//      2026 one from China was 86% of a week's «readers»: a new empty browser per page, gone in seconds) and the odd reader who left at once.
//      Counted by country, network and browser in `hb:<day>`: +1 at the load, −1 when a person shows up.
//   3. Bots that say so: by user agent (`botOf`) or an automated browser (`auto`), as `bot:<name>`.
//
// STORAGE, per Tehran day: `vr:<day>`, one hash, kept a year —
//   per reader, once a day:  readers · new · pwa · vpn · by:<sign> · age:<new|recent|old|back> · ua:<device>/<os>/<browser> · geo:<CC> · tz:<zone> · lang:<xx>
//   per visit (30 minutes without a page ends one):  visits · h:<hour> · ref:<source> · land:<kind> · p2 / p5 (reached a 2nd / 5th page)
//   per page:  pv:<kind> · secs:<kind> (seconds looked at) · fin (stories read to the end)
//   ev:<name> (what readers use) · bot:<name>
// `r:<day>` is a HyperLogLog of the day's readers, for the distinct readers of a week or a month (_audience.js).
// A post's views: like X, a reader adds one at most once per 24 hours (`SET … NX EX`), in `h:uviews` and per day `dv:<day>`;
// `visits:total` likewise for the site. The days before this counting are in `u:<day>` (crawlers included).
import { POINTS, VIEW_WINDOW, award, cleanText, configured, day, fail, guestId, hash, json, limited, nameCmd, postId, postViews, preflight, readBody, redis } from './_lib.js';
import { botOf, countryOf, deviceOf, langOf, networkOf, pageKind, source, zoneOf } from './_visitor.js';
export { botOf, countryOf, deviceOf, networkOf, pageKind, source } from './_visitor.js';

const ONLINE_WINDOW = 120_000;
/** How long back «the last half hour» of the owner's page looks: `now` keeps the page each reader is on that long. */
export const RECENT_WINDOW = 30 * 60_000;
// The site's first day: the total starts as the sum of each day's distinct readers since then (see seedTotal).
const SINCE = Date.UTC(2026, 9, 23);
export const DAY_VIEWS_DAYS = 32;
const YEAR = String(400 * 86400);
const MONTHS = String(100 * 86400);
const MONTH = String(DAY_VIEWS_DAYS * 86400);

// What readers use, counted per Tehran day for the owner's page (`ev:<name>`): a fixed list of names (src/scripts/core.ts
// EVENTS), at most 50 each per beat. Sent with a beat, so they cost a command each, never a request.
export const EVENTS = new Set(['listen', 'playlist', 'share', 'save', 'video-made-v', 'video-made-h', 'video-made-s', 'video-shared', 'quiz-right', 'quiz-wrong', 'push-on', 'install', 'term', 'simple', 'today', 'week-listen', 'brief60', 'ad-view', 'ad-click', 'lang-en', 'investigate', 'calendar', 'film-published', 'cinema', 'lesson']);
export function eventCmds(ev) {
  if (!ev || typeof ev !== 'object') return [];
  return Object.entries(ev)
    .filter(([k, n]) => EVENTS.has(k) && Number.isInteger(n) && n > 0)
    .slice(0, 8)
    .map(([k, n]) => ['HINCRBY', `vr:${day()}`, `ev:${k}`, String(Math.min(50, n))]);
}
const hourIn = (at = Date.now()) => new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Tehran', hour: '2-digit', hourCycle: 'h23' }).format(at);
const AGES = new Set(['new', 'recent', 'old', 'back']);

export const OPTIONS = preflight;

/** visits:total didn't exist before the 24-hour rule (the old counter went up on every page load): start it from the
 *  distinct readers of every day so far, which is what it would have counted. */
async function seedTotal() {
  const days = [];
  for (let t = SINCE; t <= Date.now() + 864e5; t += 864e5) days.push(new Date(t).toISOString().slice(0, 10), day(t));
  const all = [...new Set(days)];
  const counts = await redis(...all.map((d) => ['PFCOUNT', `u:${d}`]), ...all.map((d) => ['PFCOUNT', `r:${d}`]));
  const sum = counts.reduce((n, c) => n + (Number(c) || 0), 0);
  await redis(['SET', 'visits:total', String(sum), 'NX']);
}

/** Who loads a page without a sign of a person, in a few words: country, network, system and browser. */
const visitorField = (request, ua) => {
  const [, os, browser] = deviceOf(ua).split('/');
  return `${countryOf(request)}|${networkOf(request).org}|${os}/${browser}`;
};
const chatId = (row) => (row ? JSON.parse(row).id : null);

/** A page opened and nobody seen on it yet: the numbers the page shows, and one more unclear load (the owner's own
 *  devices excepted). Cheap on purpose — a crawler's page costs these few commands and nothing else. */
async function loaded(request, body, ua) {
  const post = postId(body.post);
  const today = day();
  const cmds = [['ZCOUNT', 'online', String(Date.now() - ONLINE_WINDOW), '+inf'], ['LINDEX', 'chat', '0'], ['GET', 'visits:total'], ['HGET', `vr:${today}`, 'readers']];
  if (post) cmds.push(['HGET', 'h:uviews', post], ['HGET', `dv:${today}`, post]);
  if (body.owner !== true) {
    cmds.push(['HINCRBY', `hb:${today}`, visitorField(request, ua), '1']);
    if (Math.random() < 0.1) cmds.push(['EXPIRE', `hb:${today}`, MONTHS]);
  }
  const [online, chat, total, readers, views, viewsToday] = await redis(...cmds);
  const out = { online: Math.max(1, Number(online) || 0), chat: chatId(chat), total: Number(total) || 0, today: Number(readers) || 0, day: today };
  if (post) Object.assign(out, { views: Number(views) || 0, viewsToday: Number(viewsToday) || 0 });
  return json(request, out);
}

/** The page was left: the seconds it was really looked at, and a story read to its end. */
async function left(request, body) {
  const vr = `vr:${day()}`;
  const kind = pageKind(body.path);
  const secs = Math.min(3600, Math.round(Number(body.leave) || 0));
  const cmds = [];
  if (secs > 0) cmds.push(['HINCRBY', vr, `secs:${kind}`, String(secs)]);
  if (body.end === true && /story$/.test(kind)) cmds.push(['HINCRBY', vr, 'fin', '1']);
  cmds.push(...eventCmds(body.ev));
  if (cmds.length) await redis(...cmds);
  return json(request, { ok: true });
}

export async function POST(request) {
  if (!configured()) return fail(request, 503, 'not configured');
  const body = await readBody(request);
  const guest = guestId(body?.guest);
  if (!guest) return fail(request, 400, 'bad request');
  const ua = request.headers.get('user-agent');
  const bot = botOf(ua) ?? (body.auto === true ? 'automation' : null);
  if (bot) {
    // Not a reader: counted apart (so the owner sees what was left out), never in presence, visits or views.
    if (body.load || body.view) await redis(['HINCRBY', `vr:${day()}`, `bot:${bot}`, '1'], ...(Math.random() < 0.05 ? [['EXPIRE', `vr:${day()}`, YEAR]] : []));
    return json(request, { online: 1, chat: null });
  }
  if (body.load === true) return loaded(request, body, ua);
  const gh = hash(guest);
  // Per guest only: this is the hottest route, and presence/view counters are low stakes.
  if (await limited(request, ['live', 40, 60, gh])) return fail(request, 429, 'slow down');
  if (body.leave !== undefined) return left(request, body);

  const net = networkOf(request);
  // Time on a page proves nothing from a network of servers: the page waits for a touch or a key.
  if (body.view && body.by === 'time' && net.hosting) return json(request, { counted: false, online: 1, chat: null });

  const now = Date.now();
  const kind = pageKind(body.path);
  const cmds = [['ZADD', 'online', String(now), gh], ['ZCOUNT', 'online', String(now - ONLINE_WINDOW), '+inf'], ['LINDEX', 'chat', '0'], ['ZADD', 'now', String(now), `${gh}|${kind}|${postId(body.post) ?? ''}`]];
  if (Math.random() < 0.05) cmds.push(['ZREMRANGEBYSCORE', 'online', '0', String(now - RECENT_WINDOW)], ['ZREMRANGEBYSCORE', 'now', '0', String(now - RECENT_WINDOW)]);
  cmds.push(...eventCmds(body.ev));
  if (!body.view) {
    const res = await redis(...cmds);
    return json(request, { online: Math.max(1, Number(res[1]) || 0), chat: chatId(res[2]) });
  }

  const post = postId(body.post);
  const today = day();
  const vr = `vr:${today}`;
  const dv = `dv:${today}`;
  const [views] = post ? await postViews([post]) : [0]; // before SADD below, so a post's first count doesn't include this visit
  const at = cmds.length;
  cmds.push(['SET', `vs:${gh}`, '1', 'EX', String(VIEW_WINDOW), 'NX'], ['GET', 'visits:total'], ['SET', `vd:${today}:${gh}`, '1', 'EX', '93600', 'NX'], ['HGET', vr, 'readers']);
  if (post) cmds.push(['SET', `vw:${post}:${gh}`, '1', 'EX', String(VIEW_WINDOW), 'NX'], ['SADD', `v:${post}`, gh], ['HGET', dv, post]);
  cmds.push(...nameCmd(gh, cleanText(body.name, 32).replace(/\n/g, ' ')));
  cmds.push(['HINCRBY', vr, `pv:${kind}`, '1']);
  // The load this person's page began with isn't unclear any more (its own day: a page can be open over midnight).
  if (/^\d{4}-\d\d-\d\d$/.test(body.day ?? '') && Math.abs(Date.parse(today) - Date.parse(body.day)) <= 864e5) cmds.push(['HINCRBY', `hb:${body.day}`, visitorField(request, ua), '-1']);
  if (body.n === 2 || body.n === 5) cmds.push(['HINCRBY', vr, `p${body.n}`, '1']);
  const res = await redis(...cmds);
  const [newVisit, stored, newToday, readers] = res.slice(at, at + 4);
  const [newView, firstRead, dayViews] = post ? res.slice(at + 4, at + 7) : [];
  if (stored == null) await seedTotal();
  // A visit starts when the page says so (30 minutes since the last page); a page from before this counting says nothing.
  const starts = body.s === true || (body.by === undefined && Boolean(newVisit));
  const inc = (field) => ['HINCRBY', vr, field, '1'];
  const [zone, lang] = [zoneOf(body.tz), langOf(body.lang)];
  const [total, viewed, viewedToday] = await redis(
    newVisit ? ['INCR', 'visits:total'] : ['GET', 'visits:total'],
    ...(newView ? [['HINCRBY', 'h:uviews', post, '1'], ['HINCRBY', dv, post, '1']] : []),
    // The day's counts expire a month on: set now and then, not on every view (Upstash bills each command).
    ...(newView && Math.random() < 0.1 ? [['EXPIRE', dv, MONTH]] : []),
    ...(starts ? [inc('visits'), inc(`h:${Number(hourIn())}`), inc(`ref:${source(body.ref)}`), inc(`land:${pageKind(body.land ?? body.path)}`)] : []),
    ...(newToday
      ? [
          inc('readers'), ['PFADD', `r:${today}`, gh], ['EXPIRE', `r:${today}`, MONTHS], ['EXPIRE', vr, YEAR],
          inc(`ua:${deviceOf(ua)}`), inc(`geo:${countryOf(request)}`), inc(`by:${['input', 'time', 'known'].includes(body.by) ? body.by : 'input'}`),
          inc(`age:${body.first === true ? 'new' : AGES.has(body.age) ? body.age : 'back'}`),
          ...(body.first === true ? [inc('new')] : []), ...(body.app === true ? [inc('pwa')] : []), ...(net.hosting ? [inc('vpn')] : []),
          ...(zone ? [inc(`tz:${zone}`)] : []), ...(lang ? [inc(`lang:${lang}`)] : []),
        ]
      : []),
    ...(firstRead ? award(gh, POINTS.read) : []), // first time this guest opened this post
  );
  const out = { online: Math.max(1, Number(res[1]) || 0), chat: chatId(res[2]), total: Number(total) || 0, today: (Number(readers) || 0) + (newToday ? 1 : 0) };
  if (post) {
    out.views = newView ? Number(viewed) || 0 : views;
    out.viewsToday = newView ? Number(viewedToday) || 0 : Number(dayViews) || 0;
  }
  return json(request, out);
}
