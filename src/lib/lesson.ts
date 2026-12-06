// What a reader can ask an AI assistant about one of Mehrzad's episodes (src/pages/videos/[id].astro, its «منابع» tab;
// src/scripts/lesson.ts swaps the question). The assistants are the story pages' (src/lib/research.ts ASSISTANTS): the
// reader's own account, nothing here. Gemini and Perplexity can open the YouTube link themselves. No imports: tested
// by tests/lesson.test.mjs.

export const LESSON_ASKS: { id: string; label: string; ask: string }[] = [
  { id: 'explain', label: 'ساده توضیح بده', ask: 'این ویدیو را برای کسی که پیش‌زمینه‌ی فنی ندارد به زبان ساده و با مثال توضیح بده: موضوع اصلی‌اش چیست و چه چیزهایی می‌گوید؟' },
  { id: 'plan', label: 'برنامه‌ی یادگیری', ask: 'برای یاد گرفتن موضوع این ویدیو یک برنامه‌ی قدم‌به‌قدم بنویس: پیش‌نیازها، به چه ترتیبی جلو بروم و برای هر قدم چه منبع رایگانی خوب است.' },
  { id: 'quiz', label: 'از من بپرس', ask: 'درباره‌ی موضوع این ویدیو از من پنج پرسش بپرس، یکی‌یکی، و بعد از هر جواب بگو درست بوده یا نه و چرا.' },
  { id: 'practice', label: 'تمرین عملی', ask: 'برای موضوع این ویدیو یک تمرین عملی کوچک پیشنهاد کن که بتوانم خودم انجام دهم، با قدم‌ها و چیزهایی که لازم دارم.' },
  { id: 'deeper', label: 'عمیق‌تر', ask: 'موضوع این ویدیو را عمیق‌تر توضیح بده: مفهوم‌های کلیدی، بحث‌های مهم این حوزه و مقاله‌ها یا منبع‌های اصلی برای خواندن بیشتر.' },
];

/** The question the assistant gets: the ask, the episode (both titles, the summary), its links, how to answer. Kept
 *  under ~1,500 characters, as research.ts askPrompt (longer addresses get cut by some browsers and servers). */
export function lessonPrompt(ask: string, v: { title: string; fa?: string; summary?: string | null; youtube: string; href?: string }): string {
  const lines = [ask.trim(), '', `ویدیو: ${v.title.trim()}`];
  if (v.fa && v.fa.trim() !== v.title.trim()) lines.push(`عنوان فارسی: ${v.fa.trim()}`);
  if (v.summary) lines.push(`خلاصه: ${v.summary.trim().slice(0, 500)}`);
  lines.push(`یوتیوب: ${v.youtube}`);
  if (v.href) lines.push(`خلاصه و فصل‌ها: ${v.href}`);
  lines.push('', 'به فارسی جواب بده؛ اصطلاح‌های فنی را با معادل انگلیسی‌شان بیاور.');
  return lines.join('\n').slice(0, 1500);
}
