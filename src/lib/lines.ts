// What «گوش دادن» reads of a story: its text, not its headline. Paragraph k of the story is line k + 1 of its card.json
// (0 is the headline; server/tts.js voices by that index). A brief's first line repeats its headline and a line that is
// only a link isn't worth hearing: both are skipped. A story with no text is read by its headline. Shared by the story
// page (the text on screen), the today playlist and the offline audio (card.json). Its Latin names are said the
// lexicon's way (`lex`, server/_say.js): `say` is what a voice reads, `map` takes a spoken character back to the shown one.
import { sayLine, toSaid, toShown } from '../../server/_say.js';

export type Line = {
  text: string;
  post: number;
  i: number;
  say?: string;
  map?: number[][];
  /** A line that isn't a story's paragraph (the podcast's host lines, the weekly recap): what /api/tts reads instead of
   *  post + i, e.g. `day=2026-11-18&k=intro` or `week=2026-11-20&k=3` (server/tts.js textOf). */
  src?: string;
  /** The language of a line of the English edition ('en'; a source's own: 'de', 'fr'…): never the Persian or the cloud
   *  voice (src/lib/en-lines.ts makes these). */
  lang?: string;
};
export type Lex = Record<string, string> | undefined;

// The browser's voices read Persian only: English words are said in Persian letters (server/_latin.js) when the
// lexicon has no spelling of its own. The cloud voice (server/tts.js) reads the text itself, English included.
const spoken = (l: Line, lex: Lex): Line => {
  const { say, map } = sayLine(l.text, lex, true);
  return say === l.text ? l : { ...l, say, map };
};
/** A line read on its own (a queue's headline, the podcast host's words), its Latin names said the lexicon's way. */
export const spokenLine = (l: Line, lex?: Lex): Line => (l.say || l.lang ? l : spoken(l, lex));
/** What a voice reads for a line. */
export const sayOf = (l: Line) => l.say ?? l.text;
/** What the cloud voice reads (server/tts.js: the lexicon's spellings, English left as it is): its clips' addresses
 *  hash this, so they stay the ones the CDN already keeps. */
export function cloudOf(l: Line) {
  if (!l.say || !l.map?.some((m) => m[4])) return sayOf(l);
  let out = '';
  let last = 0;
  for (const [sf, tf, sl, tl, latin] of l.map) {
    if (!latin) continue;
    out += l.say.slice(last, sf) + l.text.slice(tf, tf + tl);
    last = sf + sl;
  }
  return out + l.say.slice(last);
}
/** A character of what was said → the same place in the shown text. */
export const shownAt = (l: Line, i: number) => (l.map?.length ? toShown(l.map, i) : i);

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Which part of a story «گوش دادن» reads (the reader's setting `listen`): the whole text (default), the headline
 *  only, the headline and the first paragraph, or the headline and the last part («چرا مهمه؟», else the last
 *  paragraph). */
export type Part = 'all' | 'title' | 'lead' | 'last';
export const PARTS: Part[] = ['all', 'title', 'lead', 'last'];
export const isPart = (v: unknown): v is Part => PARTS.includes(v as Part);

/** `paragraphs`: the story's body then «چرا مهمه؟», as shown (empty ones are dropped, as the server does); `why`: how
 *  many of the last ones are «چرا مهمه؟». */
export function storyLines(post: number, title: string, paragraphs: string[], withTitle = false, lex?: Lex, part: Part = 'all', why = 0): Line[] {
  return partLines(plainLines(post, title, paragraphs, withTitle), post, title, paragraphs, part, why).map((l) => spoken(l, lex));
}
function partLines(all: Line[], post: number, title: string, paragraphs: string[], part: Part, why: number): Line[] {
  if (part === 'all') return all;
  const head: Line = { text: clean(title).replace(/…$/, ''), post, i: 0 };
  const body = all.filter((l) => l.i > 0);
  if (part === 'title' || !body.length) return [head];
  if (part === 'lead') return [head, body[0]];
  // The last part: «چرا مهمه؟» when the story has it (its paragraphs are the last `why` of `paragraphs`).
  const kept = paragraphs.map(clean).filter(Boolean).length;
  const whyLines = why > 0 ? body.filter((l) => l.i > kept - why) : [];
  return [head, ...(whyLines.length ? whyLines : body.slice(-1))];
}
function plainLines(post: number, title: string, paragraphs: string[], withTitle: boolean): Line[] {
  const head = clean(title).replace(/…$/, '');
  const all = paragraphs.map(clean).filter(Boolean);
  const again = all[0] && all[0].length < head.length + 20 && all[0].startsWith(head.slice(0, 30)) ? 1 : 0;
  const body = all.map((text, k) => ({ text, post, i: k + 1 })).filter(({ text, i }) => i > again && !/^\P{L}*https?:\/\/\S+$/u.test(text));
  if (!body.length) return [{ text: head, post, i: 0 }];
  return withTitle ? [{ text: head, post, i: 0 }, ...body] : body;
}

const LETTER = /[\p{L}\p{N}]/u;
/** Where a text has said a headline, when it starts with the same words: [paragraph, the character after them], else
 *  null. By letters and digits only: the two differ in capitals, emoji and full stops. */
export function headlineEnd(paragraphs: string[], title: string): [number, number] | null {
  const want = [...title.normalize('NFKC').toLowerCase()].filter((c) => LETTER.test(c));
  if (want.length < 8) return null;
  let k = 0;
  for (let p = 0; p < paragraphs.length; p++) {
    const text = paragraphs[p];
    let at = 0;
    for (const ch of text) {
      at += ch.length;
      for (const c of ch.normalize('NFKC').toLowerCase()) {
        if (!LETTER.test(c)) continue;
        if (k < want.length && c !== want[k]) return null;
        k++;
      }
      if (k < want.length) continue;
      // Only up to the end of a word («مدل» in «مدل‌های…» isn't it), and with the marks that close it.
      if (LETTER.test(text.slice(at).replace(/^\u200c+/, '').slice(0, 1))) return null;
      at += text.slice(at).match(/^[.!?…؟،؛:;,"'”’»)\]\s]*/)![0].length;
      return at < text.length ? [p, at] : [p + 1, 0];
    }
  }
  return null;
}
/** A story's text after its headline was read out (a queue): without what it repeats of it — a story the model hasn't
 *  named yet is named by its first sentence. For the voices that read the lines; the cloud's clips are whole paragraphs. */
export function afterHeadline(lines: Line[], title: string): Line[] {
  const at = headlineEnd(lines.map((l) => l.text), title);
  if (!at) return lines;
  const [first, ...rest] = lines.slice(at[0]);
  if (!first || !at[1]) return lines.slice(at[0]);
  const text = first.text.slice(at[1]);
  if (!first.say) return [{ ...first, text }, ...rest];
  const said = toSaid(first.map ?? [], at[1]);
  const map = (first.map ?? []).filter(([, tf]) => tf >= at[1]).map(([sf, tf, ...more]) => [sf - said, tf - at[1], ...more]);
  return [{ ...first, text, say: first.say.slice(said), map }, ...rest];
}

/** The same from a story's card.json. */
export type Card = { id: number; title: string; body?: string[]; why?: string | null; lex?: Record<string, string> };
export const cardLines = (card: Card, withTitle = false, part: Part = 'all') =>
  storyLines(card.id, card.title, [...(card.body ?? []), card.why ?? ''], withTitle, card.lex, part, card.why?.trim() ? 1 : 0);
