// /media/*: the films everyone can watch, in R2 (bucket khabar-media, binding MEDIA in wrangler.toml), served from the
// site's own domain — readers in Iran reach it as they reach the site (an r2.dev address may be filtered).
//   GET  /media/films/<id>-<shape>.mp4         the film (ranges for seeking), cached at the edge
//   GET  /media/films/?ids=1,2,3               which of these stories have a public film: { "<id>": ["h","v"], … }
//   POST /media/films/<id>-<shape>.mp4         publish one: the body is the MP4 made on a reader's device (the video
//                                              sheet's «انتشار برای همه») or by the runner (scripts/films.mjs)
//   GET  /media/films/?ids=1,2,3&meta=1        the same with each film's length and cover: { "<id>": { "h": { "sec": 74.2,
//                                              "cover": true } } } (the cinema's list)
//   POST /media/films/<id>-<shape>.jpg         the film's cover (its designed first frame, JPEG ≤ 600 KB), with the film or
//                                              after it — only while the film is there; `x-seconds` on the film's POST is kept
//   DELETE /media/films/<id>-<shape>.mp4       owner only (x-media-key = MEDIA_KEY)
//   GET  /media/films/index.json               every published film: { "<id>": { "<shape>": { "sec": 74.2, "at": "<ISO>",
//                                              "cover": true } } } — one R2 object, kept up to date by each publish and
//                                              delete, so the site's build can list the films (JSON-LD, the story page's
//                                              player) with a single read instead of a HEAD per story
//   POST /media/prune[?gb=8][&dry=1]           owner only: keeps the bucket inside R2's free 10 GB — one listing, then the
//                                              oldest films (with their covers) go until the total is under `gb`; podcasts
//                                              stay. Rebuilds the index from the listing. The films workflow calls it.
// R2's free tier is the one part of Cloudflare here that bills past its limits (storage 10 GB-month, 1M writes and 10M
// reads a month), so reads go through the index (one object, kept in the edge cache) rather than a HEAD per film.
// A reader's upload is checked as far as a server can without watching it: an MP4 (its `ftyp` box), ≤ 40 MB, for a
// story the site has, a few an hour per reader, and only where no film is published yet — the runner's (or the
// owner's) replaces any. Each object keeps who made it (`by`), so the owner can find and remove a reader's.
import { configured, limited } from '../../server/_lib.js';

const KEY = /^films\/(\d{1,8})-([hvs])\.(mp4|jpg)$/;
// The podcast's episodes (scripts/podcast.mjs): the MP3 and its timed lines; only the owner's key publishes them.
const POD = /^podcast\/(\d{4}-\d{2}-\d{2})\.(mp3|json)$/;
const TYPES = { mp3: 'audio/mpeg', json: 'application/json; charset=utf-8', mp4: 'video/mp4', jpg: 'image/jpeg' };
const COVER_MAX = 600 * 1024;
const MAX = 40 * 1024 * 1024;
const SHAPES = ['h', 'v', 's'];
const INDEX = 'films/index.json';
const BUDGET_GB = 8;
const INDEX_TYPE = { contentType: 'application/json; charset=utf-8' };
/** The edge cache's copy of the index (this data centre's): readers' lists are served from it, not from R2. */
const indexKey = (origin) => new Request(`${origin}/media/${INDEX}`);
async function indexText(env, origin) {
  const hit = await caches.default.match(indexKey(origin)).catch(() => undefined);
  if (hit) return hit.text();
  const o = await env.MEDIA.get(INDEX);
  const text = o ? await new Response(o.body).text() : '{}';
  await caches.default
    .put(indexKey(origin), new Response(text, { headers: { 'content-type': INDEX_TYPE.contentType, 'cache-control': 'public, max-age=120' } }))
    .catch(() => {});
  return text;
}
async function writeIndex(env, origin, all) {
  await env.MEDIA.put(INDEX, JSON.stringify(all), { httpMetadata: INDEX_TYPE });
  await caches.default.delete(indexKey(origin)).catch(() => {});
}
/** The index of published films, changed by `fn` (a read, a change, a write: publishing is rare, a lost race only
 *  drops a film from the lists until the next publish or prune, which rebuilds it from the bucket). */
async function reindex(env, fn, origin) {
  try {
    const o = await env.MEDIA.get(INDEX);
    const all = o ? await o.json() : {};
    fn(all);
    await writeIndex(env, origin, all);
  } catch {}
}

