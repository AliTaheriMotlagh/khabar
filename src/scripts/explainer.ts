// A story as an explainer film (the video sheet's «توضیحی»): the story itself said word for word — the news film's own
// lines and clips (card.json `explain`, src/lib/posts.ts explainPlan) — over a picture directed like a motion-design
// explainer. Each paragraph is a scene pipeline/explainer.py directed: a layout (a path of parts joined by arrows, one
// subject in focus, two things compared, a grid, one of the story's pictures) and a few pieces on it (a heading, boxes
// with icons, chips, a number that counts up, a Latin name, a stamp, a picture, the source post), each brought in on
// the word that names it; then moves on cue words (a highlight, the camera pushing in, a strike, a tick, packets running
// along an arrow). A paragraph the model directed nothing for shows its own names and numbers as they're said, over its
// picture, or the words themselves large. Nothing is placed by coordinates: the scene is a tree of rows and columns
// (right to left), measured from its pieces and fitted into the frame, so the same scene makes a landscape film, a
// square post and a reel. A calm dark stage (a dot grid, two slow glows), captions with the word being said lit, a few
// soft hits on entrances over the film's music bed. Loaded with the first explainer (video.ts imports it).
import { FONT, YELLOW, back, day, ease, extras, isLatin, layout as placeWords, logo, rounded, type Img, type Word } from './video';
import { filmSound, type FilmScene, type FilmVideo } from './film';
import { SITE } from '../site';

/** Seconds of the opening card and the closing one. */
export const EX_INTRO = 2.2;
export const EX_OUTRO = 3.6;

export type ExEl = { kind: string; text: string; sub?: string; icon?: string; tone?: string; at?: string; pic?: number };
export type ExAct = { do: string; target: number; at: string };
export type ExScene = { layout: string; els: ExEl[]; acts?: ExAct[] };

const BG = '#070b18';
const CARD = '#111934';
const LINE = 'rgb(255 255 255 / .16)';
const MUTED = 'rgb(255 255 255 / .6)';
const OK = '#34d399';
const BAD = '#f87171';
const TONE: Record<string, string> = { accent: YELLOW, ok: OK, bad: BAD };
const toneOf = (el: ExEl) => TONE[el.tone ?? ''] ?? LINE;

// ---------- when things happen: the cue words, as the voice says them ----------
const FA = '۰۱۲۳۴۵۶۷۸۹';
const AR = '٠١٢٣٤٥٦٧٨٩';
/** A word as cue matching sees it (pipeline/explainer.py word_key): no punctuation or ZWNJ, Persian letters, Latin
 *  digits, lower case. */
