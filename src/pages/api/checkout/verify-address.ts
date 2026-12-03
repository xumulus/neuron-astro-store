import type { APIRoute } from 'astro';
import { NeuronCartError } from '@neuron-cart/sdk';
import { neuron } from '../../../lib/neuron';
import { getCart } from '../../../lib/cart';
import { activeCustomerToken } from '../../../lib/session';

export const prerender = false;

/**
 * Check the address against the store's verification provider.
 *
 * Worth calling even though it is advisory, for two reasons. It is where a
 * correction can still be OFFERED — the shopper is looking at the field that
 * produced it. And it CACHES the verdict on the cart, which is what the
 * pre-charge gates read: a store on `block` whose checkout never asks still
 * refuses undeliverable addresses, just three steps later, at the pay button.
 *
 * Fails open by design — `unverified` means no provider or a provider that
 * threw, and neither is the shopper's problem.
 */
export const POST: APIRoute = async ({ request, cookies }) => {
  const cart = await getCart(cookies);
  if (!cart) {
    return Response.json({ error: 'No cart.' }, { status: 400 });
  }

  const form = (await request.json()) as Record<string, string>;
  const token = await activeCustomerToken(cookies);

  try {
    const result = await neuron.checkout.verifyAddress(
      cart.id,
      {
        firstName: form.firstName,
        lastName: form.lastName,
        line1: form.line1,
        ...(form.line2 ? { line2: form.line2 } : {}),
        city: form.city,
        state: (form.state ?? '').toUpperCase(),
        postalCode: form.postalCode,
        country: (form.country ?? 'US').toUpperCase(),
      },
      token ? { customerToken: token } : undefined
    );
    return Response.json(result);
  } catch (err) {
    // A verification outage must not become a checkout outage: answer the
    // same way the API does when it has nothing to say.
    if (err instanceof NeuronCartError) {
      return Response.json({ status: 'unverified' });
    }
    return Response.json({ status: 'unverified' });
  }
};
