// The English edition's search engine (src/scripts/en-search.ts, /en/search/): runs in the reader's browser over
// /en/search/data.json and its text files. Every word of a query must be in a story, by its stem («launches» finds
// «launched»), in the headline first, then the names, who said it, the text; «GPT-6.2», «gpt 6.2» and «gpt6.2» are the
// same; a "quoted phrase" is found as written, -word leaves stories out; the last word matches as it is typed; a word no
// story has is read as its nearest one («antropic»); names that mean the same find each other (`synonyms`: «MoE»).
// No imports and no lookbehind (older iPhones): shared by the browser and tests/search.test.mjs.

export type Token = { /** Its stem. */ k: string; /** As written, folded. */ raw: string; at: number; end: number; /** Written onto the one before it («GPT-6.2», «H100»). */ joined: boolean };

/** One spelling: no capitals, accents or curly marks, no commas in numbers, no possessive. */
export const fold = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[’‘ʼ]/g, "'");
const foldWord = (s: string) => {
  const w = fold(s);
  return /^\d/.test(w) ? w.replace(/,/g, '') : w.replace(/'s?$/, '').replace(/['.]/g, '');
};

/** A word without its ending: a light one, so names stay whole («Mistral», «Texas» is only ever «texa» on both sides). */
export function stem(w: string): string {
  if (w.length < 4 || /[^a-z]/.test(w)) return w;
  if (/(?:ss|us|is)$/.test(w)) return w;
  let s = w.replace(/ies$/, 'y').replace(/s$/, '');
  if (s.length > 5 && s.endsWith('ing')) s = s.slice(0, -3);
  else if (s.length > 4 && s.endsWith('ed') && !s.endsWith('eed')) s = s.slice(0, -2);
  if (s !== w && /([bdgkmnprt])\1$/.test(s)) s = s.slice(0, -1);
  return s.length > 4 ? s.replace(/e$/, '') : s;
}

const WORD = /\p{Lu}(?:\.\p{Lu})+\b|\p{N}+(?:[.,]\p{N}+)*|[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu;
export function tokens(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(WORD)) {
    const raw = foldWord(m[0]);
    if (!raw) continue;
    const at = m.index!;
    const prev = out[out.length - 1];
    out.push({ k: stem(raw), raw, at, end: at + m[0].length, joined: !!prev && /^[\p{Pd}_./]?$/u.test(text.slice(prev.end, at)) });
  }
  return out;
}

const STOP = new Set('a an the of in on at to for from by with and or is are was were be been it its this that these those as about into how what when where which who why does do did can could will would should i me my we you your new news latest story stories'.split(' '));

/** Letters changed, added, dropped or swapped between two words; more than `max` is `max + 1`. */
export function distance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    if (Math.min(...row) > max) return max + 1;
    before = last;
    last = row;
  }
  return last[b.length];
}
const slack = (w: string) => (w.length < 4 ? 0 : w.length < 8 ? 1 : 2);
/** The name nearest to what was typed (a slip of the finger away), as its place in the list; −1 when none is. */
export function closest(query: string, names: string[]): number {
  const q = fold(query).replace(/[^\p{L}\p{N}]+/gu, '');
  const max = slack(q);
  let best = -1;
  let least = max + 1;
  if (max)
    names.forEach((n, i) => {
      const d = distance(q, fold(n).replace(/[^\p{L}\p{N}]+/gu, ''), max);
      if (d < least) [least, best] = [d, i];
    });
  return best;
}

/** `at`: ms; `imp`: 1–5, 0 when unknown. `body` may come later (Index.text). */
export type Doc = { id: number; title: string; names?: string; by?: string; body?: string; at: number; imp?: number };
export type Result = { id: number; score: number };
export type Found = {
  results: Result[];
  /** The stems to light up in a headline and a passage. */
  lit: Set<string>;
  /** What was searched instead of a word no story has. */
  fixed: string | null;
  /** No story has all the words: these have most of them. */
  partial: boolean;
};

