// What the model added to a story page (PLAN.md P2), wired up on the device:
// - the quiz (src/components/Quiz.astro): one tap answers; a right first answer earns points (src/scripts/game.ts);
// - words explained (card.json `terms`, P2-5 + 2026-12-06): a dotted underline on their first use in the text, found at
//   runtime so the page's HTML stays lean; a tap opens a small card (the explanation, a simpler one with an everyday
//   comparison, the English form, a link to /glossary/), and «واژه‌های این خبر» lists them all under the story. How
//   much is explained is the reader's setting `terms` (more / normal / off). An English story explains its words in
//   English, from its own page («Words in this story», src/lib/glossary-en.ts);
// - «به زبان ساده» opened: counted for the owner's page.
import { $, $$, BASE, L, card, esc, fmtNum, isEn, store, track } from './core';
import { award } from './game';
import { wordAt } from '../lib/terms';

function quiz() {
  const box = $('[data-quiz]');
  if (!box) return;
  const id = box.dataset.quiz!;
  const answer = Number(box.dataset.answer);
  const msg = $('[data-quiz-msg]', box)!;
  const done = store.get<Record<string, number>>('quiz', {});
  const show = (picked: number) => {
    box.dataset.done = '';
    $$<HTMLButtonElement>('[data-opt]', box).forEach((b) => {
      const k = Number(b.dataset.opt);
      b.disabled = true;
      b.classList.toggle('right', k === answer);
      b.classList.toggle('wrong', k === picked && k !== answer);
    });
    msg.textContent = picked === answer ? 'درست است! 🎉' : 'نه؛ پاسخ درست سبز شده.';
  };
  if (done[id] !== undefined) return show(done[id]);
  box.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-opt]');
    if (!b || box.hasAttribute('data-done')) return;
    const picked = Number(b.dataset.opt);
    store.set('quiz', { ...store.get<Record<string, number>>('quiz', {}), [id]: picked });
    show(picked);
    if (picked === answer) {
      award('quiz');
      track('quiz-right');
    } else track('quiz-wrong');
  });
}

type CardTerm = [string, string, string?, string?, (0 | 1)?];
/** A word to explain: as the text writes it, the glossary's name for it (English pages), the explanation, the simple
 *  one with an everyday comparison, its English form (Persian pages) and its place in the glossary. */
type Word = { word: string; name: string; def: string; simple: string; en: string; href: string };
/** How much the reader wants explained (settings sheet «توضیح واژه‌ها»): more = every term, the simple explanation
 *  first, the list under the story open; normal = up to six, the most common words left out; off = nothing underlined. */
export type TermLevel = 'more' | 'normal' | 'off';
export const termLevel = (): TermLevel => {
  const v = store.get<{ terms?: string }>('settings', {}).terms;
  return v === 'more' || v === 'off' ? v : 'normal';
};
const NORMAL_MAX = 6;
const glossaryLink = (term: string) => `${BASE}/glossary/?q=${encodeURIComponent(term)}`;

/** One term's explanation. Persian: the simple one first for readers who asked for more, else a tap away. English:
 *  both at once (each is one short sentence), and the stories about it a tap away. */
function explain(w: Word, level: TermLevel): string {
  if (isEn())
    return `<b>${esc(w.name)}</b><p>${esc(w.def)}</p>${w.simple ? `<p class="term-simple">${esc(w.simple)}</p>` : ''}<p class="term-links"><a href="${esc(w.href)}">In the glossary</a><a href="${BASE}/en/search/?q=${encodeURIComponent(w.name)}">Stories about it</a></p>`;
  const link = `<a href="${esc(w.href)}">در واژه‌نامه</a>`;
  const head = `<b>${esc(w.name)}</b>${w.en ? ` <small dir="ltr" lang="en">${esc(w.en)}</small>` : ''}`;
  const easy = w.simple ? `<p class="term-simple"><span>به زبان ساده:</span> ${esc(w.simple)}</p>` : '';
  if (level === 'more') return `${head}${easy || `<p>${esc(w.def)}</p>`}${easy ? `<details class="term-more"><summary>تعریف دقیق‌تر</summary><p>${esc(w.def)}</p></details>` : ''}${link}`;
  return `${head}<p>${esc(w.def)}</p>${w.simple ? `<details class="term-more"><summary>ساده‌تر بگو</summary>${easy}</details>` : ''}${link}`;
}

