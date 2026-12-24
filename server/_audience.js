// The owner's numbers (server/admin.js → /admin/): who came and what they did, from what live.js counts per Tehran day.
// Three groups that are never mixed — readers, unclear loads, bots (see the top of live.js) — for today, 7 and 30 days,
// each beside the period before it. `summarize` is pure (tests/audience.test.mjs feeds it by hand).
import { day, redis } from './_lib.js';
import { lastDays } from './_stats.js';
import { RECENT_WINDOW } from './live.js';
import { networkOf } from './_visitor.js';

export const RANGES = [1, 7, 30];
const GROUPS = { ref: 'source', land: 'landing', tz: 'zone', geo: 'country', lang: 'lang', age: 'age', by: 'sign', pv: 'pages', secs: 'time', ev: 'events', bot: 'bots' };

/** One day's flat hash → numbers and groups: { n: { readers, visits, … }, g: { source: { telegram: 3 }, … }, hours: [24] } */
export function parseDay(flat) {
  const out = { n: {}, g: {}, hours: new Array(24).fill(0) };
  const add = (group, name, v) => ((out.g[group] ??= {})[name] = (out.g[group][name] ?? 0) + v);
  for (let i = 0; i + 1 < (flat?.length ?? 0); i += 2) {
    const v = Number(flat[i + 1]) || 0;
    const at = flat[i].indexOf(':');
    if (at < 0) {
      out.n[flat[i]] = v;
      continue;
    }
    const kind = flat[i].slice(0, at);
    const name = flat[i].slice(at + 1);
    if (kind === 'h') out.hours[Number(name)] = v;
    else if (kind === 'ua') {
      const [device, os, browser] = name.split('/');
      add('device', device, v);
      add('os', os, v);
      add('browser', browser, v);
    } else if (GROUPS[kind]) add(GROUPS[kind], name, v);
  }
  return out;
}
/** Unclear loads of a day (`hb:<day>`): the sum, those from networks of servers, and who they were. A person who changed
 *  network between the load and the first touch leaves +1 on one line and −1 on another: the sum is still right. */
export function parseUnclear(flat) {
  const who = {};
  let sum = 0;
  for (let i = 0; i + 1 < (flat?.length ?? 0); i += 2) {
    const v = Number(flat[i + 1]) || 0;
    sum += v;
    if (v > 0) who[flat[i]] = v;
  }
  return { n: Math.max(0, sum), who };
}

