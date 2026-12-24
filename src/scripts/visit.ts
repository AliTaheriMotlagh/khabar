// The visit counts' side in the page: a page is told to the server as a `load`, and as a `view` only once a person is seen
// on it (the rules: src/lib/visit.ts; what is counted: server/live.js). Then slow heartbeats while it's on screen, and
// when it's left, how long it was really looked at and whether a story was read to its end. Nothing about the reader is
// sent but the random id of this device, which the server only keeps hashed. Nothing here is on the page's way: it starts
// after everything a reader sees.
import { $, guest, myName, putBack, store, takeEvents } from './core';
import { player } from './listen';
import { SITE } from '../site';
import { IDLE, TIME_SIGN, ageOf, isRobotAgent, marksOf, nextPage, readToEnd, signOfPerson, type Reader, type Visit } from '../lib/visit';

type Answer = { online: number; chat: string | null; counted?: boolean; day?: string };
type Hooks<T extends Answer> = { send: (body: Record<string, unknown>) => Promise<T>; show: (d: T) => void; post?: number };

const BEAT = 75_000;
const NOW = 'visit-now'; // the visit this device is on (`visit` is game.ts's: new since the last visit)
const visible = () => document.visibilityState === 'visible';
/** A page of the site opened over this one by the player's shell (listen.ts): that one is being read, not this. */
const covered = () => !!$('iframe[data-shell-frame]');
const reader = () => store.get<Reader>('reader', {});
/** The owner's own device (the switch in /admin/), and the pages only the owner and the runner open: never counted. */
const mine = () => store.get('owner', false) || /\/(admin|studio)\/$/.test(location.pathname);
const installed = () => matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
/** Where this visit came from (for the owner's page): a campaign's utm_source, the site that linked here, or nothing
 *  (typed, a bookmark, the installed app). Only the site's name is sent. */
function cameFrom() {
  const utm = new URL(location.href).searchParams.get('utm_source');
  if (utm) return utm.slice(0, 40);
  try {
    const r = new URL(document.referrer);
    return r.hostname === location.hostname ? 'internal' : `${r.protocol}//${r.hostname}`;
  } catch {
    return 'direct';
  }
}
const zone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
};
/** Something is playing or being read aloud: the reader is here without touching anything. */
const playing = () => player().state === 'playing' || [...document.querySelectorAll<HTMLMediaElement>('video, audio')].some((m) => !m.paused && !m.muted && !m.ended);
/** Sent even while the page is going away. */
function beacon(body: Record<string, unknown>) {
  const url = `${SITE.api}/api/live/`;
  const text = JSON.stringify(body);
  try {
    if (navigator.sendBeacon?.(url, text)) return;
  } catch {}
  fetch(url, { method: 'POST', body: text, keepalive: true }).catch(() => {});
}

export function startVisit<T extends Answer>(hooks: Hooks<T>) {
  if (visible()) return void open(hooks);
  // Opened in a background tab, or prerendered: a page nobody has looked at yet isn't a page view.
  const wait = () => visible() && (document.removeEventListener('visibilitychange', wait), open(hooks));
  document.addEventListener('visibilitychange', wait);
}

