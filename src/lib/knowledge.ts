// What the AI learned across all stories (PLAN.md P2), kept in data/ and editable by hand:
// - data/glossary.json  technical terms with a one-line Persian explanation (P2-5): tapped on a story page, /glossary/
// - data/entities.json  people, companies, models and products, one Persian spelling each (P2-6): /who/<slug>/
// - data/lexicon.json   how a voice should say a Latin name or symbol in Persian (P2-2): the spoken lines in card.json
// - data/related.json   related stories by meaning, same-story clusters and threads, from embeddings (P2-4, P3-1)
// - data/threads.json   each thread's name and background (P3-1) · data/topics.json  topic page intros (P3-4)
// - data/daily/<day>.json, data/weekly/<week>.json  the morning podcast's host lines (P2-7), the weekly recap (P2-11)
// No imports beyond the files themselves (and src/lib/terms.ts), so the build, feeds and tests share it.

/** A glossary entry. `gv`: reviewed by the model (pipeline/glossary.py) — `def` is then general, `simple` explains it
 *  with an everyday comparison, `en` is its English form; `hidden`: an everyday word or a name, never shown;
 *  `gfail`: the review failed, the entry is as the extras wrote it. */
export type Term = { term: string; fa?: string; def: string; aliases?: string[]; simple?: string; en?: string; gv?: number; hidden?: boolean; gfail?: boolean };
export type EntityKind = 'person' | 'company' | 'model' | 'product';
/** `hidden`: a word the model took for a name (GPU, a disease, a concept): kept so the pipeline doesn't add it again,
 *  never shown. */
export type Entity = { slug: string; name_en: string; name_fa: string; kind: EntityKind; aliases?: string[]; about?: string; hidden?: boolean };
export type Related = { v?: number; model?: string; related: Record<string, number[]>; clusters: number[][]; threads?: number[][] };
/** A thread's name and «ماجرا تا اینجا» by the model (pipeline/threads.py), keyed by the thread's first story id. */
export type ThreadText = { title?: string; summary?: string };
/** «این روزها در …» at the top of a topic page (pipeline/topics.py, weekly). */
export type TopicIntro = { intro: string; stories?: number };
export type Daily = { day: string; intro: string; links: Record<string, string>; outro: string; ids: number[] };
export type Weekly = { week: string; from: string; to: string; title: string; intro: string; items: { id: number; line: string }[]; outro: string };

import { findTerms, termIndex as indexTerms, termStem, type TermIndex } from './terms';

const one = <T>(glob: Record<string, T>): T | undefined => Object.values(glob)[0];
const G = one(import.meta.glob<{ terms: Term[] }>('../../data/glossary.json', { eager: true, import: 'default' }));
const E = one(import.meta.glob<{ entities: Entity[] }>('../../data/entities.json', { eager: true, import: 'default' }));
const L = one(import.meta.glob<Record<string, string>>('../../data/lexicon.json', { eager: true, import: 'default' }));
const R = one(import.meta.glob<Related>('../../data/related.json', { eager: true, import: 'default' }));
const TH = one(import.meta.glob<{ items: Record<string, ThreadText> }>('../../data/threads.json', { eager: true, import: 'default' }));
const TO = one(import.meta.glob<{ items: Record<string, TopicIntro> }>('../../data/topics.json', { eager: true, import: 'default' }));
const DAILY = import.meta.glob<Daily>('../../data/daily/*.json', { eager: true, import: 'default' });
const WEEKLY = import.meta.glob<Weekly>('../../data/weekly/*.json', { eager: true, import: 'default' });

export const glossary = (): Term[] => [...(G?.terms ?? [])].filter((t) => !t.hidden).sort((a, b) => a.term.localeCompare(b.term, 'fa'));
/** Reviewed and kept: explained wherever it appears, not only where the model picked it. */
export const reviewed = (t: Term) => !!t.gv && !t.hidden && !t.gfail;
export const entities = (): Entity[] => E?.entities ?? [];
export const lexicon = (): Record<string, string> => L ?? {};
export const relatedFile = (): Related => R ?? { related: {}, clusters: [] };
export const threadText = (key: number): ThreadText => TH?.items?.[String(key)] ?? {};
export const topicIntro = (tag: string): TopicIntro | null => TO?.items?.[tag] ?? null;
export const dailyFor = (day: string): Daily | null => Object.values(DAILY).find((d) => d.day === day) ?? null;
export const weeklies = (): Weekly[] => Object.values(WEEKLY).sort((a, b) => (a.week < b.week ? 1 : -1));

const norm = (s: string) => s.toLowerCase().replace(/[\s‌_-]+/g, ' ').trim();

let entityIndex: Map<string, Entity> | null = null;
/** The entity a name refers to (English or Persian, any alias), or null. */
export function findEntity(name: string): Entity | null {
  if (!entityIndex) {
    entityIndex = new Map();
    for (const e of entities()) for (const n of [e.name_en, e.name_fa, e.slug, ...(e.aliases ?? [])]) if (n) entityIndex.set(norm(n), e);
  }
  return entityIndex.get(norm(name)) ?? null;
}

