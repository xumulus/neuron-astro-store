import { createNeuronCart } from '@neuron-cart/sdk';

/**
 * The Neuron Cart client — SERVER-SIDE ONLY.
 *
 * `import.meta.env.NEURON_CART_KEY` is never exposed to the browser: Astro
 * only ships variables prefixed `PUBLIC_`. Import this from `.astro`
 * frontmatter or `src/pages/api/*` routes; never from a `client:*` island.
 */
export const neuron = createNeuronCart({
  apiUrl: import.meta.env.NEURON_CART_API,
  apiKey: import.meta.env.NEURON_CART_KEY,
});

/**
 * Is this store still on Neuron's shared demo store?
 *
 * Scaffolded without a key, the CLI points the store at the shared demo store
 * and records that key as NEURON_CART_SHARED_DEMO_KEY. While the two match,
 * the pages say so; paste your own key into NEURON_CART_KEY and this turns
 * false by itself. Read from env, not the API, so it's right on prerendered
 * pages too.
 */
export const isSharedDemo =
  Boolean(import.meta.env.NEURON_CART_SHARED_DEMO_KEY) &&
  import.meta.env.NEURON_CART_SHARED_DEMO_KEY === import.meta.env.NEURON_CART_KEY;

/** Where to get a key of your own (tagged, so we can see it came from here). */
export const SIGNUP_URL = 'https://cart-admin.neuroncommerce.com/signup?ref=astro-template';

/** Cookie holding the anonymous cart's sessionToken. */
export const CART_COOKIE = 'nc_cart';

/**
 * The shopper's customer JWT, minted when they prove a phone by one-time
 * code. Holding it is what makes checkout phone-FIRST rather than
 * phone-flavoured: the order attaches to a real customer, so no email is
 * required, and a returning shopper is recognised before they type anything.
 *
 * httpOnly — the browser must never read it. Every call that needs it is
 * made from this server.
 */
export const CUSTOMER_COOKIE = 'nc_customer';

/**
 * The rotating refresh token, and when the access token above dies.
 *
 * Access tokens last FIFTEEN MINUTES. A checkout that takes longer than
 * that — a shopper who wanders off mid-address, or just types slowly — would
 * otherwise silently stop being signed in, and the phone they proved would
 * stop counting. These let the server quietly mint a new one instead.
 */
export const CUSTOMER_REFRESH_COOKIE = 'nc_customer_rt';
export const CUSTOMER_EXPIRY_COOKIE = 'nc_customer_exp';

/**
 * Contact details for a shopper who identified by EMAIL (guest checkout).
 * The API has no "set cart contact" endpoint, so this holds them for the
 * one step between identify and the address call that forwards them.
 */
export const IDENTITY_COOKIE = 'nc_ident';

/**
 * The order this browser just placed. The confirmation page is addressed by
 * order NUMBER, which is sequential and therefore guessable, so the page
 * checks this before showing anything about the order.
 */
export const ORDER_COOKIE = 'nc_order';

export const cartCookieOptions = {
  path: '/',
  httpOnly: true,
  sameSite: 'lax',
  secure: import.meta.env.PROD,
  maxAge: 60 * 60 * 24 * 30,
} as const;

/** Same flags, shorter life — long enough to finish and read a checkout. */
export const shortCookieOptions = {
  ...cartCookieOptions,
  maxAge: 60 * 60 * 24,
} as const;
