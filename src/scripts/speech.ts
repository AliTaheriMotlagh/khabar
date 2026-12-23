// Reading text aloud, used by "listen" on a story, the morning brief and the daily news player.
// The device's own Persian voice when it has one (some Android phones and desktops); otherwise a Persian neural voice
// from /api/tts, one cached MP3 per paragraph, when the server has a key; otherwise the voice the reader downloaded
// to this device (src/scripts/voice.ts), made a sentence at a time while the previous one plays — iPhones and iPads
// ship no Persian voice at all. A downloaded voice the reader picked in the voice sheet goes before the other two, and so
// do a voice of the device the reader picked by name (any language) and a speech service they connected themselves
// (src/scripts/tts-remote.ts). The English edition's lines (Line.lang) are read by the English voice the reader
// downloaded (src/scripts/en-voice.ts) or the best English voice of the device, a sentence at a time.
// The audio element keeps playing with the screen locked. start() and resume() must
// run straight from a tap: iOS only lets audio begin inside the gesture, so nothing on that path awaits (the
// on-device voice first plays a moment of silence in the tap, which unlocks the element for the clips that follow).
import { SITE } from '../site';
import { remoteAudio, remoteClip, remoteConfig } from './tts-remote';
import { cloudSrc, keptRemote } from './offline-audio';
import { store } from './core';
import { cloudOf, sayOf, type Line } from '../lib/lines';
import { enSentences } from '../lib/en-lines';
import { activeVoice, chosenVoice, prepareVoice, sentences, voiceClip, voicePreferred, voiceReady, voiceState } from './voice';
import { learnPace, prepare, type Clock } from './words';

/** One paragraph to read: `i` is its index in the story's card.json (0 = title, then the body, then "why"). */
export type { Line } from '../lib/lines';
export type SpeechState = 'idle' | 'loading' | 'playing' | 'paused';
type Events = { line?(n: number): void; state?(s: SpeechState): void; end?(): void; fail?(msg: string): void };

const synth = 'speechSynthesis' in window ? speechSynthesis : null;
synth?.getVoices(); // starts loading the voice list, so it's ready by the first tap
const isPersian = (s: string) => /[؀-ۿ]/.test(s);
// Chrome's Google voices and Edge's «Online» ones are made on their servers, filtered or slow for many readers: once one
// doesn't answer, only the voices on the device itself (speak()).
let deviceOnly = false;
const voicesOf = (lang: string, local = deviceOnly) =>
  (synth?.getVoices() ?? []).filter((v) => v.lang.toLowerCase().replace('_', '-').split('-')[0] === lang && (v.localService || !local));
const voiceFor = (lang: string, local = deviceOnly) => (lang === 'en' ? englishDevice(local) : voicesOf(lang, local)[0]);
// Apple lists its toys and its old robots among the English voices, and first (by name): never those for the news.
const TOYS = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Fred|Junior|Kathy|Ralph|Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley)\b/;
/** The best of this device's English voices: the neural ones (Edge's «Natural», Apple's downloaded «Premium» and
 *  «Enhanced»), then Chrome's Google voice and Apple's usual readers, then the device's own default, then any. */
export function englishDevice(local = deviceOnly): SpeechSynthesisVoice | undefined {
  const all = voicesOf('en', local).filter((v) => !TOYS.test(v.name));
  const rank = (v: SpeechSynthesisVoice) =>
    /natural|neural|premium/i.test(v.name) ? 5 : /enhanced|siri/i.test(v.name) ? 4 : /^google us english/i.test(v.name) ? 3 : /^(samantha|ava|allison|zoe|daniel|karen)\b/i.test(v.name) ? 2 : v.default ? 1 : 0;
  const us = (v: SpeechSynthesisVoice) => Number(/^en[-_]us/i.test(v.lang));
  return all.sort((a, b) => rank(b) - rank(a) || us(b) - us(a))[0];
}
// The English edition's downloadable voice, loaded where English is read (loadEnglish), in the window that plays.
let en: typeof import('./en-voice') | null = null;
/** Gets the English voices ready to answer in a tap: the downloaded one's state (its model starts loading when it is the
 *  one that reads) and the device's list. Again after the reader changed them in the settings. */
