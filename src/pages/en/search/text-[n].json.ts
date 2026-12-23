import type { APIRoute } from 'astro';
import { SHARD, searchText } from '../../../lib/en-search-data';
import { getEn } from '../../../lib/en';
export const getStaticPaths = () => [...new Set(getEn().map((e) => Math.floor(e.id / SHARD)))].map((n) => ({ params: { n: String(n) } }));
export const GET: APIRoute = ({ params }) => new Response(JSON.stringify(searchText(Number(params.n))), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