// The card of the word that was tapped. It sits on the page itself, not in the paragraph: a voice reading the text
// (src/scripts/en-listen.ts) must not read it, and it stays on the screen whichever way the page runs.
let open: { card: HTMLElement; btn: HTMLElement } | null = null;
function closeCard(back = false) {
  if (!open) return;
  const { card, btn } = open;
  open = null;
  card.remove();
  btn.setAttribute('aria-expanded', 'false');
  if (back) btn.focus();
}
function showCard(btn: HTMLElement, w: Word) {
  const same = open?.btn === btn;
  closeCard();
  if (same) return;
  const card = document.createElement('div');
  card.className = 'term-card';
  card.tabIndex = -1;
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', L(`معنی ${w.name}`, `What “${w.name}” means`));
  card.innerHTML = explain(w, termLevel());
  document.body.append(card);
  const r = btn.getBoundingClientRect();
  const { offsetWidth: cw, offsetHeight: ch } = card;
  const x = document.dir === 'rtl' ? r.right - cw : r.left;
  // Under the word; above it when the bottom of the screen (its tab bar on a phone) is too close.
  const under = innerHeight - r.bottom > ch + 76 || r.top < ch + 76;
  card.style.left = `${Math.max(12, Math.min(x, document.documentElement.clientWidth - cw - 12)) + scrollX}px`;
  card.style.top = `${(under ? r.bottom + 8 : r.top - ch - 8) + scrollY}px`;
  open = { card, btn };
  btn.setAttribute('aria-expanded', 'true');
  // The card is at the end of the page: a Tab past either end of it goes back to the word, not out of the page.
  card.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const stops = $$('a, summary', card);
    const at = stops.indexOf(document.activeElement as HTMLElement);
    if (e.shiftKey ? at > 0 : at < stops.length - 1) return;
    e.preventDefault();
    closeCard(true);
  });
  card.focus({ preventScroll: true });
  track('term');
}
document.addEventListener('click', (e) => !(e.target as Element).closest('.term-card, .term') && closeCard());
document.addEventListener('keydown', (e) => e.key === 'Escape' && closeCard(true));
addEventListener('resize', () => closeCard());

// Where the words are underlined: the story's text, and the post it quotes on an English page.
const TEXT = '.article .prose, .article .en-quote p';
/** Back to the plain text (the reader changed how much is explained): the buttons become words again. */
function clearTerms() {
  closeCard();
  $$(TEXT).forEach((el) => {
    $$('.term', el).forEach((b) => b.replaceWith(document.createTextNode(b.textContent ?? '')));
    el.normalize();
  });
  if (!isEn()) $('.terms-box')?.remove();
}

/** The first use of each word in the story's text gets a button around it, in place (no spans in the built HTML). */
function underline(words: Word[]) {
  const texts = $$(TEXT);
  const left = new Map(words.map((w) => [w.word, w]));
  // As the text writes them; then, for a term the model spelled another way, in any case.
  for (const anyCase of [false, true]) {
    if (!left.size) break;
    const hits: { node: Text; at: number; w: Word }[] = [];
    for (const el of texts) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode() as Text | null; n && left.size; n = walker.nextNode() as Text | null) {
        if (n.parentElement?.closest('a, button')) continue;
        const taken: [number, number][] = [];
        for (const [word, w] of left) {
          const at = wordAt(n.data, word, anyCase);
          // Two terms on the same letters («open weights» and «weights»): the first of them keeps the place.
          if (at < 0 || taken.some(([a, b]) => at < b && at + word.length > a)) continue;
          taken.push([at, at + word.length]);
          hits.push({ node: n, at, w });
          left.delete(word);
        }
      }
    }
    // From the end of each node backwards, so earlier offsets stay right.
    hits.sort((a, b) => b.at - a.at);
    for (const { node, at, w } of hits) {
      const word = node.splitText(at);
      word.splitText(w.word.length);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'term';
      btn.setAttribute('aria-haspopup', 'dialog');
      btn.setAttribute('aria-expanded', 'false');
      btn.textContent = word.data;
      btn.addEventListener('click', (e) => (e.stopPropagation(), showCard(btn, w)));
      word.replaceWith(btn);
    }
  }
}