export async function loadEnglish() {
  const m = await import('./en-voice');
  await m.enVoiceState();
  en = m;
  m.prepareEnVoice();
  // Chrome fills the voice list a moment after load.
  if (synth && !synth.getVoices().length) await new Promise((r) => (synth.addEventListener('voiceschanged', r, { once: true }), setTimeout(r, 1500)));
}
export type EnglishVoice = 'natural' | 'device' | 'offer' | 'none';
/** Which English voice reads, after loadEnglish(): the downloaded one, the device's own, none yet though one can be
 *  downloaded ('offer'), or none at all. */
export const englishVoice = (): EnglishVoice => (en?.enVoiceOn() ? 'natural' : englishDevice() ? 'device' : en?.enVoiceSupported() ? 'offer' : 'none');
/** Every voice of this device and browser, Persian ones first (the voice sheet lists them). */
export const deviceVoices = () => (synth?.getVoices() ?? []).slice().sort((a, b) => Number(b.lang.startsWith('fa')) - Number(a.lang.startsWith('fa')) || a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name));
/** The device voice the reader picked by name ('dev:<voiceURI>'), when this device still has it. */
export const chosenDeviceVoice = () => {
  const c = chosenVoice();
  return c.startsWith('dev:') ? synth?.getVoices().find((v) => v.voiceURI === c.slice(4)) : undefined;
};
/** The reader picked the speech service they connected. */
const chosenRemote = () => chosenVoice() === 'remote' && !!remoteConfig();
const tag = (s: string) => [...s].reduce((h, c) => (h * 33 + c.charCodeAt(0)) >>> 0, 5381).toString(36);
// The text hash only changes the address (the server reads the text itself), so an edited paragraph isn't served stale.
const clipUrl = (l: Line) => `${SITE.api}/api/tts/?${l.src ?? `id=${l.post}&i=${l.i}`}&v=${tag(cloudOf(l))}`;
/** 50 ms of silent WAV, played inside the tap while the on-device voice makes its first clip. */
const SILENCE = URL.createObjectURL(new Blob([new Uint8Array([82, 73, 70, 70, 36, 9, 0, 0, 87, 65, 86, 69, 102, 109, 116, 32, 16, 0, 0, 0, 1, 0, 1, 0, 34, 86, 0, 0, 68, 172, 0, 0, 2, 0, 16, 0, 100, 97, 116, 97, 0, 9, 0, 0, ...new Array(2304).fill(0)])], { type: 'audio/wav' }));

/** This page, the window it is framed in by the site's player, and the page framed in this one. */
function relatedDocs(): Document[] {
  const docs = new Set<Document>([document]);
  try {
    const top = window.top!.document;
    docs.add(top);
    top.querySelectorAll<HTMLIFrameElement>('iframe[data-shell-frame]').forEach((f) => f.contentDocument && docs.add(f.contentDocument));
  } catch {} // framed by another site
  return [...docs];
}

/** Something starts to sound: whatever else plays in these windows stops (`by` is who, so it doesn't stop itself). */
export function soundStarts(by: unknown) {
  for (const doc of relatedDocs()) {
    try {
      doc.dispatchEvent(new (doc.defaultView as typeof window).CustomEvent('speaker-start', { detail: by }));
    } catch {}
  }
}

export type VoiceSource = 'device' | 'cloud' | 'local' | 'remote';
/** A voice whose sound the page gets as audio (and can keep). */
export type Recordable = 'cloud' | 'local' | 'remote';
let cloudOk = false;
let checked: Promise<void> | null = null;
/** Which Persian voice this device has now: its own, the cloud one (/api/tts has a key), the downloaded one, or none.
 *  Checked ahead of time, never inside the tap that starts playback. */
