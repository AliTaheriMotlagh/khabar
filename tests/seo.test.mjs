// Search engines and the owner's numbers: the IndexNow key, the usage events, and — after `npm run build` — the built
// pages' descriptions, structured data, sitemap and llms.txt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

process.env.KHABAR_MEMORY_STORE = '1';
process.env.ADMIN_TOKEN = 'admin-secret';
const { INDEXNOW_KEY, indexNowBody } = await import('../scripts/notify.mjs');
const live = await import('../server/live.js');
const admin = await import('../server/admin.js');

const dist = path.resolve('dist');
const skip = fs.existsSync(path.join(dist, 'index.html')) ? false : 'run `npm run build` first';
const html = (p) => fs.readFileSync(path.join(dist, p), 'utf8');

test('IndexNow: one key in the site, the notify script and the key file', () => {
  const site = fs.readFileSync('src/site.ts', 'utf8').match(/indexNowKey: '([0-9a-f]+)'/)?.[1];
  assert.equal(site, INDEXNOW_KEY);
  assert.equal(fs.readFileSync(`public/${INDEXNOW_KEY}.txt`, 'utf8').trim(), INDEXNOW_KEY);
  const body = indexNowBody('https://blog.remixt.app', [{ href: '/p/7/' }, { href: '/p/7/' }, { href: '/p/8/' }]);
  assert.equal(body.host, 'blog.remixt.app');
  assert.equal(body.keyLocation, `https://blog.remixt.app/${INDEXNOW_KEY}.txt`);
  assert.deepEqual(body.urlList, ['https://blog.remixt.app/p/7/', 'https://blog.remixt.app/p/8/', 'https://blog.remixt.app/', 'https://blog.remixt.app/today/']);
});

