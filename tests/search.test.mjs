import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Index, closest, distance, mark, snippet, stem, tokens } from '../src/lib/search.ts';

const NOW = Date.parse('2026-12-23T00:00:00Z');
const day = 864e5;
const docs = [
  { id: 1, title: 'OpenAI launches GPT-6.2 for developers', names: 'OpenAI', by: 'OpenAI', body: 'The new model writes code. It is open source.', at: NOW - day },
  { id: 2, title: 'DeepSeek releases a mixture of experts model', names: 'DeepSeek', body: 'Pricing starts low. OpenAI was not named.', at: NOW - 40 * day },
  { id: 3, title: 'NVIDIA H100 prices fall', names: 'NVIDIA', body: 'Café owners bought chips. An MoE model ran on it.', at: NOW - 3 * day },
  { id: 4, title: 'Anthropic publishes safety research', names: 'Anthropic', body: 'It tests agents in storage systems against the U.S. rules.', at: NOW - 200 * day },
  { id: 5, title: 'Anthropic raises money', names: 'Anthropic', body: 'A round of funding.', at: NOW - 2 * day },
];
const ix = new Index([['mixture of experts', 'MoE'], ['open source', 'OSS']]);
docs.forEach((d) => ix.add(d));
const ids = (q, o = {}) => ix.search(q, { now: NOW, typing: false, ...o }).results.map((r) => r.id);

test('one spelling for a name however it is written', () => {
  for (const q of ['gpt-6.2', 'GPT 6.2', 'gpt6.2', 'gpt‑6.2']) assert.deepEqual(ids(q), [1], q);
  assert.deepEqual(ids('h100'), [3]);
  assert.deepEqual(ids('deep seek'), [2]);
  assert.deepEqual(ids('opensource'), [1]);
  assert.deepEqual(ids('cafe'), [3]);
  assert.deepEqual(ids('U.S. rules'), [4]);
});
test('word forms', () => {
  assert.equal(stem('launches'), stem('launched'));
  assert.equal(stem('prices'), stem('pricing'));
  assert.equal(stem('stopped'), stem('stop'));
  assert.deepEqual(ids('launched'), [1]);
  assert.deepEqual(ids('price').sort(), [2, 3]);
});
test('every word counts, stop words do not', () => {
  assert.deepEqual(ids('what is the safety research of anthropic'), [4]);
  assert.equal(ids('openai')[0], 1); // the headline before a mention
  assert.equal(ids('anthropic')[0], 5); // the newer one
});
test('phrases and words left out', () => {
  assert.deepEqual(ids('"safety research"'), [4]);
  assert.deepEqual(ids('"research safety"'), []);
  assert.deepEqual(ids('anthropic -safety'), [5]);
  assert.deepEqual(ids('anthropic -"safety research"'), [5]);
  assert.deepEqual(ids('"unclosed quote'), []);
});
test('names for the same thing', () => {
  assert.deepEqual(ids('moe').sort(), [2, 3]);
  assert.deepEqual(ids('mixture of experts').sort(), [2, 3]);
});
test('typing and slips', () => {
  assert.deepEqual(ids('nvid', { typing: true }), [3]);
  assert.deepEqual(ids('rag', { typing: true }), []); // never inside «storage»
  const r = ix.search('antropic safety', { now: NOW, typing: false });
  assert.equal(r.fixed, 'anthropic safety');
  assert.deepEqual(r.results.map((x) => x.id), [4]);
  assert.equal(ix.search('gpt 7.9', { now: NOW, typing: false }).fixed, null); // numbers aren't guessed
});
test('nothing has all the words: the nearest, and it says so', () => {
  const r = ix.search('nvidia bananas', { now: NOW, typing: false });
  assert.ok(r.partial);
  assert.deepEqual(r.results.map((x) => x.id), [3]);
  for (const q of ['', '   ', '""', '-', '!!!', 'بیبیسی']) assert.deepEqual(ix.search(q).results, [], q);
});
test('text that arrives later', () => {
  const late = new Index();
  late.add({ id: 9, title: 'A title', at: NOW });
  assert.equal(late.search('zebra').results.length, 0);
  late.text(9, 'zebra crossing');
  late.text(9, 'zebra crossing');
  assert.equal(late.search('zebra').results.length, 1);
});
test('marks and passages', () => {
  const lit = new Set(['gpt', '6.2']);
  assert.deepEqual(mark('The GPT-6.2 model', lit), [{ text: 'The ', hit: false }, { text: 'GPT-6.2', hit: true }, { text: ' model', hit: false }]);
  const long = `${'filler words here '.repeat(30)}the GPT-6.2 model arrives${' and more text'.repeat(30)}`;
  const s = snippet(long, lit);
  const text = s.map((p) => p.text).join('');
  assert.ok(text.length <= 184 && text.startsWith('…') && text.endsWith('…') && s.some((p) => p.hit));
  assert.equal(mark('plain', new Set()).length, 1);
});
test('the nearest name', () => {
  assert.equal(distance('ab', 'ba'), 1);
  assert.equal(closest('quantisation', ['Token', 'Quantization']), 1);
  assert.equal(closest('xyz', ['Token']), -1);
  assert.equal(tokens("OpenAI's 1,000 GPUs").map((t) => t.raw).join(' '), 'openai 1000 gpus');
});
