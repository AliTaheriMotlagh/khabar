// Words explained in the news (src/lib/terms.ts) and the questions for an AI assistant on an episode (src/lib/lesson.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findTerms, normTerm, termIndex, termStem } from '../src/lib/terms.ts';
import { LESSON_ASKS, lessonPrompt } from '../src/lib/lesson.ts';

const T = [
  { term: 'مدل زبانی', def: 'a' },
  { term: 'مدل', def: 'b' },
  { term: 'ایجنت', def: 'c' },
  { term: 'پنجره زمینه', def: 'd' },
  { term: 'Fine-tuning', def: 'e', en: 'Fine-tuning' },
  { term: 'API', def: 'f' },
  { term: 'دو', def: 'two letters: never a term' },
];
const index = termIndex(T, (t) => [t.term, t.en]);

test('normTerm: case, half spaces, dashes and spaces are one', () => {
  assert.equal(normTerm('پنجره‌ی  زمینه'), normTerm('پنجره‌ی زمینه'));
  assert.equal(normTerm('Fine-Tuning'), 'fine tuning');
  assert.equal(termStem('ایجنت‌های'), 'ایجنت');
  assert.equal(termStem('ایجنت‌ها'), 'ایجنت');
  assert.equal(termStem('agents'), 'agent');
});

test('the longest term wins at a place, each term once, in order, as the text spells it', () => {
  const text = 'یک مدل زبانی تازه آمد. این مدل با ایجنت‌ها کار می‌کند و پنجره‌ی زمینه‌اش… نه؛ پنجره زمینه بزرگ است. ایجنت دیگری هم هست.';
  const hits = findTerms(text, index);
  assert.deepEqual(hits.map((h) => h.text), ['مدل زبانی', 'مدل', 'ایجنت‌ها', 'پنجره زمینه']);
  // The match is the text's own spelling at its place, so the page can find it again.
  for (const h of hits) assert.equal(text.slice(h.at, h.at + h.text.length), h.text);
});

test('whole words only; Latin terms in any case and spelling; two Persian letters are never a term', () => {
  assert.deepEqual(findTerms('APIها و fine tuning و دوست', index).map((h) => h.item.term), ['API', 'Fine-tuning']);
  assert.deepEqual(findTerms('مدلسازی', index), []);
  assert.deepEqual(findTerms('(API).', index).map((h) => h.text), ['API']);
});

test('lessonPrompt: the ask, both titles, the summary, the links; capped', () => {
  const p = lessonPrompt(LESSON_ASKS[0].ask, { title: '54. Math [Persian]', fa: 'ریاضی', summary: 'خلاصه', youtube: 'https://www.youtube.com/watch?v=x', href: 'https://blog.remixt.app/videos/x/' });
  assert.ok(p.startsWith(LESSON_ASKS[0].ask));
  assert.match(p, /ویدیو: 54\. Math \[Persian\]\nعنوان فارسی: ریاضی\nخلاصه: خلاصه\nیوتیوب: https:\/\/www\.youtube\.com\/watch\?v=x\nخلاصه و فصل‌ها: https:\/\/blog\.remixt\.app\/videos\/x\//);
  assert.ok(lessonPrompt('x', { title: 'ت'.repeat(3000), youtube: 'y' }).length <= 1500);
  assert.equal(new Set(LESSON_ASKS.map((a) => a.id)).size, LESSON_ASKS.length);
});
