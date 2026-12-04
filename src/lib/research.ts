// «بررسی بیشتر» on a story page: where a reader can dig further. No imports — shared by the build
// (src/components/StoryResearch.astro) and the browser (src/scripts/research.ts), and unit-tested from Node
// (tests/research.test.mjs). What the runner found around the story is data/research/<id>.json (pipeline/research.py).

export type Research = {
  q?: string;
  at?: string;
  coverage?: { title: string; site: string; url: string; date: string | null }[];
  discuss?: { title: string; url: string; points: number; comments: number }[];
  papers?: { title: string; url: string; authors: string[]; more_authors: number; abstract: string }[];
  repos?: { name: string; url: string; desc: string; stars: number; lang: string | null; license: string | null }[];
  models?: { id: string; url: string; downloads: number; likes: number; task: string | null }[];
  wiki?: { name: string; lang: 'fa' | 'en'; title: string; url: string; text: string }[];
  brief?: { background?: string; questions?: { q: string; search: string }[]; failed?: boolean } | null;
};

/** Search engines, grouped; `{q}` is the query, encoded. `en`: searched in English (the source's language). */
export type Engine = { id: string; label: string; group: Group; url: string; en: boolean };
export type Group = 'web' | 'news' | 'talk' | 'video' | 'papers' | 'code';
export const GROUPS: Record<Group, string> = {
  web: 'وب',
  news: 'خبرگزاری‌ها',
  talk: 'گفت‌وگوها',
  video: 'ویدیو',
  papers: 'مقاله‌های علمی',
  code: 'کد و مدل',
};
export const ENGINES: Engine[] = [
  { id: 'google', label: 'Google', group: 'web', url: 'https://www.google.com/search?q={q}', en: true },
  { id: 'google-fa', label: 'گوگل فارسی', group: 'web', url: 'https://www.google.com/search?q={q}&hl=fa', en: false },
  { id: 'bing', label: 'Bing', group: 'web', url: 'https://www.bing.com/search?q={q}', en: true },
  { id: 'ddg', label: 'DuckDuckGo', group: 'web', url: 'https://duckduckgo.com/?q={q}', en: true },
  { id: 'wikipedia', label: 'ویکی‌پدیا', group: 'web', url: 'https://fa.wikipedia.org/w/index.php?search={q}', en: false },
  { id: 'gnews', label: 'Google News', group: 'news', url: 'https://news.google.com/search?q={q}&hl=en-US&gl=US&ceid=US:en', en: true },
  { id: 'bnews', label: 'Bing News', group: 'news', url: 'https://www.bing.com/news/search?q={q}', en: true },
  { id: 'gnews-fa', label: 'خبرهای فارسی', group: 'news', url: 'https://news.google.com/search?q={q}&hl=fa&gl=IR&ceid=IR:fa', en: false },
  { id: 'x', label: 'X (توییتر)', group: 'talk', url: 'https://x.com/search?q={q}&f=live', en: true },
  { id: 'reddit', label: 'Reddit', group: 'talk', url: 'https://www.reddit.com/search/?q={q}&sort=new', en: true },
  { id: 'hn', label: 'Hacker News', group: 'talk', url: 'https://hn.algolia.com/?q={q}&sort=byDate', en: true },
  { id: 'youtube', label: 'YouTube', group: 'video', url: 'https://www.youtube.com/results?search_query={q}', en: true },
  { id: 'scholar', label: 'Google Scholar', group: 'papers', url: 'https://scholar.google.com/scholar?q={q}', en: true },
  { id: 'arxiv', label: 'arXiv', group: 'papers', url: 'https://arxiv.org/search/?query={q}&searchtype=all', en: true },
  { id: 'semantic', label: 'Semantic Scholar', group: 'papers', url: 'https://www.semanticscholar.org/search?q={q}', en: true },
  { id: 'github', label: 'GitHub', group: 'code', url: 'https://github.com/search?q={q}&type=repositories', en: true },
  { id: 'hf', label: 'Hugging Face', group: 'code', url: 'https://huggingface.co/models?search={q}', en: true },
];

