// The site's one player: a story read aloud (src/scripts/reader.ts), the morning brief, today's podcast
// (src/scripts/playlist.ts) and the week's most read (src/scripts/week.ts) all play here, with one bar
// (src/components/ListenBar.astro), the lock screen's controls and one speed. Both editions: an English line says so
// (Line.lang), and the voice follows it (src/scripts/speech.ts); the bar speaks the language of the page it is on.
//
// It keeps playing while the reader moves around the site. A page is its own document, and leaving it ends its sound,
// so while something plays (or is paused) a tap on a link of the site opens that page in the shell: a frame over the
// whole window, with the bar of the window that plays on top of it. The address bar, the title and «back» follow the
// frame; back past its first page closes it. A page in the frame plays through this window's player (player() below),
// so «گوش دادن» there swaps what plays and the sound still goes on from page to page. Links to other sites open in a
// new tab meanwhile. Same origin only (the site's X-Frame-Options is SAMEORIGIN).
//
// iOS lets audio start only inside a tap: a page in the frame calls this window's player straight from its tap, nothing
// awaits on that path, and the audio element here has played before (that is what opened the frame).
import { SITE } from '../site';
import { $, $$, BASE, L, esc, fmtNum, listenPart, store, toast } from './core';
import { markSeen } from './game';
import { afterHeadline, cardLines, shownAt, spokenLine, type Card, type Lex, type Line } from '../lib/lines';
import { enStoryLines } from '../lib/en-lines';
import { toSaid } from '../../server/_say.js';
import { tehranDay } from '../lib/time';
import { Speaker, englishVoice, getReady, hasPersianVoice, loadEnglish, type SpeechState } from './speech';
import { enTextOf } from './en-listen';
import { voiceStates } from './voice';
import { timeOf, wordAt } from './words';

/** What the bar's steps are: a story's paragraphs, or stories. */
export type Unit = 'part' | 'story';
/** What plays: `key` names it for the pages ('story:<id>', 'en:<id>' on the English edition, 'brief', 'playlist',
 *  'week'…); `end` is told when it is over. */
export type Track = { key: string; title: string; href: string; cover?: string; artist?: string; unit?: Unit; end?: string };
/** A story of a queue: its headline is read, then its text (from its card.json, or from its English page). */
export type QItem = {
  id: number;
  t: string;
  h: string;
  c?: string;
  /** How its headline's Latin names are said (a Persian one). */
  x?: Lex;
  /** An English story: its headline as it is said (src/lib/en-lines.ts enHeadline). */
  head?: Line;
  /** Said before its headline / after its text: the morning podcast's host lines (src/scripts/playlist.ts). */
  pre?: Line[];
  post?: Line[];
};
export type Snap = {
  key: string | null;
  state: SpeechState;
  /** The paragraph (a story, the brief) or the story (a queue) playing, and how many there are. */
  step: number;
  total: number;
  title: string;
  href: string;
  rate: number;
  /** The story of a queue playing. */
  id?: number;
};

const RATES = [1, 1.25, 1.5, 1.75, 2, 0.85];
const root = document.documentElement;
type Spots = Record<string, number>;

/** Where a story's listening spot is kept: by its id, the English page's apart («en7198»). */
export const spotOf = (key: string) => key.match(/^(?:story:(\d+)|(en):(\d+))$/)?.slice(1).join('') ?? '';

class Player {
  private speaker: Speaker;
  private track: Track | null = null;
  private lines: Line[] = [];
  private queue: QItem[] | null = null;
  private at = 0;
  private phase: 'title' | 'body' = 'title';
  /** A queue between a story's headline and its text, or between stories: still playing. */
  private between = false;
  /** Paused in that moment: the text waits here until resumed. */
  private held: Line[] | null = null;
  private bodies = new Map<string, Promise<Line[]>>();
  private subs = new Set<(s: Snap) => void>();
  private emitting = false;
  /** Bumps whenever what plays changes: a story's text that arrives late is dropped. */
  private seq = 0;

  constructor() {
    this.speaker = new Speaker({
      line: () => this.lineChanged(),
      state: () => this.soon(),
      end: () => void this.ended(),
      fail: (msg) => toast(msg),
    });
    this.speaker.rate = store.get<number>('rate', 1);
  }