/** POST /media/prune: the oldest films go until the bucket is under the budget; the index is rebuilt from what's left. */
async function prune(env, url) {
  const gb = Math.min(Number(url.searchParams.get('gb')) || BUDGET_GB, 9.5);
  const budget = gb * 1e9;
  const objects = [];
  let cursor;
  do {
    const page = await env.MEDIA.list({ cursor, include: ['customMetadata'] });
    objects.push(...page.objects);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  const total = objects.reduce((n, o) => n + o.size, 0);
  const films = new Map(); // "<id>-<shape>" → { id, s, size, keys, at, sec, cover, mp4 }
  for (const o of objects) {
    const m = o.key.match(KEY);
    if (!m) continue;
    const f = films.get(`${m[1]}-${m[2]}`) ?? { id: m[1], s: m[2], size: 0, keys: [], cover: false, mp4: false };
    f.size += o.size;
    f.keys.push(o.key);
    if (m[3] === 'jpg') f.cover = true;
    else {
      f.mp4 = true;
      f.at = o.customMetadata?.at || new Date(o.uploaded).toISOString();
      f.sec = Number(o.customMetadata?.sec) || null;
    }
    films.set(`${m[1]}-${m[2]}`, f);
  }
  // A cover without its film is only waste.
  const gone = [...films.values()].filter((f) => !f.mp4);
  let left = total - gone.reduce((n, f) => n + f.size, 0);
  for (const f of [...films.values()].filter((f) => f.mp4).sort((a, b) => (a.at < b.at ? -1 : 1))) {
    if (left <= budget) break;
    gone.push(f);
    left -= f.size;
  }
  const dry = url.searchParams.has('dry');
  if (!dry) {
    const keys = gone.flatMap((f) => f.keys);
    for (let i = 0; i < keys.length; i += 1000) await env.MEDIA.delete(keys.slice(i, i + 1000));
    for (const k of keys) await caches.default.delete(new Request(`${url.origin}/media/${k}`)).catch(() => {});
    const all = {};
    for (const f of films.values()) if (f.mp4 && !gone.includes(f)) (all[f.id] ??= {})[f.s] = { sec: f.sec, at: f.at, cover: f.cover };
    await writeIndex(env, url.origin, all);
  }
  const GB = (n) => Math.round(n / 1e7) / 100;
  return json({
    dry,
    budgetGB: gb,
    beforeGB: GB(total),
    afterGB: GB(left),
    objects: objects.length,
    films: [...films.values()].filter((f) => f.mp4).length,
    deleted: gone.map((f) => `${f.id}-${f.s}${f.mp4 ? '' : ' (cover only)'}`),
  });
}
const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', ...extra } });

export async function onRequest(ctx) {
  const { request, env } = ctx;
  if (!env.MEDIA) return json({ error: 'storage not configured' }, 501);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/media\//, '');
  const owner = !!env.MEDIA_KEY && request.headers.get('x-media-key') === env.MEDIA_KEY;

  if (path === 'prune' || path === 'prune/') {
    if (request.method !== 'POST') return json({ error: 'method' }, 405);
    if (!owner) return json({ error: 'forbidden' }, 403);
    return prune(env, url);
  }

  if (path === 'films/' || path === 'films') {
    if (request.method !== 'GET') return json({ error: 'method' }, 405);
    const ids = (url.searchParams.get('ids') ?? '').split(',').filter((x) => /^\d{1,8}$/.test(x)).slice(0, 60);
    const meta = url.searchParams.has('meta');
    const all = ids.length ? JSON.parse(await indexText(env, url.origin)) : {};
    const have = {};
    for (const id of ids)
      for (const s of SHAPES) {
        const f = all[id]?.[s];
        if (f) meta ? ((have[id] ??= {})[s] = { sec: Number(f.sec) || null, cover: !!f.cover }) : (have[id] ??= []).push(s);
      }
    return json(have, 200, { 'cache-control': 'public, max-age=30, s-maxage=60' });
  }

  if (path === INDEX) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'method' }, 405);
    const text = await indexText(env, url.origin);
    return new Response(request.method === 'HEAD' ? null : text, { headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=60, s-maxage=120' } });
  }

  const pod = path.match(POD);
  const m = path.match(KEY);
  if (!m && !pod) return json({ error: 'not found' }, 404);
  const type = TYPES[path.split('.').pop()];

  if (request.method === 'GET' || request.method === 'HEAD') {
    const cache = caches.default;
    const range = request.headers.get('range');
    if (!range && request.method === 'GET') {
      const hit = await cache.match(request);
      if (hit) return hit;
    }
    const obj = await env.MEDIA.get(path, range ? { range: request.headers } : {});
    if (!obj) return json({ error: 'not found' }, 404, { 'cache-control': 'public, max-age=30' });
    const headers = new Headers({
      'content-type': type,
      'accept-ranges': 'bytes',
      etag: obj.httpEtag,
      // A film may be replaced by a better one (the runner's): an hour at the edge, revalidated after.
      'cache-control': 'public, max-age=600, s-maxage=3600',
      'access-control-allow-origin': '*',
      'x-made-by': obj.customMetadata?.by ?? 'unknown',
    });
    if (range && obj.range) {
      const { offset = 0, length = obj.size - offset } = obj.range;
      headers.set('content-range', `bytes ${offset}-${offset + length - 1}/${obj.size}`);
      headers.set('content-length', String(length));
      return new Response(request.method === 'HEAD' ? null : obj.body, { status: 206, headers });
    }
    headers.set('content-length', String(obj.size));
    const res = new Response(request.method === 'HEAD' ? null : obj.body, { headers });
    if (request.method === 'GET') ctx.waitUntil(cache.put(request, res.clone()).catch(() => {}));
    return res;
  }

  if (request.method === 'DELETE') {
    if (!owner) return json({ error: 'forbidden' }, 403);
    // A film goes with its cover.
    await env.MEDIA.delete(m?.[3] === 'mp4' ? [path, path.replace(/\.mp4$/, '.jpg')] : path);
    if (m) await reindex(env, (all) => {
      if (m[3] === 'mp4') delete all[m[1]]?.[m[2]];
      else if (all[m[1]]?.[m[2]]) all[m[1]][m[2]].cover = false;
      if (all[m[1]] && !Object.keys(all[m[1]]).length) delete all[m[1]];
    }, url.origin);
    return json({ ok: true });
  }

  if ((request.method === 'POST' || request.method === 'PUT') && pod) {
    if (!owner) return json({ error: 'forbidden' }, 403);
    const body = new Uint8Array(await request.arrayBuffer());
    if (!body.length || body.length > 80 * 1024 * 1024) return json({ error: 'size' }, 413);
    await env.MEDIA.put(path, body, { httpMetadata: { contentType: type }, customMetadata: { by: 'runner', at: new Date().toISOString() } });
    await caches.default.delete(new Request(`${url.origin}/media/${path}`)).catch(() => {});
    return json({ ok: true, url: `/media/${path}` }, 201);
  }

  if ((request.method === 'POST' || request.method === 'PUT') && m[3] === 'jpg') {
    const size = Number(request.headers.get('content-length') ?? 0);
    if (!size || size > COVER_MAX) return json({ error: 'size' }, 413);
    if (!/^image\/jpeg\b/.test(request.headers.get('content-type') ?? '')) return json({ error: 'type' }, 415);
    // Only a published film's cover, and a reader's only where none is there yet.
    if (!(await env.MEDIA.head(`films/${m[1]}-${m[2]}.mp4`))) return json({ error: 'no such film' }, 404);
    if (!owner) {
      if (await env.MEDIA.head(path)) return json({ error: 'exists' }, 409);
      if (configured() && (await limited(request, ['cover', 6, 3600]).catch(() => false))) return json({ error: 'slow down' }, 429);
    }
    const body = new Uint8Array(await request.arrayBuffer());
    if (body.length !== size || body[0] !== 0xff || body[1] !== 0xd8) return json({ error: 'not a jpeg' }, 415);
    await env.MEDIA.put(path, body, { httpMetadata: { contentType: 'image/jpeg' }, customMetadata: { by: owner ? 'runner' : 'reader', at: new Date().toISOString() } });
    await caches.default.delete(new Request(`${url.origin}/media/${path}`)).catch(() => {});
    await reindex(env, (all) => all[m[1]]?.[m[2]] && (all[m[1]][m[2]].cover = true), url.origin);
    return json({ ok: true, url: `/media/${path}` }, 201);
  }

  if (request.method === 'POST' || request.method === 'PUT') {
    const size = Number(request.headers.get('content-length') ?? 0);
    if (!size || size > MAX) return json({ error: 'size' }, 413);
    if (!/^video\/mp4\b/.test(request.headers.get('content-type') ?? '')) return json({ error: 'type' }, 415);
    // A story the site has.
    const card = await fetch(`${url.origin}/p/${m[1]}/card.json`);
    if (!card.ok) return json({ error: 'no such story' }, 404);
    if (!owner) {
      if (await env.MEDIA.head(path)) return json({ error: 'exists' }, 409);
      if (configured() && (await limited(request, ['film', 4, 3600], ['film-day', 12, 86400]).catch(() => false))) return json({ error: 'slow down' }, 429);
    }
    const body = new Uint8Array(await request.arrayBuffer());
    if (body.length !== size || body.length < 1024) return json({ error: 'size' }, 400);
    // An MP4 starts with its `ftyp` box.
    if (String.fromCharCode(...body.subarray(4, 8)) !== 'ftyp') return json({ error: 'not an mp4' }, 415);
    const at = new Date().toISOString();
    const sec = Number(request.headers.get('x-seconds')) > 0 ? Math.round(Number(request.headers.get('x-seconds')) * 10) / 10 : null;
    await env.MEDIA.put(path, body, {
      httpMetadata: { contentType: 'video/mp4' },
      customMetadata: { by: owner ? request.headers.get('x-made-by') || 'runner' : 'reader', at, ...(sec && { sec: String(sec) }) },
    });
    await caches.default.delete(new Request(`${url.origin}/media/${path}`)).catch(() => {});
    // A replaced film's old cover no longer matches it: kept only if the uploader sends a new one.
    await reindex(env, (all) => ((all[m[1]] ??= {})[m[2]] = { sec, at, cover: !!all[m[1]]?.[m[2]]?.cover && !owner }), url.origin);
    return json({ ok: true, url: `/media/${path}` }, 201);
  }
  return json({ error: 'method' }, 405);
}
