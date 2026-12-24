// The owner's page, first part (src/pages/admin/index.astro «مخاطب»): how many real people, how they use the site, where
// they come from, and the bots, for today / 7 / 30 days. The numbers and their three groups — readers, unclear loads,
// bots — are server/_audience.js's; this only shows them. Every chart has its values in words (labels, a tip on hover
// and focus, a table), so nothing is told by colour alone.
import { $, $$, BASE, compact, esc, fmtNum, store } from './core';
import { chartTop } from '../lib/visit';

type Row = { name: string; n: number; secs?: number };
type Totals = {
  readers: number; visits: number; views: number; secs: number; new: number; stories: number; finished: number;
  one: number; few: number; many: number; pwa: number; vpn: number; readerDays: number; unclear: number; bots: number;
};
type Range = {
  now: Totals;
  prev: (Partial<Totals> & { visits: number; whole?: number }) | null;
  groups: Record<'source' | 'landing' | 'zone' | 'country' | 'lang' | 'age' | 'sign' | 'device' | 'os' | 'browser' | 'events' | 'bots' | 'pages', Row[]>;
  hours: number[];
  unclear: { servers: number; who: { country: string; org: string; agent: string; n: number }[] };
};
type Day = { day: string; readers: number; old?: true; visits?: number; new?: number; views?: number; secs?: number; unclear?: number; bots?: number };
export type Audience = { today: string; hour: number; since: string | null; halfHour: number; open: { kind: string; post: number | null; n: number }[]; days: Day[]; yesterday: number[]; ranges: Record<'1' | '7' | '30', Range> };

