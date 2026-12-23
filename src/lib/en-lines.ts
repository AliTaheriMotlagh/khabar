// What «Listen» says on the English edition. Its stories are the sources' own words — tweets, mostly — and a voice
// stumbles over what those are made of: «🚀», «#OpenAI», «> quoted», «$5B», «~50%», «w/», 𝗯𝗼𝗹𝗱 letters, links. `speakable`
// gives it words instead, with the way back to the text on the page (`map`, server/_say.js toShown), so the word being
// said is lit there and a tapped one is found. `enStoryLines` says which parts of a story are read, `enSentences` cuts a
// paragraph into what a voice says in one go. No lookbehind in the patterns: older iPhones can't read a script with one.
// Shared by the build, the browser and tests/en-lines.test.mjs.
import { headlineEnd, type Line, type Part } from './lines.ts';

const SCALE: Record<string, string> = { k: 'thousand', m: 'million', mn: 'million', b: 'billion', bn: 'billion', t: 'trillion', tn: 'trillion' };
const COIN: Record<string, [string, string]> = { $: ['dollar', 'dollars'], '€': ['euro', 'euros'], '£': ['pound', 'pounds'] };
const PER: Record<string, string> = { month: 'month', mo: 'month', year: 'year', yr: 'year', week: 'week', wk: 'week', day: 'day', hour: 'hour', hr: 'hour', h: 'hour', minute: 'minute', min: 'minute', second: 'second', sec: 'second', s: 'second', user: 'user', seat: 'seat', token: 'token' };
const NUM = '\\d[\\d,]*(?:\\.\\d+)?';
const UNIT = '\\s?(?:thousand|million|billion|trillion|bn|mn|tn|[kmbt])\\b';
// Emoji, the signs that stand for bullets, and characters nobody sees.
const EMOJI = '(?:\\p{Extended_Pictographic}|\\p{Emoji_Modifier}|\\p{Regional_Indicator}|[\\u200b\\u200d\\u2060\\u2800\\ufe0e\\ufe0f\\ufeff\\uf8ff\\u20e3➤✦›‣•▸►◆◇■□●○★☆↳↑↓⇄])+';
// In this order: the mark a line starts with, an arrow, a link, an address (its name is enough), money, about / more /
// less than, per, emoji, styled letters, the sign of a hashtag, a handle or a share («$NVDA»), with / without, marks of emphasis, a bar or a
// dot between two parts.
const TOKEN = new RegExp(
  [
    '^(?:>+|[-–—•▪●‣*]+)\\s+',
    '\\s*(?:<?[-=]{1,2}>|[→➜➝⟶⇒➡]\\ufe0f?)\\s*',
    'https?:\\/\\/\\S+',
    '\\b(?:[a-z0-9-]+\\.)+(?:com|org|net|ai|io|dev|co|app|gov|edu|xyz|me|so|gg)\\/\\S*[^\\s.,;:!?)]',
    `(?:\\b(?:US|CA|AU|HK))?[$€£]${NUM}(?:${UNIT})?(?:\\s?[-–]\\s?[$€£]?${NUM}(?:${UNIT})?)?`,
    '[~≈]\\s?(?=[$€£]?\\d)',
    '[<>]\\s?(?=[$€£]?\\d)',
    `\\/(?:${Object.keys(PER).join('|')})\\b`,
    EMOJI,
    '[\\u{1d400}-\\u{1d7ff}]+',
    '[#@](?=[\\p{L}\\p{N}_])|\\$(?=\\p{L})',
    '\\bw\\/o?(?=\\s|\\p{L}|\\p{N})',
    '[*`]+',
    '\\s+[|·•‖]\\s+',
  ].join('|'),
  'giu',
);

