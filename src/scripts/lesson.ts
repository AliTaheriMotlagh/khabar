// An episode page as a lesson (src/pages/videos/[id].astro): one tab at a time, chapters ticked «دیده‌ام» with «ادامه»
// from the first one not seen, flashcards one at a time, the quiz, the question an AI assistant gets, the reader's
// notes, and a search in the subtitles. Everything stays on this device (`ls:<id>` in the store); nothing is sent.
import { $, $$, esc, store, toast, track } from './core';
import { award } from './game';
import { LESSON_ASKS, lessonPrompt } from '../lib/lesson';
import { ASSISTANTS, assistantUrl } from '../lib/research';

type State = { ch?: number[]; quiz?: Record<string, number>; cards?: number[]; notes?: string; tab?: string };
const fa = (n: number) => n.toLocaleString('fa-IR');

export function initLesson() {
  const page = $<HTMLElement>('[data-lesson]');
  if (!page) return;
  const id = page.dataset.lesson!;
  const key = `ls:${id}`;
  const state = (): State => store.get<State>(key, {});
  const save = (patch: Partial<State>) => store.set(key, { ...state(), ...patch });
  let used = false;
  const use = () => used || ((used = true), track('lesson'));

  // ---- tabs ----
  const bar = $('[data-ls-tabs]');
  const tabs = $$<HTMLButtonElement>('[role="tab"]', bar ?? undefined);
  const show = (name: string, focus = false) => {
    if (!tabs.some((t) => t.dataset.tab === name)) name = 'summary';
    for (const t of tabs) {
      const on = t.dataset.tab === name;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      const panel = document.getElementById(`t-${t.dataset.tab}`);
      if (panel) panel.hidden = !on;
      if (on && focus) t.focus();
    }
    if (name !== 'summary') use();
    // The tab bar back in view when a long panel was scrolled past it.
    if (bar && bar.getBoundingClientRect().top < 0) bar.scrollIntoView({ block: 'start' });
  };
  if (bar && tabs.length) {
    bar.hidden = false;
    $('[data-ls-notes]')!.hidden = false;
    bar.addEventListener('click', (e) => {
      const t = (e.target as Element).closest<HTMLButtonElement>('[role="tab"]');
      if (!t) return;
      show(t.dataset.tab!);
      history.replaceState(null, '', `#t-${t.dataset.tab}`);
    });
    // Arrows move between tabs (right/left swap in a right-to-left page).
    bar.addEventListener('keydown', (e) => {
      const i = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
      const step = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      show(tabs[(i + step + tabs.length) % tabs.length].dataset.tab!, true);
    });
    const fromHash = location.hash.match(/^#t-([a-z]+)/)?.[1];
    show(fromHash ?? 'summary');
  } else $('[data-ls-notes]') && ($('[data-ls-notes]')!.hidden = false);

  chapters(page, state, save, use);
  cards(state, save, use);
  quiz(state, save, use);
  assistants(page);
  notes(page, state, save, use);
  find();
}

function chapters(page: HTMLElement, state: () => State, save: (p: Partial<State>) => void, use: () => void) {
  const items = $$<HTMLElement>('.vd-chapters [data-ch]');
  if (!items.length) return;
  const progress = $('[data-ls-progress]');
  const resume = $<HTMLAnchorElement>('[data-ls-resume]');
  $('[data-ls-hint]')!.hidden = false;
  const paint = () => {
    const done = new Set(state().ch ?? []);
    let first: HTMLElement | null = null;
    for (const li of items) {
      const t = Number(li.dataset.ch);
      const box = $<HTMLInputElement>('input', li)!;
      box.checked = done.has(t);
      li.classList.toggle('seen', box.checked);
      $(`[data-map-ch="${t}"]`)?.classList.toggle('seen', box.checked);
      if (!box.checked && !first) first = li;
    }
    const n = items.filter((li) => done.has(Number(li.dataset.ch))).length;
    if (progress) {
      progress.hidden = n === 0;
      $('[data-ls-done]', progress)!.textContent = fa(n);
      $<HTMLProgressElement>('progress', progress)!.value = n;
    }
    // «ادامه»: the first chapter not ticked, once one is; «دوباره» when all are.
    if (resume) {
      resume.hidden = n === 0;
      const at = first ? $<HTMLAnchorElement>('a', first as HTMLElement)! : null;
      resume.href = at?.href ?? page.dataset.yt!;
      $('span', resume)!.textContent = at ? `ادامه از ${$('time', first as HTMLElement)?.textContent ?? ''}` : 'همه را دیده‌اید؛ دوباره';
    }
  };
  for (const li of items) {
    const label = $<HTMLElement>('.ch-done', li)!;
    label.hidden = false;
    $<HTMLInputElement>('input', label)!.addEventListener('change', (e) => {
      const t = Number(li.dataset.ch);
      const on = (e.target as HTMLInputElement).checked;
      const done = new Set(state().ch ?? []);
      on ? done.add(t) : done.delete(t);
      save({ ch: [...done].sort((a, b) => a - b) });
      paint();
      use();
      if (on && done.size === items.length) toast('همه‌ی فصل‌های این قسمت را دیدید 👏');
    });
  }
  paint();
}

/** Flashcards one at a time: the question, «نشانم بده», then «بلد بودم» / «دوباره». The ones known are kept. */
function cards(state: () => State, save: (p: Partial<State>) => void, use: () => void) {
  const box = $<HTMLElement>('[data-fc]');
  if (!box) return;
  const list = $$<HTMLLIElement>('.fc-list > li', box).map((li) => ({ q: $('summary', li)!.textContent!.trim(), a: $('p', li)!.textContent!.trim() }));
  if (!list.length) return;
  $('.fc-list', box)!.hidden = true;
  const deck = document.createElement('div');
  deck.className = 'fc-deck';
  box.append(deck);
  let order: number[] = [];
  let at = 0;
  let open = false;
  const start = (all = false) => {
    const known = new Set(state().cards ?? []);
    order = list.map((_, i) => i).filter((i) => all || !known.has(i));
    if (!order.length) order = list.map((_, i) => i);
    at = 0;
    open = false;
    paint();
  };
  const paint = () => {
    const known = new Set(state().cards ?? []);
    if (at >= order.length) {
      deck.innerHTML = `<div class="fc-card fc-end"><b>${fa(known.size)} از ${fa(list.length)} کارت را بلدید</b><p>${known.size === list.length ? 'عالی! همه را بلدید.' : 'کارت‌هایی که بلد نبودید دوباره می‌آیند.'}</p></div><p class="row"><button class="btn sm" type="button" data-fc-again>${known.size === list.length ? 'از نو، همه' : 'مرور بقیه'}</button></p>`;
      return;
    }
    const c = list[order[at]];
    deck.innerHTML = `<p class="fc-count">${fa(at + 1)} از ${fa(order.length)}</p><button class="fc-card${open ? ' open' : ''}" type="button" data-fc-flip aria-expanded="${open}"><span class="fc-q">${esc(c.q)}</span>${open ? `<span class="fc-a">${esc(c.a)}</span>` : '<small>برای دیدن پاسخ لمس کنید</small>'}</button><p class="row fc-acts">${open ? '<button class="btn sm" type="button" data-fc-no>دوباره ببینم</button><button class="btn sm primary" type="button" data-fc-yes>بلد بودم</button>' : '<button class="btn sm primary" type="button" data-fc-flip>نشانم بده</button>'}</p>`;
  };
  deck.addEventListener('click', (e) => {
    const t = e.target as Element;
    if (t.closest('[data-fc-flip]')) open = !open;
    else if (t.closest('[data-fc-yes]')) {
      save({ cards: [...new Set([...(state().cards ?? []), order[at]])] });
      at++;
      open = false;
    } else if (t.closest('[data-fc-no]')) {
      order.push(order[at]);
      order.splice(at, 1);
      open = false;
      // The same card twice in a row only when it's the last one.
    } else if (t.closest('[data-fc-again]')) {
      const all = new Set(state().cards ?? []).size === list.length;
      if (all) save({ cards: [] });
      return start(all);
    } else return;
    use();
    paint();
  });
  start();
}

function quiz(state: () => State, save: (p: Partial<State>) => void, use: () => void) {
  const box = $<HTMLElement>('[data-vquiz]');
  if (!box) return;
  const items = $$<HTMLElement>('[data-q]', box);
  const score = $('[data-vq-score]');
  const show = (li: HTMLElement, picked: number) => {
    const answer = Number(li.dataset.answer);
    li.dataset.done = '';
    $$<HTMLButtonElement>('[data-opt]', li).forEach((b) => {
      const k = Number(b.dataset.opt);
      b.disabled = true;
      b.classList.toggle('right', k === answer);
      b.classList.toggle('wrong', k === picked && k !== answer);
    });
    const why = $('.vq-why', li);
    if (why) why.hidden = false;
  };
  const total = () => {
    const done = state().quiz ?? {};
    const n = Object.keys(done).length;
    const right = items.filter((li) => done[li.dataset.q!] === Number(li.dataset.answer)).length;
    if (score) score.textContent = n === items.length ? `${fa(right)} از ${fa(items.length)} درست 🎯${right === items.length ? ' — عالی!' : ''}` : '';
  };
  const done = state().quiz ?? {};
  for (const li of items) if (done[li.dataset.q!] !== undefined) show(li, done[li.dataset.q!]);
  total();
  box.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-opt]');
    const li = b?.closest<HTMLElement>('[data-q]');
    if (!b || !li || li.hasAttribute('data-done')) return;
    const picked = Number(b.dataset.opt);
    save({ quiz: { ...(state().quiz ?? {}), [li.dataset.q!]: picked } });
    show(li, picked);
    if (picked === Number(li.dataset.answer)) {
      award('quiz');
      track('quiz-right');
    } else track('quiz-wrong');
    use();
    total();
  });
}

