import type { APIRoute } from 'astro';
import { neuron } from '../lib/neuron';

export const prerender = false;

/**
 * Operator shortcut: yourstore.com/cart-admin → this store's Neuron Cart
 * admin, with the tenant slug prefilled.
 *
 * Why it exists: the admin lives on a different domain that developers and
 * merchant operators reliably forget. A memorable path on the store they
 * already have open beats a bookmark nobody made.
 *
 * Why it's safe to ship: this redirects to a LOGIN page. It grants nothing —
 * the admin has its own auth (operator email + password, per-tenant). The
 * only cost of a customer wandering in is confusion, so:
 *   - `X-Robots-Tag: noindex, nofollow` on the redirect itself
 *   - `Disallow: /cart-admin` in robots.txt
 *   - never linked from any page — you have to know the path
 * That's obscurity, not security, which is the correct trade for a link
 * whose destination is already protected.
 *
 * Rename it if you like (`/staff`, `/backoffice`) — update robots.txt to
 * match. Aliases live in `ADMIN_PATHS` below.
 */
export const GET: APIRoute = async () => {
  let target = 'https://cart-admin.neuroncommerce.com/login';

  try {
    // Ask the API where THIS tenant's admin is, so the link follows the
    // store rather than being hard-coded per environment.
    const cfg = await neuron.getConfig();
    if (cfg.adminUrl) target = cfg.adminUrl;
  } catch {
    // API unreachable — the default still lands the operator on the right
    // login page, just without the slug prefilled.
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: target,
      'X-Robots-Tag': 'noindex, nofollow',
      'Cache-Control': 'no-store',
    },
  });
};