export async function persianVoice(): Promise<VoiceSource | null> {
  checked ??= (async () => {
    const local = voiceState();
    if (synth) {
      // Chrome fills the voice list a moment after load.
      if (!synth.getVoices().length) await new Promise((r) => (synth.addEventListener('voiceschanged', r, { once: true }), setTimeout(r, 1500)));
      if (voiceFor('fa')) return void (await local);
    }
    try {
      const res = await fetch(`${SITE.api}/api/tts/?probe=1`);
      cloudOk = res.ok;
      store.set('tts-cloud', cloudOk);
      if (cloudOk) store.set('tts-cloud-gender', ((await res.json().catch(() => ({}))) as { gender?: string }).gender ?? 'female');
    } catch {
      // Offline: the cloud voice worked last time, and saved stories' clips are kept on the device.
      cloudOk = store.get('tts-cloud', false);
    }
    await local;
  })();
  await checked;
  return hasPersianVoice();
}
/** Synchronous answer, once persianVoice() has resolved: safe to use inside a tap. */
export const hasPersianVoice = (): VoiceSource | null =>
  chosenRemote() ? 'remote' : chosenDeviceVoice() ? 'device' : voicePreferred() ? 'local' : voiceFor('fa') ? 'device' : cloudOk ? 'cloud' : voiceReady() ? 'local' : null;
/** The device's or the server's own Persian voice, which a downloaded one may be preferred over. After persianVoice(). */
export const systemVoice = (): 'device' | 'cloud' | null => (voiceFor('fa') ? 'device' : cloudOk ? 'cloud' : null);
export const canSpeakPersian = async () => (await persianVoice()) !== null;
/** The reader is about to listen: when it's the downloaded voice that will speak, its model starts loading now. */
export const getReady = () => hasPersianVoice() === 'local' && prepareVoice();

/** A voice whose sound the page can keep (the story's video, src/scripts/video.ts): the downloaded one or the cloud
 *  one — the device's own voice only plays aloud. After persianVoice(). */
export const recordableVoice = (): Recordable | null => (chosenRemote() ? 'remote' : voicePreferred() ? 'local' : cloudOk ? 'cloud' : voiceReady() ? 'local' : null);

/** Whose voice a film is narrated in, so its drawn host matches: 'p' (Parisa) for a woman's voice, 'g' (Gholam) for a
 *  man's or one we can't tell. The downloaded voice's catalog says (src/lib/voices.ts `gender`), the cloud's probe
 *  says (server/tts.js), a reader's own service by its voice's name. After persianVoice(). */
export function voiceHost(engine: Recordable | null): 'g' | 'p' {
  if (engine === 'local') return activeVoice()?.gender === 'زن' ? 'p' : 'g';
  if (engine === 'cloud') return store.get<string>('tts-cloud-gender', 'female') === 'male' ? 'g' : 'p';
  if (engine === 'remote') return /nova|shimmer|coral|sage|alloy|ballad|dilara|female|woman|zan|rachel|bella|elli|domi|sarah|aria|jenny/i.test(remoteConfig()?.voice ?? '') ? 'p' : 'g';
  return 'g';
}

/** One paragraph's sound as audio files (WAV from the downloaded voice, a sentence each; MP3 from the cloud, the whole
 *  paragraph), each with the sentences it says. */
export async function lineAudio(l: Line, engine: Recordable): Promise<{ texts: string[]; data: ArrayBuffer }[]> {
  if (engine === 'remote') return [{ texts: sentences(sayOf(l)), data: await (await remoteAudio(sayOf(l))).arrayBuffer() }];
  if (engine === 'cloud') {
    const res = await fetch(clipUrl(l));
    if (!res.ok) throw new Error(`tts ${res.status}`);
    return [{ texts: sentences(sayOf(l)), data: await res.arrayBuffer() }];
  }
  const clip = (text: string): Promise<string> => voiceClip(text, true).catch((e: Error) => (e.message === 'dropped' ? clip(text) : Promise.reject(e)));
  return Promise.all(sentences(sayOf(l)).map(async (text) => ({ texts: [text], data: await (await fetch(await clip(text))).arrayBuffer() })));
}