  get key() {
    return this.state === 'idle' ? null : (this.track?.key ?? null);
  }
  get state(): SpeechState {
    if (this.held) return 'paused';
    return this.between ? 'loading' : this.speaker.state;
  }

  snap(): Snap {
    const q = this.queue;
    const item = q?.[this.at];
    return {
      key: this.key,
      state: this.state,
      step: q ? this.at : this.speaker.at,
      total: q ? q.length : this.lines.length,
      title: item?.t ?? this.track?.title ?? '',
      href: item?.h ?? this.track?.href ?? '',
      rate: this.speaker.rate,
      id: item?.id,
    };
  }

  /** Listens for changes (and hears the present one at once); returns the way to stop listening. */
  subscribe(fn: (s: Snap) => void) {
    this.subs.add(fn);
    try {
      fn(this.snap());
    } catch {}
    return () => void this.subs.delete(fn);
  }

  /** A story or the brief: these lines, from `from`. Straight from a tap. */
  playLines(track: Track, lines: Line[], from = 0) {
    this.reset();
    this.track = track;
    this.lines = lines;
    this.metadata(track.title, track.cover);
    this.speaker.start(lines, Math.max(0, Math.min(from, lines.length - 1)));
    this.emit();
  }

  /** Stories one after another, each its headline then its text, from story `from`. Straight from a tap. */
  playQueue(track: Track, items: QItem[], from = 0) {
    if (!items.length) return;
    this.reset();
    this.track = track;
    this.queue = items;
    this.playItem(from);
  }

  toggle() {
    const s = this.state;
    if (s === 'playing' || s === 'loading') return this.pause();
    if (s === 'paused') return this.resume();
  }

  pause() {
    if (this.between) {
      this.between = false;
      this.held = [];
      return this.emit();
    }
    this.speaker.pause();
  }

  resume() {
    if (this.held) {
      const lines = this.held;
      this.held = null;
      if (lines.length) {
        this.phase = 'body';
        this.speaker.start(lines);
      } else void this.ended();
      return this.emit();
    }
    this.speaker.resume();
  }

  stop() {
    this.reset();
    this.speaker.stop();
    this.emit();
  }

  /** The paragraph or story before (-1) or after (1). */
  skip(d: number) {
    if (this.queue) return this.playItem(this.at + d);
    this.speaker.skip(d);
  }
  seek(sec: number) {
    if (!this.held && !this.between) this.speaker.seek(sec);
  }
  /** The word being said: the line (as `step` counts them) and its characters; null when it can't tell (src/scripts/words.ts). */
  word(): { step: number; from: number; to: number; text: string } | null {
    if (this.held || this.between) return null;
    const c = this.speaker.clock();
    const w = c && wordAt(c);
    const line = this.speaker.lines[this.speaker.at];
    if (!w || !line) return null;
    // The clock counts in what the voice says; the page shows the original (src/lib/lines.ts).
    const { text } = line;
    let from = shownAt(line, w.from);
    let to = Math.max(shownAt(line, w.to), from + 1);
    if (line.lang && line.map) {
      // English: several words may be said for one mark («$5B»), which is lit whole; words of ours aren't on the page.
      if (line.map.some(([sf, , sl, tl]) => !tl && w.from >= sf && w.from < sf + sl)) return null;
      while (from > 0 && /\S/.test(text[from - 1])) from--;
      while (to < text.length && /\S/.test(text[to])) to++;
    }
    return { step: this.queue ? this.at : this.speaker.at, from, to, text };
  }
  /** A tapped word of the paragraph playing: from there (the cloud's or a service's clip by time, the on-device voice by
   *  sentence, the device's own by word). False when it can't. */
  seekWord(step: number, shown: number): boolean {
    if (this.queue || step !== this.speaker.at || this.held) return false;
    const line = this.speaker.lines[this.speaker.at];
    const char = line?.map?.length ? toSaid(line.map, shown) : shown;
    const c = this.speaker.clock();
    if (!c) return false;
    if (c.kind === 'clip' && char >= c.offset && char <= c.offset + c.text.length) {
      const t = timeOf(c, char);
      if (t === null) return false;
      this.speaker.seekClip(t);
      return true;
    }
    return this.speaker.sayFrom(char);
  }
  /** Paragraph or story k. */
  jump(k: number) {
    if (this.queue) return this.playItem(k);
    this.held = null;
    this.speaker.play(Math.max(0, Math.min(k, this.lines.length - 1)));
  }
  cycleRate() {
    const r = RATES[(RATES.indexOf(this.speaker.rate) + 1) % RATES.length] ?? 1;
    this.speaker.setRate(r);
    store.set('rate', r);
    this.emit();
  }
  /** The reader is about to listen: the downloaded voice's model starts loading in this window. */
  ready() {
    getReady();
  }
  /** An English page asks this window, the one that plays, to have its English voices ready: which one will read. */
  async english() {
    await loadEnglish();
    return englishVoice();
  }
  /** The same without waiting (in a tap), once english() has answered. */
  get voiceEn() {
    return englishVoice();
  }
  /** The reader changed the English voice in the settings: an English story goes on with the new one. */
  async revoice() {
    await loadEnglish();
    this.speaker.revoice();
  }

