import type { AstroCookies } from 'astro';
import type { AuthResponse, Customer } from '@neuron-cart/sdk';
import {
  neuron,
  CUSTOMER_COOKIE,
  CUSTOMER_REFRESH_COOKIE,
  CUSTOMER_EXPIRY_COOKIE,
  IDENTITY_COOKIE,
  cartCookieOptions,
  shortCookieOptions,
} from './neuron';

/**
 * Who the shopper is, as far as this checkout knows.
 *
 * Two ways to be known, and the difference matters at confirm:
 *
 *   - VERIFIED PHONE → a customer session. The order attaches to that
 *     customer, so no email is required. This is the phone-first path.
 *   - EMAIL ONLY → a guest. The API requires an email to confirm a guest
 *     order, which is exactly why the email path asks for one.
 */
export interface Identity {
  email?: string;
  phone?: string;
}

/**
 * Store a credential exchange.
 *
 * Both halves are kept. The access token expires in fifteen minutes; the
 * refresh token is what turns that into a session that outlasts a checkout.
 * `expiresIn` is MILLISECONDS — stamping the deadline here means later
 * requests can renew BEFORE a call fails rather than after.
 */
export function setCustomerSession(cookies: AstroCookies, auth: AuthResponse) {
  cookies.set(CUSTOMER_COOKIE, auth.token, shortCookieOptions);
  cookies.set(CUSTOMER_REFRESH_COOKIE, auth.refreshToken, cartCookieOptions);
  cookies.set(CUSTOMER_EXPIRY_COOKIE, String(Date.now() + auth.expiresIn), shortCookieOptions);
}

export function clearIdentity(cookies: AstroCookies) {
  for (const name of [CUSTOMER_COOKIE, CUSTOMER_REFRESH_COOKIE, CUSTOMER_EXPIRY_COOKIE, IDENTITY_COOKIE]) {
    cookies.delete(name, { path: '/' });
  }
}

export function setIdentity(cookies: AstroCookies, identity: Identity) {
  cookies.set(IDENTITY_COOKIE, JSON.stringify(identity), cartCookieOptions);
}

export function getIdentity(cookies: AstroCookies): Identity {
  const raw = cookies.get(IDENTITY_COOKIE)?.value;
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Identity;
  } catch {
    return {};
  }
}

/**
 * A token that will still be valid when the API sees it — renewing first if
 * the current one is about to lapse.
 *
 * Every server-side call that acts on the shopper's behalf goes through
 * here. Reading the cookie directly is the bug this replaced: the checkout
 * looked signed in, then the fifteen-minute token quietly died and the
 * shopper was asked for their phone number again on a step they'd already
 * finished.
 *
 * Refresh tokens ROTATE — using one consumes it — so the new pair is stored
 * immediately. Steps run one at a time, so nothing here races; parallel
 * calls would need a lock.
 */
export async function activeCustomerToken(cookies: AstroCookies): Promise<string | undefined> {
  const token = cookies.get(CUSTOMER_COOKIE)?.value;
  const expiresAt = Number(cookies.get(CUSTOMER_EXPIRY_COOKIE)?.value ?? 0);
  // A 30s margin so a token that's alive now is still alive at the API.
  if (token && Date.now() < expiresAt - 30_000) return token;

  const refreshToken = cookies.get(CUSTOMER_REFRESH_COOKIE)?.value;
  if (!refreshToken) {
    if (token) clearIdentity(cookies); // Stale access token, nothing to renew with.
    return undefined;
  }

  try {
    const auth = await neuron.auth.refresh(refreshToken);
    setCustomerSession(cookies, auth);
    return auth.token;
  } catch {
    // Consumed, revoked, or expired — genuinely signed out now.
    clearIdentity(cookies);
    return undefined;
  }
}

/**
 * The signed-in customer, or null. Tolerant on purpose: a lapsed session
 * should cost a renewal, and at worst drop the shopper back to the identify
 * step — never onto an error page mid-checkout.
 */
export async function getCustomer(cookies: AstroCookies): Promise<Customer | null> {
  const token = await activeCustomerToken(cookies);
  if (!token) return null;
  try {
    return await neuron.customers.me({ customerToken: token });
  } catch {
    clearIdentity(cookies);
    return null;
  }
}
