// Today's stories read aloud one after another (src/components/TodayPlaylist.astro: the home page of both editions, and
// every story of /en/today/): a story's headline, then its text, then the next story — played by the site's player
// (src/scripts/listen.ts: its bar, the lock screen's controls, and it goes on while the reader browses other pages).
// The place is kept for the day: «ادامه» goes on from the story it stopped at. A story heard counts as seen (the
// stories). The first headline is known on the page, so the tap that starts it plays at once (iOS only lets audio
// start in a tap).
import { $, $$, BASE, L, fmtNum, isEn, listenPart, store, toast, track } from './core';
import { spokenLine, type Line } from '../lib/lines';
import { enLine } from '../lib/en-lines';
import { tehranDay } from '../lib/time';
import { player, type QItem } from './listen';
import { canListen, listenOr } from './voice-offer';

/** `s`: an English headline as it is said, when that isn't what the page shows (cut short there). */
type Item = QItem & { at: number; m: number; i?: number; s?: string };
const box = $('[data-playlist]');
const EN = isEn();
const KEY = L('playlist', 'playlist-en');
let queue: Item[] = [];

/** Today's stories (Tehran), or the last 24 hours after a quiet day — or every story of the page (/en/today/) — in the
 *  reader's story order. */
function todays(all: Item[]): Item[] {
  const today = tehranDay(Date.now());
  let list = all;
  if (!box!.hasAttribute('data-playlist-all')) {
    list = all.filter((i) => tehranDay(i.at) === today);
    if (list.length < 3) list = all.filter((i) => Date.now() - i.at < 864e5);
  }
  const order = store.get<{ order?: string }>('settings', {}).order;
  if (order === 'important') return list.sort((a, b) => (b.i ?? 0) - (a.i ?? 0) || b.at - a.at);
  return list.sort((a, b) => (order === 'old' ? a.at - b.at : b.at - a.at));
}

// The Persian host's lines for the day (pipeline/daily.py → /daily/<day>.json): a greeting, a line into each story, a
// sign-off. Fetched when the page loads, so the tap that starts the podcast never waits; without them it plays as before.
type Host = { day: string; intro: string; links: Record<string, string>; outro: string };
let host: Host | null = null;
function loadHost(items: Item[]) {
  const days = [...new Set(items.map((i) => tehranDay(i.at)))].slice(0, 2);
  (async () => {
    for (const d of days) {
      const h = await fetch(`${BASE}/daily/${d}.json`).then((r) => (r.ok ? (r.json() as Promise<Host>) : null), () => null);
      if (h?.intro) return void (host = h);
    }
  })();
}
const hostLine = (text: string, k: string): Line => spokenLine({ text, post: 0, i: 0, src: `day=${host!.day}&k=${k}` });
/** The queue with the host's lines: the greeting before the first story heard, each story's lead-in before its
 *  headline (any order works: no line refers to another story), the sign-off after the last. In English, a line of our
 *  own at each end. */
function hosted(list: Item[], from: number): QItem[] {
  const ends = (k: number, first: Line[], own: Line[], last: Line[]) => {
    const pre = [...(k === from ? first : []), ...own];
    const post = k === list.length - 1 ? last : [];
    return { ...(pre.length && { pre }), ...(post.length && { post }) };
  };
  if (EN) {
    const hello = `The news from Future Focus: ${list.length - from} ${list.length - from === 1 ? 'story' : 'stories'}.`;
    return list.map(({ s, ...it }, k) => ({ ...it, head: enLine(it.id, 0, s ?? it.t), ...ends(k, [enLine(0, 0, hello)], [], [enLine(0, 0, "That's all for now. Thanks for listening.")]) }));
  }
  if (!host) return list;
  const { intro, links, outro } = host;
  return list.map((it, k) => ({ ...it, ...ends(k, [hostLine(intro, 'intro')], links[it.id] ? [hostLine(links[it.id], String(it.id))] : [], outro ? [hostLine(outro, 'outro')] : []) }));
}