  // ---------- inside ----------
  private reset() {
    this.seq++;
    this.between = false;
    this.held = null;
    this.queue = null;
    this.lines = [];
    this.at = 0;
  }

  private playItem(k: number) {
    const q = this.queue;
    if (!q?.length) return;
    this.seq++;
    this.held = null;
    this.between = false;
    this.at = Math.max(0, Math.min(k, q.length - 1));
    this.phase = 'title';
    const item = q[this.at];
    this.speaker.start([...(item.pre ?? []), item.head ?? spokenLine({ text: item.t.replace(/…$/, ''), post: item.id, i: 0 }, item.x)]);
    this.body(item); // the text, while the headline plays
    if (q[this.at + 1]) this.body(q[this.at + 1]);
    markSeen(item.id);
    if (this.track?.key.startsWith('playlist')) store.set(`${this.track.key}-at`, { day: tehranDay(Date.now()), id: item.id });
    this.metadata(item.t, item.c);
    this.emit();
  }

  /** A story's text (not its headline), fetched once; empty when it has none beyond the headline. */
  private body(item: QItem) {
    // The part the reader chose (settings); the queue reads the headline before it either way.
    const part = listenPart();
    const key = `${item.head ? 'en' : ''}${item.id}:${part}`;
    if (!this.bodies.has(key)) {
      const get = (path: string) => fetch(`${BASE}${path}`).then((r) => (r.ok ? r : Promise.reject(new Error(String(r.status)))));
      const lines = item.head
        ? get(`/en/p/${item.id}/`)
            .then((r) => r.text())
            .then((html) => enStoryLines(item.id, enTextOf(new DOMParser().parseFromString(html, 'text/html')).text, part, item.head!.text))
        : get(`/p/${item.id}/card.json`)
            .then((r) => r.json() as Promise<Card>)
            .then((card) => cardLines(card, false, part).filter((l) => l.i > 0))
            // A story named by its first sentence: that isn't said twice. (The cloud's clips are whole paragraphs.)
            .then((all) => (hasPersianVoice() === 'cloud' ? all : afterHeadline(all, item.t)));
      this.bodies.set(key, lines);
      // Offline for a moment: only its headline this time, and asked for again the next.
      lines.catch(() => this.bodies.delete(key));
    }
    return this.bodies.get(key)!.catch((): Line[] => []);
  }

  private async ended() {
    const q = this.queue;
    if (!q) {
      // A story heard to the end: next time it starts from the top.
      this.keepSpot(null);
      return this.emit();
    }
    const item = q[this.at];
    if (this.phase === 'title' && item) {
      const mine = ++this.seq;
      this.between = true;
      this.emit();
      const lines = [...(await this.body(item)), ...(item.post ?? [])];
      if (mine !== this.seq) return; // moved on, or stopped, meanwhile
      if (this.held) {
        this.held = lines; // paused meanwhile: resume() reads it
        return this.emit();
      }
      this.between = false;
      if (lines.length) {
        this.phase = 'body';
        return this.speaker.start(lines);
      }
    }
    if (this.at + 1 < q.length) return this.playItem(this.at + 1);
    // The end of the queue.
    if (this.track?.key.startsWith('playlist')) store.set(`${this.track.key}-at`, null);
    this.between = false;
    this.queue = null;
    this.emit();
    if (this.track?.end) toast(this.track.end, 'reward');
  }

  private lineChanged() {
    if (!this.queue) this.keepSpot(this.speaker.at);
    this.emit();
  }

