// Small per-story JSON behind the long-press preview (src/scripts/peek.ts), the cloud voice (server/tts.js) and the
// story's video (src/scripts/video.ts: `video`, by index into the spoken lines).
import type { APIRoute } from 'astro';
import { explainPlan, faNum, filmPlan, getPosts, picture, videoPlan, whyLabel, type Post } from '../../../lib/posts';
import { lexFor, termsIn } from '../../../lib/knowledge';
import { enOf } from '../../../lib/en';
import { enHeadline } from '../../../lib/en-lines';

// Every story's text, for how common each glossary term is (computed once per build).
const texts = () => getPosts().map((p) => p.article.body.join('\n'));

export function getStaticPaths() {
  return getPosts().map((post) => ({ params: { id: String(post.id) }, props: { post } }));
}

export const GET: APIRoute = ({ props }) => {
  const p = props.post as Post;
  const a = p.article;
  const plan = videoPlan(p);
  const film = filmPlan(p);
  const explain = explainPlan(p, film);
  const terms = p.kind === 'digest' ? [] : termsIn(a.body.join('\n'), p.terms, texts);
  // Each picture's addresses, best first (src, then the fallbacks).
  const addrs = (s: string, size: 'small' | 'large' = 'large') => {
    const x = picture(s, size);
    return [x.src, ...(x.alt?.split(' ') ?? [])];
  };
  const body = p.kind === 'digest' ? p.digestItems.map((i) => `${faNum(i.n)} — ${i.text}`) : a.body;
  const e = enOf(p.id);
  const said = e && enHeadline({ title: e.title, paragraphs: e.body });
  const lex = lexFor([a.title, ...body, a.why ?? '']);
  const card = {
    id: p.id,
    kind: p.kind,
    title: a.title,
    href: p.href,
    date: p.date,
    minutes: p.minutes,
    tag: a.tags[0] ?? null,
    site: p.source?.domain ?? p.preview?.site ?? null,
    cover: p.cover ? picture(p.cover.src || p.cover.poster, 'medium').src : null,
    coverAlt: p.cover ? (picture(p.cover.src || p.cover.poster, 'medium').alt ?? null) : null, // fallback addresses, space-separated
    thumb: p.cover ? picture(p.cover.src || p.cover.poster, 'small').src : '',
    body,
    why: a.why ?? null,
    whyLabel: whyLabel(a),
    // How the voices say its Latin names (server/_say.js); absent when it has none.
    ...(Object.keys(lex).length && { lex }),
    // The words explained (src/scripts/extras.ts underlines them in the text and lists them under it): the model's
    // picks for this story, then every reviewed glossary term the text uses (src/lib/knowledge.ts termsIn).
    ...(terms.length && { terms }),
    ...(p.short !== a.title && { short: p.short }),
    // Its English page's headline, and how it is said when the page cuts it short (src/scripts/week.ts).
    ...(e && { en: { t: e.title, ...(said !== e.title && { s: said }) } }),
    // 1–5 by the model (the cinema's and YouTube's order: the most important first).
    ...(p.importance && { importance: p.importance }),
    ...(p.translated && { translated: true }),
    ...(p.share && { share: p.share }),
    ...(p.videoAi && { clip: p.videoAi }),
    ...(p.source?.domain && { source: p.source.domain.replace(/^www\./, '') }),
    video: {
      title: plan.title,
      chapters: plan.chapters.map((c) => ({ ...c, pics: c.pics.map((s) => addrs(s)) })),
    },
    // The short film (src/scripts/film.ts): its shots, what each says and shows; the source post's avatar relayed too.
    ...(film && {
      film: {
        ...(film.src && { src: { ...film.src, avatar: film.src.avatar ? addrs(film.src.avatar, 'small') : null } }),
        ...(film.clip && { clip: { ...film.clip, poster: film.clip.poster ? addrs(film.clip.poster) : null } }),
        meta: film.meta,
        shots: film.shots.map((s) => ({ ...s, pics: (s.pics ?? []).map((x) => addrs(x)) })),
      },
    }),
    // The explainer film (src/scripts/explainer.ts): the film's lines that are the story, each with its directed scene.
    ...(explain && { explain: { shots: explain.shots.map((s) => ({ ...s, pics: s.pics.map((x) => addrs(x)) })) } }),
  };
  return new Response(JSON.stringify(card), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