/** The assistant buttons carry the first question; picking another rewrites their addresses. */
function assistants(page: HTMLElement) {
  const asks = $('[data-ls-asks]');
  const row = $<HTMLElement>('[data-ls-assist]');
  if (!asks || !row) return;
  asks.hidden = false;
  const title = $('h1 + .muted', page)?.textContent ?? '';
  asks.addEventListener('change', (e) => {
    const ask = LESSON_ASKS.find((a) => a.id === (e.target as HTMLInputElement).value) ?? LESSON_ASKS[0];
    const prompt = lessonPrompt(ask.ask, { title, fa: page.dataset.title, summary: row.dataset.summary, youtube: page.dataset.yt!, href: location.origin + location.pathname });
    for (const a of $$<HTMLAnchorElement>('[data-assistant]', row)) {
      const as = ASSISTANTS.find((x) => x.id === a.dataset.assistant);
      if (as) a.href = assistantUrl(as, prompt);
    }
  });
  row.addEventListener('click', (e) => (e.target as Element).closest('[data-assistant]') && track('lesson'));
}

function notes(page: HTMLElement, state: () => State, save: (p: Partial<State>) => void, use: () => void) {
  const panel = $('[data-ls-notes]');
  const area = panel && $<HTMLTextAreaElement>('textarea', panel);
  if (!panel || !area) return;
  const said = $('[data-notes-state]', panel)!;
  area.value = state().notes ?? '';
  let timer = 0;
  area.addEventListener('input', () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      save({ notes: area.value.slice(0, 20000) });
      said.textContent = 'ذخیره شد';
      use();
    }, 500);
  });
  const text = () => `${page.dataset.title}\n${page.dataset.yt}\n${location.origin}${location.pathname}\n\n${area.value}`;
  $('[data-notes-copy]', panel)?.addEventListener('click', () =>
    navigator.clipboard?.writeText(text()).then(() => toast('یادداشت‌ها کپی شد'), () => toast('کپی نشد؛ متن را دستی انتخاب کنید')),
  );
  $('[data-notes-save]', panel)?.addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text()], { type: 'text/plain;charset=utf-8' }));
    a.download = `یادداشت-${page.dataset.lesson}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}

/** Search in the subtitles: the paragraphs that have it, the words marked. */
function find() {
  const box = $('[data-ls-find]');
  if (!box) return;
  box.hidden = false;
  const input = $<HTMLInputElement>('input', box)!;
  const out = $('output', box)!;
  const paras = $$<HTMLElement>('.ls-text > p');
  const plain = paras.map((p) => p.innerHTML);
  const norm = (s: string) => s.replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').toLowerCase();
  input.addEventListener('input', () => {
    const q = norm(input.value.trim());
    let n = 0;
    paras.forEach((p, i) => {
      p.innerHTML = plain[i];
      const hit = !q || norm(p.textContent ?? '').includes(q);
      p.hidden = !hit;
      if (q && hit) {
        n++;
        // Mark the words in the text node after the time link.
        const tail = p.lastChild;
        if (tail?.nodeType === 3) {
          const s = tail.textContent ?? '';
          const at = norm(s).indexOf(q);
          if (at >= 0) {
            const mark = document.createElement('mark');
            mark.textContent = s.slice(at, at + q.length);
            tail.replaceWith(document.createTextNode(s.slice(0, at)), mark, document.createTextNode(s.slice(at + q.length)));
          }
        }
      }
    });
    out.textContent = q ? (n ? `${fa(n)} جا` : 'پیدا نشد') : '';
  });
}

/** /videos/: how far the reader got in each episode (chapters ticked on its page), as a bar under its picture. */
export function markEpisodes() {
  for (const a of $$<HTMLElement>('[data-vid]')) {
    const n = (store.get<State>(`ls:${a.dataset.vid}`, {}).ch ?? []).length;
    const all = Number(a.dataset.chs) || 0;
    const thumb = $('.vd-thumb', a);
    if (!n || !all || !thumb || $('.vd-prog', thumb)) continue;
    const bar = document.createElement('i');
    bar.className = 'vd-prog';
    bar.style.setProperty('--p', String(Math.min(1, n / all)));
    bar.title = `${fa(n)} از ${fa(all)} فصل دیده‌اید`;
    thumb.append(bar);
  }
}