const FIELDS = ['title', 'names', 'by', 'body'] as const;
const WEIGHT = [6, 4, 2, 1];
const GAP = 1e6; // a position: field × GAP + the word's place
type Alt = { seq: string[]; w: number };
type Unit = { alts: Alt[]; text: string };

export class Index {
  private docs: Doc[] = [];
  private place = new Map<number, number>();
  private post = new Map<string, Map<number, number[]>>();
  /** Words as written → how many stories have them (typing ahead, slips). */
  private words = new Map<string, number>();
  private length: number[] = [];
  private same = new Map<string, Alt[]>();

  /** `synonyms`: groups of names for one thing. */
  constructor(synonyms: string[][] = []) {
    for (const group of synonyms) {
      const seqs = group.map((n) => tokens(n).map((t) => t.k)).filter((s) => s.length);
      for (const s of seqs) {
        const key = s.join(' ');
        const others = seqs.filter((o) => o.join(' ') !== key).map((seq) => ({ seq, w: 0.8 }));
        if (others.length) this.same.set(key, [...(this.same.get(key) ?? []), ...others]);
      }
    }
  }
  get size() {
    return this.docs.length;
  }

  private put(i: number, field: number, text: string) {
    const seen = new Set<string>();
    const all = tokens(text);
    all.forEach((t, n) => {
      let docs = this.post.get(t.k);
      if (!docs) this.post.set(t.k, (docs = new Map()));
      const at = docs.get(i);
      if (at) at.push(field * GAP + n);
      else docs.set(i, [field * GAP + n]);
      if (!seen.has(t.raw)) this.words.set(t.raw, (this.words.get(t.raw) ?? 0) + 1);
      seen.add(t.raw);
    });
    if (field === 3) this.length[i] = all.length;
  }
  add(d: Doc) {
    const i = this.docs.push(d) - 1;
    this.place.set(d.id, i);
    FIELDS.forEach((f, k) => d[f] && this.put(i, k, d[f]!));
  }
  /** A story's text, once its file is here. */
  text(id: number, body: string) {
    const i = this.place.get(id);
    if (i === undefined || this.docs[i].body) return;
    this.docs[i].body = body;
    this.put(i, 3, body);
  }

  /** Where the words stand next to each other, by story. */
  private find(seq: string[]): Map<number, number[]> {
    const first = this.post.get(seq[0]);
    if (!first || seq.length === 1) return first ?? new Map();
    const rest = seq.slice(1).map((k) => this.post.get(k));
    const out = new Map<number, number[]>();
    if (rest.some((r) => !r)) return out;
    for (const [i, at] of first) {
      const sets = rest.map((r) => r!.get(i));
      if (sets.some((s) => !s)) continue;
      const hit = at.filter((p) => sets.every((s, n) => s!.includes(p + n + 1)));
      if (hit.length) out.set(i, hit);
    }
    return out;
  }

  /** The nearest word the stories have. */
  private near(w: string): string | null {
    const max = slack(w);
    if (!max || /\d/.test(w)) return null;
    let best: string | null = null;
    let score = 0;
    for (const [word, n] of this.words) {
      if (Math.abs(word.length - w.length) > max || /\d/.test(word)) continue;
      const d = distance(w, word, max);
      if (d > max) continue;
      const s = (n + 1) ** 0.5 * (d === 1 ? 4 : 1) * (word[0] === w[0] ? 3 : 1);
      if (s > score) [score, best] = [s, word];
    }
    return best;
  }
  private has = (t: Token) => this.post.has(t.k);

