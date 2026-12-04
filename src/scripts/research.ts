// «بررسی بیشتر» (src/components/StoryResearch.astro): the search engines by kind, on a query the reader can change
// (English by default — the source's language — or the Persian headline), and AI assistants opened with a ready
// question about the story. Built here from the section's data-* so the markup of every story page stays small.
import { $, $$, esc, store, toast } from './core';
import { ASKS, ASSISTANTS, ENGINES, GROUPS, askPrompt, assistantUrl, searchUrl, type Group } from '../lib/research';

const ext = 'target="_blank" rel="noopener"';

export function initResearch() {
  const box = $<HTMLElement>('[data-research]');
  if (!box || box.dataset.ready) return;
  box.dataset.ready = '1';
  const d = box.dataset;
  const queries = { en: d.q || d.qfa || '', fa: d.qfa || '' };
  tools(box, queries);
  ask(box, { title: d.title || d.qfa || '', short: d.short, source: d.src, href: d.href || location.href.split('#')[0] });
}

function tools(box: HTMLElement, queries: { en: string; fa: string }) {
  const host = $<HTMLElement>('[data-rs-tools]', box);
  if (!host) return;
  let lang: 'en' | 'fa' = store.get<string>('rs-lang', 'en') === 'fa' ? 'fa' : 'en';
  const groups = Object.keys(GROUPS) as Group[];
  host.innerHTML = `
    <form class="rs-q" data-rs-form>
      <input type="search" dir="auto" aria-label="عبارت جستجو" data-rs-input>
      <div class="seg" role="group" aria-label="زبان جستجو">
        <button type="button" data-rs-lang="en">English</button><button type="button" data-rs-lang="fa">فارسی</button>
      </div>
    </form>
    ${groups
      .map((g) => {
        const list = ENGINES.filter((e) => e.group === g);
        return `<div class="rs-group"><span>${esc(GROUPS[g])}</span><div class="chips wrap">${list
          .map((e) => `<a class="chip" ${ext} data-rs-engine="${e.id}" href="#">${esc(e.label)}</a>`)
          .join('')}</div></div>`;
      })
      .join('')}`;
  const input = $<HTMLInputElement>('[data-rs-input]', host)!;
  const paint = () => {
    for (const a of $$<HTMLAnchorElement>('[data-rs-engine]', host)) {
      const e = ENGINES.find((x) => x.id === a.dataset.rsEngine)!;
      // A Persian engine (Persian news, ویکی‌پدیا) always gets the Persian headline unless the reader wrote their own.
      const q = !e.en && input.dataset.own !== '1' ? queries.fa : input.value;
      a.href = searchUrl(e, q || queries.en);
    }
    for (const b of $$<HTMLButtonElement>('[data-rs-lang]', host)) b.setAttribute('aria-pressed', String(b.dataset.rsLang === lang));
  };
  const setLang = (l: 'en' | 'fa') => {
    lang = l;
    store.set('rs-lang', l);
    input.value = queries[l] || queries.en;
    input.dataset.own = '';
    paint();
  };
  input.addEventListener('input', () => {
    input.dataset.own = '1';
    paint();
  });
  $$<HTMLButtonElement>('[data-rs-lang]', host).forEach((b) => b.addEventListener('click', () => setLang(b.dataset.rsLang === 'fa' ? 'fa' : 'en')));
  // Enter: the first engine (Google) on the query as typed.
  $('[data-rs-form]', host)!.addEventListener('submit', (ev) => {
    ev.preventDefault();
    window.open(searchUrl(ENGINES[0], input.value || queries.en), '_blank', 'noopener');
  });
  setLang(lang);
}

function ask(box: HTMLElement, story: { title: string; short?: string; source?: string; href: string }) {
  const host = $<HTMLElement>('[data-rs-ask]', box);
  if (!host) return;
  let pick = ASKS[0].id;
  host.innerHTML = `
    <div class="chips wrap" role="radiogroup" aria-label="چه بپرسید">${ASKS.map(
      (a) => `<button type="button" class="chip" role="radio" data-rs-ask-id="${a.id}">${esc(a.label)}</button>`,
    ).join('')}<button type="button" class="chip" role="radio" data-rs-ask-id="own">پرسش خودم</button></div>
    <textarea dir="auto" rows="3" data-rs-own hidden placeholder="پرسش خودتان درباره‌ی این خبر…" aria-label="پرسش شما"></textarea>
    <div class="rs-ai">${ASSISTANTS.map((a) => `<a class="btn sm" ${ext} data-rs-ai="${a.id}" href="#">${esc(a.label)}</a>`).join('')}
      <button type="button" class="btn sm ghost" data-rs-copy>کپی پرسش</button></div>
    <p class="rs-note">در زبانه‌ای تازه با حساب خودتان باز می‌شود؛ جواب‌ها را با منبع‌ها بسنجید.</p>`;
  const own = $<HTMLTextAreaElement>('[data-rs-own]', host)!;
  const prompt = () => {
    const a = ASKS.find((x) => x.id === pick);
    return askPrompt(a ? a.ask : own.value.trim() || ASKS[0].ask, story);
  };
  const paint = () => {
    for (const b of $$<HTMLButtonElement>('[data-rs-ask-id]', host)) b.setAttribute('aria-checked', String(b.dataset.rsAskId === pick));
    own.hidden = pick !== 'own';
    const p = prompt();
    for (const a of $$<HTMLAnchorElement>('[data-rs-ai]', host)) a.href = assistantUrl(ASSISTANTS.find((x) => x.id === a.dataset.rsAi)!, p);
  };
  $$<HTMLButtonElement>('[data-rs-ask-id]', host).forEach((b) =>
    b.addEventListener('click', () => {
      pick = b.dataset.rsAskId!;
      paint();
      if (pick === 'own') own.focus();
    }),
  );
  own.addEventListener('input', paint);
  $('[data-rs-copy]', host)!.addEventListener('click', () => {
    navigator.clipboard?.writeText(prompt()).then(
      () => toast('پرسش کپی شد؛ در هر هوش مصنوعی‌ای بچسبانید'),
      () => toast('کپی نشد'),
    );
  });
  host.hidden = false;
  paint();
}
