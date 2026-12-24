// Is a person here, and what is one visit (src/lib/visit.ts): node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { VISIT_GAP, ageOf, chartTop, isRobotAgent, marksOf, nextPage, readToEnd, signOfPerson } from '../src/lib/visit.ts';

const ev = (type, o = {}) => ({ type, isTrusted: true, ...o });

test('a person\'s sign: a touch, a key, the wheel, the mouse really moving', () => {
  for (const t of ['pointerdown', 'touchstart', 'keydown', 'wheel']) assert.equal(signOfPerson()(ev(t)), true, t);
  assert.equal(signOfPerson()(ev('scroll')), false, 'a script scrolls too');
  assert.equal(signOfPerson()({ type: 'pointerdown', isTrusted: false }), false, 'made by a script');
  const mouse = signOfPerson();
  const at = (x, y) => ev('pointermove', { pointerType: 'mouse', clientX: x, clientY: y });
  assert.equal(mouse(at(10, 10)), false, 'where the pointer rested');
  assert.equal(mouse(at(10, 11)), false);
  assert.equal(mouse(at(14, 12)), true);
  assert.equal(signOfPerson()(ev('pointermove', { pointerType: 'touch' })), true);
});

test('a visit: pages less than 30 minutes apart; told once each', () => {
  const t = 1_800_000_000_000;
  let v = nextPage(null, t, '/', 'telegram');
  assert.deepEqual(marksOf(v), { s: true, said: 1 });
  v = { ...v, said: 1 };
  v = nextPage(v, t + 60_000, '/', 'direct');
  assert.equal(v.n, 1, 'a reload is not another page');
  assert.deepEqual(marksOf(v), { said: 1 });
  v = nextPage(v, t + 120_000, '/p/1/', 'internal');
  assert.deepEqual(marksOf(v), { n: 2, said: 2 });
  assert.deepEqual([v.ref, v.land], ['telegram', '/'], 'where the visit began, not the last page');
  v = { ...v, said: 2 };
  for (const p of ['/p/2/', '/p/3/']) v = nextPage(v, v.at + 1000, p, '');
  assert.deepEqual(marksOf(v), { said: 2 });
  v = nextPage(v, v.at + 1000, '/p/4/', '');
  assert.deepEqual(marksOf(v), { n: 5, said: 5 });
  v = { ...v, said: 5 };
  assert.deepEqual(marksOf(nextPage(v, v.at + 1000, '/p/5/', '')), { said: 5 });
  assert.equal(marksOf(nextPage(v, v.at + VISIT_GAP + 1, '/p/6/', 'google')).s, true, 'back after a while: a new visit');
});

test('a first page left before anybody was seen: the visit is told with the second', () => {
  const a = nextPage(null, 1e12, '/', 'google');
  const b = nextPage(a, 1e12 + 5000, '/p/1/', 'internal');
  assert.deepEqual(marksOf(b), { s: true, n: 2, said: 2 });
  assert.equal(b.ref, 'google');
});

test('a broken note on the device starts a new visit', () => {
  for (const bad of [null, {}, { at: 'x' }, { at: 9e15, n: 3, said: 5 }]) assert.equal(nextPage(bad, 1e12, '/', '').said, 0);
});

test('how long a reader has been coming', () => {
  const now = 1_800_000_000_000;
  assert.equal(ageOf({ since: now }, now), 'new');
  assert.equal(ageOf({ since: now - 9 * 864e5 }, now), 'new', 'never counted before: still the first time');
  assert.equal(ageOf({ since: now - 2 * 864e5, counted: true }, now), 'recent');
  assert.equal(ageOf({ since: now - 9 * 864e5, counted: true }, now), 'old');
  assert.equal(ageOf({}, now), 'back', 'a reader from before the date was kept');
});

test('a story read to its end takes its time', () => {
  assert.equal(readToEnd(true, 40, 2), true);
  assert.equal(readToEnd(true, 10, 2), false, 'a jump to the comments');
  assert.equal(readToEnd(false, 400, 2), false);
  assert.equal(readToEnd(true, 4, 0.1), false);
});

test('robots by user agent in the page', () => {
  assert.equal(isRobotAgent('Mozilla/5.0 (compatible; DataForSeoBot/1.0)'), true);
  assert.equal(isRobotAgent('Mozilla/5.0 HeadlessChrome/131.0.0.0'), true);
  assert.equal(isRobotAgent('Mozilla/5.0 (Linux; Android 13; CUBOT X70) Chrome/120.0 Mobile'), false);
  assert.equal(isRobotAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Safari/604.1'), false);
});

test('the notes kept on the device are this script\'s alone', () => {
  const files = fs.readdirSync('src/scripts').filter((f) => f.endsWith('.ts') && f !== 'visit.ts');
  const uses = (key) => files.filter((f) => new RegExp(`store\\.[gs]et(<[^(]*>)?\\('${key}'`).test(fs.readFileSync(`src/scripts/${f}`, 'utf8')));
  assert.deepEqual(uses('visit-now'), []);
  assert.deepEqual(uses('reader'), ['core.ts'], 'core.ts only notes when the guest id was made');
  assert.deepEqual(uses('owner'), ['admin.ts', 'audience.ts']);
});

test('a day counted with the bots in it never flattens the chart', () => {
  const old = [44, 34, 48, 35, 281, 1026].map((n) => ({ n, old: true }));
  assert.equal(chartTop([...old, { n: 10 }]), 72);
  assert.equal(chartTop([...old, { n: 90 }]), 90);
  assert.equal(chartTop([{ n: 0 }]), 1);
});
