// What /en/search/ reads in the browser (src/scripts/en-search.ts): one file with every story's headline and names, the
// glossary, the episodes and the site's pages, then the stories' text in a few files by post id (an old one never
// changes). Never a file per story (Cloudflare's file budget).
import { picture, url } from './posts';
import { getVideos } from './videos';
import { chaptersEn, videoTitleEn } from './en-feed';
import { enTopicHref, enTopics, getEn, publisherEn } from './en';
import { enGlossary, termHref } from './glossary-en';
import { entities } from './knowledge';

/** Post ids in one text file. */
export const SHARD = 1000;
export type SearchData = {
  /** Topics: name, address, stories. */
  topics: [string, string, number][];
  /** People, companies, models, products: name, kind, other names. */
  names: [string, string, string[]][];
  /** Words: the term, its meaning, address, other names. */
  terms: [string, string, string, string[]][];
  /** Names for one thing that aren't in `terms`. */
  same: string[][];
  videos: { id: string; title: string; href: string; date: string; chapters: string }[];
  /** Site pages: name, address, what it is, other words for it. */
  pages: [string, string, string, string][];
  /** Stories: id, minute, headline, who said it, topics, names, status 0–3, importance. */
  stories: [number, number, string, string, number[], number[], number, number][];
  /** The text files there are. */
  shards: number[];
};
const STATUS: Record<string, number> = { 'رسمی': 1, 'گزارش': 2, 'شایعه': 3 };
const FA = /[\u0600-\u06ff]/;

export function searchData(): SearchData {
  const all = getEn();
  const topics = enTopics();
  const ti = new Map(topics.map((t, i) => [t.slug, i]));
  const known = new Map(entities().map((e) => [e.slug, e]));
  const names: SearchData['names'] = [];
  const ni = new Map<string, number>();
  const stories = all.map((e): SearchData['stories'][number] => [
    e.id,
    Math.round(Date.parse(e.date) / 6e4),
    e.title,
    publisherEn(e.by || e.publisher),
    e.topics.map((t) => ti.get(t.slug)!),
    e.post.entities
      .filter((x) => !FA.test(x.name_en))
      .map((x) => {
        if (!ni.has(x.slug)) {
          ni.set(x.slug, names.length);
          names.push([x.name_en, x.kind, (known.get(x.slug)?.aliases ?? []).filter((a) => !FA.test(a) && a !== x.name_en)]);
        }
        return ni.get(x.slug)!;
      }),
    e.post.status ? STATUS[e.post.status] : 0,
    e.post.importance ?? 0,
  ]);
  return {
    topics: topics.map((t) => [t.en, enTopicHref(t.slug), t.count]),
    names,
    terms: enGlossary.map((t) => [t.term, t.def, termHref(t), [...new Set([...(t.aliases ?? []), ...(t.exact ?? [])])].filter((n) => n !== t.term)]),
    same: [['open source', 'OSS'], ['Elon Musk', 'Musk'], ['Sam Altman', 'Altman'], ['Mark Zuckerberg', 'Zuckerberg'], ['United States', 'U.S.'], ['European Union', 'EU'], ['X', 'Twitter'], ['robot', 'humanoid'], ['chip', 'semiconductor'], ['funding', 'fundraising'], ['image generation', 'text to image'], ['job cuts', 'layoffs']],
    videos: getVideos().map((v) => ({ id: v.id, title: videoTitleEn(v.title), href: url(`en/videos/${v.id}/`), date: v.date ?? '', chapters: chaptersEn(v.chapters).map((c) => c.title).join(' · ') })),
    pages: [
      ["Today's stories", url('en/today/'), 'The last three days, to read or listen to', 'today latest listen audio podcast'],
      ['Most read this week', url('en/week/'), 'What readers opened most', 'popular trending top week'],
      ['Topics', url('en/topics/'), 'The news by subject', 'topics subjects categories'],
      ['News explorer', url('en/investigate/'), 'Follow a name week by week, or compare two', 'investigate explorer compare timeline'],
      ['Archive', url('en/archive/'), 'Every day of news', 'archive days calendar old'],
      ['People and companies', url('en/who/'), 'Every name in the news', 'who people companies names'],
      ['Model tracker', url('en/models/'), 'AI models and their benchmark scores', 'models benchmarks scores leaderboard'],
      ['Events calendar', url('en/calendar/'), 'Launches and conferences with dates', 'calendar events dates conferences'],
      ['AI glossary', url('en/glossary/'), 'Technical words in plain English', 'glossary dictionary definitions words terms'],
      ['News cinema', url('en/cinema/'), 'The news as short films', 'cinema films video'],
      ["Mehrzad's videos", url('en/videos/'), 'The YouTube episodes, with chapters', 'videos youtube episodes mehrzad'],
      ['Saved stories', url('en/saved/'), 'What you kept for later', 'saved bookmarks'],
      ['RSS feeds', url('en/feeds/'), 'The news in your reader', 'rss feeds subscribe'],
      ['Statistics', url('en/stats/'), 'Visits to the site', 'stats statistics visits'],
      ['About', url('en/about/'), 'Who makes this and how', 'about contact sources'],
    ],
    stories,
    shards: [...new Set(all.map((e) => Math.floor(e.id / SHARD)))],
  };
}

/** The stories' text in one file: [id, text, picture]. */
export const searchText = (n: number): [number, string, string][] =>
  getEn()
    .filter((e) => Math.floor(e.id / SHARD) === n)
    .map((e) => [e.id, [...e.body, e.quote?.text ?? ''].filter(Boolean).join(' '), e.post.cover ? picture(e.post.cover.src || e.post.cover.poster, 'small').src : '']);
