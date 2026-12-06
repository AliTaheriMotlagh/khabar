// An episode's subtitles as WebVTT, for a player that takes them (only episodes YouTube gave subtitles for:
// data/transcripts/<id>.json, pipeline/videos.py).
import type { APIRoute } from 'astro';
import { getVideos, transcriptOf, vtt, type Transcript, type Video } from '../../../lib/videos';

export function getStaticPaths() {
  return getVideos().flatMap((v) => {
    const t = transcriptOf(v.id);
    return t ? [{ params: { id: v.id }, props: { v, t } }] : [];
  });
}
export const GET: APIRoute = ({ props }) => {
  const { v, t } = props as { v: Video; t: Transcript };
  return new Response(vtt(t, v.duration), { headers: { 'Content-Type': 'text/vtt; charset=utf-8' } });
};