  /** Where the reader is in a story, so «ادامه‌ی گوش دادن» goes on from there (src/scripts/reader.ts reads it). */
  private keepSpot(n: number | null) {
    const id = spotOf(this.track?.key ?? '');
    if (!id) return;
    const all = store.get<Spots>('listen-at', {});
    delete all[id];
    if (n) all[id] = n;
    store.set('listen-at', Object.fromEntries(Object.entries(all).slice(-40)));
  }

  private metadata(title: string, cover?: string) {
    if (!('mediaSession' in navigator)) return;
    const artist = this.track?.artist ?? L(SITE.name, SITE.nameLatin);
    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title, artist, artwork: cover ? [{ src: new URL(cover, location.href).href }] : [] });
    } catch {}
  }

  /** The speaker's state settles within the same task (a headline ends, the next part starts): tell once, after it. */
  private soon() {
    if (this.emitting) return;
    this.emitting = true;
    queueMicrotask(() => {
      this.emitting = false;
      this.emit();
    });
  }

  emit() {
    const s = this.snap();
    paintBar(s, this.queue ? 'story' : (this.track?.unit ?? 'part'));
    caption(this, s.state === 'playing');
    root.toggleAttribute('data-listening', s.state !== 'idle');
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = s.state === 'playing' ? 'playing' : s.state === 'paused' ? 'paused' : 'none';
    for (const fn of this.subs) {
      try {
        fn(s);
      } catch {
        this.subs.delete(fn); // a page that has gone
      }
    }
  }
}

// ---------- the bar ----------
const bar = $('[data-listen-bar]');
let drawn = '';

// A one-line caption of the sentence being said, its word lit (PLAN.md P1-D): the playlist, the week's top and the brief
// play while their text is not on screen. Not on a story page that lights the words in its own text.
const cap = $('[data-lb-cap]');
let capLoop = 0;
let capKey = '';
function caption(p: Player, on: boolean) {
  if (!cap || framed) return;
  if (!on || root.dataset.words === 'off') {
    cancelAnimationFrame(capLoop);
    capLoop = 0;
    capKey = '';
    cap.hidden = true;
    return;
  }
  if (capLoop) return;
  const tick = () => {
    capLoop = requestAnimationFrame(tick);
    const w = p.word();
    const k = w ? `${w.step}:${w.from}` : '';
    if (k === capKey) return;
    capKey = k;
    if (!w || document.querySelector('.has-word')) return void (cap.hidden = true);
    const t = w.text;
    // The sentence around the word (cut to about 90 characters, the word kept in view).
    let a = Math.max(t.lastIndexOf('. ', w.from), t.lastIndexOf('؟ ', w.from), t.lastIndexOf('! ', w.from), t.lastIndexOf('؛ ', w.from));
    a = a < 0 ? 0 : a + 2;
    let b = t.slice(w.to).search(/[.!؟؛](\s|$)/);
    b = b < 0 ? t.length : w.to + b + 1;
    if (w.from - a > 60) a = t.indexOf(' ', w.from - 50) + 1;
    if (b - w.to > 40) b = t.lastIndexOf(' ', w.to + 40);
    cap.innerHTML = `${a > 0 ? '…' : ''}${esc(t.slice(a, w.from))}<mark>${esc(t.slice(w.from, w.to))}</mark>${esc(t.slice(w.to, b))}${b < t.length ? '…' : ''}`;
    cap.hidden = false;
  };
  capLoop = requestAnimationFrame(tick);
}

