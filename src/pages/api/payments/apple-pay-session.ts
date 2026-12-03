import type { APIRoute } from 'astro';
import { NeuronCartError } from '@neuron-cart/sdk';
import { neuron } from '../../../lib/neuron';

export const prerender = false;

/**
 * Apple Pay merchant validation, relayed.
 *
 * Safari will not open a payment sheet until someone holding the merchant's
 * Apple certificate vouches for the store, and that someone is Neuron Cart —
 * this route is the two-line bridge, because the call needs the tenant key.
 *
 * The validation URL is the browser's and is checked on the far side against
 * Apple's gateway hosts, so relaying it unexamined is safe. The DOMAIN is not
 * relayed at all — see below.
 */
export const POST: APIRoute = async ({ request, url }) => {
  const body = (await request.json().catch(() => ({}))) as { validationUrl?: string };

  if (!body.validationUrl) {
    return Response.json({ error: 'Missing validation URL.' }, { status: 400 });
  }

  try {
    const merchantSession = await neuron.payments.applePaySession({
      validationUrl: body.validationUrl,
      // The domain Apple is asked to vouch for is THIS one, and the browser
      // does not get a say: a page that could name its own domain here could
      // borrow the merchant's identity for a site the merchant never ran.
      initiativeContext: url.hostname,
    });
    return Response.json({ merchantSession });
  } catch (err) {
    if (err instanceof NeuronCartError) {
      return Response.json(
        { code: err.code, error: err.message },
        { status: err.statusCode >= 400 ? err.statusCode : 422 }
      );
    }
    return Response.json({ error: 'Apple Pay could not be started.' }, { status: 422 });
  }
};
