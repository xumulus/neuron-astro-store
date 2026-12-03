import type { APIRoute } from 'astro';
import { NeuronCartError } from '@neuron-cart/sdk';
import { neuron } from '../../../lib/neuron';
import { getCart } from '../../../lib/cart';
import { activeCustomerToken } from '../../../lib/session';

export const prerender = false;

/** Step 3 — record the delivery option the shopper picked. */
export const POST: APIRoute = async ({ request, cookies }) => {
  const cart = await getCart(cookies);
  if (!cart) return Response.json({ error: 'Your cart has expired.' }, { status: 400 });

  const { rateId, rateName, amount } = (await request.json()) as {
    rateId: string;
    rateName: string;
    amount: number;
  };
  const token = await activeCustomerToken(cookies);

  try {
    await neuron.checkout.setShippingRate(
      cart.id,
      { rateId, rateName, amount },
      token ? { customerToken: token } : undefined
    );
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof NeuronCartError) {
      return Response.json(
        {
          code: err.code,
          error:
            err.code === 'SELECTED_RATE_UNAVAILABLE'
              ? 'That option expired while you were choosing. Reload for current rates.'
              : err.message,
        },
        { status: err.statusCode >= 400 ? err.statusCode : 422 }
      );
    }
    return Response.json({ error: 'Could not select that option.' }, { status: 422 });
  }
};
