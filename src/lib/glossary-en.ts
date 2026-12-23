// The English edition's glossary (data/glossary-en.json): written for English readers, one entry per idea with every
// name it goes by («MoE», "mixture-of-experts model"), a one-sentence definition and an everyday comparison. Its own
// file, not a translation of data/glossary.json: half of that one is English words a Persian reader may not know
// («Launch», «Details»). `exact` names count only as written (RAG, Rust, ML). Edited by
// hand; `skip` lists words looked at and left out.
import { getEn, type EnPost } from './en';
import { url } from './posts';
import { namesIn, type Hit, type Named } from './terms';

export type EnTerm = Named & { cat: string; def: string; simple?: string; /** Among the first to learn: its place in that order. */ start?: number; };
type File = { cats: [string, string][]; terms: EnTerm[]; skip: string[] };
const F = Object.values(import.meta.glob<File>('../../data/glossary-en.json', { eager: true, import: 'default' }))[0] ?? { cats: [], terms: [], skip: [] };

/** Every entry, A to Z. */
export const enGlossary: EnTerm[] = [...F.terms].sort((a, b) => a.term.localeCompare(b.term, 'en', { sensitivity: 'base', numeric: true }));
export const enTermCats: [string, string][] = F.cats;
/** The entry's place on /en/glossary/: `#kv-cache`. */
export const termSlug = (term: string) =>
  term
    .normalize('NFKD')
    .replace(/[^\x20-\x7e–]/g, '')
    .toLowerCase()
    .replace(/'/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
export const termHref = (t: EnTerm) => url(`en/glossary/#${termSlug(t.term)}`);

const find = namesIn(enGlossary);
/** A story's own words, a paragraph a line (a term never runs over from one into the next). */
const textOf = (e: EnPost) => [...e.body, e.quote?.text ?? ''].join('\n');

let hits: Map<number, Hit<EnTerm>[]> | null = null;
const allHits = () => (hits ??= new Map(getEn().map((e) => [e.id, find(textOf(e))])));
let uses: Map<EnTerm, EnPost[]> | null = null;
/** The stories that use a term, newest first. */
export function storiesWith(t: EnTerm): EnPost[] {
  if (!uses) {
    uses = new Map();
    for (const e of getEn()) for (const h of allHits().get(e.id) ?? []) uses.set(h.item, [...(uses.get(h.item) ?? []), e]);
  }
  return uses.get(t) ?? [];
}

const bare = (s: string) => s.replace(/[^a-z0-9]/gi, '').toLowerCase();
const initials = (s: string, all: boolean) =>
  s
    .split(/[\s-]+/)
    .filter((w) => all || !/^(of|the|and|for|to|in|a|an|with|as)$/i.test(w))
    .map((w) => bare(w)[0] ?? '')
    .join('');
const stands = (short: string, long: string) => bare(short).length > 1 && /[\s-]/.test(long) && [initials(long, true), initials(long, false)].includes(bare(short));
/** The short form of a long name, or what a short one stands for («Mixture of experts · MoE»), when it has one. */
export function otherName(t: EnTerm): string {
  const names = [...(t.exact ?? []), ...(t.aliases ?? [])].filter((n) => n !== t.term);
  return names.find((n) => !/\s/.test(n) && stands(n, t.term)) ?? names.find((n) => stands(t.term, n)) ?? '';
}

/** The words the last seven days' stories use more than usual, with how many of them do («this week's words»). */
export function termsOfWeek(n: number): { t: EnTerm; n: number }[] {
  const all = getEn();
  const from = Date.parse(all[0]?.date ?? '') - 7 * 864e5;
  const recent = all.filter((e) => Date.parse(e.date) > from).length;
  if (!recent) return [];
  return enGlossary
    .map((t) => {
      const uses = storiesWith(t);
      const now = uses.filter((e) => Date.parse(e.date) > from).length;
      return { t, n: now, more: now / recent / (uses.length / all.length || 1) };
    })
    .filter((x) => x.n >= 2 && x.more > 1.2 && storiesWith(x.t).length / all.length <= BASIC_SHARE)
    .sort((a, b) => b.more * Math.sqrt(b.n) - a.more * Math.sqrt(a.n))
    .slice(0, n);
}

/** A word in more than this share of the stories («model», «agent») is explained only to readers who asked for more. */
const BASIC_SHARE = 0.06;
const NORMAL_MAX = 6;
const MAX = 14;
/** `word`: as the story writes it; `more`: shown only on the setting «More». */
export type StoryWord = { t: EnTerm; slug: string; word: string; more: boolean };
/** The words to explain in a story, in reading order: the least common of them for every reader (at most six), the
 *  rest for readers who want more explained. */
export function wordsOf(e: EnPost): StoryWord[] {
  const share = (t: EnTerm) => storiesWith(t).length / Math.max(1, getEn().length);
  const rare = [...(allHits().get(e.id) ?? [])].sort((a, b) => share(a.item) - share(b.item)).slice(0, MAX);
  const normal = new Set(rare.filter((h) => share(h.item) <= BASIC_SHARE).slice(0, NORMAL_MAX));
  return rare.sort((a, b) => a.at - b.at).map((h) => ({ t: h.item, slug: termSlug(h.item.term), word: h.text, more: !normal.has(h) }));
}
