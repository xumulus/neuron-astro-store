import type { APIRoute } from 'astro';
import { NeuronCartError } from '@neuron-cart/sdk';
import { neuron } from '../../../lib/neuron';
import { getStorePolicy } from '../../../lib/checkout-flow';
import { clearIdentity, setCustomerSession, setIdentity } from '../../../lib/session';

export const prerender = false;

/**
 * Step 1 — who is this?
 *
 * One field, two paths. The shopper types a phone number or an email and
 * the server decides which: an '@' means email, anything else is a phone.
 * Everything that follows is the same either way, which is the point — this
 * is the only step that cares.
 *
 * Phone wins where the store allows it, because a texted code both
 * identifies the shopper AND satisfies the fraud gate. That's why a
 * phone-first checkout can skip asking for an email at all: the order
 * attaches to the customer the code created.
 */

const MESSAGES: Record<string, string> = {
  INVALID_PHONE: "That doesn't look like a phone number we can text.",
  INVALID_OTP: 'That code is wrong or has expired. Try again, or send a new one.',
  OTP_MAX_ATTEMPTS: 'Too many wrong codes. Send yourself a fresh one.',
  OTP_RATE_LIMITED: 'Too many codes requested. Wait a minute and try again.',
  OTP_DAILY_CAP: "This store has hit today's SMS limit. Try again tomorrow.",
  OTP_SERVICE_UNAVAILABLE: "We couldn't send a code right now. Try again shortly.",
  BOT_CHECK_FAILED: 'The bot check failed. Refresh the page and try again.',
  VALIDATION_ERROR: "That doesn't look like a phone number we can text.",
};

const fail = (err: unknown, fallback: string) => {
  const code = err instanceof NeuronCartError ? err.code : 'UNKNOWN_ERROR';
  const status = err instanceof NeuronCartError && err.statusCode >= 400 ? err.statusCode : 422;
  return Response.json({ code, error: MESSAGES[code] ?? fallback }, { status });
};

const isEmail = (value: string) => value.includes('@');

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  // "Continue" / "Not you?" post as plain forms so they work before any
  // JavaScript runs; the identify form itself is fetch-driven.
  const contentType = request.headers.get('content-type') ?? '';
  if (contentType.includes('form')) {
    const form = await request.formData();
    if (form.get('action') === 'switch') {
      clearIdentity(cookies);
      return redirect('/checkout/identify');
    }
    return redirect('/checkout/address');
  }

  const body = (await request.json()) as {
    action?: 'start' | 'verify';
    identifier?: string;
    fallbackEmail?: string;
    code?: string;
    turnstileToken?: string;
  };
  const identifier = body.identifier?.trim();
  if (!identifier) {
    return Response.json({ error: 'Enter a phone number or email.' }, { status: 400 });
  }

  const { policy, otpEnabled } = await getStorePolicy();

  // ── Email path — guest checkout ───────────────────────────
  if (isEmail(identifier)) {
    if (policy === 'required') {
      return Response.json(
        {
          code: 'PHONE_VERIFICATION_REQUIRED',
          error: 'This store needs a phone number it can text. Enter one to continue.',
        },
        { status: 422 }
      );
    }
    setIdentity(cookies, { email: identifier.toLowerCase() });
    return Response.json({ next: 'done' });
  }

  // ── Phone path ────────────────────────────────────────────
  const canVerify = otpEnabled && policy !== 'off';

  if (!canVerify) {
    // A phone this store can't text identifies nobody, and `confirm` refuses
    // a guest order without an email — so ask for one rather than failing
    // three steps later with a message about something they can't see.
    const email = body.fallbackEmail?.trim();
    if (!email) {
      return Response.json(
        {
          code: 'EMAIL_REQUIRED',
          error: "This store can't text codes yet, so we need an email for your receipt.",
        },
        { status: 422 }
      );
    }
    setIdentity(cookies, { email: email.toLowerCase(), phone: identifier });
    return Response.json({ next: 'done' });
  }

  if (body.action === 'verify') {
    if (!body.code) return Response.json({ error: 'Enter the code you were sent.' }, { status: 400 });
    try {
      const auth = await neuron.auth.verifyOtp({ phone: identifier, code: body.code });
      // The session is the whole difference between phone-flavoured and
      // phone-FIRST: the order now attaches to a customer whose number is
      // proven, so nothing downstream has to ask for an email.
      setCustomerSession(cookies, auth);
      setIdentity(cookies, { phone: auth.customer.phone ?? identifier, email: auth.customer.email });
      return Response.json({ next: 'done' });
    } catch (err) {
      return fail(err, "That code didn't work.");
    }
  }

  try {
    await neuron.auth.requestOtp({
      phone: identifier,
      // By KEY — the store logs the matching wording against the consent,
      // so what was shown and what was recorded can't drift.
      disclosure: 'OTP_CHECKOUT',
      turnstileToken: body.turnstileToken,
    });
  } catch (err) {
    return fail(err, "We couldn't send a code to that number.");
  }
  return Response.json({ next: 'verify', phone: identifier });
};