export class Speaker {
  lines: Line[] = [];
  at = 0;
  rate = 1;
  state: SpeechState = 'idle';
  private run = 0; // bumps on every start/pause/stop so a cancelled paragraph's events are ignored
  private engine: VoiceSource | 'en' = 'cloud';
  private played = false; // the cloud or on-device voice has worked at least once
  private audio = new Audio();
  private utter: SpeechSynthesisUtterance | null = null; // the device's voice is saying it (kept: Chrome drops the events of one nobody holds)
  private pieces: string[] = []; // the on-device voices (and the device's own, in English) read a paragraph in sentences
  private pieceAt: number[] = []; // where each of them starts in the paragraph (word timings)
  private piece = 0;
  private from = 0; // the device's voice: the character of the piece it started at (a tapped word; where it was paused)
  private boundary: number | null = null; // the device's voice: the last word it said it reached, in its piece
  private began = 0; // when the device's voice started the piece (it can't tell how far it got)
  private error = ''; // what the connected service said when it failed

  constructor(private on: Events = {}) {
    this.audio.preload = 'auto';
    // One voice at a time on a page: another speaker starting (the morning brief, the playlist, a story) stops this one.
    document.addEventListener('speaker-start', (e) => (e as CustomEvent).detail !== this && this.state !== 'idle' && this.stop());
    const silent = () => this.audio.src === SILENCE;
    this.audio.addEventListener('playing', () => {
      if (silent()) return;
      this.played = true;
      this.set('playing');
    });
    this.audio.addEventListener('ended', () => {
      if (silent()) return;
      if (this.engine === 'cloud' || this.engine === 'remote') this.play(this.at + 1);
      else if (this.made) this.say(this.piece + 1, this.run);
    });
    this.audio.addEventListener('error', () => this.audio.getAttribute('src') && !silent() && this.failed());
  }

  /** The sound is made on this device by a downloaded voice (Persian or English), a clip for each sentence. */
  private get made() {
    return this.engine === 'local' || this.engine === 'en';
  }
  /** The voice for a line: an English edition's line is never the Persian voices' (its own language's, on the device). */
  private engineFor(l: Line): VoiceSource | 'en' {
    if (l.lang) return l.lang === 'en' && en?.enVoiceOn() ? 'en' : 'device';
    return synth && !this.lines.some((x) => isPersian(x.text)) ? 'device' : (hasPersianVoice() ?? 'cloud');
  }
  private split(l: Line, said: string) {
    const list = l.lang ? enSentences(said) : this.engine === 'local' ? sentences(said) : [said];
    return list.length ? list : [said];
  }
  private clip = (text: string, urgent = false) => (this.engine === 'en' && en ? en.enClip(text, urgent) : voiceClip(text, urgent));

  start(lines: Line[], from = 0) {
    // One voice at a time across the windows too: the site's player plays on in its window while a page of the site is
    // open in a frame over it (src/scripts/listen.ts), and either may start something.
    soundStarts(this);
    this.halt();
    this.lines = lines;
    if (lines.length) this.engine = this.engineFor(lines.find((l) => l.lang === 'en') ?? lines[0]);
    if (lines.length && this.made) {
      this.audio.src = SILENCE;
      this.audio.play().catch(() => {});
    }
    this.play(from);
  }

  /** Gets the on-device voice working on these lines before they are played (the next scene of the player). */
  warm(lines: Line[]) {
    if (hasPersianVoice() !== 'local') return;
    const first = sentences(lines[0] ? sayOf(lines[0]) : '')[0];
    if (first) voiceClip(first);
  }

