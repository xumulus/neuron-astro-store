import type { APIRoute } from 'astro';
import { NeuronCartError } from '@neuron-cart/sdk';
import { neuron, CART_COOKIE, IDENTITY_COOKIE, ORDER_COOKIE, shortCookieOptions } from '../../../lib/neuron';
import { getCart } from '../../../lib/cart';
import { activeCustomerToken } from '../../../lib/session';

export const prerender = false;

/**
 * The wallet's two calls, behind one route.
 *
 * A wallet sheet is a conversation with fixed turns — "here's a ZIP, what
 * are my delivery options?", then "here's my card and address, place it" —
 * and both turns need the tenant key. They share a route because they share
 * everything else: the same cart from the same cookie, the same customer
 * token, the same error vocabulary.
 *
 * Neither takes a cart id. The wallet runs in a browser, and a cart id in a
 * browser is a cart id in a request someone else can make.
 */
const MESSAGES: Record<string, string> = {
  PHONE_VERIFICATION_REQUIRED: 'This store needs a verified phone number before an order can be placed.',
  ADDRESS_UNDELIVERABLE: "We can't deliver to that address.",
  SHIPPING_ADDRESS_BLOCKED: "This store doesn't ship to that address.",
  FRAUD_REJECTED: "We couldn't complete this order. Please contact us.",
  WALLET_PROVIDER_UNSUPPORTED: 'This store cannot take wallet payments yet.',
  WALLET_TOKEN_INVALID: 'That wallet payment could not be read. Try another card.',
  WALLET_PAYMENT_NOT_SUCCEEDED: 'Your payment was not completed. Try another card.',
};

export const POST: APIRoute = async ({ request, cookies }) => {
  const cart = await getCart(cookies);
  if (!cart || cart.items.length === 0) {
    return Response.json({ error: 'Your cart is empty.' }, { status: 400 });
  }

  const body = (await request.json()) as {
    action: 'rates' | 'express';
    [key: string]: unknown;
  };
  const token = await activeCustomerToken(cookies);
  const opts = token ? { customerToken: token } : undefined;

  try {
    if (body.action === 'rates') {
      // Called while the sheet is open, so it has to be quick and it has to
      // survive a partial address — wallets withhold the street until the
      // shopper authorizes.
      const result = await neuron.checkout.walletRates(
        cart.id,
        { shippingAddress: body.shippingAddress as never },
        opts
      );
      return Response.json({ rates: result.rates });
    }

    const order = await neuron.checkout.walletExpress(
      cart.id,
      {
        paymentProviderId: body.paymentProviderId as string,
        paymentMethodId: body.paymentMethodId as string,
        shippingAddress: body.shippingAddress as never,
        // Wallets rarely surface a separate billing address; the card's real
        // billing address is the issuer's business and the gateway sees it.
        billingAddress: (body.billingAddress ?? body.shippingAddress) as never,
        email: body.email as string,
        ...(body.phone ? { phone: body.phone as string } : {}),
        ...(body.selectedRateId ? { selectedRateId: body.selectedRateId as string } : {}),
      },
      opts
    );

    // The order exists — the cart that made it is spent.
    cookies.delete(CART_COOKIE, { path: '/' });
    cookies.delete(IDENTITY_COOKIE, { path: '/' });
    cookies.set(ORDER_COOKIE, order.id, shortCookieOptions);

    return Response.json({ order: { orderNumber: order.orderNumber } });
  } catch (err) {
    if (err instanceof NeuronCartError) {
      return Response.json(
        { code: err.code, error: MESSAGES[err.code] ?? err.message },
        { status: err.statusCode >= 400 ? err.statusCode : 422 }
      );
    }
    return Response.json({ error: 'That payment could not be completed.' }, { status: 422 });
  }
};
