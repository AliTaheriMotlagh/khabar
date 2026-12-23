// The English edition as an app of its own on the home screen (the Persian one: src/pages/manifest.webmanifest.ts).
import { SITE } from '../../site';
import { url } from '../../lib/posts';
import { EN } from '../../lib/en';

export function GET() {
  return new Response(
    JSON.stringify({
      id: url('en/'),
      name: EN.name,
      short_name: EN.name,
      description: EN.description,
      lang: 'en',
      dir: 'ltr',
      start_url: `${url('en/')}?source=pwa`,
      scope: url(),
      display: 'standalone',
      background_color: '#f5f6fa',
      theme_color: SITE.themeColor,
      categories: ['news', 'technology'],
      icons: [
        { src: url('icon-192.png'), sizes: '192x192', type: 'image/png' },
        { src: url('icon-512.png'), sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
      ],
      shortcuts: [
        { name: "Today's stories", url: url('en/today/') },
        { name: 'Search', url: url('en/search/') },
        { name: 'Saved', url: url('en/saved/') },
      ],
    }),
    { headers: { 'Content-Type': 'application/manifest+json' } },
  );
}