  play(n: number): void {
    const mine = ++this.run;
    const line = this.lines[n];
    if (!line) {
      this.halt();
      this.set('idle');
      return this.on.end?.();
    }
    this.at = n;
    this.on.line?.(n);
    if (line.lang) {
      // A paragraph in another language than the one before it: the device's voice says it, then the English one goes on.
      const next = this.engineFor(line);
      if (next !== this.engine) this.audio.pause();
      this.engine = next;
    }
    this.hush();
    if (this.made || this.engine === 'device') {
      const said = sayOf(line);
      this.pieces = this.split(line, said);
      let at = 0;
      this.pieceAt = this.pieces.map((p) => ((at = Math.max(at, said.indexOf(p, at))), (at += p.length), at - p.length));
      return this.made ? this.say(0, mine) : this.speak(0, mine);
    }
    if (this.engine === 'cloud') {
      this.set(this.played ? 'playing' : 'loading');
      this.audio.src = cloudSrc(clipUrl(line), line);
      prepare(this.audio.src, sayOf(line)); // its word timings, while it starts
      this.audio.playbackRate = this.rate;
      this.audio.play().catch((e: Error) => mine === this.run && e.name !== 'AbortError' && this.failed());
      const next = this.lines[n + 1];
      if (next && cloudSrc(clipUrl(next), next) === clipUrl(next)) fetch(clipUrl(next)).catch(() => {}); // warm the next paragraph
      return;
    }
    if (this.engine === 'remote') {
      if (this.state !== 'playing') this.set('loading');
      keptRemote(sayOf(line)).then((b) => (b ? URL.createObjectURL(b) : remoteClip(sayOf(line)))).then(
        (url) => {
          if (mine !== this.run) return;
          this.audio.src = url;
          prepare(url, sayOf(line));
          this.audio.playbackRate = this.rate;
          this.audio.play().catch((e: Error) => mine === this.run && e.name !== 'AbortError' && this.failed());
        },
        (e: Error) => mine === this.run && ((this.error = e.message), this.failed()),
      );
      const next = this.lines[n + 1];
      if (next) remoteClip(sayOf(next)).catch(() => {});
      return;
    }
  }

  /** The device's own voice: piece k of the current paragraph, from its character `from` — an English one a sentence at
   *  a time (Chrome's network voices go silent, with no event, in an utterance over ~15 s; and «back» then means a
   *  sentence). */
  private speak(k: number, mine: number, from = 0): void {
    if (mine !== this.run) return;
    const text = this.pieces[k]?.slice(from);
    if (text === undefined) return this.play(this.at + 1);
    const line = this.lines[this.at];
    const lang = line.lang ?? (isPersian(line.text) ? 'fa' : 'en');
    const voice = () => (line.lang ? undefined : chosenDeviceVoice()) ?? voiceFor(lang) ?? (line.lang ? englishDevice() : undefined);
    const v = voice();
    const lost = () => {
      if (mine !== this.run) return;
      if (v && !v.localService && !deviceOnly) {
        deviceOnly = true;
        if (voice()?.localService) {
          this.hush();
          return this.speak(k, ++this.run, from);
        }
      }
      this.stop();
      this.on.fail?.(line.lang ? 'This device could not read it aloud. A natural voice can be downloaded in Settings (Aa).' : 'پخش صدا روی این دستگاه ممکن نشد');
    };
    if (!synth) return lost();
    this.piece = k;
    this.from = from;
    this.boundary = null;
    this.set('playing');
    this.began = Date.now();
    const u = (this.utter = new SpeechSynthesisUtterance(text));
    u.lang = lang === 'fa' ? 'fa-IR' : lang === 'en' ? 'en-US' : lang;
    u.rate = this.rate;
    if (v) {
      u.voice = v;
      u.lang = v.lang;
    }
    // Some browsers take an utterance no voice can say and never report anything; a server's voice may keep us waiting.
    let heard = false;
    setTimeout(() => !heard && (!synth.speaking || (v && !v.localService && voiceFor(lang, true))) && lost(), 5000);
    u.onstart = () => (heard = true);
    u.onboundary = (e) => {
      heard = true;
      if (mine === this.run && e.name === 'word') this.boundary = e.charIndex;
    };
    u.onend = () => {
      heard = true;
      if (mine !== this.run) return;
      this.utter = null;
      if (this.boundary === null) learnPace(text, (Date.now() - this.began) / 1000, this.rate);
      this.speak(k + 1, mine);
    };
    u.onerror = (e) => {
      heard = true;
      if (e.error !== 'interrupted' && e.error !== 'canceled') lost();
    };
    synth.speak(u);
  }
  /** Where the device's voice is in its piece, as far as it told: it goes on from there. */
  private get reached() {
    return this.from + (this.boundary ?? 0);
  }
  /** Stops the device's voice in the middle of what it is saying (it queues otherwise: the next one waits its end). */
  private hush() {
    if (!this.utter) return;
    this.utter = null;
    synth?.cancel();
  }

