// /en/search/ (src/pages/en/search/index.astro): results as the reader types, from /en/search/data.json and the text
// files (src/lib/en-search-data.ts), by src/lib/search.ts. The headlines come first and can be searched at once; the
// text joins as it arrives. The query and the filters are in the address, so a search can be shared and «back» returns
// to it.
import { $, $$, BASE, esc, store } from './core';
import { watchMedia } from './media';
import { Index, closest, fold, mark, snippet, tokens, type Found, type Piece } from '../lib/search';
import type { SearchData } from '../lib/en-search-data';

const PAGE = 20;
const DAY = 864e5;
const STATUS = ['', 'Official', 'Reported', 'Unconfirmed'];
const KIND: Record<string, string> = { person: 'Person', company: 'Company or organization', model: 'AI model', product: 'Product or tool' };
const TIMES: [string, string, number][] = [['', 'Any time', 0], ['week', 'Past week', 7], ['month', 'Past month', 30]];
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const dateOf = (ms: number) => {
  const d = new Date(ms);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
};
const html = (p: Piece[]) => p.map((x) => (x.hit ? `<mark>${esc(x.text)}</mark>` : esc(x.text))).join('');
const key = (s: string) => tokens(s).map((t) => t.k).join(' ');

export function initEnSearch() {
  const root = $('[data-sr]');
  if (!root) return;
  const form = $<HTMLFormElement>('[data-sr-form]', root)!;
  const input = $<HTMLInputElement>('[data-sr-q]', root)!;
  const status = $('[data-sr-status]', root)!;
  const start = $('[data-sr-start]', root)!;
  const out = $('[data-sr-out]', root)!;
  const answers = $('[data-sr-answers]', root)!;
  const filters = $('[data-sr-filters]', root)!;
  const list = $('[data-sr-list]', root)!;
  const more = $<HTMLButtonElement>('[data-sr-more]', root)!;
  form.hidden = false;
  $('[data-sr-tips]', root)!.hidden = false;

  let data: SearchData | null = null;
  let index = new Index();
  let films = new Index();
  const byId = new Map<number, SearchData['stories'][number]>();
  const body = new Map<number, [string, string]>();
  let waiting = 0; // text files on their way
  let missing = false; // one that never came
  let topic = '';
  let time = '';
  let newest = false;
  let shown = PAGE;
  let found: Found | null = null;
  let timer = 0;

  // ---------- the address ----------
  function readUrl() {
    const p = new URLSearchParams(location.search);
    input.value = p.get('q') ?? '';
    topic = p.get('topic') ?? '';
    time = p.get('time') ?? '';
    newest = p.get('sort') === 'new';
  }
  function writeUrl() {
    const p = new URLSearchParams();
    const q = input.value.trim();
    if (q) p.set('q', q);
    if (q && topic) p.set('topic', topic);
    if (q && time) p.set('time', time);
    if (q && newest) p.set('sort', 'new');
    const to = `${location.pathname}${p.size ? `?${p}` : ''}`;
    if (to !== location.pathname + location.search) history.replaceState(history.state, '', to);
    document.title = document.title.replace(/^.*?(?= \| )/, q ? `${q} - Search` : 'Search');
  }

  // ---------- the data ----------
  const get = async <T>(path: string): Promise<T> => {
    for (let k = 0; ; k++) {
      try {
        const r = await fetch(`${BASE}/en/search/${path}`);
        if (!r.ok) throw new Error(String(r.status));
        return (await r.json()) as T;
      } catch (e) {
        if (k === 2) throw e;
        await new Promise((done) => setTimeout(done, 600 * 3 ** k));
      }
    }
  };
  async function load() {
    status.textContent = input.value ? 'Searching…' : '';
    try {
      data = await get<SearchData>('data.json');
    } catch {
      status.innerHTML = 'Search couldn’t load. Check your connection and <button class="linklike" type="button" data-sr-again>try again</button>.';
      return $('[data-sr-again]', status)!.addEventListener('click', () => void load());
    }
    const same = [...data.terms.map(([t, , , n]) => [t, ...n]), ...data.names.map(([n, , a]) => [n, ...a]), ...data.same].filter((g) => g.length > 1);
    index = new Index(same);
    films = new Index(same);
    for (const s of data.stories) {
      byId.set(s[0], s);
      index.add({ id: s[0], title: s[2], by: s[3], names: [...s[5].map((n) => data!.names[n][0]), ...s[4].map((t) => data!.topics[t][0])].join(' · '), at: s[1] * 6e4, imp: s[7] });
    }
    data.videos.forEach((v, i) => films.add({ id: i, title: v.title, body: v.chapters, at: Date.parse(v.date) || 0 }));
    hot();
    waiting = data.shards.length;
    run();
    await Promise.all(
      [...data.shards]
        .sort((a, b) => b - a)
        .map((n) =>
          get<[number, string, string][]>(`text-${n}.json`)
            .then((rows) => rows.forEach(([id, text, pic]) => (body.set(id, [text, pic]), index.text(id, text))), () => (missing = true))
            .finally(() => waiting--),
        ),
    );
    run();
    restore();
  }

  // ---------- before a search ----------
  function chips(el: HTMLElement, names: [string, string?][]) {
    el.innerHTML = names.map(([n, small]) => `<li><button class="chip" type="button" data-sr-try="${esc(n)}">${esc(n)}${small ? ` <small>${small}</small>` : ''}</button></li>`).join('');
    el.closest('section')!.hidden = !names.length;
  }
  const recent = () => store.get<string[]>('en-searches', []);
  const showRecent = () => chips($('[data-sr-recent-list]', root!)!, recent().map((q) => [q]));
  function remember() {
    const q = input.value.trim();
    if (q.length < 2 || !found?.results.length) return;
    store.set('en-searches', [q, ...recent().filter((x) => fold(x) !== fold(q))].slice(0, 8));
    showRecent();
  }
  /** The names more stories than usual were about in the last seven days of news. */
  function hot() {
    const last = (data!.stories[0]?.[1] ?? 0) - 7 * 1440;
    const now = new Map<number, number>();
    const ever = new Map<number, number>();
    for (const s of data!.stories)
      for (const n of s[5]) {
        ever.set(n, (ever.get(n) ?? 0) + 1);
        if (s[1] > last) now.set(n, (now.get(n) ?? 0) + 1);
      }
    const top = [...now].filter(([, c]) => c > 1).sort((a, b) => b[1] / Math.sqrt(ever.get(b[0])!) - a[1] / Math.sqrt(ever.get(a[0])!));
    chips($('[data-sr-hot-list]', root!)!, top.slice(0, 12).map(([n, c]) => [data!.names[n][0], String(c)]));
  }

  // ---------- answers on top ----------
  function answer(q: string): string {
    const d = data!;
    const k = key(q);
    if (!k) return '';
    // «deep seek» is «DeepSeek» too.
    const tight = k.replace(/ /g, '');
    const is = (names: string[]) => names.some((n) => key(n).replace(/ /g, '') === tight);
    const cards: string[] = [];
    const n = d.names.findIndex(([name, , also]) => is([name, ...also]));
    const t = d.topics.find(([name]) => is([name]));
    if (n >= 0 || t) {
      const [name, kind] = n >= 0 ? d.names[n] : [t![0], ''];
      const at = d.stories.filter((s) => (n >= 0 && s[5].includes(n)) || (t && s[4].some((i) => d.topics[i] === t))).map((s) => s[1]);
      const end = d.stories[0]?.[1] ?? 0;
      const weeks = Array.from({ length: 12 }, (_, i) => at.filter((m) => Math.floor((end - m) / 10080) === 11 - i).length);
      const most = Math.max(1, ...weeks);
      if (at.length > 1)
        cards.push(`<section class="sr-card"><div class="sr-card-text"><small class="kicker">${kind ? KIND[kind] : 'Topic'}</small><b>${esc(name)}</b><p>${plural(at.length, 'story', 'stories')}, the latest ${dateOf(Math.max(...at) * 6e4)}.</p>
          <p class="sr-card-links">${t ? `<a href="${esc(t[1])}">All about ${esc(t[0])}</a>` : ''}<a href="${BASE}/en/investigate/?q=${encodeURIComponent(name)}">Follow it over time</a></p></div>
          <div class="sr-weeks" role="img" aria-label="Stories a week over the last 12 weeks: ${weeks.join(', ')}">${weeks.map((w) => `<i style="height:${w ? Math.max(8, Math.round((w / most) * 100)) : 2}%"></i>`).join('')}<small>12 weeks</small></div></section>`);
    }
    const bare = q.replace(/^(?:what(?:'s| is| are| does)?|define|meaning of|explain)\s+(?:an?\s+|the\s+)?/i, '').replace(/\s+(?:mean|meaning|definition)?\??$/i, '');
    const w = d.terms.find(([term, , , also]) => is([term, ...also]) || [term, ...also].some((x) => key(x) === key(bare)));
    if (w) cards.push(`<section class="sr-card"><div class="sr-card-text"><small class="kicker">Glossary</small><b>${esc(w[0])}</b><p>${esc(w[1])}</p><p class="sr-card-links"><a href="${esc(w[2])}">More in the glossary</a></p></div></section>`);
    const words = fold(q).split(/[^\p{L}\p{N}]+/u).filter((x) => x.length > 2);
    const page = words.length && d.pages.find(([name, , , also]) => words.every((x) => ` ${fold(name)} ${also}`.includes(` ${x}`)));
    if (page) cards.push(`<section class="sr-card"><div class="sr-card-text"><small class="kicker">On this site</small><b><a href="${esc(page[1])}">${esc(page[0])}</a></b><p>${esc(page[2])}</p></div></section>`);
    const eps = films.search(q, { typing: false });
    if (eps.results.length && !eps.partial && !eps.fixed)
      cards.push(`<section class="sr-card"><div class="sr-card-text"><small class="kicker">Videos (in Persian)</small><ul>${eps.results.slice(0, 3).map(({ id }) => `<li><a href="${esc(d.videos[id].href)}">${esc(d.videos[id].title)}</a></li>`).join('')}</ul></div></section>`);
    return cards.join('');
  }

  // ---------- results ----------
  const row = (id: number, lit: Set<string>) => {
    const s = byId.get(id)!;
    const [text, pic] = body.get(id) ?? ['', ''];
    const part = text && snippet(text, lit);
    const same = part && fold(s[2]).startsWith(fold(text).slice(0, 60)) && text.length < s[2].length + 20;
    return `<li class="sr-item"><a href="${BASE}/en/p/${id}/">
      <span class="sr-text"><small>${[s[4].length ? `<span class="kicker">${esc(data!.topics[s[4][0]][0])}</span>` : '', s[3] ? `<span class="sr-by">${esc(s[3])}</span>` : '', `<time>${dateOf(s[1] * 6e4)}</time>`, s[6] === 3 ? `<span class="status is-rumor">${STATUS[3]}</span>` : ''].filter(Boolean).join(' ')}</small>
      <b>${html(mark(s[2], lit))}</b>${part && !same ? `<span class="sr-snip">${html(part)}</span>` : ''}</span>
      ${pic ? `<img src="${esc(pic)}" alt="" width="84" height="84" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}</a></li>`;
  };
  const chip = (group: string, value: string, label: string, on: boolean, n?: number) =>
    `<button class="chip" type="button" data-f-group="${group}" data-f-value="${esc(value)}" aria-pressed="${on}">${esc(label)}${n === undefined ? '' : ` <small>${n}</small>`}</button>`;

  function run() {
    const q = input.value.trim();
    writeUrl();
    start.hidden = !!q;
    out.hidden = !q;
    if (!q) return void (status.textContent = '');
    if (!data) return void (status.textContent = 'Searching…');
    if (/[\u0600-\u06ff]/.test(q)) {
      out.hidden = true;
      return void (status.innerHTML = `This edition is in English. <a href="${BASE}/search/?q=${encodeURIComponent(q)}" hreflang="fa">Search the Persian edition for <span dir="auto">${esc(q)}</span></a>`);
    }
    found = index.search(input.value);
    const now = Date.now();
    const days = TIMES.find(([k]) => k === time)?.[2] ?? 0;
    const inTime = found.results.filter((r) => !days || now - byId.get(r.id)![1] * 6e4 < days * DAY);
    const counts = new Map<number, number>();
    for (const r of inTime) for (const t of byId.get(r.id)![4]) counts.set(t, (counts.get(t) ?? 0) + 1);
    const at = data.topics.findIndex(([name]) => name === topic);
    if (at < 0) topic = '';
    const results = inTime.filter((r) => !topic || byId.get(r.id)![4].includes(at));
    if (newest) results.sort((a, b) => byId.get(b.id)![1] - byId.get(a.id)![1]);
    const n = results.length;
    answers.innerHTML = answer(found.fixed ?? q);
    const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 8);
    if (topic && !top.some(([t]) => t === at)) top.push([at, counts.get(at) ?? 0]);
    filters.hidden = found.results.length < 2;
    filters.innerHTML = `${chip('sort', '', 'Best match', !newest)}${chip('sort', 'new', 'Newest', newest)}<i aria-hidden="true"></i>${TIMES.map(([k, l]) => chip('time', k, l, time === k)).join('')}${top.length ? `<i aria-hidden="true"></i>${top.map(([t, c]) => chip('topic', data!.topics[t][0], data!.topics[t][0], t === at, c)).join('')}` : ''}`;
    list.innerHTML = results.slice(0, shown).map((r) => row(r.id, found!.lit)).join('');
    watchMedia(list);
    more.hidden = n <= shown;
    // Said once, when all the text is in: not at every file.
    const tail = waiting ? ' so far…' : missing ? '. Some older stories’ text couldn’t load' : '';
    if (n) status.innerHTML = `${found.fixed ? `Showing results for <b>${esc(found.fixed)}</b>: ` : found.partial ? 'No story has all of these words. The closest: ' : ''}${plural(n, 'story', 'stories')}${tail}`;
    else if (waiting) status.textContent = 'Searching…';
    else if (found.results.length) status.innerHTML = 'No stories with these filters. <button class="linklike" type="button" data-sr-all>Remove the filters</button>';
    else {
      const names = data.names.map(([name]) => name);
      const near = closest(q, names);
      status.innerHTML = `Nothing found for “${esc(q)}”.${near >= 0 ? ` Did you mean <button class="linklike" type="button" data-sr-try="${esc(names[near])}">${esc(names[near])}</button>?` : ' Try fewer or simpler words.'}`;
      start.hidden = false;
    }
  }

  const fresh = () => ((shown = PAGE), run());
  function search(q: string) {
    input.value = q;
    topic = time = '';
    fresh();
    remember();
    scrollTo({ top: 0 });
  }
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = window.setTimeout(fresh, input.value ? 90 : 0);
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    clearTimeout(timer);
    fresh();
    remember();
    input.blur(); // the phone's keyboard makes room for the results
  });
  root.addEventListener('click', (e) => {
    const t = e.target as Element;
    const q = t.closest<HTMLElement>('[data-sr-try]');
    if (q) return search(q.dataset.srTry!);
    if (t.closest('[data-sr-forget]')) return store.set('en-searches', []), showRecent();
    if (t.closest('[data-sr-all]')) return (topic = time = ''), fresh();
    if (t.closest('[data-sr-more]')) {
      const from = shown;
      shown += PAGE;
      run();
      return $$<HTMLAnchorElement>('a', list)[from]?.focus({ preventScroll: true });
    }
    const f = t.closest<HTMLElement>('[data-f-group]');
    if (f) {
      const { fGroup: group, fValue: value = '' } = f.dataset;
      if (group === 'sort') newest = value === 'new';
      if (group === 'time') time = value;
      if (group === 'topic') topic = topic === value ? '' : value;
      fresh();
      // The chips were drawn again: the keyboard stays on the one it pressed.
      return $$('[data-f-group]', filters).find((b) => b.dataset.fGroup === group && b.dataset.fValue === value)?.focus({ preventScroll: true });
    }
    if (t.closest('.sr-item a, .sr-card a')) remember();
  });
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const links = $$<HTMLAnchorElement>('.sr-item > a', list);
    const i = links.indexOf(document.activeElement as HTMLAnchorElement);
    if (i < 0 && !(document.activeElement === input && e.key === 'ArrowDown')) return;
    e.preventDefault();
    (e.key === 'ArrowDown' ? links[Math.min(i + 1, links.length - 1)] : i > 0 ? links[i - 1] : input)?.focus();
  });

  // ---------- back to a search: where the reader was ----------
  const spot = () => `${location.pathname}${location.search}`;
  addEventListener('pagehide', () => {
    try {
      sessionStorage.setItem('khabar:sr', JSON.stringify({ at: spot(), y: scrollY, shown }));
    } catch {}
  });
  let was: { at: string; y: number; shown: number } | null = null;
  try {
    was = JSON.parse(sessionStorage.getItem('khabar:sr') ?? 'null');
  } catch {}
  const back = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'back_forward' && was?.at === spot();
  function restore() {
    if (back && scrollY < 50) scrollTo({ top: was!.y });
  }

  readUrl();
  if (back) shown = was!.shown;
  showRecent();
  run();
  if (!input.value && matchMedia('(pointer: fine)').matches) input.focus();
  void load();
}
