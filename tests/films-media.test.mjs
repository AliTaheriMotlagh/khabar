// functions/media/[[path]].js (the public films in R2) against an in-memory bucket: publishing, the cover, the index
// the build reads (src/lib/films.ts), deleting. node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
const MEDIA = {
  async head(k) {
    const o = store.get(k);
    return o ? { size: o.body.length, customMetadata: o.meta, httpEtag: '"e"' } : null;
  },
  async get(k) {
    const o = store.get(k);
    if (!o) return null;
    return { size: o.body.length, customMetadata: o.meta, httpEtag: '"e"', body: o.body, json: async () => JSON.parse(new TextDecoder().decode(o.body)) };
  },
  async put(k, body, opts = {}) {
    store.set(k, { body: typeof body === 'string' ? new TextEncoder().encode(body) : body, meta: opts.customMetadata ?? {}, uploaded: new Date() });
  },
  async list() {
    return { truncated: false, objects: [...store].map(([key, o]) => ({ key, size: o.body.length, customMetadata: o.meta, uploaded: o.uploaded })) };
  },
  async delete(keys) {
    for (const k of [keys].flat()) store.delete(k);
  },
};
globalThis.caches = { default: { match: async () => undefined, put: async () => {}, delete: async () => true } };
globalThis.fetch = async (u) => (String(u).endsWith('/p/7/card.json') ? new Response('{}') : new Response('no', { status: 404 }));
const { onRequest } = await import('../functions/media/[[path]].js');
const call = (path, init = {}) => onRequest({ request: new Request(`https://site.test/media/${path}`, init), env: { MEDIA, MEDIA_KEY: 'key' }, waitUntil() {} });
const mp4 = () => {
  const b = new Uint8Array(4096);
  b.set([0, 0, 0, 24, 102, 116, 121, 112], 0); // …ftyp
  return b;
};
const jpg = () => {
  const b = new Uint8Array(2048);
  b.set([0xff, 0xd8], 0);
  return b;
};

test('films: a reader publishes once, with its cover and length; the index lists it; the owner deletes it', async () => {
  let res = await call('films/7-v.mp4', { method: 'POST', headers: { 'content-type': 'video/mp4', 'content-length': '4096', 'x-seconds': '74.26' }, body: mp4() });
  assert.equal(res.status, 201);
  res = await call('films/7-v.mp4', { method: 'POST', headers: { 'content-type': 'video/mp4', 'content-length': '4096' }, body: mp4() });
  assert.equal(res.status, 409, 'first wins');
  res = await call('films/8-v.mp4', { method: 'POST', headers: { 'content-type': 'video/mp4', 'content-length': '4096' }, body: mp4() });
  assert.equal(res.status, 404, 'a story the site has');
  res = await call('films/7-v.mp4', { method: 'POST', headers: { 'content-type': 'video/mp4', 'content-length': '2048' }, body: new Uint8Array(2048) });
  assert.equal(res.status, 409);
  res = await call('films/7-v.jpg', { method: 'POST', headers: { 'content-type': 'image/jpeg', 'content-length': '2048' }, body: jpg() });
  assert.equal(res.status, 201);
  let index = await (await call('films/index.json')).json();
  assert.equal(index['7'].v.sec, 74.3);
  assert.equal(index['7'].v.cover, true);
  assert.match(index['7'].v.at, /^\d{4}-\d\d-\d\dT/);
  assert.deepEqual(await (await call('films/?ids=7,8')).json(), { 7: ['v'] });
  assert.equal((await call('films/7-v.mp4', { method: 'DELETE' })).status, 403);
  assert.equal((await call('films/7-v.mp4', { method: 'DELETE', headers: { 'x-media-key': 'key' } })).status, 200);
  index = await (await call('films/index.json')).json();
  assert.deepEqual(index, {});
  assert.equal((await call('films/index.json', { method: 'POST', body: '{}' })).status, 405, 'the index is never written from outside');
});

test('prune: the oldest films go until the bucket is under the budget; podcasts stay; the index is rebuilt', async () => {
  store.clear();
  const put = (k, n, at) => store.set(k, { body: new Uint8Array(n), meta: at ? { by: 'runner', at, sec: '60' } : {}, uploaded: new Date() });
  const MB = 1e6;
  put('films/1-h.mp4', 300 * MB, '2026-12-01T00:00:00Z');
  put('films/1-h.jpg', 1 * MB);
  put('films/2-h.mp4', 300 * MB, '2026-12-02T00:00:00Z');
  put('films/3-v.mp4', 300 * MB, '2026-12-03T00:00:00Z');
  put('films/3-v.jpg', 1 * MB);
  put('films/9-s.jpg', 1 * MB); // a cover whose film is gone
  put('podcast/2026-12-01.mp3', 200 * MB);
  const key = { method: 'POST', headers: { 'x-media-key': 'key' } };
  assert.equal((await call('prune', { method: 'POST' })).status, 403);
  assert.equal((await call('prune')).status, 405);
  let r = await (await call('prune?gb=0.6&dry=1', key)).json();
  assert.deepEqual(r.deleted, ['9-s (cover only)', '1-h', '2-h']);
  assert.ok(store.has('films/1-h.mp4'), 'a dry run deletes nothing');
  r = await (await call('prune?gb=0.6', key)).json();
  assert.ok(r.afterGB <= 0.6);
  assert.deepEqual([...store.keys()].sort(), ['films/3-v.jpg', 'films/3-v.mp4', 'films/index.json', 'podcast/2026-12-01.mp3']);
  const index = await (await call('films/index.json')).json();
  assert.deepEqual(index, { 3: { v: { sec: 60, at: '2026-12-03T00:00:00Z', cover: true } } });
  assert.deepEqual(await (await call('films/?ids=1,3&meta=1')).json(), { 3: { v: { sec: 60, cover: true } } });
  r = await (await call('prune', key)).json();
  assert.deepEqual(r.deleted, [], 'under the default 8 GB nothing goes');
});