/** The words for a token of TOKEN: '' drops it, null leaves it as it is. */
function words(token: string, before: string, after: string, english: boolean): string | null {
  const t = token.trim();
  if (!before && /\s$/.test(token) && /^[>\-–—•▪●‣*]+$/.test(t)) return '';
  if (/^(?:https?:|[*`]+$)/i.test(t)) return '';
  if (/^(?:<?[-=]{1,2}>|[→➜➝⟶⇒➡])/.test(t)) return english && /[\d%kmbx]$/i.test(before) && /^[~$€£]?\d/.test(after) ? ' to ' : before ? ', ' : '';
  if (/^[|·•‖]$/.test(t)) return ', ';
  if (english && /^[↑↓]$/.test(t) && /^\s?[$€£]?\d/.test(after)) return `${t === '↑' ? 'up' : 'down'}${/^\s/.test(after) ? '' : ' '}`;
  if (new RegExp(`^${EMOJI}$`, 'u').test(t)) return '';
  if (/^[\u{1d400}-\u{1d7ff}]/u.test(t)) return t.normalize('NFKC');
  if (t === '$') return '';
  if (t === '#' || t === '@') return /[\p{L}\p{N}]$/u.test(before) ? null : t === '#' && /^\d/.test(after) ? (english ? 'number ' : null) : '';
  if (/\.[a-z]+\//i.test(t)) return t.split('/')[0];
  if (!english) return null;
  const money = t.match(/([$€£])(\d[\d,.]*)\s?([a-z]+)?(?:\s?[-–]\s?[$€£]?(\d[\d,.]*)\s?([a-z]+)?)?$/i);
  if (money) {
    const [, sign, n, scale, n2, scale2] = money;
    if (!scale && !n2 && n.includes('.')) return null; // «$3.50»: every voice says its cents
    const name = (s?: string) => s && (SCALE[s.toLowerCase()] ?? s);
    return [n, name(scale), n2 && 'to', n2, name(scale2), COIN[sign][!scale && !n2 && n === '1' ? 0 : 1]].filter(Boolean).join(' ');
  }
  if (/^[~≈]$/.test(t)) return 'about ';
  if (t === '>') return /[\p{L}\p{N}]$/u.test(before) ? null : 'more than ';
  if (t === '<') return /[\p{L}\p{N}]$/u.test(before) ? null : 'less than ';
  if (t[0] === '/') return /[\p{L}\p{N}]$/u.test(before) ? ` per ${PER[t.slice(1).toLowerCase()]}` : null;
  if (/^w\/o$/i.test(t)) return /^\s/.test(after) ? 'without' : 'without ';
  if (/^w\/$/i.test(t)) return /^\s/.test(after) ? 'with' : 'with ';
  return null;
}

/** What a voice says for a paragraph as the page shows it (its spaces already single: highlight.ts), and the way back:
 *  [said from, shown from, said length, shown length] for each part that differs. */
export function speakable(text: string, lang = 'en'): { say: string; map: number[][] } {
  const map: number[][] = [];
  let say = '';
  let last = 0;
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(text); m; m = TOKEN.exec(text)) {
    const from = m.index;
    let to = from + m[0].length;
    const by = words(m[0], text.slice(0, from), text.slice(to), lang === 'en');
    if (by === null || by === m[0]) continue;
    say += text.slice(last, from);
    // A dropped mark takes the space after it along, so no two are left.
    if (!by && (!say || say.endsWith(' '))) while (text[to] === ' ') to++;
    map.push([say.length, from, by.length, to - from]);
    say += by;
    last = to;
    TOKEN.lastIndex = Math.max(to, TOKEN.lastIndex);
  }
  say = (say + text.slice(last)).trimEnd();
  return map.length ? { say, map } : { say: text, map };
}

/** A story as its English page has it: the source's paragraphs in their language, then the post it quotes. */
export type EnText = { title: string; paragraphs: string[]; lang?: string; quote?: { by: string; text: string } | null };

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
/** One paragraph (or a queue's headline, a line of ours) as a line for the English voices. `before` is said first and
 *  isn't on the page. */
export function enLine(post: number, i: number, text: string, lang = 'en', before = ''): Line {
  const shown = clean(text);
  const { say, map } = speakable(shown, lang);
  if (!before) return say === shown ? { text: shown, post, i, lang } : { text: shown, post, i, lang, say, map };
  return { text: shown, post, i, lang, say: before + say, map: [[0, 0, before.length, 0], ...map.map(([sf, ...rest]) => [sf + before.length, ...rest])] };
}

// «Dr.», «Inc.», «U.S.», «e.g.», «J. Smith»: not the end of a sentence.
const ABBR = /(?:^|[\s("“‘])(?:Mr|Mrs|Ms|Dr|Prof|Gen|Sen|Rep|Gov|Inc|Ltd|Co|Corp|vs|etc|St|Jr|Sr|No|approx|e\.g|i\.e|[A-Za-z](?:\.[A-Za-z])*)\.$/;
/** Where the sentence that `from` is in ends. */
function sentenceEnd(text: string, from: number): number {
  for (const m of text.slice(from).matchAll(/[.!?…]+["'”’)\]]*(?=\s|$)/g)) {
    const end = from + m.index! + m[0].length;
    const next = text.slice(end).trimStart();
    if (next && (/^\p{Ll}/u.test(next) || ABBR.test(text.slice(0, end)))) continue;
    return end;
  }
  return text.length;
}
/** The headline as a queue says it. One cut short on the page («…») is the start of the source's own text: its whole
 *  sentence, from there. */
export function enHeadline(t: EnText): string {
  if (!/…$/.test(t.title)) return t.title;
  const at = headlineEnd(t.paragraphs, t.title);
  if (!at || at[0] >= t.paragraphs.length) return t.title.replace(/…$/, '');
  const [p, char] = at;
  return clean([...t.paragraphs.slice(0, p), t.paragraphs[p].slice(0, sentenceEnd(t.paragraphs[p], char))].join(' '));
}

/** What is read of a story, `i` = 0 for its headline, else the paragraph's place on the page (the quoted post comes after
 *  them). The headline is left out when the text starts with it (a tweet named by its first sentence); `said` is the
 *  headline a queue has just read, and what the text repeats of it is left out. The reader's «what is read» setting
 *  (`part`): everything, or the headline alone or with the first paragraph («last» is the Persian edition's). */
export function enStoryLines(post: number, t: EnText, part: Part = 'all', said?: string): Line[] {
  const lang = t.lang || 'en';
  const texts = t.paragraphs.map(clean);
  const at = headlineEnd(texts, said ?? t.title);
  let body: Line[] = texts.map((text, k) => enLine(post, k + 1, text, lang));
  if (said !== undefined && at) body = body.flatMap((l, k) => (k < at[0] ? [] : k === at[0] ? [enLine(post, k + 1, l.text.slice(at[1]), lang)] : [l]));
  if (t.quote?.text) {
    const by = speakable(clean(t.quote.by)).say.replace(/\s*\(.*\)$/, '');
    body.push(enLine(post, texts.length + 1, t.quote.text, 'en', by ? `${by} wrote: ` : 'The post it quotes says: '));
  }
  body = body.filter((l) => /[\p{L}\p{N}]/u.test(l.say ?? l.text));
  const head = enLine(post, 0, t.title.replace(/…$/, ''));
  if (said !== undefined) return part === 'title' ? [] : part === 'lead' ? body.slice(0, 1) : body;
  if (!body.length) return [head];
  if (part === 'title') return at ? body.slice(0, 1) : [head];
  if (part === 'lead') return at ? body.slice(0, 1) : [head, body[0]];
  return at ? body : [head, ...body];
}

/** A paragraph in pieces of about a sentence (the first one short, so a voice that has to be made starts sooner): ends of
 *  sentences, not decimals («4.5») nor abbreviations («U.S.», «Dr.»); a long one is cut at a comma, else at a space —
 *  Chrome's network voices go silent in the middle of one that takes over ~15 seconds. Each is a part of the paragraph
 *  as it is (its spaces single), so the word timings know where it starts. */
export function enSentences(text: string): string[] {
  const all = clean(text);
  const out: [number, number][] = [];
  const add = (a: number, b: number) => {
    const last = out[out.length - 1];
    // Very short ones are said with their neighbour.
    if (last && Math.min(b - a, last[1] - last[0]) < 24 && b - last[0] < 190) last[1] = b;
    else if (b > a) out.push([a, b]);
  };
  let from = 0;
  for (const m of all.matchAll(/[.!?…]+["'”’)\]]*(?=\s|$)/g)) {
    const end = m.index! + m[0].length;
    if (end < all.length && ABBR.test(all.slice(from, end))) continue;
    add(from, end);
    from = end + 1;
  }
  add(from, all.length);
  const pieces = out.flatMap(([a, b]) => {
    const parts: string[] = [];
    for (; b - a > 200; ) {
      const head = all.slice(a, a + 170);
      const comma = Math.max(...[', ', '; ', ': ', ' — ', ' – ', ') '].map((x) => head.lastIndexOf(x)));
      const cut = comma > 60 ? comma + 1 : head.lastIndexOf(' ') > 0 ? head.lastIndexOf(' ') : 170;
      parts.push(all.slice(a, a + cut));
      a += cut;
    }
    return [...parts, all.slice(a, b)];
  });
  // A long first piece is cut at its first comma past 30 characters, so the first clip comes sooner.
  const first = pieces[0] ?? '';
  const at = first.length > 110 ? first.slice(30, 110).search(/[,;:]\s/) : -1;
  if (at >= 0 && first.length - (at + 31) >= 25) pieces.splice(0, 1, first.slice(0, at + 31), first.slice(at + 31));
  return pieces.map((p) => p.trim()).filter(Boolean);
}