export const searchUrl = (e: Engine, q: string) => e.url.replace('{q}', encodeURIComponent(q.trim()));

/** Assistants that take a question in their address (opened in a new tab: the reader's own account, no cost here). */
export const ASSISTANTS: { id: string; label: string; url: string }[] = [
  { id: 'chatgpt', label: 'ChatGPT', url: 'https://chatgpt.com/?q={q}' },
  { id: 'perplexity', label: 'Perplexity', url: 'https://www.perplexity.ai/search?q={q}' },
  { id: 'claude', label: 'Claude', url: 'https://claude.ai/new?q={q}' },
  { id: 'grok', label: 'Grok', url: 'https://grok.com/?q={q}' },
];

/** What to ask about the story. */
export const ASKS: { id: string; label: string; ask: string }[] = [
  { id: 'explain', label: 'ساده توضیح بده', ask: 'این خبر را به زبان ساده توضیح بده: دقیقاً چه اتفاقی افتاده و چرا مهم است؟' },
  { id: 'background', label: 'پیشینه', ask: 'پیشینه‌ی این خبر را بگو: آدم‌ها، شرکت‌ها و فناوری‌هایی که در آن هستند کیستند و پیش از این چه شده است؟' },
  { id: 'verify', label: 'راستی‌آزمایی', ask: 'این خبر را راستی‌آزمایی کن: منبع‌های معتبر چه می‌گویند، چه چیزی تأیید شده و چه چیزی هنوز نه؟' },
  { id: 'views', label: 'موافقان و منتقدان', ask: 'دیدگاه‌های مختلف درباره‌ی این خبر چیست؟ موافقان و منتقدان چه می‌گویند و استدلالشان چیست؟' },
  { id: 'compare', label: 'مقایسه با رقیب‌ها', ask: 'این را با رقیب‌ها و نمونه‌های مشابه مقایسه کن: چه چیزی واقعاً تازه است؟' },
  { id: 'next', label: 'پیامدها', ask: 'این خبر چه پیامدهایی دارد و از این به بعد چه چیزهایی را باید دنبال کرد؟' },
];

/** The question an assistant gets: the ask, the story, its links, and how to answer. Kept under ~1,500 characters
 *  (addresses past ~2,000 get cut by some browsers and servers). */
export function askPrompt(ask: string, s: { title: string; short?: string; source?: string | null; href?: string }): string {
  const lines = [ask.trim(), '', `خبر: ${s.title.trim()}`];
  // The lead, unless it's the headline again (a story without the model's headline is titled by its first sentence).
  const t = s.title.trim().replace(/[.…]+$/, '');
  const short = s.short?.trim() ?? '';
  if (short && !short.startsWith(t) && !t.startsWith(short.replace(/[.…]+$/, ''))) lines.push(short.slice(0, 500));
  if (s.source) lines.push(`منبع اصلی: ${s.source}`);
  if (s.href) lines.push(`متن خبر: ${s.href}`);
  lines.push('', 'به فارسی جواب بده و برای هر ادعا منبعش را بگو.');
  return lines.join('\n').slice(0, 1500);
}
/** A search on the Persian headline: its first words (a headline taken from a long first sentence searches badly). */
export const faQuery = (title: string) => title.replace(/[«»"“”]/g, '').split(/\s+/).filter(Boolean).slice(0, 9).join(' ');
export const assistantUrl = (a: { url: string }, prompt: string) => a.url.replace('{q}', encodeURIComponent(prompt));

/** Whether there is anything the runner found to show (the search tools are always there). */
export const hasFindings = (r: Research | null | undefined): r is Research =>
  !!r &&
  !!(
    r.coverage?.length ||
    r.discuss?.length ||
    r.papers?.length ||
    r.repos?.length ||
    r.models?.length ||
    r.wiki?.length ||
    r.brief?.background ||
    r.brief?.questions?.length
  );

/** «۱٫۲ هزار»: a count, short. */
export function compact(n: number): string {
  const f = (x: number) => new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 1 }).format(x);
  if (n >= 1e6) return `${f(n / 1e6)} میلیون`;
  if (n >= 1e3) return `${f(n / 1e3)} هزار`;
  return f(n);
}