  /** On-device voice: piece k of the current paragraph, made in the worker; the piece after it is made meanwhile. */
  private say(k: number, mine: number): void {
    if (mine !== this.run) return;
    const text = this.pieces[k];
    if (text === undefined) return this.play(this.at + 1);
    this.piece = k;
    this.clip(text, true).then(
      (url) => {
        if (mine !== this.run) return;
        this.audio.src = url;
        prepare(url, text);
        this.audio.playbackRate = this.rate;
        this.audio.play().catch((e: Error) => mine === this.run && e.name !== 'AbortError' && this.failed());
      },
      // Pushed out of a full queue by read-ahead work: ask again.
      (e: Error) => mine === this.run && (e.message === 'dropped' ? this.say(k, mine) : this.failed()),
    );
    // Between pieces it stays "playing"; starting or resuming shows that the voice is being made.
    if (this.state !== 'playing') this.set('loading');
    const after = this.lines[this.at + 1];
    const next = this.pieces[k + 1] ?? (after && this.engineFor(after) === this.engine ? this.split(after, sayOf(after))[0] : undefined);
    if (next) this.clip(next).catch(() => {});
  }

  /** What is being said now, for word timings (src/scripts/words.ts); null when nothing is. */
  clock(): Clock | null {
    const line = this.lines[this.at];
    if (this.state !== 'playing' || !line) return null;
    // Offsets in what the voice says (sayOf): src/scripts/listen.ts maps them back to the shown text.
    if (this.engine === 'device')
      return { kind: 'device', text: (this.pieces[this.piece] ?? '').slice(this.from), offset: (this.pieceAt[this.piece] ?? 0) + this.from, boundary: this.boundary, elapsed: (Date.now() - this.began) / 1000, rate: this.rate };
    const a = this.audio;
    if (!a.getAttribute('src') || a.src === SILENCE || a.ended) return null;
    const text = this.made ? this.pieces[this.piece] : sayOf(line);
    return text ? { kind: 'clip', src: a.src, text, offset: this.made ? (this.pieceAt[this.piece] ?? 0) : 0, t: a.currentTime } : null;
  }

  /** To a second of the clip playing (a tapped word). */
  seekClip(t: number) {
    if (this.engine !== 'device' && Number.isFinite(this.audio.duration)) this.audio.currentTime = Math.max(0, Math.min(t, this.audio.duration - 0.05));
  }

  /** To character `char` of the paragraph being read: the on-device voices to the sentence that holds it, the device's
   *  own voice to its very word (it says the rest of the sentence from there). */
  sayFrom(char: number) {
    if (!(this.made || this.engine === 'device') || !this.pieces.length) return false;
    let k = -1;
    this.pieceAt.forEach((at, i) => at <= char && (k = i));
    if (k < 0) return false;
    if (this.made) {
      if (k === this.piece) return false;
      this.say(k, ++this.run);
      return true;
    }
    this.hush();
    this.speak(k, ++this.run, this.pieces[k].lastIndexOf(' ', char - this.pieceAt[k]) + 1); // the start of the word
    return true;
  }

  pause() {
    this.run++;
    // speechSynthesis.pause() is unreliable on mobile: cancel, and go on from the word it had reached (reached).
    if (this.engine === 'device') this.hush();
    else this.audio.pause();
    this.set('paused');
  }

  resume() {
    const src = this.audio.getAttribute('src');
    // A clip that was playing goes on from where it stopped.
    if (this.engine !== 'device' && src && this.audio.src !== SILENCE && !this.audio.ended) {
      const mine = ++this.run;
      this.audio.play().catch(() => mine === this.run && this.failed());
      return this.set('playing');
    }
    // Paused while the next sentence was being made: go on with that sentence. Otherwise the paragraph starts again.
    if (this.made && this.pieces.length) return this.say(this.piece, ++this.run);
    if (this.engine === 'device' && this.pieces.length) return this.speak(this.piece, ++this.run, this.reached);
    this.play(this.at);
  }

  stop() {
    this.halt();
    this.at = 0;
    this.set('idle');
  }