export const cueKey = (w: string) =>
  w
    .replace(/[۰-۹]/g, (d) => String(FA.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR.indexOf(d)))
    .replace(/٫/g, '.')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/‌/g, '')
    .toLowerCase()
    .trim()
    .replace(/^[«"'(\[]+|[»"')\],.،؛:!?؟…]+$/g, '');
/** When the cue word is said in this scene («اجرا» cues «اجراش»), or null. */
export function cueAt(words: Word[], at: string | undefined): number | null {
  const key = at ? cueKey(at) : '';
  if (!key) return null;
  const w = words.find((w) => {
    const k = cueKey(w.text);
    return k === key || (key.length >= 3 && k.startsWith(key));
  });
  return w ? w.from : null;
}

/** A scene's pieces with the time each comes in, its moves with theirs; `quote` when there is nothing to draw but the
 *  words themselves (shown large); `ai` when the model directed it. */
type Cued = { data: ExScene | null; els: (ExEl & { t: number })[]; acts: (ExAct & { t: number })[]; quote: boolean; ai: boolean };
function auto(s: FilmScene): ExScene | null {
  // The paragraph's own: its Latin names and its numbers, as they're said, over its picture when it has one.
  const { callouts, tags } = extras(s.words);
  const els: ExEl[] = [];
  if (s.shot !== 'hook' && s.pics.length) els.push({ kind: 'image', text: '1', pic: 0 });
  for (const t of tags.filter((t) => t.text.length <= 26).slice(0, 3)) els.push({ kind: 'name', text: t.text, at: t.text.split(' ')[0] });
  for (const c of callouts.filter((c) => c.text.length <= 18).slice(0, 2)) els.push({ kind: 'number', text: c.text, at: c.text.split(' ')[0] });
  if (!els.length || (els.length === 1 && els[0].kind !== 'image' && s.shot === 'hook')) return null;
  return { layout: els[0].kind === 'image' ? 'figure' : els.length >= 2 ? 'grid' : 'focus', els };
}
export function cues(v: FilmVideo): Cued[] {
  return v.scenes.map((s) => {
    const own = (s.data as ExScene | null) ?? null;
    const data = own?.els?.length ? own : auto(s);
    if (!data) return { data: null, els: [], acts: [], quote: true, ai: false };
    const start = s.from + 0.15;
    const last = Math.max(start, s.to - 0.9);
    // Pieces this device can't draw (a source post the card lacks, a picture that didn't load) are left out; the moves'
    // targets (numbers from 1) follow the pieces kept.
    const els: (ExEl & { t: number })[] = [];
    const kept = new Map<number, number>();
    data.els.forEach((e, i) => {
      if ((e.kind === 'source' && !v.src) || (e.kind === 'image' && !s.pics[e.pic ?? 0])) return;
      els.push({ ...e, t: Math.min(last, cueAt(s.words, e.at) ?? start + 0.35 * els.length) });
      kept.set(i + 1, els.length);
    });
    // Never a bare stage after a cut: when nothing comes in during the scene's first second, its first piece comes in
    // at once (the rest keep their words).
    if (els.length && Math.min(...els.map((e) => e.t)) > start + 1) els[0].t = start + 0.2;
    const acts = (data.acts ?? []).flatMap((a) => {
      const t = cueAt(s.words, a.at);
      const target = kept.get(a.target);
      return t != null && target ? [{ ...a, target, t: Math.max(t, els[target - 1].t + 0.3) }] : [];
    });
    return { data, els, acts, quote: !els.length, ai: !!own?.els?.length };
  });
}

// ---------- icons: a few line drawings in a box from -1 to 1 ----------
function icon(ctx: CanvasRenderingContext2D, name: string, cx: number, cy: number, r: number) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(r, r);
  ctx.lineWidth = 0.14;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#fff';
  ctx.fillStyle = '#fff';
  const b = () => ctx.beginPath();
  const s = () => ctx.stroke();
  switch (name) {
    case 'user':
      b(), ctx.arc(0, -0.35, 0.32, 0, Math.PI * 2), s();
      b(), ctx.arc(0, 0.75, 0.62, Math.PI * 1.05, Math.PI * 1.95), s();
      break;
    case 'company':
      b(), ctx.rect(-0.6, -0.75, 0.75, 1.5), ctx.rect(0.15, -0.2, 0.5, 0.95), s();
      for (const y of [-0.45, -0.1, 0.25]) b(), ctx.moveTo(-0.38, y), ctx.lineTo(-0.08, y), s();
      break;
    case 'model':
      b();
      for (let i = 0; i < 6; i++) ctx.lineTo(0.75 * Math.cos((i * Math.PI) / 3 + Math.PI / 6), 0.75 * Math.sin((i * Math.PI) / 3 + Math.PI / 6));
      ctx.closePath(), s();
      b(), ctx.arc(0, 0, 0.22, 0, Math.PI * 2), ctx.fill();
      break;
    case 'chip':
      b(), ctx.rect(-0.5, -0.5, 1, 1), s();
      for (const p of [-0.25, 0.25]) {
        b(), ctx.moveTo(p, -0.5), ctx.lineTo(p, -0.8), ctx.moveTo(p, 0.5), ctx.lineTo(p, 0.8), ctx.moveTo(-0.5, p), ctx.lineTo(-0.8, p), ctx.moveTo(0.5, p), ctx.lineTo(0.8, p), s();
      }
      break;
    case 'money':
      b(), ctx.roundRect(-0.8, -0.5, 1.6, 1, 0.15), s();
      b(), ctx.arc(0, 0, 0.25, 0, Math.PI * 2), s();
      break;
    case 'chart':
      b(), ctx.moveTo(-0.75, 0.75), ctx.lineTo(0.75, 0.75), s();
      for (const [x, h] of [[-0.45, 0.5], [0, 1], [0.45, 0.75]]) b(), ctx.moveTo(x, 0.55), ctx.lineTo(x, 0.55 - h), s();
      break;
    case 'doc':
      b(), ctx.moveTo(-0.55, -0.8), ctx.lineTo(0.25, -0.8), ctx.lineTo(0.55, -0.5), ctx.lineTo(0.55, 0.8), ctx.lineTo(-0.55, 0.8), ctx.closePath(), s();
      for (const y of [-0.2, 0.15, 0.5]) b(), ctx.moveTo(-0.3, y), ctx.lineTo(0.3, y), s();
      break;
    case 'code':
      b(), ctx.moveTo(-0.35, -0.5), ctx.lineTo(-0.8, 0), ctx.lineTo(-0.35, 0.5), ctx.moveTo(0.35, -0.5), ctx.lineTo(0.8, 0), ctx.lineTo(0.35, 0.5), s();
      b(), ctx.moveTo(0.12, -0.6), ctx.lineTo(-0.12, 0.6), s();
      break;
    case 'globe':
      b(), ctx.arc(0, 0, 0.75, 0, Math.PI * 2), s();
      b(), ctx.ellipse(0, 0, 0.32, 0.75, 0, 0, Math.PI * 2), ctx.moveTo(-0.75, 0), ctx.lineTo(0.75, 0), s();
      break;
    case 'lock':
      b(), ctx.roundRect(-0.55, -0.1, 1.1, 0.85, 0.12), s();
      b(), ctx.arc(0, -0.1, 0.35, Math.PI, 0), s();
      break;
    case 'bolt':
      b(), ctx.moveTo(0.15, -0.85), ctx.lineTo(-0.45, 0.1), ctx.lineTo(0, 0.1), ctx.lineTo(-0.15, 0.85), ctx.lineTo(0.45, -0.1), ctx.lineTo(0, -0.1), ctx.closePath(), ctx.fill();
      break;
    case 'clock':
      b(), ctx.arc(0, 0, 0.75, 0, Math.PI * 2), s();
      b(), ctx.moveTo(0, -0.45), ctx.lineTo(0, 0), ctx.lineTo(0.32, 0.2), s();
      break;
    case 'data':
      b(), ctx.ellipse(0, -0.5, 0.6, 0.22, 0, 0, Math.PI * 2), s();
      b(), ctx.moveTo(-0.6, -0.5), ctx.lineTo(-0.6, 0.5), ctx.ellipse(0, 0.5, 0.6, 0.22, 0, Math.PI, 0, true), ctx.lineTo(0.6, -0.5), s();
      b(), ctx.ellipse(0, 0, 0.6, 0.22, 0, Math.PI, 0, true), s();
      break;
    case 'robot':
      b(), ctx.roundRect(-0.6, -0.4, 1.2, 1, 0.2), s();
      b(), ctx.moveTo(0, -0.4), ctx.lineTo(0, -0.75), s();
      b(), ctx.arc(0, -0.8, 0.1, 0, Math.PI * 2), ctx.arc(-0.25, 0.05, 0.1, 0, Math.PI * 2), ctx.fill();
      b(), ctx.arc(0.25, 0.05, 0.1, 0, Math.PI * 2), ctx.fill();
      break;
    case 'device':
      b(), ctx.roundRect(-0.6, -0.6, 1.2, 0.85, 0.08), s();
      b(), ctx.moveTo(-0.85, 0.5), ctx.lineTo(0.85, 0.5), s();
      break;
  }
  ctx.restore();
}

/** A number said aloud, counted up from zero as it comes in (not a year, not a version). */
function countUp(text: string, p: number): string {
  if (p >= 1) return text;
  const m = text.match(/^([0-9۰-۹]+)(?:([.٫])([0-9۰-۹]+))?(.*)$/);
  if (!m) return text;
  const fa = /[۰-۹]/.test(m[1]);
  const toLatin = (s: string) => s.replace(/[۰-۹]/g, (d) => String(FA.indexOf(d)));
  const whole = Number(toLatin(m[1]));
  const dec = m[3] ? m[3].length : 0;
  const value = Number(`${whole}${dec ? `.${toLatin(m[3])}` : ''}`);
  if (!Number.isFinite(value) || (dec === 0 && whole >= 1900 && whole <= 2100)) return text;
  let shown = (value * p).toFixed(dec);
  if (dec) shown = shown.replace('.', m[2]);
  if (fa) shown = shown.replace(/[0-9]/g, (d) => FA[Number(d)]);
  return shown + m[4];
}

// ---------- the painter ----------
type Item = ExEl & { t: number; w: number; h: number; x: number; y: number; big: boolean; lines: string[]; font: number };
type Node = { row: Node[]; gap: number } | { col: Node[]; gap: number } | { item: number } | { vs: true };
type Laid = { items: Item[]; arrows: [number, number][]; vs: { x: number; y: number; w: number; h: number } | null; s: number; ox: number; oy: number; down: boolean };

export function explainerPainter(ctx: CanvasRenderingContext2D, W: number, H: number, v: FilmVideo) {
  const REEL = H > W;
  const k = Math.min(W, H) / 720;
  const M = Math.round((REEL ? 40 : 64) * k);
  const { scenes, outro, opts } = v;
  const link = v.link ?? `${SITE.url.replace(/^https:\/\//, '')}/p/${v.id}`;
  const cued = cues(v);
  // Where the scene is drawn, above the captions.
  const A = REEL ? { x: M, y: 190 * k, w: W - 2 * M, h: H * 0.7 - 190 * k } : { x: M, y: 100 * k, w: W - 2 * M, h: H - 100 * k - 150 * k };
  const CAP_Y = REEL ? H * 0.8 : H - 64 * k;
  const CAP_SIZE = Math.round((REEL ? 40 : 30) * k);
  const CAP_CHARS = REEL ? 26 : 46;

  // ---------- once: the stage ----------
  const grid = document.createElement('canvas');
  grid.width = W;
  grid.height = H;
  {
    const g = grid.getContext('2d')!;
    g.fillStyle = BG;
    g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgb(255 255 255 / .07)';
    const step = 34 * k;
    for (let y = step / 2; y < H; y += step) for (let x = step / 2; x < W; x += step) g.fillRect(x, y, 2 * k, 2 * k);
    // A soft vignette, so the edges stay quiet.
    const vg = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
    vg.addColorStop(0, 'rgb(7 11 24 / 0)');
    vg.addColorStop(1, 'rgb(7 11 24 / .85)');
    g.fillStyle = vg;
    g.fillRect(0, 0, W, H);
  }
  const soft = new Map<Img, HTMLCanvasElement>();
  const blurred = (img: Img) => {
    let c = soft.get(img);
    if (c) return c;
    const tiny = document.createElement('canvas');
    tiny.width = Math.max(8, Math.round(W / 40));
    tiny.height = Math.max(8, Math.round(H / 40));
    const tx = tiny.getContext('2d')!;
    const s = Math.max(tiny.width / img.width, tiny.height / img.height);
    tx.drawImage(img, (tiny.width - img.width * s) / 2, (tiny.height - img.height * s) / 2, img.width * s, img.height * s);
    c = document.createElement('canvas');
    c.width = Math.round(W / 4);
    c.height = Math.round(H / 4);
    const cx = c.getContext('2d')!;
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(tiny, 0, 0, c.width, c.height);
    soft.set(img, c);
    return c;
  };

  // ---------- once per scene: the pieces measured, the tree laid out and fitted ----------
  const fontOf = (it: { kind: string; big: boolean }) => {
    const b = it.big ? 1.4 : 1;
    switch (it.kind) {
      case 'heading':
        return 44 * k * b;
      case 'box':
        return 28 * k * b;
      case 'chip':
        return 23 * k * b;
      case 'number':
        return 80 * k * b;
      case 'name':
        return 46 * k * b;
      case 'stamp':
        return 32 * k * b;
      default:
        return 22 * k;
    }
  };
  const wrap = (text: string, font: string, max: number, rows: number) => {
    ctx.font = font;
    const out: string[] = [];
    let line = '';
    for (const w of text.split(/\s+/)) {
      const next = line ? `${line} ${w}` : w;
      if (line && ctx.measureText(next).width > max && out.length < rows - 1) {
        out.push(line);
        line = w;
      } else line = next;
    }
    if (line) out.push(line);
    // What doesn't fit the last row is cut, with «…».
    const last = out.length - 1;
    if (last >= 0 && ctx.measureText(out[last]).width > max) {
      let cut = out[last];
      while (cut.includes(' ') && ctx.measureText(`${cut}…`).width > max) cut = cut.slice(0, cut.lastIndexOf(' '));
      out[last] = `${cut}…`;
    }
    return out;
  };
  function measure(n: number, e: ExEl & { t: number }, big: boolean): Item {
    const s = scenes[n];
    const it: Item = { ...e, w: 0, h: 0, x: 0, y: 0, big, lines: [], font: 0 };
    const f = (it.font = fontOf(it));
    const tw = (font: string, text: string) => ((ctx.font = font), ctx.measureText(text).width);
    switch (e.kind) {
      case 'heading': {
        it.lines = wrap(e.text, `900 ${f}px ${FONT}`, (REEL ? 600 : 860) * k, 2);
        it.w = Math.max(...it.lines.map((l) => tw(`900 ${f}px ${FONT}`, l)));
        it.h = it.lines.length * f * 1.4;
        break;
      }
      case 'box': {
        const ic = e.icon ? 44 * k * (big ? 1.3 : 1) + 16 * k : 0;
        const lw = tw(`700 ${f}px ${FONT}`, e.text);
        const sw = e.sub ? tw(`500 ${f * 0.68}px ${FONT}`, e.sub) : 0;
        it.w = Math.min((big ? 560 : 420) * k, Math.max((big ? 260 : 190) * k, 2 * 24 * k + ic + Math.max(lw, sw)));
        it.h = (e.sub ? 106 : 82) * k * (big ? 1.25 : 1);
        break;
      }
      case 'chip':
        it.w = tw(`600 ${f}px ${FONT}`, e.text) + 44 * k;
        it.h = f * 2.1;
        break;
      case 'number': {
        const vw = tw(`900 ${f}px ${FONT}`, e.text);
        const sw = e.sub ? tw(`500 ${24 * k}px ${FONT}`, e.sub) : 0;
        it.w = Math.max(vw, sw) + 24 * k;
        it.h = f * 1.15 + (e.sub ? 42 * k : 0) + 12 * k;
        break;
      }
      case 'name':
        it.w = tw(`800 ${f}px ${FONT}`, e.text) + 60 * k;
        it.h = f * 1.9;
        break;
      case 'stamp':
        it.w = tw(`900 ${f}px ${FONT}`, e.text) + 52 * k;
        it.h = f * 2.1;
        break;
      case 'image': {
        const img = s.pics[e.pic ?? 0];
        const maxW = (REEL ? 600 : big ? 620 : 520) * k;
        const maxH = (REEL ? 420 : big ? 400 : 330) * k;
        const r = img ? img.width / Math.max(1, img.height) : 1.6;
        const r2 = Math.min(2, Math.max(0.75, r));
        it.w = Math.min(maxW, maxH * r2);
        it.h = it.w / r2;
        break;
      }
      case 'source': {
        it.w = (REEL ? 600 : 520) * k;
        it.lines = v.src?.text || v.src?.title ? wrap((v.src.text || v.src.title)!.replace(/\s+/g, ' '), `500 ${21 * k}px ${FONT}`, it.w - 48 * k, 3) : [];
        it.h = 96 * k + it.lines.length * 32 * k + 16 * k;
        break;
      }
    }
    return it;
  }
  const sizeOf = (n: Node, items: Item[]): { w: number; h: number } => {
    if ('item' in n) return { w: items[n.item].w, h: items[n.item].h };
    if ('vs' in n) return { w: 70 * k, h: 70 * k };
    const ss = ('row' in n ? n.row : n.col).map((c) => sizeOf(c, items));
    if (!ss.length) return { w: 0, h: 0 };
    return 'row' in n
      ? { w: ss.reduce((a, s) => a + s.w, 0) + n.gap * (ss.length - 1), h: Math.max(...ss.map((s) => s.h)) }
      : { w: Math.max(...ss.map((s) => s.w)), h: ss.reduce((a, s) => a + s.h, 0) + n.gap * (ss.length - 1) };
  };
  function place(n: Node, x: number, y: number, items: Item[], out: { vs: Laid['vs'] }) {
    const me = sizeOf(n, items);
    if ('item' in n) {
      items[n.item].x = x;
      items[n.item].y = y;
      return;
    }
    if ('vs' in n) {
      out.vs = { x, y, w: me.w, h: me.h };
      return;
    }
    if ('row' in n) {
      // Right to left: the first child on the right.
      let cursor = x + me.w;
      for (const c of n.row) {
        const cs = sizeOf(c, items);
        cursor -= cs.w;
        place(c, cursor, y + (me.h - cs.h) / 2, items, out);
        cursor -= n.gap;
      }
    } else {
      let cursor = y;
      for (const c of n.col) {
        const cs = sizeOf(c, items);
        place(c, x + (me.w - cs.w) / 2, cursor, items, out);
        cursor += cs.h + n.gap;
      }
    }
  }
  const G = 34 * k;
  const row = (kids: Node[], gap = G): Node => ({ row: kids, gap });
  const col = (kids: Node[], gap = G): Node => ({ col: kids, gap });
  /** Rows of at most `per` (a reel's width holds two pieces side by side). */
  const rows = (ids: number[], per: number): Node[] => {
    const out: Node[] = [];
    for (let i = 0; i < ids.length; i += per) out.push(row(ids.slice(i, i + per).map((item) => ({ item }))));
    return out;
  };
  const laid: (Laid | null)[] = cued.map((c, n) => {
    if (c.quote || !c.data) return null;
    const lay = c.data.layout;
    const isBox = (e: ExEl) => e.kind === 'box';
    // The subject of a focus: its accent piece, else its first that isn't a heading (headings always go on top).
    const accentAt = c.els.findIndex((e) => e.tone === 'accent' && e.kind !== 'heading');
    const subjectAt = lay === 'focus' ? (accentAt >= 0 ? accentAt : c.els.findIndex((e) => e.kind !== 'heading')) : -1;
    const figureAt = lay === 'figure' ? c.els.findIndex((e) => e.kind === 'image') : -1;
    const items = c.els.map((e, i) => measure(n, e, i === subjectAt && c.els.length <= 4 && e.kind !== 'image' ? true : i === figureAt));
    const ids = items.map((_, i) => i);
    const heads = ids.filter((i) => items[i].kind === 'heading');
    const rest = ids.filter((i) => items[i].kind !== 'heading');
    const per = REEL ? 2 : 3;
    const under = (xs: number[]) => (xs.length ? rows(xs, per) : []);
    const top: Node[] = heads.map((item) => ({ item }));
    let tree: Node;
    const arrows: [number, number][] = [];
    let down = false;
    if (lay === 'path' && rest.filter((i) => isBox(items[i])).length >= 2) {
      const boxes = rest.filter((i) => isBox(items[i])).slice(0, 4);
      const others = rest.filter((i) => !boxes.includes(i));
      boxes.slice(1).forEach((b, i) => arrows.push([boxes[i], b]));
      // A reel's width holds two parts side by side; more go down the frame.
      down = REEL && boxes.length >= 3;
      const path = down ? col(boxes.map((item) => ({ item })), 58 * k) : row(boxes.map((item) => ({ item })), 84 * k);
      tree = col([...top, path, ...under(others)], 40 * k);
    } else if (lay === 'compare' && rest.length >= 2) {
      const [a, b, ...more] = rest;
      const pair = REEL ? col([{ item: a }, { vs: true }, { item: b }], 22 * k) : row([{ item: a }, { vs: true }, { item: b }], 40 * k);
      tree = col([...top, pair, ...under(more)], 40 * k);
    } else if (lay === 'figure' && figureAt >= 0) {
      const others = rest.filter((i) => i !== figureAt);
      tree = REEL || !others.length ? col([...top, { item: figureAt }, ...under(others)]) : col([...top, row([{ item: figureAt }, col(others.map((item) => ({ item })), 26 * k)], 48 * k)]);
    } else if (lay === 'focus' && subjectAt >= 0) {
      const others = rest.filter((i) => i !== subjectAt);
      tree = col([...top, { item: subjectAt }, ...under(others)], 44 * k);
    } else {
      tree = col([...top, ...rows(rest, rest.length === 4 ? 2 : per)], 40 * k);
    }
    const size = sizeOf(tree, items);
    // A reel's frame is tall: its pieces may grow more before they fill it.
    const s = Math.min(REEL ? 1.6 : 1.25, A.w / Math.max(1, size.w), A.h / Math.max(1, size.h));
    const box = { vs: null as Laid['vs'] };
    place(tree, 0, 0, items, box);
    return { items, arrows, vs: box.vs, s, ox: A.x + (A.w - size.w * s) / 2, oy: A.y + (A.h - size.h * s) / 2, down };
  });

  // Captions: each scene's words in runs short enough for two lines, broken after punctuation.
  const chunks = scenes.map((s, n) => {
    const max = cued[n].quote ? (REEL ? 40 : 70) : CAP_CHARS;
    const out: [number, number][] = [];
    let from = 0;
    let len = 0;
    s.words.forEach((w, i) => {
      if (i > from && (w.br || len + w.text.length + 1 > max)) {
        out.push([from, i]);
        from = i;
        len = 0;
      }
      len += w.text.length + 1;
      if (/[.،؛:!?؟…]$/.test(w.text) && len > max / 2 && i + 1 < s.words.length) {
        out.push([from, i + 1]);
        from = i + 1;
        len = 0;
      }
    });
    if (from < s.words.length) out.push([from, s.words.length]);
    return out;
  });

  // ---------- drawing ----------
  function stage(t: number, n: number | null) {
    ctx.drawImage(grid, 0, 0);
    const s = n != null ? scenes[n] : null;
    // A quote over its picture: the picture softly behind the words.
    if (s && n != null && cued[n].quote && s.pics[0]) {
      ctx.save();
      ctx.globalAlpha = 0.32 * ease((t - s.from) / 0.6);
      const b = blurred(s.pics[0]);
      ctx.drawImage(b, 0, 0, W, H);
      ctx.restore();
    }
    // Two slow glows in the brand's colours.
    const glow = (x: number, y: number, r: number, c: string) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, c);
      g.addColorStop(1, 'rgb(7 11 24 / 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    };
    glow(W * (0.22 + 0.06 * Math.sin(t * 0.21)), H * (0.2 + 0.05 * Math.cos(t * 0.17)), Math.max(W, H) * 0.5, 'rgb(47 79 216 / .2)');
    glow(W * (0.82 + 0.05 * Math.cos(t * 0.19)), H * (0.85 + 0.04 * Math.sin(t * 0.23)), Math.max(W, H) * 0.45, 'rgb(109 79 240 / .16)');
  }

  function chrome(t: number, n: number) {
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textBaseline = 'alphabetic';
    // The brand, top right; what this is, top left; the film's progress along the top edge.
    const ty = REEL ? 96 * k : 52 * k;
    logo(ctx, W - M - 15 * k, ty - 8 * k, 15 * k);
    ctx.fillStyle = '#fff';
    ctx.font = `800 ${21 * k}px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(SITE.name, W - M - 40 * k, ty);
    ctx.textAlign = 'left';
    ctx.fillStyle = MUTED;
    ctx.font = `500 ${17 * k}px ${FONT}`;
    ctx.fillText([v.meta?.type, day(v.date)].filter(Boolean).join(' · '), M, ty);
    const p = Math.min(1, Math.max(0, (t - EX_INTRO) / Math.max(1, outro - EX_INTRO)));
    ctx.fillStyle = 'rgb(255 255 255 / .1)';
    ctx.fillRect(0, 0, W, 4 * k);
    ctx.fillStyle = YELLOW;
    ctx.fillRect(W - W * p, 0, W * p, 4 * k);
    // A directed scene says the model arranged it (the words are the story's own).
    if (cued[n].ai) {
      ctx.font = `500 ${14 * k}px ${FONT}`;
      ctx.fillStyle = 'rgb(255 255 255 / .42)';
      ctx.textAlign = 'left';
      ctx.fillText('صحنه‌آرایی: هوش مصنوعی', M, REEL ? ty + 32 * k : H - 18 * k);
    }
    ctx.restore();
  }

  function captions(n: number, t: number, a: number) {
    const s = scenes[n];
    const quote = cued[n].quote;
    if (!quote && !opts.subs) return;
    if (!s.words.length) return;
    let cur = -1;
    for (let i = 0; i < s.words.length; i++) if (s.words[i].from <= t) cur = i;
    const c = chunks[n].find(([x, y]) => cur >= x && cur < y) ?? chunks[n][0];
    if (!c) return;
    const ws = s.words.slice(c[0], c[1]).map((w) => ({ ...w, br: false }));
    const size = quote ? Math.round((REEL ? 50 : 52) * k) : CAP_SIZE;
    ctx.save();
    ctx.globalAlpha *= a;
    ctx.font = `${quote ? 800 : 600} ${size}px ${FONT}`;
    const width = quote ? A.w * 0.92 : W - 2 * M - (REEL ? 0 : 160 * k);
    const placed = placeWords(ctx, ws, width);
    const lh = size * 1.5;
    const span = (r: typeof placed[number]) => (r.length ? Math.max(...r.map((it) => it.x + it.w)) - Math.min(...r.map((it) => it.x)) : 0);
    const y0 = quote ? A.y + A.h / 2 - ((placed.length - 1) * lh) / 2 + size * 0.35 : CAP_Y - (placed.length - 1) * lh;
    if (!quote) {
      const bw = Math.max(...placed.map(span)) + size * 1.2;
      ctx.fillStyle = 'rgb(4 6 16 / .62)';
      rounded(ctx, (W - bw) / 2, y0 - size * 1.05, bw, placed.length * lh + size * 0.3, size * 0.45);
      ctx.fill();
    }
    placed.forEach((r, i) => {
      const left = Math.min(...r.map((it) => it.x));
      const x0 = (W - span(r)) / 2 - left;
      for (const it of r) {
        const k2 = c[0] + it.k;
        const lit = k2 === cur;
        ctx.fillStyle = lit ? YELLOW : k2 < cur ? '#fff' : quote ? 'rgb(255 255 255 / .38)' : 'rgb(255 255 255 / .6)';
        ctx.direction = it.dir;
        ctx.textAlign = 'left';
        // In a quote the word being said rises a little.
        const lift = quote && lit ? -4 * k * ease((t - ws[it.k].from) / 0.15) : 0;
        ctx.fillText(ws[it.k].text, x0 + it.x, y0 + i * lh + lift);
      }
    });
    ctx.restore();
  }

  /** The camera: pushed in on the target of the scene's latest «focus», else a slow drift in. */
  function camera(n: number, t: number) {
    const L = laid[n]!;
    const s = scenes[n];
    const drift = 1 + 0.025 * ease((t - s.from) / Math.max(1, s.to - s.from));
    const f = cued[n].acts.filter((a) => a.do === 'focus' && a.t <= t).at(-1);
    let z = drift;
    let px = W / 2;
    let py = A.y + A.h / 2;
    const cx = px;
    const cy = py;
    if (f) {
      const it = L.items[f.target - 1];
      const tx = L.ox + (it.x + it.w / 2) * L.s;
      const ty = L.oy + (it.y + it.h / 2) * L.s;
      const want = Math.min(1.22, Math.max(1.08, Math.min((A.w * 0.55) / (it.w * L.s), (A.h * 0.55) / (it.h * L.s))));
      // In, held while it's talked about, then back out to the whole scene (gitdiagram's focus, then reset).
      const q = ease((t - f.t) / 0.9) * (1 - ease((t - f.t - 3.4) / 1.2));
      z = drift * (1 + (want - 1) * q);
      // Toward the target, not all the way: its neighbours stay in the frame.
      px = cx + (tx - cx) * q * 0.7;
      py = cy + (ty - cy) * q * 0.7;
    }
    ctx.translate(cx, cy);
    ctx.scale(z, z);
    ctx.translate(-px, -py);
  }

  function arrow(L: Laid, a: Item, b: Item, p: number, flowAt: number[], t: number) {
    // From a's facing side to b's: right to left in a row, top to bottom in a column.
    const [x1, y1, x2, y2] = L.down ? [a.x + a.w / 2, a.y + a.h + 8 * k, b.x + b.w / 2, b.y - 8 * k] : [a.x - 10 * k, a.y + a.h / 2, b.x + b.w + 10 * k, b.y + b.h / 2];
    const ex = x1 + (x2 - x1) * p;
    const ey = y1 + (y2 - y1) * p;
    ctx.save();
    ctx.strokeStyle = 'rgb(255 255 255 / .45)';
    ctx.lineWidth = 3 * k;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    if (p > 0.6) {
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const hs = 12 * k * ease((p - 0.6) / 0.4);
      ctx.fillStyle = 'rgb(255 255 255 / .75)';
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex - hs * Math.cos(ang - 0.5), ey - hs * Math.sin(ang - 0.5));
      ctx.lineTo(ex - hs * Math.cos(ang + 0.5), ey - hs * Math.sin(ang + 0.5));
      ctx.closePath();
      ctx.fill();
    }
    // Packets running along it toward the next part (a «flow» on its target).
    for (const at of flowAt) {
      for (let j = 0; j < 3; j++) {
        const u = (t - at - j * 0.28) / 0.85;
        if (u <= 0 || u >= 1) continue;
        const x = x1 + (x2 - x1) * u;
        const y = y1 + (y2 - y1) * u;
        ctx.fillStyle = YELLOW;
        ctx.shadowColor = YELLOW;
        ctx.shadowBlur = 14 * k;
        ctx.beginPath();
        ctx.arc(x, y, 6 * k, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    }
    ctx.restore();
  }

  function piece(n: number, it: Item, t: number) {
    const s = scenes[n];
    const local = t - it.t;
    if (local < 0) return;
    const a = ease(local / 0.45);
    const acts = cued[n].acts.filter((x) => L(n).items[x.target - 1] === it && x.t <= t);
    const struck = acts.find((x) => x.do === 'strike');
    ctx.save();
    ctx.globalAlpha *= a * (struck ? 1 - 0.5 * ease((t - struck.t) / 0.4) : 1);
    const cx = it.x + it.w / 2;
    const cy = it.y + it.h / 2;
    // Each kind comes in its own way: rising, popping, slamming, wiping.
    if (it.kind === 'stamp') {
      const p = ease(local / 0.28);
      const sc = 1.9 - 0.9 * p;
      ctx.translate(cx, cy);
      ctx.rotate(-0.12);
      ctx.scale(sc, sc);
      ctx.translate(-cx, -cy);
    } else if (it.kind !== 'image' && it.kind !== 'heading') {
      const sc = 0.86 + 0.14 * back(local / 0.5);
      ctx.translate(cx, cy + (1 - a) * 18 * k);
      ctx.scale(sc, sc);
      ctx.translate(-cx, -cy);
    }
    const tone = toneOf(it);
    const lit = acts.find((x) => x.do === 'highlight' || x.do === 'flow');
    const glowP = lit ? 1 - ease((t - lit.t - 0.6) / 1.2) : 0;
    ctx.textBaseline = 'middle';
    ctx.direction = 'rtl';
    switch (it.kind) {
      case 'heading': {
        ctx.font = `900 ${it.font}px ${FONT}`;
        ctx.textAlign = 'center';
        it.lines.forEach((line, i) => {
          const p = ease((local - i * 0.12) / 0.5);
          ctx.globalAlpha = a * p;
          ctx.fillStyle = '#fff';
          ctx.fillText(line, cx, it.y + (i + 0.5) * it.font * 1.4 + (1 - p) * 20 * k);
        });
        // The accent rule under it, drawing itself.
        ctx.fillStyle = YELLOW;
        const rw = 90 * k * ease((local - 0.2) / 0.5);
        ctx.fillRect(cx - rw / 2, it.y + it.h + 4 * k, rw, 5 * k);
        break;
      }
      case 'box': {
        ctx.fillStyle = CARD;
        rounded(ctx, it.x, it.y, it.w, it.h, 18 * k);
        ctx.fill();
        if (glowP > 0 || it.tone === 'accent') {
          ctx.shadowColor = YELLOW;
          ctx.shadowBlur = (12 + 28 * Math.max(0, glowP)) * k;
        }
        ctx.strokeStyle = lit ? YELLOW : tone;
        ctx.lineWidth = (it.tone || lit ? 2.5 : 1.5) * k;
        ctx.stroke();
        ctx.shadowBlur = 0;
        const pad = 24 * k;
        let right = it.x + it.w - pad;
        if (it.icon) {
          const r = 22 * k * (it.big ? 1.3 : 1);
          ctx.fillStyle = it.tone ? `${(TONE[it.tone] ?? '#6d8bff')}33` : 'rgb(109 139 255 / .2)';
          ctx.beginPath();
          ctx.arc(right - r, cy, r, 0, Math.PI * 2);
          ctx.fill();
          icon(ctx, it.icon, right - r, cy, r * 0.55);
          right -= 2 * r + 16 * k;
        }
        const room = right - (it.x + pad);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#fff';
        ctx.font = `700 ${it.font}px ${FONT}`;
        ctx.fillText(it.text, right, it.sub ? cy - it.font * 0.42 : cy, room);
        if (it.sub) {
          ctx.fillStyle = MUTED;
          ctx.font = `500 ${it.font * 0.68}px ${FONT}`;
          ctx.fillText(it.sub, right, cy + it.font * 0.62, room);
        }
        break;
      }
      case 'chip': {
        ctx.fillStyle = 'rgb(255 255 255 / .07)';
        rounded(ctx, it.x, it.y, it.w, it.h, it.h / 2);
        ctx.fill();
        ctx.strokeStyle = lit ? YELLOW : tone;
        ctx.lineWidth = 1.5 * k;
        ctx.stroke();
        ctx.fillStyle = it.tone ? TONE[it.tone] ?? '#fff' : '#fff';
        ctx.font = `600 ${it.font}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(it.text, cx, cy);
        break;
      }
      case 'number': {
        const vy = it.y + it.font * 0.6;
        if (glowP > 0) {
          ctx.shadowColor = YELLOW;
          ctx.shadowBlur = 30 * k * glowP;
        }
        ctx.fillStyle = it.tone === 'accent' || lit ? YELLOW : it.tone ? TONE[it.tone] ?? '#fff' : '#fff';
        ctx.font = `900 ${it.font}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(countUp(it.text, ease(local / 1.1)), cx, vy);
        ctx.shadowBlur = 0;
        const bw = Math.min(it.w * 0.6, 120 * k) * ease((local - 0.3) / 0.6);
        ctx.fillStyle = 'rgb(255 255 255 / .25)';
        ctx.fillRect(cx - bw / 2, it.y + it.font * 1.18, bw, 3 * k);
        if (it.sub) {
          ctx.fillStyle = MUTED;
          ctx.font = `500 ${24 * k}px ${FONT}`;
          ctx.fillText(it.sub, cx, it.y + it.font * 1.15 + 30 * k);
        }
        break;
      }
      case 'name': {
        const g = ctx.createLinearGradient(it.x, it.y, it.x + it.w, it.y + it.h);
        g.addColorStop(0, '#2f4fd8');
        g.addColorStop(1, '#6d4ff0');
        ctx.fillStyle = 'rgb(47 79 216 / .16)';
        rounded(ctx, it.x, it.y, it.w, it.h, 16 * k);
        ctx.fill();
        ctx.strokeStyle = lit || it.tone === 'accent' ? YELLOW : g;
        ctx.lineWidth = 2.5 * k;
        ctx.stroke();
        // Typed in, left to right.
        ctx.save();
        ctx.beginPath();
        ctx.rect(it.x, it.y, it.w * ease(local / 0.6), it.h);
        ctx.clip();
        ctx.fillStyle = '#fff';
        ctx.font = `800 ${it.font}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.direction = isLatin(it.text) ? 'ltr' : 'rtl';
        ctx.fillText(it.text, cx, cy + 2 * k);
        ctx.restore();
        break;
      }
      case 'stamp': {
        const c = it.tone && TONE[it.tone] ? TONE[it.tone] : YELLOW;
        ctx.strokeStyle = c;
        ctx.lineWidth = 4 * k;
        rounded(ctx, it.x, it.y, it.w, it.h, 10 * k);
        ctx.stroke();
        ctx.fillStyle = c;
        ctx.font = `900 ${it.font}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(it.text, cx, cy + 2 * k);
        break;
      }
      case 'image': {
        const img = s.pics[it.pic ?? 0];
        if (!img) break;
        // Wiped in from the right, then a slow push.
        ctx.save();
        const p = ease(local / 0.7);
        ctx.beginPath();
        ctx.roundRect(it.x + it.w * (1 - p), it.y, it.w * p, it.h, 20 * k);
        ctx.clip();
        const z = 1.02 + 0.05 * ease((t - it.t) / Math.max(1, s.to - it.t));
        const sc = Math.max(it.w / img.width, it.h / img.height) * z;
        ctx.drawImage(img, cx - (img.width * sc) / 2, cy - (img.height * sc) / 2, img.width * sc, img.height * sc);
        ctx.restore();
        ctx.strokeStyle = lit ? YELLOW : LINE;
        ctx.lineWidth = 2 * k;
        rounded(ctx, it.x, it.y, it.w, it.h, 20 * k);
        ctx.stroke();
        break;
      }
      case 'source': {
        const src = v.src!;
        ctx.fillStyle = '#f7f8fb';
        rounded(ctx, it.x, it.y, it.w, it.h, 20 * k);
        ctx.fill();
        const pad = 24 * k;
        const r = 26 * k;
        const ax = it.x + it.w - pad - r;
        const ay = it.y + pad + r;
        if (v.avatar) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(ax, ay, r, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(v.avatar, ax - r, ay - r, 2 * r, 2 * r);
          ctx.restore();
        } else {
          ctx.fillStyle = '#2f4fd8';
          ctx.beginPath();
          ctx.arc(ax, ay, r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.textAlign = 'right';
        ctx.fillStyle = '#0b1020';
        ctx.font = `800 ${22 * k}px ${FONT}`;
        ctx.fillText(src.name, ax - r - 14 * k, ay - 10 * k, it.w - 3 * pad - 2 * r);
        ctx.fillStyle = '#5b6478';
        ctx.font = `500 ${17 * k}px ${FONT}`;
        ctx.fillText(src.handle ? `@${src.handle}` : src.site, ax - r - 14 * k, ay + 16 * k);
        ctx.fillStyle = '#1c2333';
        ctx.font = `500 ${21 * k}px ${FONT}`;
        it.lines.forEach((line, i) => {
          ctx.direction = isLatin(line) ? 'ltr' : 'rtl';
          ctx.textAlign = isLatin(line) ? 'left' : 'right';
          ctx.fillText(line, isLatin(line) ? it.x + pad : it.x + it.w - pad, it.y + 96 * k + i * 32 * k, it.w - 2 * pad);
        });
        break;
      }
    }
    ctx.restore();
    // The moves drawn over it: a strike through, a tick.
    for (const x of acts) {
      const p = ease((t - x.t) / 0.4);
      ctx.save();
      if (x.do === 'strike') {
        ctx.strokeStyle = BAD;
        ctx.lineWidth = 5 * k;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(it.x + it.w + 6 * k, cy + 4 * k);
        ctx.lineTo(it.x + it.w + 6 * k - (it.w + 12 * k) * p, cy - 4 * k * p);
        ctx.stroke();
      } else if (x.do === 'check') {
        const r = 20 * k * back((t - x.t) / 0.45);
        const ox = it.x + 6 * k;
        const oy = it.y + 6 * k;
        ctx.fillStyle = OK;
        ctx.beginPath();
        ctx.arc(ox, oy, Math.max(0, r), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#06281c';
        ctx.lineWidth = 4 * k;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(ox - 8 * k, oy);
        ctx.lineTo(ox - 2 * k, oy + 6 * k);
        ctx.lineTo(ox + 9 * k, oy - 7 * k);
        ctx.globalAlpha *= p;
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  const L = (n: number) => laid[n]!;

  function scene(n: number, t: number, a: number, dy = 0) {
    if (a <= 0) return;
    ctx.save();
    ctx.globalAlpha = a;
    const lay = laid[n];
    if (lay) {
      ctx.save();
      ctx.translate(0, dy);
      camera(n, t);
      ctx.translate(lay.ox, lay.oy);
      ctx.scale(lay.s, lay.s);
      // Arrows first (under the boxes), each drawn as its far end comes in.
      for (const [i, j] of lay.arrows) {
        const b = lay.items[j];
        const p = ease((t - b.t + 0.25) / 0.45);
        if (p <= 0) continue;
        const flows = cued[n].acts.filter((x) => x.do === 'flow' && x.target - 1 === j).map((x) => x.t);
        arrow(lay, lay.items[i], b, p, flows, t);
      }
      if (lay.vs) {
        const p = ease((t - Math.max(...lay.items.slice(0, 2).map((x) => x.t))) / 0.4);
        ctx.globalAlpha = a * p;
        ctx.fillStyle = 'rgb(255 255 255 / .1)';
        ctx.beginPath();
        ctx.arc(lay.vs.x + lay.vs.w / 2, lay.vs.y + lay.vs.h / 2, lay.vs.w / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = `800 ${20 * k}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.direction = 'rtl';
        ctx.fillText('در برابر', lay.vs.x + lay.vs.w / 2, lay.vs.y + lay.vs.h / 2);
        ctx.globalAlpha = a;
      }
      for (const it of lay.items) piece(n, it, t);
      ctx.restore();
    }
    captions(n, t, 1);
    ctx.restore();
  }

  function opening(t: number) {
    stage(t, null);
    const grow = back(t / 0.6);
    if (grow > 0) logo(ctx, W / 2, H / 2 - 46 * k, 52 * k * grow, ease((t - 0.2) / 0.7), back((t - 0.8) / 0.35));
    ctx.save();
    ctx.textAlign = 'center';
    ctx.direction = 'rtl';
    const a1 = ease((t - 0.7) / 0.5);
    ctx.globalAlpha = a1;
    ctx.fillStyle = '#fff';
    ctx.font = `900 ${48 * k}px ${FONT}`;
    ctx.fillText(SITE.name, W / 2, H / 2 + 60 * k + (1 - a1) * 14 * k);
    ctx.globalAlpha = ease((t - 1) / 0.5);
    ctx.fillStyle = MUTED;
    ctx.font = `500 ${22 * k}px ${FONT}`;
    ctx.fillText(['خبر به زبان تصویر', v.meta?.type, day(v.date)].filter(Boolean).join(' · '), W / 2, H / 2 + 106 * k);
    ctx.restore();
  }

  function closing(t: number) {
    const a = ease((t - outro) / 0.6);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.drawImage(grid, 0, 0);
    logo(ctx, W / 2, H * 0.36, 46 * k, ease((t - outro - 0.1) / 0.6), back((t - outro - 0.5) / 0.35));
    ctx.textAlign = 'center';
    ctx.direction = 'rtl';
    ctx.fillStyle = '#fff';
    ctx.font = `900 ${46 * k}px ${FONT}`;
    ctx.fillText(SITE.name, W / 2, H * 0.36 + 100 * k);
    ctx.fillStyle = 'rgb(255 255 255 / .75)';
    ctx.font = `500 ${22 * k}px ${FONT}`;
    ctx.fillText('متن کامل و منبع این خبر:', W / 2, H * 0.36 + 156 * k);
    ctx.direction = 'ltr';
    ctx.fillStyle = YELLOW;
    ctx.font = `700 ${28 * k}px ${FONT}`;
    ctx.fillText(link, W / 2, H * 0.36 + 202 * k);
    ctx.direction = 'rtl';
    ctx.fillStyle = 'rgb(255 255 255 / .5)';
    ctx.font = `500 ${17 * k}px ${FONT}`;
    ctx.fillText('روایت: متن خود خبر · صحنه‌آرایی: هوش مصنوعی', W / 2, H * 0.36 + 248 * k);
    ctx.restore();
  }

  return (t: number) => {
    ctx.save();
    if (t < EX_INTRO - 0.35 || !scenes.length) {
      opening(t);
      ctx.restore();
      return;
    }
    let n = 0;
    while (n + 1 < scenes.length && scenes[n + 1].from <= t) n++;
    stage(t, n);
    // Into the first scene from the opening; between scenes, the old one lifts away as the new one builds.
    const into = ease((t - (EX_INTRO - 0.35)) / 0.45);
    const sinceCut = t - scenes[n].from + 0.3;
    if (n > 0 && sinceCut < 0.45) {
      const p = ease(sinceCut / 0.45);
      scene(n - 1, Math.min(t, scenes[n - 1].to), 1 - p, -26 * k * p);
      scene(n, t, p);
    } else scene(n, t, n === 0 ? into : 1);
    chrome(t, n);
    if (t >= outro) closing(t);
    ctx.restore();
  };
}