// ---------- names ----------
export const EVENT_NAMES: Record<string, string> = {
  listen: 'گوش دادن به یک خبر', playlist: 'پادکست امروز', 'week-listen': 'گوش دادن به پربازدیدهای هفته', today: 'باز کردن استوری‌ها',
  share: 'اشتراک‌گذاری', save: 'ذخیره', 'video-made-v': 'ساخت ویدیو (عمودی)', 'video-made-h': 'ساخت ویدیو (افقی)', 'video-made-s': 'ساخت ویدیو (مربع)',
  'video-shared': 'فرستادن ویدیو', brief60: '«۶۰ ثانیه خبر امروز»', 'quiz-right': 'پاسخ درست به پرسش', 'quiz-wrong': 'پاسخ نادرست به پرسش',
  'push-on': 'روشن کردن اعلان', install: 'نصب اپ', term: 'باز کردن توضیح یک اصطلاح', simple: 'باز کردن «به زبان ساده»', cinema: 'سینمای خبر', 'film-published': 'انتشار فیلم',
  'ad-view': 'دیده شدن تبلیغ', 'ad-click': 'کلیک روی تبلیغ', 'lang-en': 'رفتن به نسخه‌ی انگلیسی', investigate: 'کاوش در خبرها', calendar: 'افزودن رویداد به تقویم', lesson: 'ابزارهای یادگیری ویدیوهای مهرزاد',
};
const NAMES: Record<string, string> = {
  mobile: 'گوشی', tablet: 'تبلت', desktop: 'رایانه', ios: 'iOS (آیفون/آیپد)', android: 'اندروید', windows: 'ویندوز', macos: 'مک', linux: 'لینوکس', chromeos: 'ChromeOS',
  chrome: 'کروم', safari: 'سافاری', firefox: 'فایرفاکس', edge: 'Edge', samsung: 'مرورگر سامسونگ', opera: 'اپرا', yandex: 'یاندکس', telegram: 'مرورگر داخل تلگرام',
  instagram: 'مرورگر داخل اینستاگرام', webview: 'داخل یک اپ (WebView)', other: 'سایر', '??': 'نامعلوم',
  home: 'صفحه‌ی اول', story: 'صفحه‌ی خبر', daily: 'خلاصه‌ی روزانه', today: 'استوری‌ها (امروز)', week: 'هفته', videos: 'ویدیوها', cinema: 'سینما', podcast: 'پادکست',
  topic: 'موضوع‌ها', who: 'آدم‌ها و شرکت‌ها', search: 'جستجو و کاوش', archive: 'آرشیو', glossary: 'واژه‌نامه', models: 'مدل‌ها', calendar: 'تقویم', saved: 'ذخیره‌شده‌ها',
  stats: 'آمار', about: 'درباره', me: 'صفحه‌ی من', feeds: 'خبرخوان‌ها', offline: 'آفلاین', admin: 'مدیریت',
};
const SOURCES: Record<string, string> = { telegram: 'تلگرام', google: 'گوگل', x: 'X (توییتر)', instagram: 'اینستاگرام', search: 'موتورهای جستجوی دیگر', rss: 'خبرخوان', direct: 'مستقیم (بدون ارجاع)', other: 'سایر' };
const BOTS: Record<string, string> = {
  'no-agent': 'اسکریپت بی‌نام', automation: 'مرورگر خودکار (فیلم و پادکست خود سایت هم این‌جاست)', headlesschrome: 'کروم بی‌سر', mediapartners: 'گوگل AdSense', googlebot: 'گوگل (نتایج جستجو)', bingbot: 'بینگ',
  bytespider: 'بایت‌دنس (تیک‌تاک)', gptbot: 'OpenAI (GPTBot)', 'chatgpt-user': 'ChatGPT', 'oai-searchbot': 'جستجوی ChatGPT', claudebot: 'Claude', perplexitybot: 'Perplexity', applebot: 'اپل', facebookexternalhit: 'فیسبوک (پیش‌نمایش لینک)', telegrambot: 'تلگرام (پیش‌نمایش لینک)',
};
const AGES: Record<string, string> = { new: 'بار اول', recent: 'کمتر از یک هفته است می‌آید', old: 'بیشتر از یک هفته است می‌آید', back: 'از پیش از این شمارش' };
// Time zones by the country they are in: what the device's clock says, true behind a VPN too. The rest show their city.
const ZONES: Record<string, string> = {
  'Asia/Tehran': 'IR', 'Asia/Shanghai': 'CN', 'Asia/Urumqi': 'CN', 'Asia/Hong_Kong': 'HK', 'Asia/Singapore': 'SG', 'Asia/Tokyo': 'JP', 'Asia/Dubai': 'AE', 'Asia/Baghdad': 'IQ', 'Asia/Kabul': 'AF', 'Asia/Dushanbe': 'TJ', 'Asia/Istanbul': 'TR', 'Europe/Istanbul': 'TR',
  'Asia/Kolkata': 'IN', 'Asia/Calcutta': 'IN', 'Asia/Kuala_Lumpur': 'MY', 'Asia/Qatar': 'QA', 'Asia/Kuwait': 'KW', 'Asia/Muscat': 'OM', 'Asia/Yerevan': 'AM', 'Asia/Tbilisi': 'GE', 'Asia/Baku': 'AZ', 'Asia/Jerusalem': 'IL',
  'Europe/Berlin': 'DE', 'Europe/London': 'GB', 'Europe/Paris': 'FR', 'Europe/Amsterdam': 'NL', 'Europe/Stockholm': 'SE', 'Europe/Vienna': 'AT', 'Europe/Zurich': 'CH', 'Europe/Rome': 'IT', 'Europe/Madrid': 'ES', 'Europe/Oslo': 'NO', 'Europe/Copenhagen': 'DK', 'Europe/Helsinki': 'FI', 'Europe/Brussels': 'BE', 'Europe/Warsaw': 'PL', 'Europe/Moscow': 'RU', 'Europe/Kiev': 'UA', 'Europe/Kyiv': 'UA', 'Europe/Dublin': 'IE', 'Europe/Lisbon': 'PT', 'Europe/Athens': 'GR', 'Europe/Prague': 'CZ', 'Europe/Budapest': 'HU', 'Europe/Bucharest': 'RO',
  'America/New_York': 'US', 'America/Chicago': 'US', 'America/Denver': 'US', 'America/Phoenix': 'US', 'America/Los_Angeles': 'US', 'America/Detroit': 'US', 'America/Toronto': 'CA', 'America/Vancouver': 'CA', 'America/Edmonton': 'CA', 'America/Montreal': 'CA', 'America/Sao_Paulo': 'BR', 'America/Mexico_City': 'MX', 'America/Bogota': 'CO', 'America/Argentina/Buenos_Aires': 'AR',
  'Australia/Sydney': 'AU', 'Australia/Melbourne': 'AU', 'Australia/Brisbane': 'AU', 'Australia/Perth': 'AU', 'Pacific/Auckland': 'NZ',
};
const intlName = (type: 'region' | 'language', code: string) => {
  try {
    return new Intl.DisplayNames(['fa'], { type }).of(code) ?? code;
  } catch {
    return code;
  }
};
const nameOf = (k: string) => (k.startsWith('en-') ? `${NAMES[k.slice(3)] ?? k.slice(3)} (انگلیسی)` : NAMES[k] ?? k);
const countryName = (cc: string) => (cc === '??' ? NAMES['??'] : intlName('region', cc));
const zoneName = (z: string) => (ZONES[z] ? countryName(ZONES[z]) : z === 'UTC' || z.startsWith('Etc/') ? 'ساعت جهانی (UTC)' : z.split('/').at(-1)!.replace(/_/g, ' '));

