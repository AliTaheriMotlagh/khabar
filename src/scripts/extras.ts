// What the model added to a story page (PLAN.md P2), wired up on the device:
// - the quiz (src/components/Quiz.astro): one tap answers; a right first answer earns points (src/scripts/game.ts);
// - words explained (card.json `terms`, P2-5 + 2026-12-06): a dotted underline on their first use in the text, found at
//   runtime so the page's HTML stays lean; a tap opens a small card (the explanation, a simpler one with an everyday
//   comparison, the English form, a link to /glossary/), and «واژه‌های این خبر» lists them all under the story. How
//   much is explained is the reader's setting `terms` (more / normal / off);
// - «به زبان ساده» opened: counted for the owner's page.
import { $, $$, BASE, card, esc, store, track } from './core';
import { award } from './game';
import { joins } from '../lib/terms';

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
/** How much the reader wants explained (settings sheet «توضیح واژه‌ها»): more = every term, the simple explanation
 *  first, the list under the story open; normal = up to six, the most common words left out; off = nothing underlined. */
export type TermLevel = 'more' | 'normal' | 'off';
export const termLevel = (): TermLevel => {
  const v = store.get<{ terms?: string }>('settings', {}).terms;
  return v === 'more' || v === 'off' ? v : 'normal';
};
const NORMAL_MAX = 6;
const glossaryLink = (term: string) => `${BASE}/glossary/?q=${encodeURIComponent(term)}`;

/** One term's explanation: the simple one first for readers who asked for more, else a tap away. */
function explain(t: CardTerm, level: TermLevel): string {
  const [term, def, simple, en] = t;
  const head = `<b>${esc(term)}</b>${en ? ` <small dir="ltr" lang="en">${esc(en)}</small>` : ''}`;
  const easy = simple ? `<p class="term-simple"><span>به زبان ساده:</span> ${esc(simple)}</p>` : '';
  if (level === 'more') return `${head}${easy || `<p>${esc(def)}</p>`}${easy ? `<details class="term-more"><summary>تعریف دقیق‌تر</summary><p>${esc(def)}</p></details>` : ''}`;
  return `${head}<p>${esc(def)}</p>${simple ? `<details class="term-more"><summary>ساده‌تر بگو</summary>${easy}</details>` : ''}`;
}

let closeCard = () => {};
document.addEventListener('click', (e) => !(e.target as Element).closest('.term-card, .term') && closeCard());
document.addEventListener('keydown', (e) => e.key === 'Escape' && closeCard());

/** Back to the plain text (the reader changed how much is explained): the buttons become words again. */
function clearTerms() {
  closeCard();
  $$('.article .prose .term').forEach((b) => b.replaceWith(document.createTextNode(b.textContent ?? '')));
  $('.article .prose')?.normalize();
  $('.terms-box')?.remove();
}

