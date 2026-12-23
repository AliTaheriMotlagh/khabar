import { abs } from '../lib/posts';

// Every crawler is welcome (search engines and AI assistants alike: the site wants to be found and quoted); the API,
// the owner's page and the small JSON files the pages read are not content. Except the picture relay: every picture
// on the pages, in the sitemap (image:loc) and in the structured data comes through /api/img/ — blocked, Google could
// neither render the pictures nor list them in Images (Search Console: "Blocked by robots.txt"). The longer rule wins.
export function GET() {
  return new Response(
    [
      'User-agent: *',
      'Allow: /',
      'Disallow: /api/',
      'Allow: /api/img/',
      'Disallow: /admin/',
      'Disallow: /studio/',
      'Disallow: /p/*/card.json',
      'Disallow: /build.json',
      'Disallow: /recent.json',
      'Disallow: /ai.json',
      'Disallow: /investigate.json',
      'Disallow: /en/search/*.json',
      // The explorer's searches (/investigate/?q=…) are one page each to a crawler, all with the same canonical: not content.
      'Disallow: /*?q=',
      '',
      `Sitemap: ${abs('sitemap-index.xml')}`,
      `Sitemap: ${abs('news-sitemap.xml')}`,
      '',
    ].join('\n'),
    { headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
  );
}