let termIndex: Map<string, Term> | null = null;
export function findTerm(name: string): Term | null {
  if (!termIndex) {
    termIndex = new Map();
    for (const t of G?.terms ?? []) for (const n of [t.term, t.fa, ...(t.aliases ?? [])]) if (n && !termIndex.has(norm(n))) termIndex.set(norm(n), t);
  }
  return termIndex.get(norm(name)) ?? null;
}

/** A story's term as the model picked it, with the glossary's review when there is one: the general explanation,
 *  the simple one and the English form. Not reviewed yet: the explanation written for this story (the glossary's own
 *  was written for another story, and may be wrong here). */
export function ownTerm(t: { term: string; def: string }): Term {
  const g = findTerm(t.term);
  return g && reviewed(g) ? { ...g, term: t.term } : { term: t.term, def: t.def };
}

// ---- every reviewed term in a text (src/lib/terms.ts) ----
/** card.json's `terms`: [the words as the text has them, explanation, simple explanation, English form, basic] — basic
 *  (1): a word in more than BASIC_SHARE of all stories, explained only to readers who asked for more (setting `terms`). */
export type CardTerm = [string, string, string, string, 0 | 1];
const BASIC_SHARE = 0.06;
let reviewedIndex: TermIndex<Term> | null = null;
const reviewedTerms = () => (reviewedIndex ??= indexTerms((G?.terms ?? []).filter(reviewed), (t: Term) => [t.term, t.fa, t.en, ...(t.aliases ?? [])]));
let usage: { n: number; df: Map<string, number> } | null = null;
/** How many of the texts use each reviewed term (once per text), for the basic flag. Computed once per build. */
export function termUsage(texts: () => string[]) {
  if (usage) return usage;
  const df = new Map<string, number>();
  const all = texts();
  for (const text of all) for (const h of findTerms(text, reviewedTerms())) df.set(h.item.term, (df.get(h.item.term) ?? 0) + 1);
  return (usage = { n: Math.max(1, all.length), df });
}
/** The terms to explain in a text: the model's picks first (never basic), then every reviewed term the text uses, the
 *  least common first, at most `max`. */
export function termsIn(text: string, own: Term[], texts: () => string[], max = 12): CardTerm[] {
  const u = termUsage(texts);
  const out: CardTerm[] = [];
  const stems = new Set<string>();
  const add = (word: string, t: Term, basic: 0 | 1) => {
    const stem = termStem(word);
    if (stems.has(stem) || stems.has(termStem(t.term)) || out.length >= max) return;
    stems.add(stem).add(termStem(t.term));
    out.push([word, t.def, t.simple ?? '', t.en ?? '', basic]);
  };
  for (const t of own) if (t.def) add(t.term, t, 0);
  // The rarest first: the readers who see only some of them (src/scripts/extras.ts) get the least known words.
  const share = (t: Term) => (u.df.get(t.term) ?? 0) / u.n;
  const hits = findTerms(text, reviewedTerms()).sort((a, b) => share(a.item) - share(b.item));
  for (const h of hits) add(h.text, h.item, share(h.item) > BASIC_SHARE ? 1 : 0);
  return out;
}

/** A URL-safe slug for an entity's page: its English name, lower case. */
export const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 60);

// ---- the spoken version (P2-2) ----
// What a Persian voice should say for the Latin names in a story: the lexicon's entries its lines use, shipped in its
// card.json (`lex`), where server/_say.js turns each line into its spoken form for every voice. The page shows the
// original. A hand edit of data/lexicon.json fixes every story on the next build.
let lowLex: Map<string, [string, string]> | null = null;
export function lexFor(lines: string[]): Record<string, string> {
  lowLex ??= new Map(Object.entries(lexicon()).filter(([k, v]) => k && v).map(([k, v]) => [k.toLowerCase(), [k, v]]));
  const out: Record<string, string> = {};
  for (const line of lines)
    for (const m of line.matchAll(/\$\d[\d,.]*\s?[KMBT]?\b|[A-Za-z][\w.+&'/-]*/g)) {
      const hit = lowLex.get(m[0].replace(/[.,'/&-]+$/, '').toLowerCase());
      if (hit) out[hit[0]] = hit[1];
    }
  return out;
}

// ---------- «پادکست خبر» (pipeline/podcast.py, scripts/podcast.mjs) ----------
export type PodcastLine = { who: 'g' | 'p'; text: string; id?: number; at?: number; end?: number };
export type Podcast = { day: string; title: string; ids: number[]; lines: PodcastLine[]; by_model?: number; audio?: { seconds: number; bytes: number; at: string } };
const PODS = import.meta.glob<Podcast>('../../data/podcast/*.json', { eager: true, import: 'default' });
/** The episodes, newest first (one a day). */
export const podcasts = (): Podcast[] => Object.values(PODS).sort((a, b) => b.day.localeCompare(a.day));

/** The glossary's names of the reviewed terms a text uses (the glossary page's «in the news» links). */
export const reviewedIn = (text: string): string[] => findTerms(text, reviewedTerms()).map((h) => h.item.term);
