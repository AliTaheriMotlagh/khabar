// Is a person on this page, and what is one visit? The rules behind the site's visit counts (src/scripts/visit.ts runs
// them in the page, server/live.js counts, /admin/ shows). No imports: tests/visit.test.mjs runs them from Node.

/** Without a touch, this long on screen counts as a person (seconds). Crawlers leave within a few. */
export const TIME_SIGN = 15;
/** This long without a page or a heartbeat ends a visit, as in Google Analytics (milliseconds). */
export const VISIT_GAP = 30 * 60_000;
/** Seconds without a touch, a key or a scroll after which a page on screen isn't being read any more. */
export const IDLE = 90;

/** Crawlers and headless browsers by user agent; server/_visitor.js has the full list (CUBOT is a phone maker). */
export const isRobotAgent = (ua: string) => /(?!cubot)\b[a-z]*bot\b|crawl|spider|headless|lighthouse|google-inspectiontool|preview/i.test(ua);

type Input = { type: string; isTrusted: boolean; pointerType?: string; clientX?: number; clientY?: number };
/**
 * Says whether an event is a person's sign: a touch, a press, a key, the wheel, or the mouse really moving (two places —
 * a browser reports one resting pointer by itself). A script's own events (`isTrusted: false`) never are, and `scroll`
 * isn't asked: `window.scrollTo` in a crawler makes the same event as a finger.
 */
export function signOfPerson() {
  let from: [number, number] | null = null;
  return (e: Input): boolean => {
    if (!e.isTrusted) return false;
    if (e.type !== 'pointermove') return e.type === 'pointerdown' || e.type === 'touchstart' || e.type === 'keydown' || e.type === 'wheel';
    if (e.pointerType && e.pointerType !== 'mouse') return true;
    const at: [number, number] = [e.clientX ?? 0, e.clientY ?? 0];
    if (!from) return (from = at), false;
    return Math.abs(at[0] - from[0]) + Math.abs(at[1] - from[1]) > 3;
  };
}

/** The visit this device is on: when it was last active, how many pages it has opened, the last of them, where it began,
 *  and what the server has been told of it (`said`: 0 nothing, 1 that it began, 2 / 5 that it reached that many pages). */
export type Visit = { at: number; n: number; path: string; ref: string; land: string; said: 0 | 1 | 2 | 5 };
/** One more page: the same visit, or a new one after VISIT_GAP. A reload isn't another page. */
export function nextPage(v: Visit | null, now: number, path: string, ref: string): Visit {
  if (!v || typeof v.at !== 'number' || now - v.at > VISIT_GAP || v.at > now + 60_000) return { at: now, n: 1, path, ref, land: path, said: 0 };
  return { ...v, at: now, n: v.path === path ? v.n : v.n + 1, path };
}
/** What this page view adds to the counts of visits: that one began (told with the first page a person was seen on, even
 *  if it began a page earlier), that it reached its second or fifth page. Each at most once a visit. */
export function marksOf(v: Visit): { s?: true; n?: 2 | 5; said: Visit['said'] } {
  const n = v.n >= 2 && v.said < 2 ? 2 : v.n >= 5 && v.said < 5 ? 5 : undefined;
  return { ...(v.said === 0 && { s: true as const }), ...(n && { n }), said: n ?? (v.said || 1) };
}

/** What is known of this device: when its guest id was made, whether it was ever counted, whether a person touched it. */
export type Reader = { since?: number; counted?: boolean; person?: boolean };
/** How long this reader has been coming: `new` the first time ever, `recent` under a week, `old`, or `back` (a reader from
 *  before the date was kept). */
export function ageOf(r: Reader, now: number): 'new' | 'recent' | 'old' | 'back' {
  if (!r.since) return 'back';
  if (!r.counted) return 'new';
  return now - r.since < 7 * 864e5 ? 'recent' : 'old';
}

/** Whether a story was read to its end: its last line was on screen, after a fair part of its reading time (so a jump to
 *  the bottom isn't a story read). */
export const readToEnd = (endSeen: boolean, seconds: number, minutes: number) => endSeen && seconds >= Math.max(5, minutes * 60 * 0.25);

/** The top of a chart of days when some were counted with the bots in them (one had 1,026 «readers»): the new days and
 *  an ordinary old day set the scale, and a taller old column is cut there. */
export function chartTop(days: { n: number; old?: boolean }[]) {
  const past = days.filter((d) => d.old).map((d) => d.n).sort((a, b) => a - b);
  return Math.max(1, ...days.filter((d) => !d.old).map((d) => d.n), past.length ? past[past.length >> 1] * 1.5 : 0);
}
