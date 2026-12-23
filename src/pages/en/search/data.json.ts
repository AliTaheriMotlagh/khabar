import { searchData } from '../../../lib/en-search-data';
export const GET = () => new Response(JSON.stringify(searchData()), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
