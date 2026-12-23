// The week's most read (src/pages/week): /api/stats' `top.week`, each story's picture, topic and first lines from its
// card.json. Pictures go through media.ts like everywhere else (fallback addresses in data-alt).
import { SITE } from '../site';
import { $, BASE, L, compact, esc, fmtNum, isEn, track } from './core';
import { spokenLine, type Lex } from '../lib/lines';
import { enLine } from '../lib/en-lines';
import { watchMedia } from './media';
import { player, type QItem } from './listen';
import { canListen, listenOr } from './voice-offer';

type Top = { id: number; views: number };
type Card = { id: number; title: string; href: string; tag: string | null; cover: string | null; coverAlt: string | null; body?: string[]; why?: string | null; lex?: Lex; en?: { t: string; s?: string } };

const KEY = L('week', 'week-en');
const card = (id: number): Promise<Card | null> => fetch(`${BASE}/p/${id}/card.json`).then((r) => (r.ok ? r.json() : null), () => null);
const excerpt = (c: Card) => {
  const t = (c.body ?? []).find((p) => p && p !== c.title) ?? c.why ?? '';
  return t.length > 220 ? `${t.slice(0, 220).replace(/\s+\S*$/, '')}…` : t;
};

/** The weekly recap read aloud (one line at a time; the cloud voice reads them from /weekly/<week>.json). */
function recap() {
  const box = $('[data-recap]');
  const btn = $<HTMLButtonElement>('[data-recap-play]');
  if (!box || !btn) return;
  const week = box.dataset.recap!;
  const lines = (JSON.parse($('[data-recap-lines]', box)?.textContent ?? '[]') as [string, string][]).map(([k, text]) => ({ text, post: 0, i: 0, src: `week=${week}&k=${k}` })).map((l) => spokenLine(l));
  const p = player();
  canListen().then((ok) => (btn.hidden = !ok));
  const label = $('[data-recap-label]', btn)!;
  const off = p.subscribe((s) => {
    const on = s.key === 'recap' && (s.state === 'playing' || s.state === 'loading');
    label.textContent = on ? 'مکث' : s.key === 'recap' && s.state === 'paused' ? 'ادامه' : 'گوش دادن به مرور هفته';
  });
  addEventListener('pagehide', off);
  const play = () => (p.key === 'recap' ? p.toggle() : (track('week-listen'), p.playLines({ key: 'recap', title: 'هفته‌ای که گذشت', href: location.pathname, unit: 'part' }, lines)));
  btn.addEventListener('pointerdown', () => p.ready(), { once: true });
  btn.addEventListener('click', () => (p.key === 'recap' ? play() : listenOr(play)));
}

export async function initWeek() {
  recap();
  const list = $('[data-wk-list]')!;
  let top: Top[];
  try {
    const res = await fetch(`${SITE.api}/api/stats/`);
    if (!res.ok) throw new Error(String(res.status));
    top = (await res.json()).top.week;
  } catch {
    list.innerHTML = '';
    list.removeAttribute('aria-busy');
    $('[data-wk-off]')!.hidden = false;
    return;
  }
  if (isEn()) {
    // The stories that have an English page, by their English headline (card.json `en`).
    const cards = (await Promise.all(top.map((t) => card(t.id)))).map((c) => (c?.en ? c : null));
    const rows = top.map((t, i) => [t, cards[i]] as const).filter(([, c]) => c);
    list.removeAttribute('aria-busy');
    $('[data-wk-empty]')!.hidden = rows.length > 0;
    list.innerHTML = rows
      .map(
        ([t, c], k) => `<li class="wk-item">
        <a href="${BASE}/en/p/${t.id}/">
          <span class="wk-rank" aria-label="Rank ${k + 1}">${k + 1}</span>
          ${c!.cover ? `<img src="${esc(c!.cover)}" ${c!.coverAlt ? `data-alt="${esc(c!.coverAlt)}"` : ''} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : '<span class="ph"></span>'}
          <span class="wk-body">
            <b>${esc(c!.en!.t)}</b>
            <small class="wk-views">${compact(t.views)} ${t.views === 1 ? 'view' : 'views'} this week</small>
          </span>
        </a>
      </li>`,
      )
      .join('');
    watchMedia(list);
    return listen(rows.map(([, c]) => ({ id: c!.id, t: c!.en!.t, h: `${BASE}/en/p/${c!.id}/`, c: c!.cover ?? undefined, head: enLine(c!.id, 0, c!.en!.s ?? c!.en!.t) })));
  }
  const cards = await Promise.all(top.map((t) => card(t.id)));
  const rows = top.map((t, i) => [t, cards[i]] as const).filter(([, c]) => c);
  list.removeAttribute('aria-busy');
  $('[data-wk-empty]')!.hidden = rows.length > 0;
  list.innerHTML = rows
    .map(
      ([t, c], k) => `<li class="wk-item">
        <a href="${esc(c!.href)}">
          <span class="wk-rank" aria-label="رتبه‌ی ${fmtNum(k + 1)}">${fmtNum(k + 1)}</span>
          ${c!.cover ? `<img src="${esc(c!.cover)}" ${c!.coverAlt ? `data-alt="${esc(c!.coverAlt)}"` : ''} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : '<span class="ph"></span>'}
          <span class="wk-body">
            ${c!.tag ? `<small class="kicker">${esc(c!.tag)}</small>` : ''}
            <b>${esc(c!.title)}</b>
            ${excerpt(c!) ? `<span class="wk-excerpt" dir="auto">${esc(excerpt(c!))}</span>` : ''}
            <small class="wk-views">${compact(t.views)} بازدید این هفته</small>
          </span>
        </a>
      </li>`,
    )
    .join('');
  watchMedia(list);
  listen(rows.map(([, c]) => ({ id: c!.id, t: c!.title, h: c!.href, c: c!.cover ?? undefined, x: c!.lex })));
}

/** The week's most read, read aloud one after another by the site's player (src/scripts/listen.ts): each headline, then
 *  its text. It goes on while the reader browses. */
function listen(items: QItem[]) {
  const box = $('[data-wk-listen]');
  if (!box || !items.length) return;
  const p = player();
  $('[data-wk-meta]', box)!.textContent = L(`${fmtNum(items.length)} خبر، از پربازدیدترین · خبرها پشت سر هم خوانده می‌شوند`, `${fmtNum(items.length)} ${items.length === 1 ? 'story' : 'stories'}, most read first, one after another`);
  canListen().then((ok) => (box.hidden = !ok));
  const label = $('[data-wk-label]', box)!;
  const off = p.subscribe((s) => {
    const state = s.key === KEY ? s.state : 'idle';
    box.dataset.state = state;
    label.textContent = state === 'playing' || state === 'loading' ? L('مکث', 'Pause') : state === 'paused' ? L('ادامه', 'Resume') : L('پخش', 'Play');
  });
  addEventListener('pagehide', off);
  const play = () => (p.key === KEY ? p.toggle() : (track('week-listen'), p.playQueue({ key: KEY, title: L('پربازدیدهای هفته', 'Most read this week'), href: location.pathname, unit: 'story', end: L('پربازدیدهای هفته تمام شد 🎧', "That's the week's most read 🎧") }, items)));
  const btn = $('[data-wk-play]', box)!;
  btn.addEventListener('pointerdown', () => p.ready(), { once: true });
  btn.addEventListener('click', () => (p.key === KEY ? play() : listenOr(play)));
}
