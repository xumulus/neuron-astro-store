import type { APIRoute } from 'astro';
import { NeuronCartError } from '@neuron-cart/sdk';
import { neuron } from '../../../lib/neuron';
import { getCart } from '../../../lib/cart';
import { activeCustomerToken, getIdentity } from '../../../lib/session';

export const prerender = false;

/**
 * Step 2 — the shipping address, and the call that opens the session.
 *
 * `initiate` moves the cart from `active` to `checkout`, and it refuses a
 * cart already there — so it runs once, guarded on status. Without that
 * guard a shopper who came back to edit their address would be told their
 * cart is in the wrong state, which explains nothing.
 */
const MESSAGES: Record<string, string> = {
  ADDRESS_UNDELIVERABLE: "We couldn't verify that address as deliverable. Check it and try again.",
  SHIPPING_ADDRESS_BLOCKED: "This store doesn't ship to that address.",
  VALIDATION_ERROR: 'Check the address fields — something there was rejected.',
};

export const POST: APIRoute = async ({ request, cookies }) => {
  const cart = await getCart(cookies);
  if (!cart || cart.items.length === 0) {
    return Response.json({ error: 'Your cart is empty.' }, { status: 400 });
  }

  const form = (await request.json()) as Record<string, string>;
  const identity = getIdentity(cookies);
  const token = await activeCustomerToken(cookies);

  const address = {
    firstName: form.firstName,
    lastName: form.lastName,
    line1: form.line1,
    ...(form.line2 ? { line2: form.line2 } : {}),
    city: form.city,
    state: (form.state ?? '').toUpperCase(),
    postalCode: form.postalCode,
    // Whatever the form offered, which is whatever the store ships to. A
    // hardcoded 'US' here is silently wrong for every other store.
    country: (form.country ?? 'US').toUpperCase(),
    // The phone rides on the ADDRESS because that is what the
    // phone-verification gate reads, and what a carrier calls.
    ...(form.phone || identity.phone ? { phone: form.phone || identity.phone } : {}),
  };

  try {
    if (cart.status === 'active') {
      // Passing the customer token here binds the cart to the customer the
      // code created, which is what lets `confirm` proceed with no email.
      await neuron.checkout.initiate(cart.id, token ? { customerToken: token } : undefined);
    }
    await neuron.checkout.setShippingAddress(
      cart.id,
      { ...address, ...(identity.email ? { email: identity.email } : {}) },
      token ? { customerToken: token } : undefined
    );
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof NeuronCartError) {
      return Response.json(
        { code: err.code, error: MESSAGES[err.code] ?? err.message },
        { status: err.statusCode >= 400 ? err.statusCode : 422 }
      );
    }
    return Response.json({ error: 'Could not save that address.' }, { status: 422 });
  }
};