  /** `typing`: the last word may still be on its way («nvid»). */
  search(query: string, { now = Date.now(), typing = true }: { now?: number; typing?: boolean } = {}): Found {
    const none: Found = { results: [], lit: new Set(), fixed: null, partial: false };
    const units: Unit[] = [];
    const not: string[][] = [];
    let q = query.replace(/[“”«»]/g, '"');
    // "A phrase", as written; one that isn't closed yet is just words.
    q = q.replace(/(-?)"([^"]+)"/g, (_, minus: string, text: string) => {
      const seq = tokens(text).map((t) => t.k);
      if (seq.length) minus ? not.push(seq) : units.push({ alts: [{ seq, w: 1 }], text: `"${text}"` });
      return ' ';
    });
    q = q.replace(/(^|\s)-([\p{L}\p{N}][^\s"]*)/gu, (_, space: string, w: string) => {
      not.push(tokens(w).map((t) => t.k));
      return space;
    });
    const all = tokens(q);
    const open = typing && !/[\s"]$/.test(query) && !!all.length;
    const tail = open ? all[all.length - 1] : null;
    const isStop = (t: Token) => STOP.has(t.raw) && t !== tail;
    const plain = all.every((t) => STOP.has(t.raw)) && !units.length;
    let fixed = false;
    const said: string[] = units.map((u) => u.text);
    for (let i = 0; i < all.length; ) {
      // The longest run of words that has another name («mixture of experts»).
      let n = Math.min(6, all.length - i);
      while (n > 0 && !this.same.has(all.slice(i, i + n).map((t) => t.k).join(' '))) n--;
      const known = n > 0;
      if (!known) {
        n = 1;
        if (!plain && isStop(all[i]) && !all[i + 1]?.joined) {
          said.push(all[i].raw);
          i++;
          continue;
        }
        while (all[i + n]?.joined) n++; // «GPT-6.2», «H100»: one thing
      }
      const run = all.slice(i, i + n);
      const seq = run.map((t) => t.k);
      const alts: Alt[] = [{ seq, w: 1 }, ...(this.same.get(seq.join(' ')) ?? [])];
      const text = run.map((t) => t.raw).join(' ');
      let shown = q.slice(run[0].at, run[n - 1].end);
      // Written as one word there, and as two here («deep seek»), or the other way («opensource»).
      const next = all[i + n];
      if (n === 1 && next && !next.joined && !this.same.has(next.k)) {
        const both = stem(run[0].raw + next.raw);
        const df = this.post.get(both)?.size ?? 0;
        if (df && df > this.find([run[0].k, next.k]).size) {
          units.push({ alts: [{ seq: [both], w: 1 }, { seq: [run[0].k, next.k], w: 1 }], text: `${text} ${next.raw}` });
          said.push(`${shown} ${next.raw}`);
          i += 2;
          continue;
        }
      }
      if (n > 1 && !known) alts.push({ seq: [stem(run.map((t) => t.raw).join(''))], w: 0.9 });
      const last = run[n - 1];
      if (last === tail && last.raw.length > 1) {
        const ahead = [...this.words]
          .filter(([w]) => w !== last.raw && w.startsWith(last.raw))
          .sort((a, b) => b[1] - a[1])
          .slice(0, 40);
        const seen = new Set([last.k]);
        for (const [w] of ahead) {
          const k = stem(w);
          if (!seen.has(k)) alts.push({ seq: [...seq.slice(0, -1), k], w: 0.55 });
          seen.add(k);
        }
      }
      if (n === 1 && !this.has(last) && alts.length === 1) {
        for (let cut = 2; cut <= last.raw.length - 2; cut++) {
          const parts = [stem(last.raw.slice(0, cut)), stem(last.raw.slice(cut))];
          if (parts.every((p) => this.post.has(p)) && this.find(parts).size) alts.push({ seq: parts, w: 1 });
        }
        const near = alts.length === 1 && this.near(last.raw);
        if (near) {
          alts.push({ seq: [stem(near)], w: 1 }, ...(this.same.get(stem(near)) ?? []));
          shown = near;
          fixed = true;
        }
      }
      units.push({ alts, text });
      said.push(shown);
      i += n;
    }
    if (!units.length) return none;

    const N = this.docs.length;
    const mean = this.length.reduce((s, n) => s + (n || 0), 0) / (this.length.length || 1) || 1;
    const lit = new Set<string>();
    const scores = units.map(({ alts }) => {
      const by = new Map<number, number>();
      for (const { seq, w } of alts) {
        const docs = this.find(seq);
        if (!docs.size) continue;
        seq.forEach((k) => lit.add(k));
        const idf = Math.log(1 + (N - docs.size + 0.5) / (docs.size + 0.5));
        for (const [i, at] of docs) {
          let tf = 0;
          for (const p of at) {
            const f = Math.floor(p / GAP);
            tf += WEIGHT[f] / (f === 3 ? 0.5 + (0.5 * (this.length[i] || mean)) / mean : 1);
          }
          const s = (w * idf * tf * 2.2) / (tf + 1.2);
          if (s > (by.get(i) ?? 0)) by.set(i, s);
        }
      }
      return by;
    });
    const out = new Set(not.flatMap((seq) => [...this.find(seq).keys()]));
    const rank = (need: number): Result[] => {
      const list: Result[] = [];
      const every = new Set(scores.flatMap((s) => [...s.keys()]));
      const phrase = units.length > 1 ? this.find(units.flatMap((u) => u.alts[0].seq)) : null;
      for (const i of every) {
        if (out.has(i)) continue;
        const got = scores.filter((s) => s.has(i));
        if (got.length < need) continue;
        const d = this.docs[i];
        let s = got.reduce((sum, x) => sum + x.get(i)!, 0) * (got.length / units.length) ** 2;
        const near = phrase?.get(i);
        if (near) s *= near.some((p) => p < GAP) ? 1.5 : 1.25;
        const days = Math.max(0, now - d.at) / 864e5;
        s *= 1 + 0.35 * Math.exp(-days / 45) + 0.04 * (d.imp ?? 0);
        list.push({ id: d.id, score: s });
      }
      return list.sort((a, b) => b.score - a.score || b.id - a.id);
    };
    let results = rank(units.length);
    let partial = false;
    if (!results.length && units.length > 1) {
      results = rank(Math.max(1, Math.ceil(units.length / 2)));
      partial = results.length > 0;
    }
    return { results, lit, fixed: fixed && results.length ? said.join(' ') : null, partial };
  }
}

