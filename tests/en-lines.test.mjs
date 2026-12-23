// What «Listen» says on the English edition (src/lib/en-lines.ts): a source's text in words a voice can read, with the way
// back to the page's own text, and which parts of a story are read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enHeadline, enLine, enSentences, enStoryLines, speakable } from '../src/lib/en-lines.ts';
import { afterHeadline, headlineEnd, sayOf, shownAt, storyLines } from '../src/lib/lines.ts';

test('en-lines: marks a voice stumbles over become words', () => {
  const said = (t, lang) => speakable(t, lang).say;
  assert.equal(said('🚀 New model from #OpenAI and @sama ($MSFT)!'), 'New model from OpenAI and sama (MSFT)!');
  assert.equal(said('It raised $5B (from $1.2 billion) and costs $20 a month'), 'It raised 5 billion dollars (from 1.2 billion dollars) and costs 20 dollars a month');
  assert.equal(said('$1 or $3.50 or €200M or US$1T'), '1 dollar or $3.50 or 200 million euros or 1 trillion dollars');
  assert.equal(said('$20/mo, 100 tokens/s, $10-15 billion, $5M–$10M'), '20 dollars per month, 100 tokens per second, 10 to 15 billion dollars, 5 million to 10 million dollars');
  assert.equal(said('~50% faster, up 5% → 10%'), 'about 50% faster, up 5% to 10%');
  assert.equal(said('Prompt → plan → code'), 'Prompt, plan, code');
  assert.equal(said('It is >90% there, <10ms away'), 'It is more than 90% there, less than 10ms away');
  assert.equal(said('> quoted words'), 'quoted words');
  assert.equal(said('• first point'), 'first point');
  assert.equal(said('- 3 things'), '3 things');
  assert.equal(said('w/ tools, w/o tools'), 'with tools, without tools');
  assert.equal(said('𝗡𝗲𝘄 𝗺𝗼𝗱𝗲𝗹 is **here** `now`'), 'New model is here now');
  assert.equal(said('Read more at openai.com/index/gpt-6. Bye'), 'Read more at openai.com. Bye');
  assert.equal(said('OpenAI | The blog'), 'OpenAI, The blog');
  assert.equal(said('#1 on the arena 🥇🇺🇸'), 'number 1 on the arena');
  assert.equal(said('➤ Speed ↑ 12%, cost ↓$3 ↓'), 'Speed up 12%, cost down 3 dollars');
  // What voices read well already stays as it is.
  for (const same of ['GPT-6.2 scores 71.3% on SWE-bench Pro.', 'C# and F# and a@b.com', 'AI/ML and/or R&D', 'a 3-5x speed-up', 'Plain text.', 'He said "yes" (twice).'])
    assert.deepEqual(speakable(same), { say: same, map: [] }, same);
  // Another language's text: marks go, no English words come in.
  assert.equal(said('🚀 #KI kostet $5B → jetzt ~50%', 'de'), 'KI kostet $5B, jetzt ~50%');
});

test('en-lines: every said word leads back to the shown one', () => {
  const l = enLine(1, 1, 'Big: 🚀 #OpenAI raised ~$5B from   Reuters today');
  assert.equal(l.text, 'Big: 🚀 #OpenAI raised ~$5B from Reuters today', 'spaces as the page is read');
  assert.equal(sayOf(l), 'Big: OpenAI raised about 5 billion dollars from Reuters today');
  for (const w of ['Big', 'OpenAI', 'raised', 'from', 'Reuters', 'today']) assert.equal(shownAt(l, sayOf(l).indexOf(w)), l.text.indexOf(w), w);
  const inMoney = shownAt(l, sayOf(l).indexOf('billion'));
  assert.ok(inMoney >= l.text.indexOf('$5B') && inMoney <= l.text.indexOf('$5B') + 3);
  // Words said first that aren't on the page: at its start.
  const q = enLine(1, 2, 'We did #it', 'en', 'Ann wrote: ');
  assert.equal(sayOf(q), 'Ann wrote: We did it');
  assert.equal(shownAt(q, 3), 0);
  assert.equal(shownAt(q, sayOf(q).indexOf('did')), 'We did #it'.indexOf('did'));
  assert.equal(shownAt(q, sayOf(q).lastIndexOf('it')), 'We did #it'.indexOf('it'));
  assert.deepEqual(enLine(3, 0, 'Plain'), { text: 'Plain', post: 3, i: 0, lang: 'en' });
});

