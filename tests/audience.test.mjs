// Who is counted (server/live.js) and what the owner sees of it (server/_audience.js), against the in-memory store.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

process.env.KHABAR_MEMORY_STORE = '1';
process.env.ADMIN_TOKEN = 'admin-secret';
const live = await import('../server/live.js');
const admin = await import('../server/admin.js');
const stats = await import('../server/stats.js');
const { openPages, parseDay, parseUnclear, summarize } = await import('../server/_audience.js');
const { networkOf, zoneOf, langOf } = await import('../server/_visitor.js');
const { _memory, day } = await import('../server/_lib.js');

const PHONE = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
// What the crawler of December 2026 looked like: an ordinary Chrome on an ordinary desktop.
const DESKTOPS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
];
const HOME = { country: 'IR', asOrganization: 'Mobile Communication Company of Iran PLC' };
const CLOUD = { country: 'CN', asOrganization: 'Tencent Cloud Computing' };
let seq = 0;
const guest = (name = 'g') => `guest-${name}-${String(++seq).padStart(16, '0')}`;
async function post(body, { ua = PHONE, cf = HOME } = {}) {
  const request = new Request('https://site.test/api/live/', { method: 'POST', headers: { 'user-agent': ua }, body: JSON.stringify(body) });
  Object.defineProperty(request, 'cf', { value: cf }); // as Cloudflare gives it
  const res = await live.POST(request);
  return { status: res.status, ...(await res.json()) };
}
const panel = async () => (await (await admin.GET(new Request('https://site.test/api/admin/', { headers: { authorization: 'Bearer admin-secret' } }))).json()).audience;
const named = (rows) => Object.fromEntries(rows.map((r) => [r.name, r.n]));
/** One page as a person's browser tells it: the load, then the view at the first sign. */
async function read(g, path, view = {}, from) {
  const id = Number(path.match(/\/p\/(\d+)\//)?.[1]) || undefined;
  const l = await post({ guest: g, load: true, post: id, path }, from);
  return { load: l, view: await post({ guest: g, view: true, by: 'input', post: id, path, day: l.day, ...view }, from) };
}
beforeEach(() => _memory.kv.clear());

test('a crawler that looks like Chrome, a new «reader» per page, is never a reader', async () => {
  // Wednesday, 23 December 2026: 1,026 «readers», 1,021 of them new, each on one page for no time.
  for (let i = 0; i < 1000; i++) await post({ guest: guest('crawler'), load: true, post: 4000 + i, path: `/p/${4000 + i}/` }, { ua: DESKTOPS[i % 2], cf: i % 4 ? CLOUD : { country: 'CN', asOrganization: 'CHINANET-BACKBONE' } });
  const people = Array.from({ length: 30 }, () => guest('person'));
  for (const g of people) await read(g, '/p/7219/', { s: true, first: true, age: 'new', tz: 'Asia/Tehran', lang: 'fa-IR', ref: 'https://t.me' });

  const a = await panel();
  const today = a.ranges[1];
  assert.equal(today.now.readers, 30);
  assert.equal(today.now.visits, 30);
  assert.equal(today.now.views, 30);
  assert.equal(today.now.unclear, 1000, 'shown apart, not dropped');
  assert.equal(today.unclear.servers, 750);
  assert.deepEqual(today.unclear.who[0], { country: 'CN', org: 'Tencent Cloud Computing', agent: 'macos/chrome', n: 500 });
  assert.deepEqual(named(today.groups.zone), { 'Asia/Tehran': 30 });
  assert.deepEqual(named(today.groups.source), { telegram: 30 });
  assert.equal(a.ranges[7].now.readers, 30);
  // Neither the public counts nor any story's views moved.
  const s = await (await stats.GET(new Request('https://site.test/api/stats/'))).json();
  assert.equal(s.days.at(-1).readers, 30);
  assert.deepEqual(s.top.today, [{ id: 7219, views: 30 }]);
  assert.equal((await post({ guest: guest(), load: true, path: '/' })).total, 30);
  assert.equal((await post({ guest: guest(), load: true, path: '/' })).online, 30, 'nor who is online');
});

test('a load costs a crawler a few commands, not a reader\'s dozens', async () => {
  const calls = [];
  const real = _memory.kv.set.bind(_memory.kv);
  _memory.kv.set = (k, v) => (calls.push(k), real(k, v));
  try {
    await post({ guest: guest(), load: true, post: 5, path: '/p/5/' });
  } finally {
    delete _memory.kv.set;
  }
  assert.deepEqual([...new Set(calls.map((k) => k.split(':')[0]))].filter((k) => k !== 'hb'), [], 'only the unclear count is written');
});

test('the page\'s numbers are there before anybody is counted', async () => {
  await read(guest(), '/p/9/', { s: true });
  const l = await post({ guest: guest(), load: true, post: 9, path: '/p/9/' });
  assert.deepEqual([l.total, l.today, l.views, l.viewsToday, l.day], [1, 1, 1, 1, day()]);
});

test('a person: counted once a day, their load no longer unclear', async () => {
  const g = guest();
  const { load, view } = await read(g, '/p/11/', { s: true, first: true });
  assert.equal(load.today, 0);
  assert.deepEqual([view.today, view.total, view.views], [1, 1, 1]);
  await read(g, '/p/12/', { n: 2 });
  await read(g, '/p/12/', {}); // a reload
  const t = (await panel()).ranges[1].now;
  assert.deepEqual([t.readers, t.new, t.visits, t.views, t.unclear, t.bots], [1, 1, 1, 3, 0, 0]);
  assert.deepEqual([t.one, t.few, t.many], [0, 1, 0]);
});

test('time on the page proves a person at home, not on a network of servers', async () => {
  assert.equal((await post({ guest: guest(), view: true, by: 'time', path: '/', s: true })).counted, undefined);
  const g = guest();
  const l = await post({ guest: g, load: true, path: '/' }, { cf: CLOUD });
  assert.equal((await post({ guest: g, view: true, by: 'time', path: '/', day: l.day, s: true }, { cf: CLOUD })).counted, false);
  let t = (await panel()).ranges[1].now;
  assert.deepEqual([t.readers, t.unclear], [1, 1]);
  // The same reader touches the page: behind a VPN, and a person.
  assert.equal((await post({ guest: g, view: true, by: 'input', path: '/', day: l.day, s: true }, { cf: CLOUD })).today, 2);
  t = (await panel()).ranges[1].now;
  assert.deepEqual([t.readers, t.unclear, t.vpn], [2, 0, 1]);
});

test('bots that say so, and automated browsers, by name', async () => {
  const GOOGLE = 'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
  await post({ guest: guest(), load: true, path: '/p/1/' }, { ua: GOOGLE });
  await post({ guest: guest(), view: true, by: 'input', post: 1, path: '/p/1/' }, { ua: GOOGLE }); // even one that clicks
  await post({ guest: guest(), load: true, auto: true, path: '/' }, { ua: DESKTOPS[0] });
  await post({ guest: guest(), load: true, path: '/' }, { ua: '' });
  const r = (await panel()).ranges[1];
  assert.deepEqual(named(r.groups.bots), { googlebot: 2, automation: 1, 'no-agent': 1 });
  assert.deepEqual([r.now.readers, r.now.views, r.now.unclear, r.now.bots], [0, 0, 0, 4]);
});

test('the owner\'s own device sees the numbers and leaves none', async () => {
  const d = await post({ guest: guest(), load: true, owner: true, path: '/' });
  assert.equal(d.status, 200);
  assert.equal(d.day, day());
  const t = (await panel()).ranges[1].now;
  assert.deepEqual([t.readers, t.unclear, t.bots], [0, 0, 0]);
});

test('time looked at, stories read to the end, and what is refused of it', async () => {
  const g = guest();
  await read(g, '/p/20/', { s: true }, { ua: IPHONE });
  await post({ guest: g, leave: 40, end: true, path: '/p/20/', ev: { listen: 1 } });
  await post({ guest: g, leave: 20, path: '/p/20/' });
  await post({ guest: g, leave: 1e9, path: '/videos/' });
  await post({ guest: g, leave: -5, end: true, path: '/' });
  await post({ guest: g, leave: 'x', path: '/' });
  const r = (await panel()).ranges[1];
  assert.equal(r.now.secs, 60 + 3600, 'an hour at most a page');
  assert.deepEqual([r.now.stories, r.now.finished], [1, 1], 'only a story has an end');
  assert.equal(r.groups.pages.find((p) => p.name === 'story').secs, 60);
  assert.deepEqual(named(r.groups.events), { listen: 1 });
  assert.deepEqual(named(r.groups.os), { ios: 1 });
});

test('a page still open from before this counting is counted as it was', async () => {
  const d = await post({ guest: guest(), post: 30, view: true, path: '/p/30/', ref: 'https://www.google.com' });
  assert.deepEqual([d.today, d.total, d.views], [1, 1, 1]);
  assert.equal((await panel()).ranges[1].now.visits, 1);
});

test('names from outside never fill the counts: zones, languages, networks', async () => {
  assert.equal(zoneOf('Asia/Tehran'), 'Asia/Tehran');
  assert.equal(zoneOf('America/Argentina/Buenos_Aires'), 'America/Argentina/Buenos_Aires');
  assert.equal(zoneOf('Etc/GMT+3'), 'Etc/GMT+3');
  for (const bad of ['', 'x', 'Asia/<b>', 'a'.repeat(60), 7, null, 'readers']) assert.equal(zoneOf(bad), '', String(bad));
  assert.equal(langOf('fa-IR'), 'fa');
  assert.equal(langOf('<script>'), '');
  const net = (org) => networkOf({ cf: { asOrganization: org } });
  assert.deepEqual(net(undefined), { org: '??', hosting: false });
  assert.equal(net('Evil|Org<script>').org, 'Evil Org script');
  for (const o of ['Tencent Cloud Computing', 'Hetzner Online GmbH', 'OVH SAS', 'Amazon.com', 'DigitalOcean, LLC', 'Cloudflare, Inc.', 'M247 Europe SRL', 'Alibaba US Technology Co., Ltd.', 'Google Cloud']) assert.equal(net(o).hosting, true, o);
  for (const o of ['Iran Telecommunication Company PJS', 'Mobile Communication Company of Iran PLC', 'Iran Cell Service and Communication Company', 'Aria Shatel PJSC', 'Deutsche Telekom AG', 'Comcast Cable Communications', 'CHINANET-BACKBONE']) assert.equal(net(o).hosting, false, o);
});

test('who is on what right now: one page per reader, the last one', () => {
  const rows = openPages(['a|story|5', '900', 'b|home|', '890', 'a|home|', '880', 'c|story|5', '870', 'd|week|', '100'], 500);
  assert.deepEqual(rows, [{ kind: 'story', post: 5, n: 2 }, { kind: 'home', post: null, n: 1 }]);
});

// ---------- the arithmetic, by hand ----------
const flat = (o) => Object.entries(o).flatMap(([k, v]) => [k, String(v)]);
const days = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10));
const D = { readers: 10, visits: 12, new: 4, 'pv:story': 20, 'pv:home': 10, 'secs:story': 600, 'secs:home': 60, fin: 5, p2: 6, p5: 1, 'h:9': 7, 'h:21': 5, 'bot:googlebot': 3 };
const sums = (over = {}) => ({ days, vr: days.map(() => flat(D)), hb: days.map(() => ['CN|Tencent|windows/chrome', '8', 'IR|??|android/chrome', '-1']), u: days.map(() => 99), uniques: { 7: [40, 35], 30: [120, 100] }, hour: 9, ...over });

