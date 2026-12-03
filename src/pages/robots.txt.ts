import type { APIRoute } from 'astro';

export const prerender = false;

/**
 * Keeps the operator shortcuts out of search results. They redirect to a
 * login page and grant nothing, but a customer landing there is confusing —
 * and a store's admin door has no business in Google's index.
 *
 * Add your own rules here; keep the Disallow lines if you keep the routes.
 */
export const GET: APIRoute = ({ site }) =>
  new Response(
    [
      'User-agent: *',
      'Disallow: /cart-admin',
      'Disallow: /order-admin',
      'Disallow: /api/',
      'Allow: /',
      site ? `Sitemap: ${new URL('sitemap.xml', site).href}` : '',
    ]
      .filter(Boolean)
      .join('\n') + '\n',
    { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
  );