/** The film's sound (the voice and the news film's music bed, src/scripts/film.ts filmSound), with a few soft hits on
 *  the pieces coming in: at most three a scene, never two within 0.7 s, a stamp's thud, a pop for the rest. */
export function explainerSound(v: FilmVideo, rate: number): AudioBuffer {
  const sound = filmSound(v, rate);
  const out = sound.getChannelData(0);
  const hits: { t: number; kind: string }[] = [];
  for (const c of cues(v)) {
    let n = 0;
    for (const e of [...c.els].sort((a, b) => a.t - b.t)) {
      if (n >= 3 || hits.some((h) => Math.abs(h.t - e.t) < 0.7)) continue;
      hits.push({ t: e.t, kind: e.kind });
      n++;
    }
  }
  for (const h of hits) {
    const o = Math.round(h.t * rate);
    const thud = h.kind === 'stamp';
    const len = Math.round((thud ? 0.22 : 0.07) * rate);
    for (let i = 0; i < len && o + i < out.length; i++) {
      const s = i / rate;
      const f = thud ? 95 - 40 * (i / len) : 880 - 380 * (i / len);
      out[o + i] = Math.max(-1, Math.min(1, out[o + i] + (thud ? 0.16 : 0.035) * Math.exp(-s * (thud ? 18 : 60)) * Math.sin(2 * Math.PI * f * s)));
    }
  }
  return sound;
}
