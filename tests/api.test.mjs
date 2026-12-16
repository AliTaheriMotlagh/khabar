// API tests against the in-memory store: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.KHABAR_MEMORY_STORE = '1';
process.env.ADMIN_TOKEN = 'admin-secret';
const comments = await import('../server/comments.js');
const react = await import('../server/react.js');
const engage = await import('../server/engage.js');
const live = await import('../server/live.js');
const chat = await import('../server/chat.js');
const leaders = await import('../server/leaders.js');
const stats = await import('../server/stats.js');
const admin = await import('../server/admin.js');
const toprss = await import('../server/toprss.js');
const { _memory } = await import('../server/_lib.js');

let ip = 0;
const PHONE = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const req = (method, path, body, headers = {}) =>
  new Request(`https://site.test${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'user-agent': PHONE, 'x-forwarded-for': `10.0.0.${++ip % 250}`, ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
const call = async (fn, ...args) => {
  const res = await fn(req(...args));
  return { status: res.status, body: await res.json(), res };
};
const A = 'guest-aaaaaaaaaaaaaaaa';
const B = 'guest-bbbbbbbbbbbbbbbb';

test('comments: post, list, validation, delete by owner and admin', async () => {
  const made = await call(comments.POST, 'POST', '/api/comments', { post: 7, guest: A, name: ' علی ', text: 'خبر خوبی بود\n\n\n\nممنون' });
  assert.equal(made.status, 201);
  assert.equal(made.body.comment.name, 'علی');
  assert.equal(made.body.comment.text, 'خبر خوبی بود\n\nممنون');
  assert.equal(made.body.comment.o, undefined, 'owner hash stays private');

  assert.equal((await call(comments.POST, 'POST', '/api/comments', { post: 7, guest: A, text: 'x' })).status, 400);
  assert.equal((await call(comments.POST, 'POST', '/api/comments', { post: 'x', guest: A, text: 'سلام' })).status, 400);
  const bot = await call(comments.POST, 'POST', '/api/comments', { post: 7, guest: A, text: 'buy now', website: 'spam.com' });
  assert.equal(bot.body.comment, null);

  await call(comments.POST, 'POST', '/api/comments', { post: 7, guest: B, text: 'دومی' });
  const list = await call(comments.GET, 'GET', '/api/comments?post=7');
  assert.deepEqual(list.body.comments.map((c) => c.text), ['دومی', 'خبر خوبی بود\n\nممنون']);
  assert.match(list.res.headers.get('cache-control'), /s-maxage=10/);

  const id = made.body.comment.id;
  assert.equal((await call(comments.DELETE, 'DELETE', `/api/comments?post=7&id=${id}`, { guest: B })).status, 403);
  assert.equal((await call(comments.DELETE, 'DELETE', `/api/comments?post=7&id=${id}`, { guest: A })).status, 200);
  const other = list.body.comments[0].id;
  assert.equal((await call(comments.DELETE, 'DELETE', `/api/comments?post=7&id=${other}`, {}, { authorization: 'Bearer admin-secret' })).status, 200);
  assert.equal((await call(comments.GET, 'GET', '/api/comments?post=7')).body.comments.length, 0);
});

test('comments on a highlighted passage keep its words', async () => {
  const long = 'کلمه '.repeat(100);
  const made = await call(comments.POST, 'POST', '/api/comments', { post: 8, guest: A, text: 'این بخش جالب بود', quote: ' هوش   مصنوعی\nتازه ' });
  assert.equal(made.status, 201);
  assert.equal(made.body.comment.quote, 'هوش مصنوعی تازه');
  const plain = await call(comments.POST, 'POST', '/api/comments', { post: 8, guest: B, text: 'بدون نقل‌قول', quote: long });
  assert.equal(plain.body.comment.quote.length, 300 - 1, 'cut to 300 characters, then trimmed');
  const none = await call(comments.POST, 'POST', '/api/comments', { post: 8, guest: B, text: 'بی‌نقل‌قول' });
  assert.equal('quote' in none.body.comment, false);
  const list = await call(comments.GET, 'GET', '/api/comments?post=8');
  assert.deepEqual(list.body.comments.map((c) => c.quote ?? null), [null, plain.body.comment.quote, 'هوش مصنوعی تازه']);
});

test('comments: replies one level deep, likes once per guest, reports hide, delete cleans up', async () => {
  const G = (c) => `guest-r${c.repeat(16)}`;
  const top = (await call(comments.POST, 'POST', '/api/comments', { post: 300, guest: G('a'), text: 'اولی' })).body.comment;
  const reply = await call(comments.POST, 'POST', '/api/comments', { post: 300, guest: G('b'), text: 'جواب', re: top.id });
  assert.equal(reply.status, 201);
  assert.equal(reply.body.comment.re, top.id);
  const deeper = await call(comments.POST, 'POST', '/api/comments', { post: 300, guest: G('c'), text: 'جواب جواب', re: reply.body.comment.id });
  assert.equal(deeper.body.comment.re, top.id, 'an answer to a reply goes under the same comment');
  assert.equal((await call(comments.POST, 'POST', '/api/comments', { post: 300, guest: G('c'), text: 'گم', re: 'ffffffffffff' })).status, 400);
  assert.equal((await call(comments.POST, 'POST', '/api/comments', { post: 300, guest: G('c'), text: 'بد', re: '<x>' })).status, 400);

  const like = (g, on = true) => call(comments.POST, 'POST', '/api/comments', { action: 'like', post: 300, id: top.id, guest: G(g), on });
  assert.equal((await like('d')).body.likes, 1);
  assert.equal((await like('d')).body.likes, 1, 'once per guest');
  assert.equal((await like('e')).body.likes, 2);
  assert.equal((await like('e', false)).body.likes, 1);
  assert.equal((await like('e', false)).body.likes, 1, 'taking back twice does not go below');
  assert.equal((await call(comments.POST, 'POST', '/api/comments', { action: 'nope', post: 300, guest: G('d') })).status, 400);
  let list = (await call(comments.GET, 'GET', '/api/comments?post=300')).body.comments;
  assert.equal(list.find((c) => c.id === top.id).likes, 1);
  assert.equal(list.find((c) => c.id === reply.body.comment.id).likes, undefined);
  assert.equal((await call(engage.GET, 'GET', '/api/engage?ids=300')).body[300].c, 3);

  // Reports: the same reader counts once; REPORT_HIDE different readers hide it (and it leaves the count).
  const report = (g) => call(comments.POST, 'POST', '/api/comments', { action: 'report', post: 300, id: reply.body.comment.id, guest: G(g) });
  assert.equal((await report('f')).body.hidden, false);
  assert.equal((await report('f')).body.hidden, false);
  assert.equal((await report('g')).body.hidden, false);
  assert.equal((await report('h')).body.hidden, true);
  list = (await call(comments.GET, 'GET', '/api/comments?post=300')).body.comments;
  assert.equal(list.some((c) => c.id === reply.body.comment.id), false, 'hidden from readers');
  assert.equal((await call(engage.GET, 'GET', '/api/engage?ids=300')).body[300].c, 2);

  // Deleting a liked comment drops its likes too; the count stays right.
  assert.equal((await call(comments.DELETE, 'DELETE', `/api/comments?post=300&id=${top.id}`, { guest: G('a') })).status, 200);
  assert.equal((await call(engage.GET, 'GET', '/api/engage?ids=300')).body[300].c, 1);
  const { redis } = await import('../server/_lib.js');
  const [likes, recent] = await redis(['HGET', 'cl:300', top.id], ['LRANGE', 'c:recent', '0', '-1']);
  assert.equal(likes, null);
  assert.equal(recent.some((r) => JSON.parse(r).id === top.id), false, 'gone from the recent list');
  // The hidden one, deleted by the admin, isn't taken off the count twice.
  assert.equal((await call(comments.DELETE, 'DELETE', `/api/comments?post=300&id=${reply.body.comment.id}`, {}, { authorization: 'Bearer admin-secret' })).status, 200);
  assert.equal((await call(engage.GET, 'GET', '/api/engage?ids=300')).body[300].c, 1);
});

test('reactions count once per guest and show up in engage', async () => {
  for (const g of [A, A, B]) await call(react.POST, 'POST', '/api/react', { post: 9, guest: g, reaction: 'fire', on: true });
  let r = await call(react.POST, 'POST', '/api/react', { post: 9, guest: A, reaction: 'fire', on: false });
  assert.equal(r.body.count, 1);
  r = await call(react.POST, 'POST', '/api/react', { post: 9, guest: A, reaction: 'fire', on: false });
  assert.equal(r.body.count, 1, 'removing twice does not go below the real count');
  assert.equal((await call(react.POST, 'POST', '/api/react', { post: 9, guest: A, reaction: 'nope', on: true })).status, 400);

  await call(comments.POST, 'POST', '/api/comments', { post: 9, guest: A, text: 'عالی' });
  const e = await call(engage.GET, 'GET', '/api/engage?ids=9,10,abc');
  assert.deepEqual(e.body, { 9: { r: { fire: 1 }, c: 1, v: 0 } });
});

test('live presence, visits and the leaderboard', async () => {
  const first = await call(live.POST, 'POST', '/api/live', { guest: A, post: 11, view: true, name: 'علی' });
  assert.equal(first.status, 200);
  assert.ok(first.body.online >= 1 && first.body.total >= 1 && first.body.today >= 1);
  assert.equal(first.body.views, 1);
  const beat = await call(live.POST, 'POST', '/api/live', { guest: B });
  assert.equal(beat.body.online, 2);
  assert.equal(beat.body.total, undefined, 'heartbeats do not count as visits');

  // Like X: one reader is one view per post (and one visit to the site) per 24 hours, however often they reload.
  const again = await call(live.POST, 'POST', '/api/live', { guest: A, post: 11, view: true });
  assert.equal(again.body.views, 1);
  assert.equal(again.body.total, first.body.total);
  const other = await call(live.POST, 'POST', '/api/live', { guest: B, post: 11, view: true });
  assert.equal(other.body.views, 2);
  assert.equal(other.body.total, first.body.total + 1);
  assert.equal(other.body.today, 2);
  const elsewhere = await call(live.POST, 'POST', '/api/live', { guest: A, post: 12, view: true });
  assert.equal(elsewhere.body.views, 1, 'a reader counts once on each post they open');
  assert.equal(elsewhere.body.total, other.body.total, '… but once for the site');
  assert.equal((await call(engage.GET, 'GET', '/api/engage?ids=11,12')).body[11].v, 2);

  // Posts read before the 24-hour rule start from the readers who opened them, not the old page-load counter.
  const lib = await import('../server/_lib.js');
  await lib.redis(['SADD', 'v:40', 'r1'], ['SADD', 'v:40', 'r2'], ['HINCRBY', 'h:views', '40', '57']);
  assert.equal((await call(engage.GET, 'GET', '/api/engage?ids=40')).body[40].v, 2);
  assert.equal((await call(live.POST, 'POST', '/api/live', { guest: B, post: 40, view: true })).body.views, 3);

  const real = _memory.now;
  _memory.now = () => real() + 25 * 3600_000;
  try {
    const tomorrow = await call(live.POST, 'POST', '/api/live', { guest: A, post: 11, view: true });
    assert.equal(tomorrow.body.views, 3, 'a day later the same reader counts again');
    assert.equal(tomorrow.body.total, other.body.total + 1);
  } finally {
    _memory.now = real;
  }

  const board = await call(leaders.GET, 'GET', '/api/leaders');
  assert.equal(board.body.week[0].name, 'علی');
  assert.ok(board.body.week[0].points >= 1);
});

test('views per day and the stats page', async () => {
  const C = 'guest-cccccccccccccccc';
  const D = 'guest-dddddddddddddddd';
  const a = await call(live.POST, 'POST', '/api/live', { guest: C, post: 501, view: true });
  assert.equal(a.body.viewsToday, 1);
  assert.equal((await call(live.POST, 'POST', '/api/live', { guest: C, post: 501, view: true })).body.viewsToday, 1, 'a reload is not a new view');
  assert.equal((await call(live.POST, 'POST', '/api/live', { guest: D, post: 501, view: true })).body.viewsToday, 2);
  await call(live.POST, 'POST', '/api/live', { guest: D, post: 502, view: true });

  const s = await call(stats.GET, 'GET', '/api/stats');
  assert.equal(s.status, 200);
  assert.match(s.res.headers.get('cache-control'), /s-maxage=600/);
  assert.equal(s.body.days.length, 7);
  assert.equal(s.body.days.at(-1).day, new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tehran' }));
  assert.ok(s.body.days.at(-1).readers >= 2);
  const mine = (list) => list.filter((t) => t.id === 501 || t.id === 502);
  assert.deepEqual(mine(s.body.top.today), [{ id: 501, views: 2 }, { id: 502, views: 1 }], 'most viewed first');
  assert.deepEqual(mine(s.body.top.week), mine(s.body.top.today));
  assert.ok(s.body.top.all.some((t) => t.id === 501 && t.views === 2));
  assert.ok(s.body.top.today.length <= 10);
});

test('admin: the owner only; visits by hour and source; moderate reported comments', async () => {
  const auth = { authorization: 'Bearer admin-secret' };
  assert.equal((await call(admin.GET, 'GET', '/api/admin')).status, 401);
  assert.equal((await call(admin.GET, 'GET', '/api/admin', null, { authorization: 'Bearer admin-secreT' })).status, 401);
  // Guessing: refused for an hour after ten wrong tries from one address.
  let last;
  for (let i = 0; i < 11; i++) last = await admin.GET(new Request('https://site.test/api/admin', { headers: { authorization: 'Bearer x', 'x-forwarded-for': '9.9.9.9' } }));
  assert.equal(last.status, 429);

  await call(live.POST, 'POST', '/api/live', { guest: 'guest-adm1aaaaaaaaaaaaaa', view: true, ref: 'https://t.me/dlmehr' });
  await call(live.POST, 'POST', '/api/live', { guest: 'guest-adm2aaaaaaaaaaaaaa', view: true, ref: 'android-app://org.telegram.messenger/' });
  await call(live.POST, 'POST', '/api/live', { guest: 'guest-adm3aaaaaaaaaaaaaa', view: true });
  await call(live.POST, 'POST', '/api/live', { guest: 'guest-adm3aaaaaaaaaaaaaa', view: true, ref: 'https://t.me/x' }); // not a new visit

  const c = (await call(comments.POST, 'POST', '/api/comments', { post: 400, guest: 'guest-adm1aaaaaaaaaaaaaa', text: 'نظر بد' })).body.comment;
  await call(comments.POST, 'POST', '/api/comments', { action: 'report', post: 400, id: c.id, guest: 'guest-adm2aaaaaaaaaaaaaa' });

  const d = (await call(admin.GET, 'GET', '/api/admin', null, auth)).body;
  assert.equal(d.hours.today.length, 24);
  assert.ok(d.hours.today.reduce((a, b) => a + b, 0) >= 3);
  const src = Object.fromEntries(d.sources.map((x) => [x.source, x.visits]));
  assert.equal(src.telegram, 2);
  assert.ok(src.direct >= 1);
  const r = d.reports.find((x) => x.id === c.id);
  assert.deepEqual({ post: r.post, reports: r.reports, hidden: r.hidden, text: r.comment.text }, { post: 400, reports: 1, hidden: false, text: 'نظر بد' });
  assert.equal(d.recent[0].id, c.id);
  assert.equal(d.recent[0].post, 400);

  const act = (action) => call(admin.POST, 'POST', '/api/admin', { action, post: 400, id: c.id }, auth);
  assert.equal((await act('hide')).status, 200);
  assert.equal((await call(comments.GET, 'GET', '/api/comments?post=400')).body.comments.length, 0);
  assert.equal((await act('unhide')).status, 200);
  assert.equal((await call(comments.GET, 'GET', '/api/comments?post=400')).body.comments.length, 1);
  assert.equal((await call(admin.GET, 'GET', '/api/admin', null, auth)).body.reports.some((x) => x.id === c.id), false, 'shown again: reports forgotten');
  assert.equal((await act('nope')).status, 400);
  assert.equal((await act('delete')).status, 200);
  assert.equal((await call(engage.GET, 'GET', '/api/engage?ids=400')).body[400], undefined);
});

test('the week\'s most read as RSS, most viewed first, escaped', async () => {
  for (const g of ['guest-rss1aaaaaaaaaaaaaa', 'guest-rss2aaaaaaaaaaaaaa']) await call(live.POST, 'POST', '/api/live', { guest: g, post: 701, view: true });
  await call(live.POST, 'POST', '/api/live', { guest: 'guest-rss1aaaaaaaaaaaaaa', post: 702, view: true });
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const id = String(url).match(/\/p\/(\d+)\/card\.json/)?.[1];
    if (id === '701') return Response.json({ id: 701, title: 'اول <b>', date: '2026-11-10T10:00:00Z', tag: 'رباتیک', body: ['متن & بیشتر'], cover: '/api/img/?u=x&w=800' });
    if (id === '702') return Response.json({ id: 702, title: 'دوم', date: '2026-11-10T09:00:00Z', body: [] , why: 'چون مهم است' });
    return new Response(null, { status: 404 });
  };
  try {
    const res = await toprss.GET(new Request('https://site.test/api/toprss/'));
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /rss\+xml/);
    assert.match(res.headers.get('cache-control'), /s-maxage=3600/);
    const body = await res.text();
    assert.ok(body.indexOf('اول &lt;b&gt;') > 0 && body.indexOf('اول &lt;b&gt;') < body.indexOf('<title>دوم'), 'most viewed first, escaped');
    assert.match(body, /متن &amp; بیشتر/);
    assert.match(body, /<media:thumbnail url="https:\/\/site\.test\/api\/img\/\?u=x&amp;w=800"\/>/);
    assert.match(body, /چون مهم است/);
    assert.doesNotMatch(body, /<link>[^<]*\/p\/7\d\d\/<\/link>[^]*<link>[^<]*\/p\/9\d\d\//, 'only stories whose card exists');
  } finally {
    globalThis.fetch = real;
  }
});

test('chat: post, list, limits', async () => {
  const sent = await call(chat.POST, 'POST', '/api/chat', { guest: A, name: 'علی', text: 'سلام\nبه همه' });
  assert.equal(sent.status, 201);
  assert.equal(sent.body.message.text, 'سلام به همه');
  assert.equal(typeof sent.body.message.c, 'number');
  assert.equal((await call(chat.POST, 'POST', '/api/chat', { guest: A, text: '   ' })).status, 400);
  const list = await call(chat.GET, 'GET', '/api/chat');
  assert.equal(list.body.messages[0].text, 'سلام به همه');
  const beat = await call(live.POST, 'POST', '/api/live', { guest: B });
  assert.equal(beat.body.chat, sent.body.message.id, 'heartbeat carries the newest chat id');

  const burst = [];
  for (let i = 0; i < 10; i++) {
    burst.push((await chat.POST(req('POST', '/api/chat', { guest: B, text: `پیام ${i}` }, { 'x-forwarded-for': '9.9.9.9' }))).status);
  }
  assert.ok(burst.includes(429), 'rate limited per guest');

  // Readers behind one VPN exit / carrier NAT share an IP and must not throttle each other.
  const shared = [];
  for (let i = 0; i < 10; i++) {
    const g = `shared-guest-${String(i).padStart(4, '0')}`;
    shared.push((await chat.POST(req('POST', '/api/chat', { guest: g, text: 'سلام' }, { 'x-forwarded-for': '8.8.4.4' }))).status);
    shared.push((await live.POST(req('POST', '/api/live', { guest: g, view: true }, { 'x-forwarded-for': '8.8.4.4' }))).status);
  }
  assert.ok(shared.every((s) => s < 400), 'one shared IP is not one reader');
});

test('visitors: crawlers are never readers; devices, countries, pages and time for the owner', async () => {
  const auth = { authorization: 'Bearer admin-secret' };
  const before = (await call(admin.GET, 'GET', '/api/admin', null, auth)).body.visitors.days.at(-1);
  const GOOGLE = 'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
  const g = await call(live.POST, 'POST', '/api/live', { guest: 'guest-googlebot-renderer1', post: 801, view: true, path: '/p/801/' }, { 'user-agent': GOOGLE });
  assert.equal(g.status, 200);
  assert.equal(g.body.total, undefined, 'a crawler is not a visit');
  await call(live.POST, 'POST', '/api/live', { guest: 'guest-headless-films-run1', post: 801, view: true }, { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36' });
  await call(live.POST, 'POST', '/api/live', { guest: 'guest-no-agent-script01', view: true }, { 'user-agent': '' });
  assert.equal((await call(engage.GET, 'GET', '/api/engage?ids=801')).body[801]?.v ?? 0, 0, 'nor a view of the story');

  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
  await call(live.POST, 'POST', '/api/live', { guest: 'guest-visitor-iphone01', post: 801, view: true, path: '/p/801/', first: true }, { 'user-agent': IPHONE, 'cf-ipcountry': 'IR' });
  await call(live.POST, 'POST', '/api/live', { guest: 'guest-visitor-iphone01', view: true, path: '/en/today/' }, { 'user-agent': IPHONE, 'cf-ipcountry': 'IR' });
  await call(live.POST, 'POST', '/api/live', { guest: 'guest-visitor-iphone01' }, { 'user-agent': IPHONE });
  await call(live.POST, 'POST', '/api/live', { guest: 'guest-visitor-desk0001', view: true, path: '/', app: true }, { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0', 'cf-ipcountry': 'DE' });

  const v = (await call(admin.GET, 'GET', '/api/admin', null, auth)).body.visitors;
  assert.equal(v.days.length, 30);
  const t = v.days.at(-1);
  assert.equal(t.bots - before.bots, 3);
  assert.equal(t.views - before.views, 3, 'every page a reader opens, reloads included');
  assert.equal(t.new - before.new, 1);
  assert.equal(t.beats - before.beats, 1);
  assert.equal(t.pwa - before.pwa, 1);
  const w = Object.fromEntries(Object.entries(v.week).map(([k, rows]) => [k, Object.fromEntries(rows.map((r) => [r.name, r.n]))]));
  assert.ok(w.bots.googlebot >= 1 && w.bots.headlesschrome >= 1 && w.bots['no-agent'] >= 1);
  assert.ok(w.os.ios >= 1 && w.browser.safari >= 1 && w.browser.edge >= 1 && w.device.desktop >= 1);
  assert.ok(w.country.IR >= 1 && w.country.DE >= 1);
  assert.ok(w.landing.story >= 1 && w.landing.home >= 1);
  assert.ok(w.pages['en-today'] >= 1);
});

test('visitors: what a user agent and a path are', () => {
  assert.equal(live.botOf('Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)'), 'bingbot');
  assert.equal(live.botOf('curl/8.4.0'), 'curl');
  assert.equal(live.botOf(''), 'no-agent');
  assert.equal(live.botOf('Mozilla/5.0 (Linux; Android 13; SM-A515F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 Telegram-Android/10.9.1'), null);
  assert.equal(live.botOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) YaBrowser/24.1 YaApp_iOS/24 Mobile Safari/604.1'), null);
  assert.equal(live.deviceOf('Mozilla/5.0 (Linux; Android 13; SM-A515F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 Telegram-Android/10.9.1'), 'mobile/android/telegram');
  assert.equal(live.deviceOf('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0 Mobile/15E148 Safari/604.1'), 'tablet/ios/chrome');
  assert.equal(live.deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15'), 'desktop/macos/safari');
  assert.equal(live.pageKind('/'), 'home');
  assert.equal(live.pageKind('/p/123/'), 'story');
  assert.equal(live.pageKind('/en/p/123/'), 'en-story');
  assert.equal(live.pageKind('/en'), 'en-home');
  assert.equal(live.pageKind('/tag/ai/?x=1'), 'topic');
  assert.equal(live.pageKind('/anything-a-reader-sends'), 'other');
  assert.equal(live.pageKind(undefined), 'home');
});

test('CORS preflight', async () => {
  const res = await chat.OPTIONS(req('OPTIONS', '/api/chat', null, { origin: 'https://example.github.io' }));
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
});

test('sync: starts one crawl, not while one runs or right after one', async () => {
  const off = await import('../server/sync.js?off');
  assert.equal((await call(off.GET, 'GET', '/api/sync')).status, 501, 'no token: the button stays hidden');

  process.env.GITHUB_DISPATCH_TOKEN = 'gh-token';
  const sync = await import('../server/sync.js?on');
  const realFetch = globalThis.fetch;
  let runs = [];
  const dispatched = [];
  globalThis.fetch = async (url, init = {}) => {
    assert.equal(init.headers.Authorization, 'Bearer gh-token');
    if (String(url).endsWith('/dispatches')) {
      dispatched.push(JSON.parse(init.body));
      runs = [{ status: 'queued' }, ...runs];
      return new Response(null, { status: 204 });
    }
    return Response.json({ workflow_runs: runs });
  };
  try {
    const hourAgo = new Date(Date.now() - 36e5).toISOString();
    runs = [{ status: 'completed', conclusion: 'success', updated_at: hourAgo }];
    const st = await call(sync.GET, 'GET', '/api/sync');
    assert.deepEqual(st.body, { running: false, last: hourAgo });
    assert.match(st.res.headers.get('cache-control'), /s-maxage=15/);

    const first = await call(sync.POST, 'POST', '/api/sync', { guest: A });
    assert.equal(first.body.queued, true);
    assert.deepEqual(dispatched, [{ ref: 'main' }]);
    const again = await call(sync.POST, 'POST', '/api/sync', { guest: B });
    assert.deepEqual([again.body.queued, again.body.running], [false, true], 'already queued: nothing new starts');

    runs = [{ status: 'completed', conclusion: 'success', updated_at: new Date().toISOString() }];
    assert.equal((await call(sync.POST, 'POST', '/api/sync', { guest: B })).body.queued, false, 'a crawl just finished');
    assert.equal(dispatched.length, 1);
    assert.equal((await call(sync.POST, 'POST', '/api/sync', { guest: 'nope' })).status, 400);
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.GITHUB_DISPATCH_TOKEN;
  }
});

test('watch: a crawl once the newest post has its comment (or after a grace), and for a late comment', async () => {
  const off = await import('../server/watch.js?off');
  assert.equal((await call(off.GET, 'GET', '/api/watch')).status, 501, 'not configured');
  assert.equal((await call(off.GET, 'GET', '/api/watch?key=x')).status, 501, 'not configured, with a key too');

  process.env.GITHUB_DISPATCH_TOKEN = 'gh-token';
  process.env.WATCH_SECRET = 'watch-secret';
  const watch = await import('../server/watch.js?on');
  const realFetch = globalThis.fetch;
  const ago = (s) => new Date(Date.now() - s * 1000).toISOString();
  const post = (id, at) =>
    `<div class="tgme_widget_message js-widget_message" data-post="dlmehr/${id}"><div class="tgme_widget_message_text js-message_text">x</div>` +
    `<a class="tgme_widget_message_date" href="https://t.me/dlmehr/${id}"><time datetime="${at}" class="time">1</time></a></div>`;
  const discussion = (at) =>
    `<div class="tgme_widget_message" data-post="dlmehr/1"></div><div class="tme_widget_discussion">` +
    (at
      ? `<div class="tgme_widget_message js-widget_message" data-post-id="9"><div class="tgme_widget_message_author">` +
        `<span class="tgme_widget_message_author_name">غلام</span></div><div class="js-message_text">ببین…<br/>--داش غلام</div>` +
        `<time datetime="${at}"></time></div>`
      : '') +
    `</div>`;
  let channel = '';
  let comments = {};
  let runs = [];
  const dispatched = [];
  globalThis.fetch = async (url, init = {}) => {
    url = String(url);
    if (url.startsWith('https://t.me/s/')) return new Response(channel);
    if (url.startsWith('https://t.me/')) return new Response(discussion(comments[url.match(/dlmehr\/(\d+)/)[1]]));
    assert.equal(init.headers.Authorization, 'Bearer gh-token');
    if (url.endsWith('/dispatches')) {
      dispatched.push(url);
      runs = [{ status: 'queued', conclusion: null, created_at: new Date().toISOString() }, ...runs];
      return new Response(null, { status: 204 });
    }
    return Response.json({ workflow_runs: runs });
  };
  const tick = async () => (await call(watch.GET, 'GET', '/api/watch?key=watch-secret')).body;
  try {
    assert.equal((await call(watch.GET, 'GET', '/api/watch?key=nope')).status, 401);
    const auth = await call(watch.GET, 'GET', '/api/watch', null, { authorization: 'Bearer watch-secret' });
    assert.equal(auth.status, 200, 'the secret also works as a bearer token');

    runs = [{ status: 'completed', conclusion: 'success', created_at: ago(600) }];
    channel = post(100, ago(7200)) + post(101, ago(20));
    assert.deepEqual(await tick(), { queued: false, reason: null }, 'a new post waits for Gholam');
    comments[101] = ago(5);
    assert.deepEqual(await tick(), { queued: true, reason: 'post 101' });
    assert.deepEqual(await tick(), { queued: false, reason: null }, 'that crawl has it');

    runs = [{ status: 'completed', conclusion: 'success', created_at: ago(250) }];
    channel = post(100, ago(7200)) + post(102, ago(200));
    assert.deepEqual(await tick(), { queued: true, reason: 'post 102' }, 'no comment after the grace (a digest)');

    runs = [{ status: 'completed', conclusion: 'success', created_at: ago(30) }];
    comments[102] = ago(10);
    assert.deepEqual(await tick(), { queued: true, reason: 'gholam 102' }, 'a comment after the last crawl');
    assert.equal(dispatched.length, 3);

    // A code push's run builds main as it is and crawls nothing: it doesn't count as having seen the post.
    runs = [{ event: 'push', status: 'in_progress', conclusion: null, created_at: ago(5) }, { event: 'schedule', status: 'completed', conclusion: 'success', created_at: ago(250) }];
    channel = post(100, ago(7200)) + post(103, ago(60));
    comments[103] = ago(30);
    assert.deepEqual(await tick(), { queued: true, reason: 'post 103' }, 'a push run is not a crawl');
    assert.equal(dispatched.length, 4);

    // A crawl that ran before Gholam commented held the post back (pipeline GHOLAM_HOLD_MINUTES): one more once the
    // hold is over, so it isn't stranded until the schedule; none while it lasts, none once a later crawl has it.
    runs = [{ event: 'schedule', status: 'completed', conclusion: 'success', created_at: ago(240) }];
    channel = post(100, ago(7200)) + post(104, ago(300));
    assert.deepEqual(await tick(), { queued: false, reason: null }, 'still within the hold');
    channel = post(100, ago(7200)) + post(104, ago(660));
    runs = [{ event: 'schedule', status: 'completed', conclusion: 'success', created_at: ago(600) }];
    assert.deepEqual(await tick(), { queued: true, reason: 'held 104' }, 'the hold is over');
    assert.deepEqual(await tick(), { queued: false, reason: null }, 'that crawl publishes it');
    assert.equal(dispatched.length, 5);

    // Without the key: an open page's tick, one answer shared for a minute (here: this instance's memory).
    runs = [{ event: 'schedule', status: 'completed', conclusion: 'success', created_at: ago(600) }];
    channel = post(100, ago(7200)) + post(105, ago(30));
    comments[105] = ago(10);
    const t1 = await call(watch.GET, 'GET', '/api/watch');
    assert.deepEqual(t1.body, { queued: true, reason: 'post 105' }, 'a reader\'s tick starts the crawl');
    const t2 = await call(watch.GET, 'GET', '/api/watch');
    assert.equal(t2.body.shared, true, 'the next tick within a minute is the shared answer');
    assert.equal(dispatched.length, 6, 'and starts nothing');

    // A post nobody looked at within the window (cron down, no page open) still starts a crawl, without its discussion.
    runs = [{ event: 'schedule', status: 'completed', conclusion: 'success', created_at: ago(9000) }];
    channel = post(100, ago(7200)) + post(106, ago(5000));
    assert.deepEqual(await tick(), { queued: true, reason: 'post 100' }, 'posts older than the window, newer than the crawl');
    // A failed crawl counts for a while (no crawl a minute), then it is retried instead of waiting for the schedule.
    runs = [{ event: 'workflow_dispatch', status: 'completed', conclusion: 'failure', created_at: ago(300), updated_at: ago(200) }];
    assert.deepEqual(await tick(), { queued: false, reason: null }, 'a crawl that just failed');
    runs = [
      { event: 'workflow_dispatch', status: 'completed', conclusion: 'failure', created_at: ago(1500), updated_at: ago(1300) },
      { event: 'schedule', status: 'completed', conclusion: 'success', created_at: ago(6000) },
    ];
    assert.deepEqual(await tick(), { queued: true, reason: 'post 106' }, 'retried after a while');
    assert.equal(dispatched.length, 8);

    assert.deepEqual(watch.parseChannel(post(7, '2026-10-20T15:31:00+00:00')), [{ id: 7, at: Date.parse('2026-10-20T15:31:00Z') }]);
    assert.equal(watch.parseGholam(discussion(null)), 0);
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.GITHUB_DISPATCH_TOKEN;
    delete process.env.WATCH_SECRET;
  }
});

test('admin: the crawl\'s health — the dispatch token\'s expiry, failures in a row, a refused token', async () => {
  assert.deepEqual(await admin.crawlHealth(), { token: 'missing' });
  const real = globalThis.fetch;
  process.env.GITHUB_DISPATCH_TOKEN = 'ghp_test';
  const runs = [
    { status: 'in_progress', conclusion: null },
    { status: 'completed', conclusion: 'failure', html_url: 'https://github.com/x/runs/3' },
    { status: 'completed', conclusion: 'failure', html_url: 'https://github.com/x/runs/2' },
    { status: 'completed', conclusion: 'success', updated_at: '2026-11-17T18:44:00Z' },
  ];
  try {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ workflow_runs: runs }), { headers: { 'github-authentication-token-expiration': '2026-12-01 10:00:00 UTC' } });
    assert.deepEqual(await admin.crawlHealth(), {
      token: 'ok',
      expires: '2026-12-01T10:00:00.000Z',
      lastSuccess: '2026-11-17T18:44:00Z',
      failing: 2,
      lastFailure: 'https://github.com/x/runs/3',
    });
    globalThis.fetch = async () => new Response('{"message":"Bad credentials"}', { status: 401 });
    assert.deepEqual(await admin.crawlHealth(), { token: 'unauthorized', status: 401, expires: null });
  } finally {
    globalThis.fetch = real;
    delete process.env.GITHUB_DISPATCH_TOKEN;
  }
});

test('ads: off by default, the owner saves a checked config, readers get only what shows, ads.txt', async () => {
  const ads = await import('../server/ads.js');
  assert.deepEqual((await call(ads.GET, 'GET', '/api/ads/')).body, { enabled: false });
  assert.equal((await call(ads.GET, 'GET', '/api/ads/?admin=1')).status, 401);
  assert.equal((await call(ads.POST, 'POST', '/api/ads/', { config: { enabled: true } })).status, 401);
  const auth = { authorization: 'Bearer admin-secret' };
  const saved = await call(ads.POST, 'POST', '/api/ads/', {
    config: { enabled: true, provider: 'house', slots: ['home', 'nope'], house: { title: 'Ad', href: 'http://insecure.example', image: 'https://x.example/a.png' }, adsTxt: 'google.com, pub-1, DIRECT', junk: 1 },
  }, auth);
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.config.slots, ['home']);
  assert.equal(saved.body.config.house.href, '', 'only https links');
  assert.equal(saved.body.config.junk, undefined);
  // Not ready without a link: readers see it off.
  assert.deepEqual((await call(ads.GET, 'GET', '/api/ads/')).body, { enabled: false });
  await call(ads.POST, 'POST', '/api/ads/', { config: { ...saved.body.config, house: { ...saved.body.config.house, href: 'https://shop.example' } } }, auth);
  const pub = (await call(ads.GET, 'GET', '/api/ads/')).body;
  assert.equal(pub.enabled, true);
  assert.equal(pub.house.href, 'https://shop.example');
  assert.equal(pub.adsTxt, undefined, 'ads.txt is not sent to every page');
  const txt = await ads.GET(new Request('https://site.test/api/ads/?txt=1'));
  assert.equal(await txt.text(), 'google.com, pub-1, DIRECT\n');
  assert.equal(ads.clean({ provider: 'adsense', adsense: { client: 'ca-pub-123', slot: 'x' } }).adsense.client, '', 'malformed ids dropped');
});
