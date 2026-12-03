import type { APIRoute } from 'astro';
import { NeuronCartError } from '@neuron-cart/sdk';
import { neuron } from '../../../lib/neuron';
import { getCart } from '../../../lib/cart';
import { activeCustomerToken } from '../../../lib/session';

export const prerender = false;

/**
 * Open a payment session and tell the browser which card UI to mount.
 *
 * This route exists because the API key can't. Card details are typed in the
 * browser and tokenized by the gateway's own script, so the browser needs
 * the gateway's PUBLISHABLE credentials — and the only way to learn them is
 * a call that carries the tenant key. So the key stays here and the answer
 * goes out; every field returned is publishable by design.
 *
 * Called twice on an Authorize.net store: once bare on page load to learn
 * the client config, then again with the Accept.js opaque pair once a card
 * has been tokenized. The SECOND intent is the one that gets confirmed,
 * because it is the one carrying the card.
 */
export const POST: APIRoute = async ({ request, cookies }) => {
  const cart = await getCart(cookies);
  if (!cart || cart.items.length === 0) {
    return Response.json({ error: 'Your cart is empty.' }, { status: 400 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    opaqueDataDescriptor?: string;
    opaqueDataValue?: string;
  };

  const token = await activeCustomerToken(cookies);
  const opts = token ? { customerToken: token } : undefined;

  try {
    const { paymentIntent, clientConfig } = await neuron.checkout.createPaymentIntent(
      cart.id,
      {
        ...(body.opaqueDataDescriptor && body.opaqueDataValue
          ? {
              opaqueDataDescriptor: body.opaqueDataDescriptor,
              opaqueDataValue: body.opaqueDataValue,
            }
          : {}),
      },
      opts
    );

    // Deliberately narrow: the id, the one secret Stripe.js needs (which is
    // scoped to this single intent), and the bootstrap. Nothing else about
    // the intent is the browser's business.
    return Response.json({
      paymentIntentId: paymentIntent.id,
      clientSecret: paymentIntent.clientSecret ?? null,
      clientConfig,
    });
  } catch (err) {
    if (err instanceof NeuronCartError) {
      // The pre-charge gates fire HERE, not just at confirm — a store on
      // `addressVerificationMode: 'block'` or `phoneVerification: required`
      // refuses to open a payment session at all. Pass the code through so
      // the page can route the shopper back to the step that fixes it.
      return Response.json(
        { code: err.code, error: err.message },
        { status: err.statusCode >= 400 ? err.statusCode : 422 }
      );
    }
    return Response.json({ error: 'Could not start payment.' }, { status: 422 });
  }
};
