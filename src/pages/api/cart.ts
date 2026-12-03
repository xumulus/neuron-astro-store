import type { APIRoute } from 'astro';
import { getCart } from '../../lib/cart';

export const prerender = false;

/**
 * Read the current cart.
 *
 * Server-rendered pages don't need this — they call `getCart(cookies)` in
 * their frontmatter. It exists for the PRERENDERED ones: a page served as
 * static HTML off a CDN has no request-time cookie access, so it ships
 * without a cart count and asks for one here on load.
 *
 * Read-only on purpose. It uses `getCart`, not `getOrCreateCart`, so merely
 * viewing a static page never mints a cart — a visitor who lands on a
 * product page and leaves costs you no rows.
 */
export const GET: APIRoute = async ({ cookies }) => {
  const cart = await getCart(cookies);
  return Response.json(
    { cart },
    {
      // Per-visitor and cookie-derived: never let a CDN or the browser hold
      // onto this. The page around it is cacheable; this answer is not.
      headers: { 'Cache-Control': 'private, no-store' },
    }
  );
};
