// Glossary terms found in a text (PLAN.md 2026-12-06: «معنی واژه‌ها برای همه»), for the story's card.json `terms` and an
// episode's words. Whole words only, as the page underlines them (src/scripts/extras.ts): the longest term at each
// place wins («مدل زبانی» over «مدل»), a plural is the same term («ایجنت‌ها» = «ایجنت»), and the match keeps the
// text's own spelling (a half space where the glossary has a space) so the page finds it again.
// No imports: shared by the build and tests/terms.test.mjs.

export const normTerm = (s: string) => s.toLowerCase().replace(/[\s‌_-]+/g, ' ').trim();
/** One spelling for a term and its plurals: «ایجنت‌های» → «ایجنت», «agents» → «agent». */
export const termStem = (k: string) => normTerm(k).replace(/(?: ?های| ?ها|([a-z]{3})s)$/, (_, stem = '') => stem);

// Latin and Persian runs are separate words («APIها» is «API» + «ها»), as the page's whole-word check has it.
const WORD = /[A-Za-z0-9][A-Za-z0-9.+#-]*|[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿‌]+/g;
const EDGE = /^[.\-‌]+|[.\-‌]+$/g;
/** A word as the index has it: its ezafe dropped («پنجره‌ی» → «پنجره»). */
const wordKey = (w: string) => normTerm(w).replace(/ (?:ی|ای)$/, '');
/** Whether two neighbouring letters belong to one word (same script): a term must not start or end inside one. */
export const joins = (a: string | undefined, b: string | undefined) => {
  const kind = (c?: string) => (!c ? 0 : /[A-Za-z0-9]/.test(c) ? 1 : /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/.test(c) ? 2 : /\p{L}|\p{N}/u.test(c) ? 3 : 0);
  return kind(a) !== 0 && kind(a) === kind(b);
};

export type TermIndex<T> = { map: Map<string, T>; longest: number };

export function termIndex<T>(items: T[], names: (t: T) => (string | undefined)[]): TermIndex<T> {
  const map = new Map<string, T>();
  let longest = 1;
  for (const t of items)
    for (const n of names(t)) {
      const k = n && normTerm(n);
      // Two letters or fewer is a word part, not a term («AI» excepted: Latin capitals are kept by length 2).
      if (!k || k.length < 2 || (k.length < 3 && /[^a-z0-9]/.test(k)) || map.has(k)) continue;
      map.set(k, t);
      longest = Math.max(longest, k.split(' ').length);
    }
  return { map, longest: Math.min(longest, 6) };
}

export type Hit<T> = { item: T; key: string; text: string; at: number };

/** A name's words as findTerms sees them in a text («CI/CD» → «ci cd»): for names with marks inside them. */
export const nameKey = (s: string) => [...s.matchAll(WORD)].map((m) => wordKey(m[0].replace(EDGE, ''))).filter(Boolean).join(' ');

// A term never runs on over the end of a sentence or a line («…in its context. Window managers…»).
const STOP = /[.!?;:,…،؛؟](?:\s|$)|\n/;

/** Every term of the index in the text, in order, each once (by stem). `accept` may refuse a match by the text's own
 *  spelling («rag» isn't «RAG»); a shorter term at that place, or the same one later on, is then still found. */
export function findTerms<T>(text: string, index: TermIndex<T>, accept?: (item: T, text: string) => boolean): Hit<T>[] {
  const toks: { k: string; s: number; e: number; stop: boolean }[] = [];
  for (const m of text.matchAll(WORD)) {
    const raw = m[0];
    const lead = raw.length - raw.replace(/^[.\-\u200c]+/, '').length;
    const core = raw.replace(EDGE, '');
    if (!core) continue;
    const s = m.index! + lead;
    const prev = toks.at(-1);
    toks.push({ k: wordKey(core), s, e: s + core.length, stop: !!prev && STOP.test(text.slice(prev.e, s)) });
  }
  const out: Hit<T>[] = [];
  const stems = new Set<string>();
  for (let i = 0; i < toks.length; i++) {
    let most = 1;
    while (most < Math.min(index.longest, toks.length - i) && !toks[i + most].stop) most++;
    for (let n = most; n >= 1; n--) {
      const key = toks.slice(i, i + n).map((t) => t.k).join(' ');
      // As written, else its singular («ایجنت‌ها» → «ایجنت»).
      const item = index.map.get(key) ?? index.map.get(termStem(key));
      if (!item) continue;
      const found = text.slice(toks[i].s, toks[i + n - 1].e);
      if (accept && !accept(item, found)) continue;
      const stem = termStem(key);
      if (!stems.has(stem)) {
        stems.add(stem);
        out.push({ item, key, text: found, at: toks[i].s });
      }
      i += n - 1;
      break;
    }
  }
  return out;
}

/** An entry with several names: `exact` ones count only as written («RAG», «Rust», «ML» — «rag» and «rust» are words). */
export type Named = { term: string; aliases?: string[]; exact?: string[] };
const flat = (s: string) => s.replace(/[\s_-]+/g, ' ').trim();
/** Finds the entries a text names (the English glossary, data/glossary-en.json): each once, by whichever of its names
 *  comes first, the longest name at a place («agent harness», not «agent»). A term listed in its own `exact` is matched
 *  in that case only. */
export function namesIn<T extends Named>(items: T[]): (text: string) => Hit<T>[] {
  const names = items.flatMap((t) => [
    ...[t.term, ...(t.aliases ?? [])].filter((n) => !t.exact?.includes(n)).map((name) => ({ t, name, exact: false })),
    ...(t.exact ?? []).map((name) => ({ t, name, exact: true })),
  ]);
  const index = termIndex(names, (n) => [nameKey(n.name)]);
  const asWritten = (n: (typeof names)[number], found: string) => !n.exact || flat(found) === flat(n.name) || flat(found) === `${flat(n.name)}s`;
  return (text) => {
    const seen = new Set<T>();
    const out: Hit<T>[] = [];
    for (const h of findTerms(text, index, asWritten)) {
      if (seen.has(h.item.t)) continue;
      seen.add(h.item.t);
      out.push({ ...h, item: h.item.t });
    }
    return out;
  };
}

/** Where a word stands in a text on its own («RAG» in "a RAG index", never inside "storage"): in its own spelling
 *  first, else (`anyCase`) in any; −1 when it isn't there. The page underlines there (src/scripts/extras.ts). */
export function wordAt(text: string, word: string, anyCase = true): number {
  const find = (hay: string, needle: string) => {
    for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + 1))
      if (!joins(hay[at - 1], needle[0]) && !joins(needle.at(-1), hay[at + needle.length])) return at;
    return -1;
  };
  if (!word) return -1;
  const at = find(text, word);
  return at >= 0 || !anyCase ? at : find(text.toLowerCase(), word.toLowerCase());
}