const UNITS: Record<Unit, [string, string]> = { part: ['بند', 'Part'], story: ['خبر', 'Story'] };
function paintBar(s: Snap, u: Unit) {
  if (!bar || framed) return;
  const unit = L(...UNITS[u]);
  bar.hidden = s.state === 'idle';
  bar.dataset.state = s.state;
  if (s.state === 'idle') return;
  const now = $<HTMLAnchorElement>('[data-lb-now]', bar)!;
  now.textContent = s.title;
  now.href = s.href || '#';
  $('[data-lb-pos]', bar)!.textContent = s.total > 1 ? `${unit} ${fmtNum(s.step + 1)} ${L('از', 'of')} ${fmtNum(s.total)}` : '';
  const track = $('[data-lb-track]', bar)!;
  const shape = `${s.key}:${s.total}`;
  if (shape !== drawn) {
    drawn = shape;
    track.innerHTML = s.total > 1 ? Array.from({ length: s.total }, (_, k) => `<button type="button" tabindex="-1" data-lb-to="${k}" aria-label="${unit} ${fmtNum(k + 1)}"></button>`).join('') : '';
  }
  $$('button', track).forEach((b, k) => {
    b.classList.toggle('done', k < s.step);
    b.classList.toggle('now', k === s.step);
  });
  const prev = $<HTMLButtonElement>('[data-lb="prev"]', bar)!;
  const next = $<HTMLButtonElement>('[data-lb="next"]', bar)!;
  prev.disabled = s.step <= 0;
  next.disabled = s.step >= s.total - 1;
  prev.setAttribute('aria-label', L(`${unit} قبلی`, `Previous ${unit.toLowerCase()}`));
  next.setAttribute('aria-label', L(`${unit} بعدی`, `Next ${unit.toLowerCase()}`));
  $('[data-lb="toggle"]', bar)!.setAttribute('aria-label', s.state === 'paused' ? L('ادامه', 'Resume') : L('مکث', 'Pause'));
  $('[data-lb="rate"]', bar)!.textContent = `${fmtNum(s.rate)}×`;
}

// ---------- which player: this window's, or the one of the window this page is framed in ----------
type Host = Window & { __khabarPlayer?: Player };
const framed = (() => {
  try {
    return window.top !== window && !!(window.top as Host).__khabarPlayer && !!window.frameElement?.hasAttribute('data-shell-frame');
  } catch {
    return false; // framed by another site: not ours
  }
})();
let local: Player | null = null;
/** The player to use from this page. */
export function player(): Player {
  if (framed) return (window.top as Host).__khabarPlayer!;
  return (local ??= new Player());
}
export const inShell = () => framed;

// ---------- the shell (the window that plays) ----------
let frame: HTMLIFrameElement | null = null;
let home = { url: '', title: '' };
const SKIP = /\.(xml|json|webmanifest|txt|png|jpe?g|webp|gif|svg|mp3|mp4|pdf)$/i;

/** A link of the site that opens a page: what the shell opens instead of leaving this one. */
function sitePage(a: HTMLAnchorElement): URL | null {
  if (!a.href || a.hasAttribute('download') || (a.target && a.target !== '_self')) return null;
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin || !u.pathname.startsWith(`${BASE}/`) || u.pathname.startsWith(`${BASE}/api/`) || SKIP.test(u.pathname)) return null;
  return u;
}
const external = (a: HTMLAnchorElement) => /^https?:/.test(a.href) && new URL(a.href).origin !== location.origin;
const sameDoc = (u: URL, base = location.href) => {
  const b = new URL(base);
  return u.pathname === b.pathname && u.search === b.search;
};

function openShell(url: string, push = true) {
  if (frame) {
    frame.contentWindow?.location.assign(url);
    return;
  }
  if (push) {
    home = { url: location.href, title: document.title };
    history.pushState({ shell: 1 }, '', url);
  }
  frame = document.createElement('iframe');
  frame.className = 'shell-frame';
  frame.dataset.shellFrame = '';
  frame.title = L('صفحه', 'Page');
  frame.src = url;
  frame.addEventListener('load', () => {
    try {
      const w = frame!.contentWindow!;
      if (w.location.origin !== location.origin) return;
      history.replaceState({ shell: 1 }, '', w.location.href);
      document.title = w.document.title;
    } catch {}
  });
  document.body.append(frame);
  root.dataset.shell = '';
}

function closeShell() {
  frame?.remove();
  frame = null;
  delete root.dataset.shell;
  delete root.dataset.frameModal;
  if (home.title) document.title = home.title;
}

