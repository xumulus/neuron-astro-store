import type { AstroCookies } from 'astro';
import type { Cart, Customer } from '@neuron-cart/sdk';
import { neuron } from './neuron';
import { getCart } from './cart';
import { getCustomer, getIdentity, type Identity } from './session';

/**
 * The checkout is four server-rendered steps, and this decides which one
 * you're on.
 *
 * There is no client-side state machine and no wizard component. Every
 * answer already lives on the CART — the API is the state — so a refresh, a
 * back button, a new tab, or a link opened on a phone all resume at the same
 * place. That property is why the steps are real pages rather than one page
 * hiding three divs.
 */
export type Step = 'identify' | 'address' | 'shipping' | 'review';

export const STEPS: { id: Step; label: string; path: string }[] = [
  { id: 'identify', label: 'You', path: '/checkout/identify' },
  { id: 'address', label: 'Address', path: '/checkout/address' },
  { id: 'shipping', label: 'Delivery', path: '/checkout/shipping' },
  { id: 'review', label: 'Review', path: '/checkout/review' },
];

/** How hard this store leans on a proven phone number. */
export interface StorePolicy {
  policy: 'off' | 'optional' | 'required';
  otpEnabled: boolean;
  turnstileSiteKey: string | null;
}

/**
 * Read the store's phone policy. Falls back to the least presumptuous
 * answer if the config call fails — the server-side gate still enforces
 * whatever is true, so a wrong guess here costs a redraw, not correctness.
 */
export async function getStorePolicy(): Promise<StorePolicy> {
  try {
    const config = await neuron.getConfig();
    return {
      policy: config.phoneVerificationPolicy ?? 'off',
      otpEnabled: config.phoneOtpEnabled ?? false,
      turnstileSiteKey: config.turnstileSiteKey ?? null,
    };
  } catch {
    return { policy: 'off', otpEnabled: false, turnstileSiteKey: null };
  }
}

export interface CheckoutState {
  cart: Cart;
  customer: Customer | null;
  identity: Identity;
  /** Contact the order will carry, whichever way they identified. */
  contact: { email?: string; phone?: string };
  step: Step;
}

/**
 * Is this shopper identified enough to proceed?
 *
 * A verified phone is sufficient on its own — the customer record carries
 * it, and `confirm` accepts a customer instead of an email. A guest needs
 * the email, because the API refuses a guest order without one.
 */
const isIdentified = (contact: { email?: string; phone?: string }, customer: Customer | null) =>
  !!customer || !!contact.email;

/** The first step whose prerequisite is missing. */
export function resolveStep(
  cart: Cart,
  customer: Customer | null,
  contact: { email?: string; phone?: string }
): Step {
  if (!isIdentified(contact, customer)) return 'identify';
  if (!cart.shippingAddress) return 'address';
  if (!cart.shippingRateId) return 'shipping';
  return 'review';
}

/**
 * Load everything a checkout step needs, and say where the shopper belongs.
 *
 * Steps call this and redirect when `state.step` isn't their own, so a deep
 * link to /checkout/review with no address lands on the address step rather
 * than a half-rendered page.
 */
export async function loadCheckout(cookies: AstroCookies): Promise<CheckoutState | null> {
  const cart = await getCart(cookies);
  if (!cart || cart.items.length === 0) return null;

  const customer = await getCustomer(cookies);
  const identity = getIdentity(cookies);

  // The cart is authoritative once a step has written to it; the cookie
  // covers the gap between identifying and the address call that forwards
  // the details to the API.
  const contact = {
    email: cart.email ?? customer?.email ?? identity.email,
    phone: cart.phone ?? customer?.phone ?? identity.phone,
  };

  return { cart, customer, identity, contact, step: resolveStep(cart, customer, contact) };
}