// ---------- numbers in words ----------
const one = (n: number) => new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 1 }).format(n);
const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
const per = (n: number, of: number) => (of ? n / of : 0);
/** Seconds as people say them: «۴۵ ثانیه», «۲٫۵ دقیقه». */
export const spell = (s: number) => (s < 60 ? `${fmtNum(Math.round(s))} ثانیه` : `${one(s / 60)} دقیقه`);
const dayDate = (d: string) => new Date(`${d}T12:00:00Z`);
export const dayLabel = (d: string) => new Intl.DateTimeFormat('fa-IR-u-ca-persian', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(dayDate(d));
const weekday = (d: string) => new Intl.DateTimeFormat('fa-IR', { weekday: 'long', timeZone: 'UTC' }).format(dayDate(d));

// ---------- pieces ----------
/** A list with a bar under each row. The bar is the row's share of the largest; the number is what counts. */
function list(el: HTMLElement | null, rows: [string, number, string?][], empty = 'هنوز چیزی ثبت نشده.') {
  if (!el) return;
  const top = Math.max(1, ...rows.map(([, n]) => n));
  el.innerHTML = rows.length
    ? rows.map(([name, n, note]) => `<li><span>${esc(name)}${note ? ` <small class="muted">${esc(note)}</small>` : ''}</span><b>${fmtNum(n)}</b><i style="width:${(n / top) * 100}%"></i></li>`).join('')
    : `<li class="muted">${empty}</li>`;
}
/** One whole split into parts: a bar and, under it, every part's name, number and share. */
function split(el: HTMLElement | null, parts: { name: string; n: number; cls: string; tip?: string }[], unit: string) {
  if (!el) return;
  const all = parts.reduce((a, p) => a + p.n, 0);
  const say = (p: (typeof parts)[number]) => `${p.name}: ${fmtNum(p.n)} ${unit}، ${fmtNum(pct(p.n, all))}٪`;
  el.innerHTML = `<div class="au-split" role="img" aria-label="${esc(parts.map(say).join(' · '))}">${parts.filter((p) => p.n > 0).map((p) => `<span class="${p.cls}" style="flex-grow:${p.n}" title="${esc(say(p))}"></span>`).join('') || '<span class="au-none"></span>'}</div>
    <ul class="au-legend">${parts.map((p) => `<li><i class="${p.cls}" aria-hidden="true"></i><span>${esc(p.name)}${p.tip ? `<small>${esc(p.tip)}</small>` : ''}</span><b>${fmtNum(p.n)}</b><em>${fmtNum(pct(p.n, all))}٪</em></li>`).join('')}</ul>`;
}
type Bar = { label: string; tick?: string; n: number; tip: string; cls?: string; show?: boolean };
function bars(el: HTMLElement | null, rows: Bar[], max = Math.max(1, ...rows.map((r) => r.n))) {
  if (!el) return;
  el.innerHTML = rows
    .map(
      // The tip opens toward the middle of the chart, so it never makes a phone's page wider.
      (r, i) => `<div class="st-col ${i < rows.length / 2 ? 'tip-a' : 'tip-b'} ${r.cls ?? ''}" tabindex="0" role="img" aria-label="${esc(r.tip)}">
        <span class="st-tip" aria-hidden="true">${esc(r.tip)}</span>
        <span class="st-val" aria-hidden="true">${r.show && r.n ? compact(r.n) : ''}</span>
        <span class="st-bar" style="height:${Math.min(100, Math.max(r.n ? 2 : 0, (r.n / max) * 100))}%" aria-hidden="true"></span>
        <span class="st-day" aria-hidden="true">${esc(r.tick ?? '')}</span>
      </div>`,
    )
    .join('');
}
const put = (k: string, html: string) => $$(`[data-au="${k}"]`).forEach((el) => (el.innerHTML = html));
/** «▲ ۱۲٪ بیشتر از ۷ روز قبلش»: always in words, the arrow's colour only helps. */
function change(now: number, before: number | undefined, than: string) {
  if (before === undefined) return '';
  if (!before) return now ? `<span class="au-up">▲ ${than} هیچ</span>` : '';
  const d = Math.round(((now - before) / before) * 100);
  return d === 0 ? `<span>برابر با ${than} (${fmtNum(before)})</span>` : `<span class="${d > 0 ? 'au-up' : 'au-down'}">${d > 0 ? '▲' : '▼'} ${fmtNum(Math.abs(d))}٪ ${d > 0 ? 'بیشتر' : 'کمتر'} از ${than} (${fmtNum(before)})</span>`;
}

// ---------- the panel ----------
let data: Audience | null = null;
let titleOf: (id: number) => Promise<string> = async (id) => `خبر ${fmtNum(id)}`;
type Len = '1' | '7' | '30';
type Metric = 'readers' | 'views' | 'left';
const chosen = (name: string) => $<HTMLInputElement>(`[name="${name}"]:checked`)?.value;
const SPAN: Record<Len, string> = { 1: 'امروز', 7: '۷ روز گذشته', 30: '۳۰ روز گذشته' };

function chart(len: Len) {
  const d = data!;
  const box = $('[data-au-chart]');
  $('[data-au-metric]')!.hidden = len === '1';
  const metric = (len === '1' ? 'readers' : (chosen('au-metric') as Metric) ?? 'readers') as Metric;
  if (len === '1') {
    const today = d.ranges[1].hours;
    const best = today.indexOf(Math.max(...today));
    put('chart-title', 'بازدیدهای امروز، ساعت به ساعت (وقت تهران)');
    put('chart-note', '');
    bars(box, today.map((n, h) => ({ label: fmtNum(h), tick: h % 3 === 0 ? fmtNum(h) : '', n, show: h === best || h === d.hour, cls: h === d.hour ? 'today' : h > d.hour ? 'later' : '', tip: `ساعت ${fmtNum(h)} تا ${fmtNum(h + 1)}: ${fmtNum(n)} بازدید · دیروز ${fmtNum(d.yesterday[h])}` })));
    return;
  }
  const days = d.days.slice(-Number(len));
  const of = (x: Day) => (metric === 'readers' ? x.readers : metric === 'views' ? x.views ?? 0 : (x.unclear ?? 0) + (x.bots ?? 0));
  const values = days.map(of);
  const own = values.filter((_, i) => !days[i].old);
  const max = chartTop(days.map((x, i) => ({ n: values[i], old: x.old && metric === 'readers' })));
  const best = values.lastIndexOf(Math.max(...own));
  const step = Math.ceil(days.length / 7);
  const old = days.some((x) => x.old);
  put('chart-title', metric === 'readers' ? 'خواننده‌های واقعیِ هر روز' : metric === 'views' ? 'صفحه‌هایی که آدم‌ها هر روز دیدند' : 'ربات‌ها و بازدیدهای نامعلومِ هر روز');
  bars(box, days.map((x, i) => {
    const last = i === days.length - 1;
    const words = x.old
      ? metric === 'readers' ? `${fmtNum(x.readers)} خواننده با شمارش قدیم (ربات هم داخلش است)` : 'آن روز این عدد شمرده نمی‌شد'
      : metric === 'left' ? `${fmtNum(x.unclear ?? 0)} نامعلوم و ${fmtNum(x.bots ?? 0)} ربات` : `${fmtNum(x.readers)} خواننده، ${fmtNum(x.visits ?? 0)} بازدید، ${fmtNum(x.views ?? 0)} صفحه`;
    return { label: x.day, tick: (days.length - 1 - i) % step === 0 ? (last ? 'امروز' : dayLabel(x.day)) : '', n: values[i], show: last || i === best, cls: `${last ? 'today' : ''} ${x.old ? 'old' : ''} ${metric === 'left' ? 'left' : ''}`, tip: `${weekday(x.day)} ${dayLabel(x.day)}: ${words}` };
  }), max);
  put('chart-note', old ? metric === 'readers' ? 'ستون‌های خاکستری روزهای پیش از این شمارش‌اند و ربات‌ها هم در آن‌ها هستند؛ روزهای خیلی شلوغشان از بالا بریده شده‌اند.' : 'این عدد برای روزهای پیش از این شمارش نیست.' : '');
}

function table() {
  $('[data-au-days]')!.innerHTML = [...data!.days]
    .reverse()
    .map((x) => {
      const cells = x.old ? [`${fmtNum(x.readers)} <small class="muted">با ربات</small>`, '—', '—', '—', '—', '—', '—'] : [fmtNum(x.readers), fmtNum(x.new ?? 0), fmtNum(x.visits ?? 0), fmtNum(x.views ?? 0), spell(per(x.secs ?? 0, x.visits ?? 0)), fmtNum(x.unclear ?? 0), fmtNum(x.bots ?? 0)];
      return `<tr><td>${esc(dayLabel(x.day))}</td>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
    })
    .join('');
}

function draw() {
  if (!data) return;
  const len = (chosen('au-range') as Len) ?? '7';
  store.set('adm-range', len);
  const r = data.ranges[len];
  const n = r.now;
  const p = r.prev;
  const than = len === '1' ? 'دیروز تا همین ساعت' : len === '7' ? '۷ روز پیش از آن' : '۳۰ روز پیش از آن';
  const short = data.since && data.days.slice(-Number(len)).some((x) => x.old);

  // How many people.
  put('span', SPAN[len]);
  put('readers', fmtNum(n.readers));
  const fresh = Math.min(n.new, n.readers); // distinct readers over days are an estimate (±1%)
  const back = n.readers - fresh;
  put('readers-sub', n.readers ? `${fmtNum(fresh)} نفر برای بار اول، ${fmtNum(back)} نفر برگشته‌اند` : 'هنوز کسی شمرده نشده.');
  put('readers-change', len === '1' ? (p ? change(n.visits, p.visits, `${than}، به بازدید`) : '') : change(n.readers, p?.readers, than));
  put('since', short ? `این عدد از ${esc(dayLabel(data.since!))} شمرده می‌شود، روزی که شمارش آدم‌ها از ربات‌ها جدا شد.` : !data.since ? 'شمارش تازه هنوز چیزی ثبت نکرده؛ با اولین خواننده شروع می‌شود.' : '');
  put('visits', compact(n.visits));
  put('views', compact(n.views));
  put('depth', one(per(n.views, n.visits)));
  put('time', spell(per(n.secs, n.visits)));
  put('bounce', `${fmtNum(pct(n.one, n.visits))}٪`);
  const freq = per(n.readerDays, n.readers);
  put('freq', len === '1' || short ? '' : n.readers ? `هر خواننده به طور میانگین در ${one(freq)} روز از این ${fmtNum(Number(len))} روز سر زده است.` : '');

  // People, unclear, bots: every page load falls in one of the three.
  split($('[data-au-who]'), [
    { name: 'آدم واقعی', n: n.views, cls: 'c-real', tip: 'صفحه را لمس کرده، ماوس یا کلید زده، یا رویش مانده' },
    { name: 'نامعلوم', n: n.unclear, cls: 'c-unclear', tip: 'باز شد و بی هیچ نشانه‌ای بسته شد؛ بیشترشان ربات‌اند' },
    { name: 'ربات', n: n.bots, cls: 'c-bot', tip: 'خودش گفته ربات است یا مرورگر خودکار بوده' },
  ], 'بار باز شدن صفحه');

  // How they use the site.
  split($('[data-au-depth]'), [
    { name: 'فقط یک صفحه', n: n.one, cls: 'c-d1' },
    { name: '۲ تا ۴ صفحه', n: n.few, cls: 'c-d2' },
    { name: '۵ صفحه یا بیشتر', n: n.many, cls: 'c-d3' },
  ], 'بازدید');
  put('finish', n.stories ? `از ${fmtNum(n.stories)} باری که خبری باز شد، ${fmtNum(n.finished)} بار (${fmtNum(pct(n.finished, n.stories))}٪) تا آخر خوانده شد.` : 'هنوز خبری باز نشده.');
  $<HTMLElement>('[data-au-finish-bar]')!.style.width = `${pct(n.finished, n.stories)}%`;
  list($('[data-au-g="pages"]'), r.groups.pages.map((x) => [nameOf(x.name), x.n, x.secs ? `هر بار ${spell(per(x.secs, x.n))}` : undefined]));
  list($('[data-au-g="events"]'), r.groups.events.map((x) => [EVENT_NAMES[x.name] ?? x.name, x.n]), 'هنوز از هیچ‌کدام استفاده نشده.');
  const hours = r.hours;
  const peak = hours.indexOf(Math.max(...hours));
  $('[data-au-hours-box]')!.hidden = len === '1';
  bars($('[data-au-hours]'), hours.map((v, h) => ({ label: fmtNum(h), tick: h % 3 === 0 ? fmtNum(h) : '', n: v, show: h === peak, tip: `ساعت ${fmtNum(h)} تا ${fmtNum(h + 1)}: ${fmtNum(v)} بازدید` })));

  // Where from, on what.
  list($('[data-au-g="source"]'), r.groups.source.map((x) => [SOURCES[x.name] ?? x.name, x.n]));
  list($('[data-au-g="landing"]'), r.groups.landing.map((x) => [nameOf(x.name), x.n]));
  const zones = new Map<string, number>();
  for (const x of r.groups.zone) zones.set(zoneName(x.name), (zones.get(zoneName(x.name)) ?? 0) + x.n);
  list($('[data-au-g="zone"]'), [...zones].sort((a, b) => b[1] - a[1]));
  put('vpn', n.vpn ? `${fmtNum(n.vpn)} بار خواننده از شبکه‌ی سرورها آمده؛ معمولاً یعنی فیلترشکن.` : '');
  list($('[data-au-g="age"]'), r.groups.age.map((x) => [AGES[x.name] ?? x.name, x.n]));
  list($('[data-au-g="lang"]'), r.groups.lang.map((x) => [intlName('language', x.name), x.n]));
  for (const g of ['device', 'os', 'browser'] as const) list($(`[data-au-g="${g}"]`), r.groups[g].map((x) => [nameOf(x.name), x.n]));
  put('pwa', n.pwa ? `${fmtNum(n.pwa)} بار از اپ نصب‌شده باز شد.` : '');

  // The bots.
  list($('[data-au-g="bots"]'), r.groups.bots.map((x) => [BOTS[x.name] ?? x.name, x.n]), 'رباتی که خودش را معرفی کند نیامده.');
  list($('[data-au-g="unclear"]'), r.unclear.who.map((x) => [`${countryName(x.country)}${x.org === '??' ? '' : ` · ${x.org}`}`, x.n, x.agent.split('/').map((a) => NAMES[a] ?? a).join('، ')]), 'همه‌ی صفحه‌ها نشانه‌ی آدم داشتند.');
  put('servers', r.unclear.servers ? `${fmtNum(r.unclear.servers)} تا از ${fmtNum(n.unclear)} بازدید نامعلوم از شبکه‌ی سرورها بود، نه اینترنت خانه و موبایل؛ این‌ها تقریباً همیشه ربات‌اند.` : '');
  chart(len);
}

async function live(online: number) {
  put('online', fmtNum(online));
  put('half', `${fmtNum(data!.halfHour)} نفر در نیم ساعت گذشته`);
  const rows = await Promise.all(data!.open.map(async (o) => `<li>${o.post ? `<a href="${BASE}/p/${o.post}/">${esc(await titleOf(o.post))}</a>` : esc(nameOf(o.kind))}${o.n > 1 ? ` <b>${fmtNum(o.n)} نفر</b>` : ''}</li>`));
  put('open', rows.join(''));
}

/** The days as a spreadsheet file: Latin digits and ISO dates, so every program reads them. */
function csv() {
  const head = 'day,readers,first_time,visits,page_views,seconds_on_site,unclear_loads,bot_loads,counting';
  const rows = data!.days.map((x) => (x.old ? [x.day, x.readers, '', '', '', '', '', '', 'old (bots included)'] : [x.day, x.readers, x.new, x.visits, x.views, x.secs, x.unclear, x.bots, 'people only']).join(','));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([`\uFEFF${[head, ...rows].join('\n')}\n`], { type: 'text/csv;charset=utf-8' }));
  a.download = `khabar-visitors-${data!.today}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export function renderAudience(d: Audience | null | undefined, online: number, title: typeof titleOf) {
  $('[data-au-box]')!.hidden = !d;
  $('[data-au-off]')!.hidden = !!d;
  if (!d) return;
  data = d;
  titleOf = title;
  draw();
  table();
  void live(online);
}
export function initAudience() {
  const saved = store.get<string>('adm-range', '7');
  $$<HTMLInputElement>('[name="au-range"]').forEach((i) => (i.checked = i.value === saved));
  $('[data-au-range]')?.addEventListener('change', draw);
  $('[data-au-metric]')?.addEventListener('change', () => chart(chosen('au-range') as Len));
  $('[data-au-csv]')?.addEventListener('click', csv);
  const own = $<HTMLInputElement>('[data-au-owner]');
  if (own) {
    own.checked = store.get('owner', false);
    own.addEventListener('change', () => store.set('owner', own.checked));
  }
}