function initShell(p: Player) {
  // After the page's own handlers (on window, the last stop of a click): a link they took care of is theirs.
  addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element).closest?.<HTMLAnchorElement>('a[href]');
    if (!a || p.state === 'idle') return;
    if (external(a) && !a.target) {
      a.target = '_blank'; // another site: in a tab of its own, so the sound goes on here
      a.rel = `${a.rel} noopener`.trim();
      return;
    }
    const u = sitePage(a);
    if (!u) return;
    if (!frame && sameDoc(u)) {
      // A place on this page goes as usual; this very page isn't loaded again (that would end the sound): to what plays.
      if (u.hash) return;
      e.preventDefault();
      const at = $('.is-speaking');
      return at ? at.scrollIntoView({ block: 'center', behavior: 'smooth' }) : scrollTo({ top: 0, behavior: 'smooth' });
    }
    e.preventDefault();
    // The page that plays is this one: back to it.
    if (frame && sameDoc(u, home.url)) {
      closeShell();
      history.pushState(null, '', home.url);
      return;
    }
    openShell(u.href);
  });
  // A search (or any form of the site that gets a page) while playing: the same.
  addEventListener('submit', (e) => {
    const f = e.target as HTMLFormElement;
    if (e.defaultPrevented || p.state === 'idle' || (f.method || 'get').toLowerCase() !== 'get' || (f.target && f.target !== '_self')) return;
    const u = new URL(f.action || location.href, location.href);
    if (u.origin !== location.origin || u.pathname.startsWith(`${BASE}/api/`)) return;
    e.preventDefault();
    u.search = new URLSearchParams(new FormData(f) as unknown as Record<string, string>).toString();
    openShell(u.href);
  });
  addEventListener('popstate', (e) => {
    const shell = (e.state as { shell?: number } | null)?.shell;
    if (frame && !shell) closeShell();
    else if (!frame && shell) openShell(location.href, false);
  });
  // Another page (the frame) changed the display settings or the voice: follow.
  addEventListener('storage', (e) => {
    if (e.key === 'khabar:voice' || e.key === 'khabar:voice-custom') voiceStates().catch(() => {});
    if (e.key === 'khabar:en-voice' || e.key === 'khabar:en-speaker') p.revoice().catch(() => {});
  });
  addEventListener('pagehide', () => p.stop());
}

// ---------- a page in the shell ----------
function initFramed(p: Player) {
  const top = window.top!.document.documentElement;
  // The bar of the window that plays shows what plays; this page's own bar stays hidden. Room is kept for it.
  const off = p.subscribe((s) => root.toggleAttribute('data-listening', s.state !== 'idle'));
  // Another site can't be shown in a frame: its links open in a tab of their own.
  document.addEventListener('click', (e) => {
    const a = (e.target as Element).closest?.<HTMLAnchorElement>('a[href]');
    if (a && external(a) && (!a.target || a.target === '_self' || a.target === '_top')) {
      a.target = '_blank';
      a.rel = `${a.rel} noopener`.trim();
    }
  });
  // The bar sits where this page's tab bar leaves room (it hides on scrolling down), and steps aside for a sheet.
  const sync = () => {
    top.dataset.chrome = root.dataset.chrome ?? 'show';
    top.toggleAttribute('data-frame-modal', !!document.querySelector('dialog[open], .player'));
  };
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['open'], childList: true, subtree: true });
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-chrome'] });
  sync();
  addEventListener('pagehide', () => {
    off();
    top.removeAttribute('data-frame-modal');
  });
}

// ---------- boot ----------
export function initListen() {
  document.addEventListener('en-voice-change', () => player().revoice().catch(() => {}));
  if (framed) {
    root.dataset.framed = '';
    return initFramed(player());
  }
  const p = player();
  (window as Host).__khabarPlayer = p;
  initShell(p);
  bar?.addEventListener('click', (e) => {
    const t = e.target as Element;
    const to = t.closest<HTMLElement>('[data-lb-to]');
    if (to) return p.jump(Number(to.dataset.lbTo));
    const action = t.closest<HTMLElement>('[data-lb]')?.dataset.lb;
    if (action === 'toggle') p.toggle();
    else if (action === 'prev') p.skip(-1);
    else if (action === 'next') p.skip(1);
    else if (action === 'back') p.seek(-10);
    else if (action === 'fwd') p.seek(10);
    else if (action === 'rate') p.cycleRate();
    else if (action === 'stop') p.stop();
  });
  if ('mediaSession' in navigator) {
    const on = (a: MediaSessionAction, fn: () => void) => {
      try {
        navigator.mediaSession.setActionHandler(a, fn);
      } catch {} // an action this browser doesn't know
    };
    on('play', () => p.resume());
    on('pause', () => p.pause());
    on('stop', () => p.stop());
    on('nexttrack', () => p.skip(1));
    on('previoustrack', () => p.skip(-1));
    on('seekbackward', () => p.seek(-10));
    on('seekforward', () => p.seek(10));
  }
}