test('usage events: only known names, whole counts, capped; the browser and server lists agree', async () => {
  const cmds = live.eventCmds({ listen: 2, share: 1, 'drop table': 3, save: -1, playlist: 1.5, quiz: 'x', 'video-made-v': 900 });
  const names = cmds.filter((c) => c[0] === 'HINCRBY').map((c) => [c[2], c[3]]);
  assert.deepEqual(names, [['ev:listen', '2'], ['ev:share', '1'], ['ev:video-made-v', '50']]);
  assert.deepEqual(live.eventCmds(null), []);
  const browser = fs.readFileSync('src/scripts/core.ts', 'utf8').match(/export const EVENTS = \[([^\]]+)\]/)[1].match(/'([\w-]+)'/g).map((s) => s.slice(1, -1));
  assert.deepEqual([...live.EVENTS].sort(), browser.sort());

  // Sent with a beat, they show on the owner's page.
  const beat = (ev) => live.POST(new Request('https://site.test/api/live', { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1' }, body: JSON.stringify({ guest: 'guest-events-0000000001', ev }) }));
  assert.equal((await beat({ listen: 3, share: 1 })).status, 200);
  assert.equal((await beat({ listen: 1 })).status, 200);
  const d = await (await admin.GET(new Request('https://site.test/api/admin', { headers: { authorization: 'Bearer admin-secret' } }))).json();
  const used = Object.fromEntries(d.audience.ranges[7].groups.events.map((e) => [e.name, e.n]));
  assert.equal(used.listen, 4);
  assert.equal(used.share, 1);
  assert.equal(d.audience.days.length, 30);
  assert.equal(d.tts.free, 500000);
  assert.ok(d.engagement && Array.isArray(d.engagement.reactions));
});

test('every page: a description search engines show whole, and valid JSON-LD', { skip }, () => {
  const pages = ['index.html', 'page/2/index.html', 'videos/index.html', 'tags/index.html'];
  const posts = fs.readdirSync(path.join(dist, 'p')).filter((d) => /^\d+$/.test(d)).slice(-60);
  pages.push(...posts.map((d) => `p/${d}/index.html`));
  for (const p of pages) {
    const page = html(p);
    const desc = page.match(/<meta name="description" content="([^"]*)"/)?.[1];
    assert.ok(desc && desc.length <= 160, `${p}: description ${desc?.length}`);
    for (const m of page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(m[1]);
  }
  const story = html(`p/${posts.at(-1)}/index.html`);
  const ld = [...story.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const article = ld.find((x) => x['@type'] === 'NewsArticle');
  assert.ok(article.speakable && article.wordCount > 0 && article.isAccessibleForFree === true);
  const home = [...html('index.html').matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  assert.ok(home.find((x) => x.mainEntity?.['@type'] === 'ItemList').mainEntity.itemListElement.length > 5);
  assert.match(html('page/2/index.html'), /<link rel="prev" href="https:\/\/blog\.remixt\.app\/"/);
});

test('sitemap: every story with its last change; robots and llms.txt', { skip }, () => {
  const xml = fs.readdirSync(dist).filter((f) => /^sitemap-\d+\.xml$/.test(f)).map((f) => html(f)).join('');
  const stories = [...xml.matchAll(/<url><loc>[^<]*\/p\/\d+\/<\/loc>(.*?)<\/url>/g)];
  assert.ok(stories.length > 100);
  assert.ok(stories.every((m) => /<lastmod>/.test(m[1])), 'a story without lastmod');
  assert.ok(stories.some((m) => /<image:image>/.test(m[1])), 'no pictures in the sitemap');
  assert.ok(!/\/admin\/</.test(xml));
  assert.match(html('robots.txt'), /Sitemap: https:\/\/blog\.remixt\.app\/sitemap-index\.xml/);
  assert.match(html('llms.txt'), /^# /);
});

// Search Console's index report, kept clean (2026-12-03): every page the sitemaps list is one Google may index, every
// internal link finds a page, hreflang pairs answer each other, titles are unique, pictures last and can be crawled.
const SITE = 'https://blog.remixt.app';
function builtPages() {
  const out = new Map();
  const walk = (dir, rel) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      if (f.isDirectory()) walk(path.join(dir, f.name), `${rel}${f.name}/`);
      else if (f.name === 'index.html') out.set(`/${rel}`, path.join(dir, f.name));
    }
  };
  walk(dist, '');
  return out;
}
const headOf = (file) => {
  const s = fs.readFileSync(file, 'utf8');
  return { html: s, head: s.slice(0, s.indexOf('</head>')) };
};
const canonicalOf = (head) => decodeURIComponent(head.match(/<link rel="canonical" href="([^"]*)"/)?.[1] ?? '');

test('robots.txt: the picture relay is crawlable, the rest of the API is not', { skip }, () => {
  const robots = html('robots.txt');
  assert.match(robots, /^Disallow: \/api\/$/m);
  assert.match(robots, /^Allow: \/api\/img\/$/m);
  // Every sitemap picture is on a path robots.txt allows.
  const xml = fs.readdirSync(dist).filter((f) => /^sitemap-\d+\.xml$/.test(f)).map((f) => html(f)).join('');
  for (const m of xml.matchAll(/<image:loc>([^<]+)<\/image:loc>/g)) assert.ok(!/\/api\/(?!img\/)/.test(new URL(m[1].replace(/&amp;/g, '&')).pathname), m[1]);
  assert.match(html('_headers'), /https:\/\/:project\.pages\.dev\/\*\s+X-Robots-Tag: noindex/);
});

test('sitemap: only indexable pages that are their own canonical, no deep list pages', { skip }, () => {
  const xml = fs.readdirSync(dist).filter((f) => /^sitemap-\d+\.xml$/.test(f)).map((f) => html(f)).join('');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => decodeURIComponent(new URL(m[1]).pathname));
  assert.ok(locs.length > 100);
  for (const p of locs) {
    assert.ok(!/\/(page|tag\/[^/]+|topic\/[^/]+)\/\d+\/$/.test(p), `${p}: a list's later page`);
    const file = path.join(dist, p, 'index.html');
    assert.ok(fs.existsSync(file), `${p}: in the sitemap, not built`);
    const { head } = headOf(file);
    assert.ok(!/<meta name="robots" content="noindex/.test(head), `${p}: noindex in the sitemap`);
    assert.equal(canonicalOf(head), SITE + p, `${p}: canonical elsewhere`);
  }
  for (const m of html('news-sitemap.xml').matchAll(/<url><loc>([^<]+)<\/loc>/g)) {
    const p = decodeURIComponent(new URL(m[1]).pathname);
    const { head } = headOf(path.join(dist, p, 'index.html'));
    assert.ok(!/content="noindex/.test(head) && canonicalOf(head) === SITE + p, `${p}: in the news sitemap but not indexable`);
  }
});

test('every page: internal links find a page, hreflang pairs answer each other, titles and pictures', { skip }, () => {
  const pages = builtPages();
  const exists = (p) => pages.has(p) || pages.has(`${p}/`) || (fs.existsSync(path.join(dist, p)) && fs.statSync(path.join(dist, p)).isFile());
  const broken = new Map();
  const hreflang = new Map();
  const titles = new Map();
  for (const [p, file] of pages) {
    const { html: page, head } = headOf(file);
    const noindex = /<meta name="robots" content="noindex/.test(head);
    const canon = canonicalOf(head);
    const links = [...head.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)].map((m) => decodeURIComponent(new URL(m[2]).pathname));
    if (noindex || canon !== SITE + p) assert.equal(links.length, 0, `${p}: hreflang on a page that isn't indexed`);
    hreflang.set(p, links);
    if (!noindex && canon === SITE + p) {
      const t = head.match(/<title>([^<]*)<\/title>/)?.[1];
      titles.set(t, [...(titles.get(t) ?? []), p]);
    }
    const og = head.match(/<meta property="og:image" content="([^"]*)"/)?.[1] ?? '';
    assert.ok(!/telesco\.pe\//.test(og), `${p}: og:image on Telegram's expiring CDN`);
    for (const m of page.matchAll(/<a\b[^>]*?\bhref="([^"#]*)/g)) {
      let u;
      try {
        u = new URL(m[1].replace(/&amp;/g, '&'), SITE + p);
      } catch {
        continue;
      }
      if (u.origin !== SITE || u.search || /^\/(api|media|rss\/top\.xml)\b/.test(u.pathname)) continue;
      const q = decodeURIComponent(u.pathname);
      if (!exists(q)) broken.set(q, p);
    }
  }
  assert.deepEqual([...broken].slice(0, 10), [], 'internal links to pages that were never built (Search Console: 404)');
  for (const [p, links] of hreflang) for (const q of links) if (q !== p) assert.ok(hreflang.get(q)?.includes(p), `hreflang ${p} → ${q} not answered`);
  // Stories: one title each (the 24-hour summaries carry their day). English model headlines may repeat for one news.
  const dup = [...titles].filter(([, v]) => v.length > 1 && v.some((p) => /^\/p\//.test(p)) && !v.every((p) => /^\/(who|tag)\//.test(p)));
  assert.deepEqual(dup.map(([t, v]) => `${t}: ${v.join(' ')}`), []);
});
