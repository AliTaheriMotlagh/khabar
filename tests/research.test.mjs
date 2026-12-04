// «بررسی بیشتر» (src/lib/research.ts): search addresses, the question an assistant gets, what counts as a finding.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ASKS, ASSISTANTS, ENGINES, GROUPS, askPrompt, assistantUrl, compact, faQuery, hasFindings, searchUrl } from '../src/lib/research.ts';

test('every engine is https, has a {q} slot and a known group; ids are unique', () => {
  const ids = new Set();
  for (const e of ENGINES) {
    assert.match(e.url, /^https:\/\/[^/]+\/.*\{q\}/, e.id);
    assert.ok(GROUPS[e.group], e.id);
    assert.ok(!ids.has(e.id), e.id);
    ids.add(e.id);
  }
  for (const a of ASSISTANTS) assert.match(a.url, /^https:\/\/.*\{q\}$/, a.id);
});

test('searchUrl encodes the query, Persian included', () => {
  const g = ENGINES.find((e) => e.id === 'google');
  assert.equal(searchUrl(g, ' GPT-6 & o5 '), 'https://www.google.com/search?q=GPT-6%20%26%20o5');
  assert.equal(searchUrl(ENGINES.find((e) => e.id === 'wikipedia'), 'آنتروپیک'), `https://fa.wikipedia.org/w/index.php?search=${encodeURIComponent('آنتروپیک')}`);
});

test('askPrompt: the ask, the story, its links; short when it repeats the title; capped', () => {
  const p = askPrompt(ASKS[0].ask, { title: 'تیتر', short: 'تیتر', source: 'https://x.com/a/status/1', href: 'https://blog.remixt.app/p/1/' });
  assert.ok(p.startsWith(ASKS[0].ask));
  assert.match(p, /خبر: تیتر\nمنبع اصلی: https:\/\/x\.com\/a\/status\/1\nمتن خبر: https:\/\/blog\.remixt\.app\/p\/1\//);
  assert.ok(p.endsWith('منبعش را بگو.'));
  assert.ok(askPrompt('x', { title: 'ت'.repeat(3000) }).length <= 1500);
  assert.ok(assistantUrl(ASSISTANTS[0], p).length < 2000);
});

test('hasFindings: only what the runner found counts', () => {
  assert.equal(hasFindings(null), false);
  assert.equal(hasFindings({ q: 'x', coverage: [], brief: { failed: true } }), false);
  assert.equal(hasFindings({ wiki: [{ name: 'a', lang: 'fa', title: 'a', url: 'u', text: 't' }] }), true);
  assert.equal(hasFindings({ brief: { background: 'پیشینه' } }), true);
});

test('compact counts in Persian', () => {
  assert.equal(compact(950), '۹۵۰');
  assert.equal(compact(12_300), '۱۲٫۳ هزار');
  assert.equal(compact(2_500_000), '۲٫۵ میلیون');
});

test('the lead is left out when it is the headline again; faQuery keeps the first words', () => {
  const t = 'گوگل امروز از «MedGemma 2» رونمایی کرده که پیشرفته‌ترین مدل است';
  assert.equal(askPrompt('x', { title: t, short: `${t}. و ادامه` }).split('\n').length, 5);
  assert.match(askPrompt('x', { title: 'تیتر کوتاه', short: 'یک جمله‌ی دیگر' }), /یک جمله‌ی دیگر/);
  assert.equal(faQuery(t), 'گوگل امروز از MedGemma 2 رونمایی کرده که پیشرفته‌ترین');
});
