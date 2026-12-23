// «Listen» on the English edition, the part only it needs: a story's text from its page, and what a tap does without an
// English voice. What plays, its bar, the word being said and the buttons are the site's own (listen.ts, reader.ts,
// playlist.ts, week.ts); which voice reads is speech.ts's: the one the reader downloaded in the settings (en-voice.ts),
// else the best English voice of the device. Nothing is sent anywhere.
import { $, $$, store, toast } from './core';
import type { EnText } from '../lib/en-lines';
import type { EnglishVoice } from './speech';

/** A story's text on its English page — this one, or one a queue fetched — for src/lib/en-lines.ts: `els[k]` is the
 *  paragraph of line k + 1 (the quoted post comes last). */
export function enTextOf(root: ParentNode): { text: EnText; els: HTMLElement[] } {
  const body = $$('.article .prose > p', root);
  const quote = $('.article .en-quote p', root);
  return {
    text: {
      title: $('.article-head h1', root)?.textContent?.trim() ?? '',
      paragraphs: body.map((p) => p.textContent ?? ''),
      lang: $('.article .prose', root)?.lang,
      quote: quote && { by: $('.article .en-quote cite', root)?.textContent ?? '', text: quote.textContent ?? '' },
    },
    els: quote ? [...body, quote] : body,
  };
}

/** The settings sheet, at its voices. */
async function openVoices() {
  $('[data-open-settings]')?.click();
  await import('./en-voice-row').then((m) => m.initEnVoiceRow());
  $('[data-en-voice]')?.scrollIntoView({ block: 'center' });
}

/** For the tap on a "Listen" button: plays at once when this device has an English voice, else shows where to get one. */
export function listenEn(voice: EnglishVoice, play: () => void) {
  if (voice === 'offer' || voice === 'none') {
    void openVoices();
    return toast(voice === 'offer' ? 'This device has no English voice. Download the natural one here, once' : 'This device has no English voice');
  }
  play();
  // Once: the device's voice is often robotic — say where a better one is.
  if (voice !== 'device' || store.get('en-voice-tip', false)) return;
  store.set('en-voice-tip', true);
  setTimeout(() => void import('./en-voice').then((m) => m.enVoiceSupported() && toast('Tip: a more natural voice can be downloaded in Settings')), 1500);
}