/** From the tap: pause or go on, else start where it stopped today (or the first story). */
function toggle() {
  const p = player();
  if (p.key === KEY) return p.toggle();
  const saved = store.get<{ day: string; id: number } | null>(`${KEY}-at`, null);
  const from = saved?.day === tehranDay(Date.now()) ? Math.max(0, queue.findIndex((i) => i.id === saved.id)) : 0;
  if (from) toast(L(`ادامه از خبر ${fmtNum(from + 1)}؛ با نوار پایین به هر خبر می‌روید`, `From story ${fmtNum(from + 1)}; the bar below goes to any story`));
  track('playlist');
  p.playQueue(
    { key: KEY, title: L('پادکست خبرهای امروز', "Today's news"), href: location.pathname, unit: 'story', end: L('خبرهای امروز تمام شد 🎧', "That's all the news 🎧") },
    hosted(queue, from),
    from,
  );
}

/** About how long it is, for the part of each story the reader chose to hear. */
function minutes() {
  const part = listenPart();
  const read = queue.reduce((s, i) => s + (i.m || 1), 0) * (EN ? 1.45 : 1.2);
  return Math.max(1, Math.round(part === 'title' ? queue.length * 0.15 : part === 'all' ? read : Math.min(read, queue.length * 0.5)));
}

// The story being read, marked in the page's list; the list whose stories are all read (/en/today/) follows it, unless
// the reader is scrolling on their own.
let touchedAt = 0;
let reading = 0;
function mark(id: number) {
  if (id === reading) return;
  reading = id;
  $$('.tl-item.is-reading').forEach((el) => el.classList.remove('is-reading'));
  const el = id ? $(`[data-tl] .tl-item[data-id="${id}"]`) : null;
  if (!el) return;
  el.classList.add('is-reading');
  const r = el.getBoundingClientRect();
  if (box!.hasAttribute('data-playlist-all') && (r.top < 60 || r.bottom > innerHeight - 140) && Date.now() - touchedAt > 5000) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

export function initPlaylist() {
  if (!box) return;
  queue = todays(JSON.parse(box.dataset.playlist ?? '[]') as Item[]);
  if (!queue.length) return void (box.hidden = true);
  if (!EN) loadHost(queue);
  for (const type of ['wheel', 'touchmove', 'keydown']) addEventListener(type, () => (touchedAt = Date.now()), { passive: true });
  const p = player();
  const btn = $('[data-playlist-play]', box)!;
  const n = fmtNum(queue.length);
  const about = () => {
    const m = fmtNum(minutes());
    const meta = L(`${n} خبر · حدود ${m} دقیقه · خبرها پشت سر هم خوانده می‌شوند`, `${n} ${queue.length === 1 ? 'story' : 'stories'}, about ${m} min, read one after another`);
    $('[data-playlist-meta]', box!)!.textContent = meta;
    btn.title = meta;
    const short = $('[data-playlist-min]', box!);
    if (short) short.textContent = `~${m} min`;
  };
  about();
  document.addEventListener('listen-part', about);
  canListen().then((ok) => (box.hidden = !ok));
  const label = $('[data-playlist-label]', box)!;
  const idle = label.textContent!;
  const off = p.subscribe((s) => {
    const state = s.key === KEY ? s.state : 'idle';
    const on = state === 'playing' || state === 'loading';
    box.dataset.state = btn.dataset.state = state;
    btn.setAttribute('aria-pressed', String(on));
    label.textContent = on ? L('مکث', 'Pause') : state === 'paused' ? L('ادامه', 'Resume') : idle;
    mark(state === 'idle' ? 0 : (s.id ?? 0));
  });
  addEventListener('pagehide', off);
  btn.addEventListener('pointerdown', () => p.ready(), { once: true });
  btn.addEventListener('click', () => (p.key === KEY ? toggle() : listenOr(toggle)));
}
