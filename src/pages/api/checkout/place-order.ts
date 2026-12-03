import type { APIRoute } from 'astro';
import { NeuronCartError } from '@neuron-cart/sdk';
import { neuron, CART_COOKIE, IDENTITY_COOKIE, ORDER_COOKIE, shortCookieOptions } from '../../../lib/neuron';
import { getCart } from '../../../lib/cart';
import { activeCustomerToken, getIdentity } from '../../../lib/session';

export const prerender = false;

/**
 * Step 4 — the call that turns a paid intent into an order.
 *
 * The payment intent is opened by `/api/checkout/payment-intent`, because on
 * a real gateway the card is entered between the two: Stripe confirms the
 * card in the browser against the intent's client secret, Authorize.net
 * tokenizes it and re-opens the intent around the token. Either way the
 * browser sends the id of the intent that ended up carrying the card.
 *
 * A store with no card UI — developer mode, or any provider whose
 * `clientType` is `custom_webhook` — never made that call, so an intent is
 * opened here instead. That is the only reason `paymentIntentId` is
 * optional.
 *
 * `confirm` is the terminal gate: phone policy, address verification and
 * fraud all get a last word here, which is why the codes below are mapped to
 * the step that fixes them.
 */
const MESSAGES: Record<string, string> = {
  PHONE_VERIFICATION_REQUIRED:
    'This store needs a verified phone number before an order can be placed. Taking you back to add one…',
  ADDRESS_UNDELIVERABLE:
    "We couldn't verify that address as deliverable. Taking you back to check it…",
  SHIPPING_ADDRESS_BLOCKED: "This store doesn't ship to that address.",
  SELECTED_RATE_UNAVAILABLE: 'That delivery option expired. Pick another one.',
  FRAUD_REJECTED: "We couldn't complete this order. Please contact us.",
  EMAIL_REQUIRED: 'We need an email address for your receipt.',
  PAYMENT_VERIFICATION_FAILED: 'Your payment could not be confirmed. Please try again.',
};

export const POST: APIRoute = async ({ request, cookies }) => {
  const cart = await getCart(cookies);
  if (!cart || cart.items.length === 0) {
    return Response.json({ error: 'Your cart is empty.' }, { status: 400 });
  }

  const form = (await request.json()) as Record<string, string>;
  const token = await activeCustomerToken(cookies);
  const identity = getIdentity(cookies);
  const opts = token ? { customerToken: token } : undefined;

  // Billing defaults to shipping — the checkbox is ticked for most orders,
  // and an unticked box means the fields below it are the real answer.
  const shipping = cart.shippingAddress!;
  const billingAddress =
    form.billingSame === 'on' || !form.billLine1
      ? shipping
      : {
          firstName: form.billFirstName || shipping.firstName,
          lastName: form.billLastName || shipping.lastName,
          line1: form.billLine1,
          ...(form.billLine2 ? { line2: form.billLine2 } : {}),
          city: form.billCity,
          state: (form.billState ?? '').toUpperCase(),
          postalCode: form.billPostalCode,
          // Billing follows the country the order ships to unless the shopper
          // said otherwise; either way it is never assumed to be the US.
          country: (form.billCountry || shipping.country || 'US').toUpperCase(),
        };

  try {
    // The browser paid against an intent it already holds; only a store
    // without a card step arrives here empty-handed.
    const paymentIntentId =
      form.paymentIntentId ||
      (await neuron.checkout.createPaymentIntent(cart.id, {}, opts)).paymentIntent.id;

    const order = await neuron.checkout.confirm(
      cart.id,
      {
        paymentIntentId,
        billingAddress,
        // A customer session carries the identity, so no email is needed —
        // that is what makes a phone-only checkout possible. Guests send
        // the address they gave at step 1.
        ...(token ? {} : { email: identity.email ?? cart.email }),
      },
      opts
    );

    cookies.delete(CART_COOKIE, { path: '/' });
    cookies.delete(IDENTITY_COOKIE, { path: '/' });
    // Order numbers are sequential and therefore guessable; the
    // confirmation page checks this before showing anything.
    cookies.set(ORDER_COOKIE, order.id, shortCookieOptions);

    return Response.json({ order });
  } catch (err) {
    if (err instanceof NeuronCartError) {
      return Response.json(
        { code: err.code, error: MESSAGES[err.code] ?? err.message },
        { status: err.statusCode >= 400 ? err.statusCode : 422 }
      );
    }
    return Response.json({ error: 'Checkout failed.' }, { status: 422 });
  }
};
