// Who a request comes from, in a few words each: a named crawler, the device, the kind of page, the country, the
// network. Pure functions of the request (no storage), used by live.js, which counts, and tested in tests/api.test.mjs.
// Nothing here names a person: an address is never kept, only the country and the network's owner.

/** Where a visit came from, in a few words: telegram, google, x, direct, or the referring site. */
export function source(ref) {
  const s = String(ref ?? '').toLowerCase().trim();
  if (!s || s === 'direct' || s === 'internal') return 'direct';
  const host = s.replace(/^[a-z-]+:\/\//, '').split(/[/?#]/)[0].replace(/^(www|m|l|lm)\./, '');
  if (/telegram|(^|\.)t\.me$/.test(host)) return 'telegram';
  if (/(^|\.)google\./.test(host) || host.startsWith('com.google')) return 'google';
  if (/(^|\.)(x\.com|twitter\.com|t\.co)$/.test(host)) return 'x';
  if (/instagram/.test(host)) return 'instagram';
  if (/(^|\.)(bing\.com|duckduckgo\.com|yandex\.\w+|yahoo\.com)$/.test(host)) return 'search';
  if (/(^|\.)(feedly\.com|inoreader\.com)$/.test(host) || s === 'rss') return 'rss';
  return /^[a-z0-9.-]{1,60}$/.test(host) ? host : 'other';
}

// Crawlers, monitors, headless browsers and scripts that say who they are. `[a-z]*bot\b` catches the many «…Bot»s this
// list doesn't name; CUBOT is a phone maker.
const BOTS = /googlebot|google-inspectiontool|googleother|google-extended|google-read-aloud|storebot-google|feedfetcher|adsbot|mediapartners|bingbot|bingpreview|yandex\w*bot|baiduspider|360spider|sogou|duckduckbot|applebot|petalbot|bytespider|tiktokspider|amazonbot|gptbot|chatgpt-user|oai-searchbot|claudebot|claude-web|claude-user|perplexity\w*|ccbot|cohere-ai|diffbot|facebookexternalhit|facebookcatalog|meta-external\w*|twitterbot|telegrambot|whatsapp|slackbot|discordbot|linkedinbot|pinterestbot|semrushbot|ahrefsbot|mj12bot|dotbot|dataforseobot|seznambot|ia_archiver|archive\.org|heritrix|headlesschrome|chrome-lighthouse|lighthouse|pagespeed|gtmetrix|pingdom|uptimerobot|statuscake|site24x7|checkly|catchpoint|prerender|phantomjs|slimerjs|jsdom|happydom|puppeteer|playwright|selenium|cypress|electron|python|curl|wget|axios|node-fetch|undici|go-http-client|okhttp|java\/|libwww|httpclient|scrapy|screaming frog|censys|zgrab|(?!cubot)\b[a-z]*bot\b|crawler|spider|preview/i;
/** A crawler, a headless browser or a script, by its user agent (none at all: not a browser). */
export function botOf(ua) {
  const s = String(ua ?? '');
  if (!s.trim()) return 'no-agent';
  const m = s.match(BOTS);
  return m ? m[0].toLowerCase().replace(/[^a-z0-9-]/g, '') || 'bot' : null;
}

/** A visit's device, system and browser, in a few words each: `mobile/android/chrome`. */
export function deviceOf(ua) {
  const s = String(ua ?? '');
  const os = /iphone|ipad|ipod/i.test(s) ? 'ios' : /android/i.test(s) ? 'android' : /windows/i.test(s) ? 'windows' : /cros/i.test(s) ? 'chromeos' : /mac os x|macintosh/i.test(s) ? 'macos' : /linux/i.test(s) ? 'linux' : 'other';
  const device = /ipad|tablet/i.test(s) || (os === 'android' && !/mobile/i.test(s)) ? 'tablet' : /mobi|iphone|ipod|android/i.test(s) ? 'mobile' : 'desktop';
  const browser = /telegram/i.test(s) ? 'telegram'
    : /instagram/i.test(s) ? 'instagram'
    : /edg(e|a|ios)?\//i.test(s) ? 'edge'
    : /samsungbrowser/i.test(s) ? 'samsung'
    : /opr\/|opera|opt\//i.test(s) ? 'opera'
    : /yabrowser/i.test(s) ? 'yandex'
    : /firefox|fxios/i.test(s) ? 'firefox'
    : /; wv\)|\bwv\b/i.test(s) ? 'webview'
    : /chrome|crios/i.test(s) ? 'chrome'
    : /safari/i.test(s) ? 'safari'
    : 'other';
  return `${device}/${os}/${browser}`;
}