/** The first use of each term in the story's text gets a button around it, in place (no spans in the built HTML). */
function terms(all: CardTerm[]) {
  const prose = $('.article .prose');
  const level = termLevel();
  if (!prose || !all.length || level === 'off') return;
  // «معمولی»: the model's picks and the least common words, a few (a page full of underlines reads badly).
  const list = level === 'more' ? all : all.filter((t) => !t[4]).slice(0, NORMAL_MAX);
  if (!list.length) return;
  const defs = new Map(list.map((t) => [t[0], t]));
  const left = new Set(defs.keys());
  const walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT);
  const hits: { node: Text; at: number; term: string }[] = [];
  for (let n = walker.nextNode() as Text | null; n && left.size; n = walker.nextNode() as Text | null) {
    if (n.parentElement?.closest('a, button')) continue;
    for (const term of [...left]) {
      const at = n.data.toLowerCase().indexOf(term.toLowerCase());
      // Whole words only: a letter of the same script on either side means it's part of another word («APIها» is fine).
      if (at < 0 || joins(n.data[at - 1], term[0]) || joins(term.at(-1), n.data[at + term.length])) continue;
      hits.push({ node: n, at, term });
      left.delete(term);
    }
  }
  // From the end of each node backwards, so earlier offsets stay right.
  hits.sort((a, b) => b.at - a.at);
  for (const { node, at, term } of hits) {
    if (!node.parentNode) continue;
    const word = node.splitText(at);
    word.splitText(term.length);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'term';
    btn.dataset.term = term;
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.textContent = word.data;
    word.replaceWith(btn);
  }
  let card: HTMLElement | null = null;
  const close = () => (card?.remove(), (card = null));
  prose.onclick = (e) => {
    const b = (e.target as Element).closest<HTMLElement>('.term');
    if (!b) return;
    e.stopPropagation();
    const same = card?.previousElementSibling === b;
    close();
    if (same) return;
    const t = defs.get(b.dataset.term!);
    if (!t) return;
    card = document.createElement('div');
    card.className = 'term-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', `معنی ${t[0]}`);
    card.innerHTML = `${explain(t, level)}<a href="${glossaryLink(t[0])}">در واژه‌نامه</a>`;
    b.after(card);
    track('term');
  };
  closeCard = close;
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

/** /glossary/: filter as you type (Persian or English), `?q=` from a story's word card. */
function glossarySearch() {
  const form = $<HTMLFormElement>('[data-gl-search]');
  if (!form) return;
  form.hidden = false;
  const input = form.querySelector('input')!;
  const count = $('[data-gl-count]', form)!;
  const rows = $$<HTMLElement>('.gl-list > div');
  const norm = (s: string) => s.toLowerCase().replace(/[\s\u200c_-]+/g, ' ').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').trim();
  const text = rows.map((r) => norm(r.textContent ?? ''));
  const head = rows.map((r) => norm(r.querySelector('dt')?.textContent ?? ''));
  const apply = () => {
    const q = norm(input.value);
    let n = 0;
    // Entries named so first: only those when there are any, else every entry whose explanation has it.
    const named = !!q && head.some((h) => h.includes(q));
    rows.forEach((r, i) => {
      const hit = !q || (named ? head[i].includes(q) : text[i].includes(q));
      r.hidden = !hit;
      if (hit) n++;
    });
    $$<HTMLElement>('.gl-group').forEach((g) => (g.hidden = !!q && !g.querySelector('.gl-list > div:not([hidden])')));
    $('.gl-letters')?.toggleAttribute('hidden', !!q);
    count.textContent = q ? (n ? `${n.toLocaleString('fa-IR')} واژه` : 'پیدا نشد؛ واژه‌ی کوتاه‌تری را امتحان کنید') : '';
    return q;
  };
  input.addEventListener('input', () => {
    apply();
    history.replaceState(null, '', input.value.trim() ? `?q=${encodeURIComponent(input.value.trim())}` : location.pathname);
  });
  const q = new URLSearchParams(location.search).get('q');
  if (q) {
    input.value = q;
    const k = apply();
    // The term itself first: its row, scrolled to and marked.
    const exact = rows.find((r, i) => !r.hidden && head[i].startsWith(k)) ?? rows.find((r) => !r.hidden);
    exact?.scrollIntoView({ block: 'center' });
    exact?.classList.add('gl-hit');
  }
}

export function initExtras() {
  glossarySearch();
  const article = $<HTMLElement>('[data-article]');
  if (!article) return;
  quiz();
  $('[data-simple]')?.addEventListener('toggle', (e) => (e.target as HTMLDetailsElement).open && track('simple'), { once: true });
  // The terms come with the story's small card.json (the long-press preview and the voices read it too).
  const load = () => card(Number(article.dataset.id)).then((c) => c?.terms && terms(c.terms));
  // The settings sheet changed how much is explained: done again on this page.
  document.addEventListener('terms-level', () => (clearTerms(), void load()));
  'requestIdleCallback' in window ? requestIdleCallback(load, { timeout: 2500 }) : setTimeout(load, 800);
}