function open<T extends Answer>({ send, show, post }: Hooks<T>) {
  const base = { guest: guest(), post, path: location.pathname };
  const quiet = (p: Promise<T>) => p.then(show, () => {});
  if (mine()) return void quiet(send({ ...base, load: true, owner: true }));
  if (navigator.webdriver === true || isRobotAgent(navigator.userAgent)) return void quiet(send({ ...base, load: true, auto: true }));

  let visit: Visit = nextPage(store.get<Visit | null>(NOW, null), Date.now(), location.pathname, cameFrom());
  store.set(NOW, visit);

  // ---------- a person? ----------
  let day: string | undefined; // the day the load was counted on
  let counted = false; // this page's view is on its way, or counted
  let sign: '' | 'input' | 'time' | 'known' = ''; // the best sign of a person so far
  let beats: number | undefined;
  const known = reader().person === true;
  const loading: Promise<unknown> = known ? Promise.resolve() : send({ ...base, load: true }).then((d) => ((day = d.day), show(d)), () => {});
  /** The view to send, and the device's notes of it: what a visit has told the server is told once, also when the page
   *  goes away before the answer. `undo` takes the notes back. */
  function tell() {
    const before = { visit, reader: reader() };
    const age = ageOf(before.reader, Date.now());
    const { said, ...marks } = marksOf(visit);
    const body = { ...base, view: true, by: sign, day, ...marks, ...(marks.s && { ref: visit.ref, land: visit.land }), age, ...(age === 'new' && { first: true }), ...(installed() && { app: true }), tz: zone(), lang: navigator.language, name: myName() || undefined };
    counted = true;
    visit = { ...visit, at: Date.now(), said };
    store.set(NOW, visit);
    store.set('reader', { ...before.reader, counted: true });
    const undo = () => {
      counted = false;
      visit = before.visit;
      store.set(NOW, visit);
      store.set('reader', { ...reader(), counted: before.reader.counted });
    };
    return { body, undo };
  }
  async function person(by: 'input' | 'time' | 'known') {
    if (by === 'input') store.set('reader', { ...reader(), person: true });
    if (sign !== 'input') sign = by;
    if (counted) return;
    await loading;
    if (counted) return; // left meanwhile (`leave` told it), or the other sign came first
    const asked = sign;
    const ev = takeEvents();
    const { body, undo } = tell();
    try {
      const d = await send({ ...body, ...(ev && { ev }) });
      if (d.counted === false) {
        // Time alone proves nothing from this network (server/live.js): a touch still will, also one made meanwhile.
        undo();
        putBack(ev);
        if (sign !== asked) void person(sign as 'input');
        return;
      }
      show(d);
    } catch (e) {
      // Refused: not counted. No answer at all is another matter — a tap on a link takes the page away while its view is
      // on the way, and it does arrive (`keepalive`): telling it again would count it twice.
      if ((e as { status?: number }).status) {
        undo();
        putBack(ev);
        return;
      }
    }
    beats ??= window.setInterval(() => visible() && !covered() && void beat(), BEAT);
  }

  // ---------- the seconds really looked at ----------
  let seconds = 0; // on this page
  let unsent = 0; // of them, not told yet
  let last = Date.now();
  let endSeen = false;
  let endTold = false;
  const isSign = signOfPerson();
  const opts = { passive: true, capture: true };
  const onInput = (e: Event) => {
    last = Date.now();
    if (isSign(e as PointerEvent)) {
      for (const t of ['pointerdown', 'pointermove', 'touchstart', 'keydown', 'wheel']) removeEventListener(t, onInput, opts);
      for (const t of ['pointerdown', 'keydown', 'wheel', 'touchmove']) addEventListener(t, () => (last = Date.now()), opts);
      void person('input');
    }
  };
  for (const t of ['pointerdown', 'pointermove', 'touchstart', 'keydown', 'wheel']) addEventListener(t, onInput, opts);
  addEventListener('scroll', () => (last = Date.now()), opts);
  if (known) void person('known');
  setInterval(() => {
    if (!visible() || covered() || (Date.now() - last > IDLE * 1000 && !playing())) return;
    seconds++;
    unsent++;
    if (seconds === TIME_SIGN && !sign) void person('time');
  }, 1000);
  const end = $('[data-article] .engage'); // the row right under a story's text (reactions, share)
  if (end && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && ((endSeen = true), io.disconnect()));
    io.observe(end);
  }
  const minutes = Number($('[data-article]')?.dataset.minutes) || 1;

  function leave() {
    if (!counted && sign === 'input') beacon(tell().body); // touched, and gone before the load's answer came
    if (!counted || !unsent) return;
    const read = !endTold && readToEnd(endSeen, seconds, minutes);
    const ev = takeEvents();
    beacon({ guest: base.guest, path: base.path, leave: unsent, ...(read && { end: true }), ...(ev && { ev }) });
    endTold ||= read;
    unsent = 0;
    store.set(NOW, { ...(store.get<Visit | null>(NOW, null) ?? visit), at: Date.now() });
  }
  async function beat() {
    const ev = takeEvents();
    store.set(NOW, { ...(store.get<Visit | null>(NOW, null) ?? visit), at: Date.now() });
    try {
      show(await send({ ...base, ...(ev && { ev }) }));
    } catch {
      putBack(ev);
    }
  }
  document.addEventListener('visibilitychange', () => (visible() ? counted && !covered() && void beat() : leave()));
  addEventListener('pagehide', leave);
}