test('en-lines: a headline the text starts with is not read twice', () => {
  const t = { title: 'OpenAI ships GPT-7', paragraphs: ['🚀 OpenAI ships gpt-7! It is fast.', 'Second.'], quote: null };
  assert.deepEqual(enStoryLines(1, t).map((l) => l.i), [1, 2], 'on its page: the text has it');
  assert.deepEqual(enStoryLines(1, t, 'all', t.title).map((l) => [l.i, l.text]), [[1, 'It is fast.'], [2, 'Second.']], 'in a queue: said, so the rest');
  const other = { title: 'A new model is out', paragraphs: ['OpenAI ships GPT-7.', 'Second.'], quote: { by: 'Ann (@ann)', text: 'Wow' } };
  assert.deepEqual(enStoryLines(1, other).map((l) => l.i), [0, 1, 2, 3]);
  assert.equal(sayOf(enStoryLines(1, other).at(-1)), 'Ann wrote: Wow');
  assert.deepEqual(enStoryLines(1, other, 'all', other.title).map((l) => l.i), [1, 2, 3]);
  assert.deepEqual(enStoryLines(1, other, 'title').map((l) => l.i), [0]);
  assert.deepEqual(enStoryLines(1, other, 'lead').map((l) => l.i), [0, 1]);
  assert.deepEqual(enStoryLines(1, other, 'title', other.title), []);
  assert.deepEqual(enStoryLines(1, other, 'lead', other.title).map((l) => l.i), [1]);
  // The whole text is the headline: nothing is left for a queue; the page reads it once.
  const only = { title: 'A tweet of a few words', paragraphs: ['A tweet of a few words.'] };
  assert.deepEqual(enStoryLines(1, only).map((l) => l.i), [1]);
  assert.deepEqual(enStoryLines(1, only, 'all', only.title), []);
  assert.deepEqual(enStoryLines(1, { title: 'Only a title here', paragraphs: [] }).map((l) => l.i), [0]);
});

test('en-lines: a headline cut short is said to the end of its sentence', () => {
  const paragraphs = ['Nvidia chips were found in drones used to attack U.S. forces, as smuggling concerns rise. A second sentence.', 'More.'];
  const t = { title: 'Nvidia chips were found in drones used to attack U.S. forces, as…', paragraphs };
  assert.equal(enHeadline(t), 'Nvidia chips were found in drones used to attack U.S. forces, as smuggling concerns rise.');
  assert.deepEqual(enStoryLines(1, t, 'all', enHeadline(t)).map((l) => l.text), ['A second sentence.', 'More.']);
  assert.equal(enHeadline({ title: 'Whole', paragraphs }), 'Whole');
  assert.equal(enHeadline({ title: 'Not in the text at all…', paragraphs }), 'Not in the text at all');
});

test('lines: headlineEnd by letters only; a queue\'s Persian story without its repeated headline', () => {
  assert.deepEqual(headlineEnd(['Hello, World! Again'], 'hello world'), [0, 14]);
  assert.deepEqual(headlineEnd(['Hello', 'world. Again'], 'Hello world…'), [1, 7]);
  assert.deepEqual(headlineEnd(['Hello world.'], 'Hello world'), [1, 0]);
  assert.equal(headlineEnd(['Hello worldwide'], 'Hello world'), null, 'not inside a word');
  assert.equal(headlineEnd(['Something else'], 'Hello world'), null);
  const lex = { NVIDIA: 'انویدیا' };
  const title = 'شرکت NVIDIA مدل تازه‌ای داد';
  const lines = storyLines(9, title, ['شرکت NVIDIA مدل تازه‌ای داد. این مدل از NVIDIA روی گوشی اجرا می‌شود و خیلی سبک است.', 'بند دوم'], false, lex);
  const rest = afterHeadline(lines, title);
  assert.equal(rest[0].text, 'این مدل از NVIDIA روی گوشی اجرا می‌شود و خیلی سبک است.');
  assert.equal(sayOf(rest[0]), 'این مدل از انویدیا روی گوشی اجرا می‌شود و خیلی سبک است.');
  assert.equal(shownAt(rest[0], sayOf(rest[0]).indexOf('روی')), rest[0].text.indexOf('روی'));
  assert.equal(rest.length, 2);
  assert.equal(afterHeadline(lines, 'تیتر دیگری از مدل'), lines);
});

test('en-lines: sentences a voice says in one go', () => {
  assert.deepEqual(enSentences('GPT-6.2 beats 4.5 by 3.5 points today. The U.S. team said so to Reuters. It is at v2.1 now for everyone.'), [
    'GPT-6.2 beats 4.5 by 3.5 points today.',
    'The U.S. team said so to Reuters.',
    'It is at v2.1 now for everyone.',
  ]);
  assert.deepEqual(enSentences('Read it on openai.com and tell us what you think of it.'), ['Read it on openai.com and tell us what you think of it.']);
  const long = `${'word '.repeat(30)}, ${'more '.repeat(30)}, ${'last '.repeat(20)}.`;
  assert.ok(enSentences(long).every((s) => s.length <= 260));
  for (const t of ['One. Two! Three? Four… done', long]) {
    const at = [];
    const said = t.replace(/\s+/g, ' ').trim();
    let from = 0;
    for (const s of enSentences(t)) at.push((from = said.indexOf(s, from)));
    assert.ok(at.every((n) => n >= 0), 'each piece is found in the paragraph (word timings count from there)');
  }
});