export type Piece = { text: string; hit: boolean };
/** A text in pieces, the words found marked. */
export function mark(text: string, lit: Set<string>): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  for (const t of tokens(text)) {
    if (!lit.has(t.k)) continue;
    // Two in a row are one mark, the space between them too.
    const gap = text.slice(last, t.at);
    const prev = out[out.length - 1];
    if (prev?.hit && /^[\s\p{Pd}_./]*$/u.test(gap)) prev.text += gap + text.slice(t.at, t.end);
    else {
      if (gap) out.push({ text: gap, hit: false });
      out.push({ text: text.slice(t.at, t.end), hit: true });
    }
    last = t.end;
  }
  if (last < text.length) out.push({ text: text.slice(last), hit: false });
  return out;
}

/** The part of a story's text that has the most of what was searched, about `size` characters, cut at words. */
export function snippet(text: string, lit: Set<string>, size = 180): Piece[] {
  if (text.length <= size) return mark(text, lit);
  const hits = tokens(text).filter((t) => lit.has(t.k));
  let from = 0;
  let best = 0;
  for (const h of hits) {
    const inside = new Set(hits.filter((t) => t.at >= h.at && t.end <= h.at + size - 30).map((t) => t.k)).size;
    if (inside > best) [best, from] = [inside, h.at];
  }
  from = Math.max(0, Math.min(from - 30, text.length - size));
  if (from) from = text.indexOf(' ', from) + 1 || from;
  let to = Math.min(text.length, from + size);
  if (to < text.length) to = Math.max(from + 1, text.lastIndexOf(' ', to));
  return mark(`${from ? '…' : ''}${text.slice(from, to)}${to < text.length ? '…' : ''}`, lit);
}
