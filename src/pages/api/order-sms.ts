import type { APIRoute } from 'astro';
import { NeuronCartError } from '@neuron-cart/sdk';
import { neuron, ORDER_COOKIE } from '../../lib/neuron';

export const prerender = false;

/**
 * Turn on delivery texts for the order this browser just placed.
 *
 * Takes no body at all. The order comes from the cookie set at confirm, and
 * the API takes no phone either — it reads the number off the order. Two
 * layers of the same rule: nobody can use this to sign up a number that
 * isn't already on an order they placed.
 */
export const POST: APIRoute = async ({ cookies }) => {
  const orderId = cookies.get(ORDER_COOKIE)?.value;
  if (!orderId) {
    return Response.json({ error: 'This order was placed on another device.' }, { status: 403 });
  }

  try {
    const { phone } = await neuron.orders.enableSmsNotifications(orderId);
    return Response.json({ optedIn: true, phone });
  } catch (err) {
    const code = err instanceof NeuronCartError ? err.code : 'UNKNOWN_ERROR';
    return Response.json(
      {
        code,
        error:
          code === 'NO_PHONE_ON_ORDER'
            ? 'This order has no phone number on it.'
            : "We couldn't turn on delivery texts. Try again shortly.",
      },
      { status: 422 }
    );
  }
};