test('ranges: sums, distinct readers, and the period before', () => {
  const a = summarize(sums());
  const w = a.ranges[7];
  assert.deepEqual([w.now.readers, w.now.readerDays, w.now.visits, w.now.views, w.now.secs, w.now.unclear, w.now.bots], [40, 70, 84, 210, 4620, 49, 21]);
  assert.deepEqual([w.now.one, w.now.few, w.now.many], [42, 35, 7], 'every visit in one of the three');
  assert.equal(w.now.one + w.now.few + w.now.many, w.now.visits);
  assert.deepEqual([w.now.stories, w.now.finished], [140, 35]);
  assert.equal(w.prev.readers, 35);
  assert.equal(a.ranges[30].prev, null, 'the first counted day is never taken for a whole one');
  assert.deepEqual([a.ranges[1].now.readers, a.ranges[1].prev.visits], [10, 7], 'today beside yesterday up to this hour');
  assert.equal(w.hours[9], 49);
  assert.deepEqual(w.unclear.who, [{ country: 'CN', org: 'Tencent', agent: 'windows/chrome', n: 56 }]);
  assert.equal(a.days.length, 30);
  assert.equal(a.days.at(-1).views, 30);
});

test('days before this counting stay apart, and nothing is compared with them', () => {
  const from = 57; // three days of the new counting
  const a = summarize(sums({ vr: days.map((_, i) => (i < from ? [] : flat(D))), hb: days.map(() => []) }));
  assert.equal(a.since, days[from]);
  assert.deepEqual(a.days.filter((d) => d.old).length, 27);
  assert.deepEqual(a.days[0], { day: days[30], old: true, readers: 99 });
  assert.equal(a.ranges[7].prev, null);
  assert.equal(a.ranges[7].now.visits, 36);
  assert.deepEqual(summarize(sums({ vr: days.map(() => []), hb: days.map(() => []) })).since, null, 'nothing yet');
});

test('a hash from the store: groups, and a network changed between the load and the touch', () => {
  assert.deepEqual(parseDay(['ref:t.me', '2', 'readers', '3', 'ua:mobile/ios/safari', '3', 'h:0', '4']).g.device, { mobile: 3 });
  assert.equal(parseDay(null).hours.length, 24);
  assert.deepEqual(parseUnclear(['A|x|y', '1', 'B|x|y', '-1']), { n: 0, who: { 'A|x|y': 1 } });
});