const KINDS = { '': 'home', p: 'story', page: 'home', daily: 'daily', today: 'today', week: 'week', weekly: 'week', videos: 'videos', cinema: 'cinema', podcast: 'podcast', tag: 'topic', topic: 'topic', tags: 'topic', topics: 'topic', who: 'who', search: 'search', investigate: 'search', archive: 'archive', glossary: 'glossary', models: 'models', calendar: 'calendar', saved: 'saved', stats: 'stats', about: 'about', me: 'me', feeds: 'feeds', offline: 'offline', admin: 'admin' };
/** What kind of page a path is (a fixed list, so a reader can't fill the hash with names): `story`, `en-story`, … */
export function pageKind(path) {
  const p = String(path ?? '').toLowerCase().replace(/^https?:\/\/[^/]+/, '').split(/[?#]/)[0];
  const en = /^\/en(\/|$)/.test(p);
  const rest = en ? p.slice(3) || '/' : p;
  const first = rest.split('/')[1] ?? '';
  const kind = Object.hasOwn(KINDS, first) ? KINDS[first] : 'other';
  return en ? `en-${kind}` : kind;
}

/** The reader's country, from the edge's header (Cloudflare, else Vercel): two letters, or `??`. */
export function countryOf(request) {
  const c = request.cf?.country || request.headers.get('cf-ipcountry') || request.headers.get('x-vercel-ip-country') || '';
  return /^[A-Z]{2}$/i.test(c) && c.toUpperCase() !== 'XX' ? c.toUpperCase() : '??';
}

// Networks of servers, not of homes and phones: clouds, hosting companies, VPN exits. A reader in Iran often comes
// through one (a VPN), so being on one never makes a visit a bot: it only asks for a touch, a key or the mouse as the
// proof, not mere time on the page (live.js).
const HOSTING = /amazon|\baws\b|google|microsoft|azure|digital ?ocean|hetzner|\bovh|linode|akamai|vultr|choopa|constant company|contabo|leaseweb|\bm247\b|datacamp|cdn77|scaleway|online s\.?a\.?s|alibaba|aliyun|tencent|huawei cloud|bytedance|baidu|kingsoft|ucloud|oracle|softlayer|rackspace|hostinger|ionos|godaddy|namecheap|colocrossing|quadranet|psychz|zenlayer|g-?core|fastly|cloudflare|hostroyale|worldstream|selectel|timeweb|\baeza|stark industries|frantech|netcup|nforce|hivelocity|cogent|\bhost(ing|s)?\b|hosting|data ?cent(er|re)|\bcloud|\bservers?\b|\bvps\b|\bcolo(cation)?\b|\bvpn\b/i;
/** The network a request comes from (Cloudflare names its owner): `{ org, hosting }`, org `??` when it isn't known. */
export function networkOf(request) {
  const raw = String(request.cf?.asOrganization ?? '');
  const org = raw.replace(/[^\p{L}\p{N} .&-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || '??';
  return { org, hosting: HOSTING.test(raw) };
}

/** The device's time zone (`Asia/Tehran`): where a reader is even behind a VPN. Empty when it isn't one. */
export const zoneOf = (tz) => (typeof tz === 'string' && tz.length <= 40 && /^[A-Z][A-Za-z]+(\/[A-Za-z0-9_+-]+){1,2}$|^UTC$/.test(tz) ? tz : '');
/** The browser's language, two or three letters. */
export const langOf = (l) => (typeof l === 'string' && /^[a-z]{2,3}(-|$)/i.test(l) ? l.split('-')[0].toLowerCase() : '');