const sum = (o = {}) => Object.values(o).reduce((a, b) => a + b, 0);
const merge = (list) => {
  const out = {};
  for (const o of list) for (const [k, v] of Object.entries(o ?? {})) out[k] = (out[k] ?? 0) + v;
  return out;
};
const ranked = (o, n = 12) => Object.entries(o ?? {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n).map(([name, v]) => ({ name, n: v }));
const hosting = (org) => networkOf({ cf: { asOrganization: org } }).hosting;

/** The totals of some days (`readers`: the distinct readers over them, one person once however many days they came). */
function totals(days, unclear, readers) {
  const n = merge(days.map((d) => d.n));
  const g = Object.fromEntries(['pages', 'time', 'bots'].map((k) => [k, merge(days.map((d) => d.g[k]))]));
  const stories = (g.pages.story ?? 0) + (g.pages['en-story'] ?? 0);
  return {
    readers, visits: n.visits ?? 0, views: sum(g.pages), secs: sum(g.time), new: n.new ?? 0, stories, finished: Math.min(stories, n.fin ?? 0),
    // How far visits went: one page only, two to four, five and more.
    one: Math.max(0, (n.visits ?? 0) - (n.p2 ?? 0)), few: Math.max(0, (n.p2 ?? 0) - (n.p5 ?? 0)), many: n.p5 ?? 0,
    pwa: n.pwa ?? 0, vpn: n.vpn ?? 0, readerDays: n.readers ?? 0,
    unclear: unclear.reduce((a, u) => a + u.n, 0), bots: sum(g.bots),
  };
}

/**
 * days: Tehran days, oldest first, today last (60 of them); vr / hb / u: each day's `vr` hash, `hb` hash and the old count;
 * uniques: distinct readers { 7: [now, before], 30: [now, before] }; hour: the hour in Tehran.
 */
export function summarize({ days, vr, hb, u, uniques, hour }) {
  const parsed = vr.map(parseDay);
  const unclear = hb.map(parseUnclear);
  const first = parsed.findIndex((d, i) => d.n.readers || unclear[i].n || sum(d.g.bots));
  const since = first < 0 ? null : days[first];
  const last = days.length - 1;
  const range = (len) => {
    const from = days.length - len;
    const at = parsed.slice(from);
    const un = unclear.slice(from);
    const now = totals(at, un, len === 1 ? parsed[last].n.readers ?? 0 : uniques[len][0]);
    // The period before, only when all of it was counted this way. Today is compared with yesterday up to this hour.
    let prev = null;
    if (len === 1) {
      if (first >= 0 && first < last - 1) prev = { visits: parsed[last - 1].hours.slice(0, hour + 1).reduce((a, b) => a + b, 0), whole: parsed[last - 1].n.readers ?? 0 };
    } else if (first >= 0 && from - len > first) prev = totals(parsed.slice(from - len, from), unclear.slice(from - len, from), uniques[len][1]);
    const groups = {};
    for (const k of ['source', 'landing', 'zone', 'country', 'lang', 'age', 'sign', 'device', 'os', 'browser', 'events', 'bots']) groups[k] = ranked(merge(at.map((d) => d.g[k])), k === 'events' ? 30 : 12);
    const pages = merge(at.map((d) => d.g.pages));
    const time = merge(at.map((d) => d.g.time));
    groups.pages = ranked(pages, 15).map((p) => ({ ...p, secs: time[p.name] ?? 0 }));
    const who = merge(un.map((x) => x.who));
    return {
      now, prev, groups,
      hours: at.reduce((h, d) => h.map((v, i) => v + d.hours[i]), new Array(24).fill(0)),
      unclear: {
        servers: Object.entries(who).reduce((a, [k, v]) => a + (hosting(k.split('|')[1]) ? v : 0), 0),
        who: ranked(who, 10).map(({ name, n }) => ({ country: name.split('|')[0], org: name.split('|')[1], agent: name.split('|')[2], n })),
      },
    };
  };
  return {
    since,
    days: days.slice(-30).map((d, k) => {
      const i = days.length - Math.min(30, days.length) + k;
      const p = parsed[i];
      if (first < 0 || i < first) return { day: d, old: true, readers: u[i] ?? 0 };
      return { day: d, readers: p.n.readers ?? 0, visits: p.n.visits ?? 0, new: p.n.new ?? 0, views: sum(p.g.pages), secs: sum(p.g.time), unclear: unclear[i].n, bots: sum(p.g.bots) };
    }),
    yesterday: parsed[last - 1]?.hours ?? new Array(24).fill(0),
    ranges: Object.fromEntries(RANGES.map((len) => [len, range(len)])),
  };
}

/** The pages open right now, one row per page: `now` holds `<reader>|<kind>|<post>` scored by when it was last seen. */
export function openPages(flat, since) {
  const seen = new Set();
  const pages = new Map();
  for (let i = 0; i + 1 < (flat?.length ?? 0); i += 2) {
    const [reader, kind, post] = flat[i].split('|');
    if (Number(flat[i + 1]) < since || seen.has(reader)) continue; // newest first: a reader is on the last page they opened
    seen.add(reader);
    const key = `${kind}|${post}`;
    pages.set(key, (pages.get(key) ?? 0) + 1);
  }
  return [...pages].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => ({ kind: k.split('|')[0], post: Number(k.split('|')[1]) || null, n }));
}

/** Everything the panel's audience part shows, in one round trip (~200 commands: only when the owner opens it). */
export async function audience() {
  const days = lastDays(60);
  const month = days.slice(-30);
  const r = (from, to) => ['PFCOUNT', ...days.slice(from, to || undefined).map((d) => `r:${d}`)];
  const now = Date.now();
  const res = await redis(
    ...days.map((d) => ['HGETALL', `vr:${d}`]),
    ...days.map((d) => ['HGETALL', `hb:${d}`]),
    ...month.map((d) => ['PFCOUNT', `u:${d}`]),
    r(-7), r(-14, -7), r(-30), r(-60, -30),
    ['ZCOUNT', 'online', String(now - RECENT_WINDOW), '+inf'],
    ['ZREVRANGE', 'now', '0', '199', 'WITHSCORES'],
  );
  const [w, w0, m, m0, half, open] = res.slice(150);
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Tehran', hour: '2-digit', hourCycle: 'h23' }).format(now));
  return {
    today: day(),
    hour,
    halfHour: Number(half) || 0,
    open: openPages(open, now - 120_000),
    ...summarize({
      days, vr: res.slice(0, 60), hb: res.slice(60, 120), hour,
      u: [...new Array(30).fill(0), ...res.slice(120, 150).map((n) => Number(n) || 0)],
      uniques: { 7: [Number(w) || 0, Number(w0) || 0], 30: [Number(m) || 0, Number(m0) || 0] },
    }),
  };
}
