import type { AstroCookies } from 'astro';
import type { Cart } from '@neuron-cart/sdk';
import { neuron, CART_COOKIE, cartCookieOptions } from './neuron';

/**
 * Load the visitor's cart, creating one on first touch.
 *
 * The whole anonymous-session model is this: `POST /carts` hands back a
 * `sessionToken`, we keep it in an httpOnly cookie, and every later request
 * re-fetches by that token. A stale/expired token simply yields a new cart
 * rather than an error page.
 */
export async function getOrCreateCart(cookies: AstroCookies): Promise<Cart> {
  const token = cookies.get(CART_COOKIE)?.value;

  if (token) {
    try {
      return await neuron.carts.getBySession(token);
    } catch {
      // Expired or belongs to another store — fall through and start fresh.
    }
  }

  const cart = await neuron.carts.create();
  cookies.set(CART_COOKIE, cart.sessionToken, cartCookieOptions);
  return cart;
}

/** Read-only variant for pages that shouldn't mint a cart just by rendering. */
export async function getCart(cookies: AstroCookies): Promise<Cart | null> {
  const token = cookies.get(CART_COOKIE)?.value;
  if (!token) return null;
  try {
    return await neuron.carts.getBySession(token);
  } catch {
    return null;
  }
}

export const formatMoney = (cents: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