/** A Persian story's terms (its card.json): underlined, and listed under the story. */
function terms(all: CardTerm[]) {
  const level = termLevel();
  if (!all.length || level === 'off') return;
  // «معمولی»: the model's picks and the least common words, a few (a page full of underlines reads badly).
  const list = level === 'more' ? all : all.filter((t) => !t[4]).slice(0, NORMAL_MAX);
  if (!list.length) return;
  underline(list.map(([word, def, simple, en]) => ({ word, name: word, def, simple: simple ?? '', en: en ?? '', href: glossaryLink(word) })));
  wordList(list, level);
}

/** «واژه‌های این خبر»: every term under the story, to read before or after it (open for readers who asked for more). */
function wordList(list: CardTerm[], level: TermLevel) {
  const after = $('.article .simple') ?? $('.article .why') ?? $('.article .prose');
  if (!after || $('.terms-box')) return;
  const box = document.createElement('details');
  box.className = 'terms-box';
  box.dataset.pagefindIgnore = '';
  box.open = level === 'more';
  box.innerHTML = `<summary>واژه‌های این خبر <small>${list.length.toLocaleString('fa-IR')}</small></summary><dl>${list
    .map((t) => `<div><dt>${esc(t[0])}${t[3] ? ` <small dir="ltr" lang="en">${esc(t[3])}</small>` : ''}</dt><dd>${esc(level === 'more' && t[2] ? t[2] : t[1])}${t[2] && level !== 'more' ? `<span class="tb-simple">به زبان ساده: ${esc(t[2])}</span>` : ''}</dd></div>`)
    .join('')}</dl><p class="tb-foot"><a href="${BASE}/glossary/">واژه‌نامه‌ی کامل</a> · <button type="button" class="linklike" data-tb-settings>کمتر یا بیشتر توضیح بده</button></p>`;
  after.after(box);
  box.addEventListener('toggle', () => box.open && track('term'), { once: true });
  // The settings sheet opens from the header's button (its listener was bound at boot, before this list existed).
  box.querySelector('[data-tb-settings]')?.addEventListener('click', () => $<HTMLElement>('[data-open-settings]')?.click());
}

/** An English story has its words in the page («Words in this story», src/pages/en/p/[id].astro: no request, and there
 *  without a script): the ones this reader's setting shows are underlined in the text. */
function enTerms() {
  const box = $<HTMLDetailsElement>('[data-story-words]');
  if (!box) return;
  const level = termLevel();
  if (level === 'off') return;
  const rows = $$('[data-w]', box).filter((r) => level === 'more' || !r.hasAttribute('data-more'));
  $('[data-words-n]', box)!.textContent = fmtNum(rows.length);
  if (level === 'more') box.open = true;
  underline(rows.map((r) => ({ word: r.dataset.w!, name: $('dt', r)!.textContent!.trim(), def: $('dd', r)!.firstChild!.textContent!.trim(), simple: $('.tb-simple', r)?.textContent?.trim() ?? '', en: '', href: $<HTMLAnchorElement>('dt a', r)!.href })));
}

/** /glossary/ and /en/glossary/: filter as the reader types — any of a word's names, else its explanation — and by
 *  subject (the English one). `?q=` comes from a story's word card. */