  /** Back (negative) or forward by about this many seconds within the clip playing; past its start or end, to the
   *  sentence or paragraph before or after. The device's own voice can't seek: back restarts the sentence or paragraph
   *  (or goes to the one before, right after it started), forward goes to the next one. */
  seek(sec: number) {
    if (this.state === 'idle') return;
    const a = this.audio;
    const clip = this.engine !== 'device' && a.getAttribute('src') && a.src !== SILENCE && Number.isFinite(a.duration);
    if (!clip) return this.step(sec < 0 && Date.now() - this.began > 3000 ? 0 : Math.sign(sec));
    if (sec < 0 && a.currentTime < 1.5) return this.step(-1);
    if (sec > 0 && a.currentTime + sec >= a.duration - 0.2) return this.step(1);
    a.currentTime = Math.max(0, a.currentTime + sec);
  }

  /** To the paragraph before (-1) or after (1), or the start of this one (0). */
  skip(d: number) {
    if (!this.lines.length) return;
    this.play(Math.max(0, Math.min(this.at + d, this.lines.length - (d > 0 ? 0 : 1))));
  }

  /** A sentence of a voice that reads by sentences, else a paragraph: before (-1), after (1), or this one again (0). */
  private step(d: number) {
    if ((this.made || this.engine === 'device') && this.pieces.length) {
      const k = this.piece + d;
      if (k >= 0 && k < this.pieces.length) {
        this.hush();
        return this.made ? this.say(k, ++this.run) : this.speak(k, ++this.run);
      }
      return this.play(k < 0 ? Math.max(0, this.at - 1) : this.at + 1);
    }
    this.play(Math.max(0, this.at + d));
  }

  setRate(r: number) {
    this.rate = r;
    this.audio.playbackRate = r;
    // A spoken utterance can't change speed midway: said again at the new one, from the word it had reached.
    if (this.engine === 'device' && this.state === 'playing') {
      this.hush();
      this.speak(this.piece, ++this.run, this.reached);
    }
  }

  /** Another English voice was chosen: what is being read goes on with it, from this paragraph. */
  revoice() {
    if (!this.lines[this.at]?.lang || this.state === 'idle') return;
    const was = this.state;
    this.halt();
    this.pieces = [];
    this.engine = this.engineFor(this.lines[this.at]);
    if (was === 'paused') return; // resume() starts the paragraph with it
    if (this.made) {
      this.audio.src = SILENCE;
      this.audio.play().catch(() => {});
    }
    this.play(this.at);
  }

  private halt() {
    this.run++;
    this.utter = null;
    synth?.cancel();
    this.audio.pause();
    this.audio.removeAttribute('src');
  }

  private set(s: SpeechState) {
    this.state = s;
    this.on.state?.(s);
  }

  private failed() {
    // The downloaded English voice didn't load or a clip of it failed: the device's own goes on from this paragraph.
    if (this.engine === 'en') {
      if (englishDevice()) {
        this.audio.pause();
        this.engine = 'device';
        const mine = ++this.run;
        return this.speak(Math.min(this.piece, this.pieces.length - 1), mine);
      }
      this.stop();
      return this.on.fail?.('The natural voice did not load on this device. Try again, or remove it and download it again in Settings (Aa).');
    }
    // The device's voice list may only have arrived after the tap. (A service the reader connected says what went wrong
    // instead: they chose it, and need to know it doesn't work.)
    if (!this.played && this.engine !== 'device' && this.engine !== 'remote' && voiceFor('fa')) {
      this.engine = 'device';
      return this.play(this.at);
    }
    if (this.engine === 'cloud' && !this.played && voiceReady()) {
      this.engine = 'local';
      this.audio.src = SILENCE;
      this.audio.play().catch(() => {});
      return this.play(this.at);
    }
    this.stop();
    if (this.engine === 'remote') return this.on.fail?.(`صدای سرویس وصل‌شده: ${this.error || 'پخش نشد'} — در «صدای فارسی» عوضش کنید`);
    if (this.engine === 'local') return this.on.fail?.('صدای فارسی روی این دستگاه اجرا نشد — شاید حافظه کم است؛ صفحه را دوباره باز کنید');
    this.on.fail?.(this.played ? 'پخش صدا قطع شد؛ اتصال اینترنت را بررسی کنید' : 'صدای فارسی فعلاً در دسترس نیست — کمی بعد دوباره امتحان کنید');
  }
}
