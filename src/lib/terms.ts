// Glossary terms found in a text (PLAN.md 2026-12-06: «معنی واژه‌ها برای همه»), for the story's card.json `terms` and an
// episode's words. Whole words only, as the page underlines them (src/scripts/extras.ts): the longest term at each
// place wins («مدل زبانی» over «مدل»), a plural is the same term («ایجنت‌ها» = «ایجنت»), and the match keeps the
// text's own spelling (a half space where the glossary has a space) so the page finds it again.
// No imports: shared by the build and tests/terms.test.mjs.

export const normTerm = (s: string) => s.toLowerCase().replace(/[\s‌_-]+/g, ' ').trim();
/** One spelling for a term and its plurals: «ایجنت‌های» → «ایجنت», «agents» → «agent». */
export const termStem = (k: string) => normTerm(k).replace(/(?: ?های| ?ها|(?<=[a-z]{3})s)$/, '');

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

/** Every term of the index in the text, in order, each once (by stem). */
export function findTerms<T>(text: string, index: TermIndex<T>): Hit<T>[] {
  const toks: { k: string; s: number; e: number }[] = [];
  for (const m of text.matchAll(WORD)) {
    const raw = m[0];
    const lead = raw.length - raw.replace(/^[.\-\u200c]+/, '').length;
    const core = raw.replace(EDGE, '');
    if (!core) continue;
    const s = m.index! + lead;
    toks.push({ k: wordKey(core), s, e: s + core.length });
  }
  const out: Hit<T>[] = [];
  const stems = new Set<string>();
  for (let i = 0; i < toks.length; i++) {
    for (let n = Math.min(index.longest, toks.length - i); n >= 1; n--) {
      const key = toks.slice(i, i + n).map((t) => t.k).join(' ');
      // As written, else its singular («ایجنت‌ها» → «ایجنت»).
      const item = index.map.get(key) ?? index.map.get(termStem(key));
      if (!item) continue;
      const stem = termStem(key);
      if (!stems.has(stem)) {
        stems.add(stem);
        out.push({ item, key, text: text.slice(toks[i].s, toks[i + n - 1].e), at: toks[i].s });
      }
      i += n - 1;
      break;
    }
  }
  return out;
}