function glossarySearch() {
  const form = $<HTMLFormElement>('[data-gl-search]');
  if (!form) return;
  form.hidden = false;
  const input = $<HTMLInputElement>('input', form)!;
  const count = $('[data-gl-count]', form)!;
  const none = $('[data-gl-none]');
  const cats = $('[data-gl-cats]');
  if (cats) cats.hidden = false;
  const rows = $$('.gl-list > div');
  const norm = (s: string) => s.toLowerCase().replace(/[\s\u200c_|-]+/g, ' ').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').trim();
  const text = rows.map((r) => ` ${norm(r.textContent ?? '')}`);
  const names = rows.map((r) => ` ${norm(`${$('dt', r)?.textContent ?? ''} ${r.dataset.names ?? ''}`)}`);
  let cat = '';
  const apply = () => {
    const q = norm(input.value);
    const words = q.split(' ');
    const inCat = (r: HTMLElement) => !cat || r.dataset.cat === cat;
    // The words named so (from the start of a word: «rag» isn't in «storage»), else named with it anywhere, else
    // explained with it: the first of these that finds any.
    const ways = [(i: number) => names[i].includes(` ${q}`), (i: number) => q.length > 2 && names[i].includes(q), (i: number) => words.every((w) => text[i].includes(` ${w}`))];
    const hit = q ? ways.find((way) => rows.some((r, i) => inCat(r) && way(i))) : () => true;
    let n = 0;
    rows.forEach((r, i) => {
      r.hidden = !hit || !inCat(r) || !hit(i);
      if (!r.hidden) n++;
    });
    $$('.gl-group').forEach((g) => (g.hidden = !$('.gl-list > div:not([hidden])', g)));
    $('.gl-letters')?.toggleAttribute('hidden', !!q || !!cat);
    $('[data-gl-intro]')?.toggleAttribute('hidden', !!q || !!cat);
    $$('[data-cat]', cats ?? form).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cat === cat)));
    count.textContent = !q && !cat ? '' : n ? L(`${n.toLocaleString('fa-IR')} واژه`, `${fmtNum(n)} ${n === 1 ? 'word' : 'words'}`) : L('پیدا نشد؛ واژه‌ی کوتاه‌تری را امتحان کنید', 'Not found');
    if (none) {
      none.hidden = !!n;
      if (!n) notHere(none, input.value.trim());
    }
    return q;
  };
  /** Nothing by that name (English): the closest word when it's only misspelled, and the news itself. */
  const notHere = (el: HTMLElement, typed: string) => {
    const news = `<a href="${BASE}/en/search/?q=${encodeURIComponent(typed)}">Search the news for “${esc(typed)}”</a>`;
    el.innerHTML = news;
    const each = rows.flatMap((r) => [$('dt', r)!.firstChild!.textContent!, ...(r.dataset.names ?? '').split('|')].filter(Boolean).map((n) => [n, r] as const));
    void import('../lib/search').then(({ closest }) => {
      const near = closest(typed, each.map(([n]) => n));
      if (near < 0 || norm(input.value) !== norm(typed)) return;
      const term = $('dt', each[near][1])!.firstChild!.textContent!.trim();
      el.innerHTML = `Did you mean <button type="button" class="linklike" data-gl-near>${esc(term)}</button>? ${news}`;
      $('[data-gl-near]', el)!.addEventListener('click', () => ((input.value = term), changed(), input.focus()));
    });
  };
  const changed = () => {
    apply();
    const to = new URLSearchParams({ ...(input.value.trim() && { q: input.value.trim() }), ...(cat && { cat }) }).toString();
    history.replaceState(null, '', to ? `?${to}` : location.pathname);
  };
  input.addEventListener('input', changed);
  cats?.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-cat]');
    if (!b) return;
    cat = cat === b.dataset.cat ? '' : b.dataset.cat!;
    changed();
  });
  const from = new URLSearchParams(location.search);
  cat = $$('[data-cat]', cats ?? form).find((b) => b.dataset.cat === from.get('cat'))?.dataset.cat ?? '';
  input.value = from.get('q') ?? '';
  if (!input.value && !cat) return;
  const q = apply();
  if (!q) return;
  // The term itself first: its row, scrolled to and marked.
  const exact = rows.find((r, i) => !r.hidden && names[i].startsWith(` ${q}`)) ?? rows.find((r) => !r.hidden);
  exact?.scrollIntoView({ block: 'center' });
  exact?.classList.add('gl-hit');
}

export function initExtras() {
  glossarySearch();
  const article = $<HTMLElement>('[data-article]');
  if (!article) return;
  quiz();
  $('[data-simple]')?.addEventListener('toggle', (e) => (e.target as HTMLDetailsElement).open && track('simple'), { once: true });
  const words = $('[data-story-words]');
  words?.addEventListener('toggle', () => (words as HTMLDetailsElement).open && track('term'), { once: true });
  $('[data-tb-settings]', words ?? undefined)?.addEventListener('click', () => $<HTMLElement>('[data-open-settings]')?.click());
  // A Persian story's terms come with its small card.json (the long-press preview and the voices read it too).
  const load = () => (isEn() ? enTerms() : card(Number(article.dataset.id)).then((c) => c?.terms && terms(c.terms)));
  // The settings sheet changed how much is explained: done again on this page.
  document.addEventListener('terms-level', () => (clearTerms(), void load()));
  'requestIdleCallback' in window ? requestIdleCallback(load, { timeout: 2500 }) : setTimeout(load, 800);
}
