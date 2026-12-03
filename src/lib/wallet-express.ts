/**
 * Wallet express — Apple Pay and Google Pay, from the cart, in one tap.
 *
 * Three drivers live here because a store's gateway decides which one runs,
 * and the page shouldn't care:
 *
 *   stripe        — Stripe's `paymentRequest`. One API covers Apple Pay AND
 *                   Google Pay; Stripe also handles Apple's merchant
 *                   validation, which is why this driver is the short one.
 *   authnet-apple — Apple Pay directly. The sheet won't open until our server
 *                   validates the merchant with Apple, so this driver has a
 *                   round trip the others don't.
 *   authnet-google— Google Pay directly, tokenizing against Authorize.net as
 *                   the gateway.
 *
 * Every driver ends the same way: hand the address, the contact and a payment
 * token to `/api/checkout/wallet` and let the server run the whole pipeline
 * (initiate → address → rates → tax → confirm) in one call. The browser never
 * computes a total. What the sheet shows is an ESTIMATE — the amount actually
 * charged is the order the server returns, priced with the store's real
 * shipping and tax.
 */

export interface WalletCart {
  /** Integer cents — the estimate the sheet opens with. */
  subtotal: number;
  items: { name: string; quantity: number; totalPrice: number }[];
  storeName: string;
  /** ISO-4217, e.g. 'USD'. */
  currency: string;
  /** ISO-3166 alpha-2 of the store's first shipping country. */
  country: string;
}

export interface WalletProviders {
  stripe?: { publishableKey: string };
  authorizenet?: {
    apiLoginId: string;
    clientKey: string;
    environment: 'production' | 'sandbox';
    applePay?: {
      merchantId: string;
      displayName?: string;
      supportedNetworks: string[];
      merchantCapabilities: string[];
    };
    googlePay?: {
      merchantId?: string;
      merchantName?: string;
      gateway: 'authorizenet';
      gatewayMerchantId: string;
      environment: 'PRODUCTION' | 'TEST';
      allowedCardNetworks: string[];
      allowedAuthMethods: string[];
    };
  };
}

interface WalletAddress {
  firstName: string;
  lastName: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  phone?: string;
}

interface Rate {
  id: string;
  name: string;
  amount: number;
  estimatedDays?: number;
}

/** What a driver needs from the page: somewhere to draw, and what to do next. */
export interface DriverContext {
  cart: WalletCart;
  mount: HTMLElement;
  onOrder: (orderNumber: string) => void;
  onError: (message: string) => void;
}

// ── Shared plumbing ─────────────────────────────────────────

export function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded) resolve();
      else existing.addEventListener('load', () => resolve());
      return;
    }
    const el = document.createElement('script');
    el.src = src;
    el.async = true;
    el.onload = () => { el.dataset.loaded = 'yes'; resolve(); };
    el.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.appendChild(el);
  });
}

async function callWallet(payload: Record<string, unknown>) {
  const res = await fetch('/api/checkout/wallet', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? 'That payment could not be completed.');
  return body;
}

/** Real rates for a partial address — what the sheet lists while it's open. */
async function ratesFor(address: Partial<WalletAddress>): Promise<Rate[]> {
  const body = await callWallet({ action: 'rates', shippingAddress: address });
  // Cheapest first: every wallet preselects the first option, so the order of
  // this list decides the total most shoppers see.
  return (body.rates as Rate[]).sort((a, b) => a.amount - b.amount);
}

async function placeOrder(payload: Record<string, unknown>): Promise<string> {
  const body = await callWallet({ action: 'express', ...payload });
  return body.order.orderNumber as string;
}

/**
 * Wallets return one name string; our address schema wants two. Splitting on
 * the first space is wrong for plenty of names, so a name that won't split
 * is duplicated rather than dropped — the order goes through and the
 * merchant can read it.
 */
function splitName(full: string | undefined): { firstName: string; lastName: string } {
  const trimmed = (full ?? '').trim();
  if (!trimmed) return { firstName: 'Wallet', lastName: 'Customer' };
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return { firstName: parts[0], lastName: parts[0] };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

/** Authorize.net takes wallet tokens as an opaque pair, base64 in a string. */
function opaque(descriptor: string, value: unknown): string {
  const raw = typeof value === 'string' ? value : JSON.stringify(value);
  return JSON.stringify({
    opaqueDataDescriptor: descriptor,
    opaqueDataValue: btoa(raw),
  });
}

function displayItems(cart: WalletCart) {
  return cart.items.map((i) => ({ label: `${i.name} × ${i.quantity}`, amount: i.totalPrice }));
}

// ── Driver: Stripe paymentRequest ───────────────────────────

/**
 * Stripe's own wallet API. It decides whether the device has Apple Pay,
 * Google Pay or Link, renders none of it if the answer is none, and handles
 * Apple's merchant validation itself — so this driver is only about keeping
 * the sheet's numbers honest as the shopper picks an address.
 */
export async function mountStripeWallet(
  ctx: DriverContext,
  config: { publishableKey: string }
): Promise<boolean> {
  await loadScript('https://js.stripe.com/v3/');
  const stripe = (window as any).Stripe?.(config.publishableKey);
  if (!stripe) return false;

  const pr = stripe.paymentRequest({
    country: ctx.cart.country.toUpperCase(),
    currency: ctx.cart.currency.toLowerCase(),
    total: { label: ctx.cart.storeName, amount: ctx.cart.subtotal },
    displayItems: displayItems(ctx.cart),
    requestPayerName: true,
    requestPayerEmail: true,
    requestPayerPhone: true,
    requestShipping: true,
    // Stripe insists on at least one option up front, before any address
    // exists to rate. It is replaced the moment one does.
    shippingOptions: [{ id: 'pending', label: 'Calculating…', amount: 0 }],
  });

  const available = await pr.canMakePayment();
  if (!available) return false; // no wallet on this device — render nothing

  let picked: Rate | undefined;

  pr.on('shippingaddresschange', async (event: any) => {
    try {
      // Stripe withholds street and name here on purpose; city/state/postal
      // is what carriers rate on anyway.
      const rates = await ratesFor({
        city: event.shippingAddress.city,
        state: (event.shippingAddress.region ?? '').toUpperCase(),
        postalCode: event.shippingAddress.postalCode,
        country: (event.shippingAddress.country ?? ctx.cart.country).toUpperCase(),
      });
      if (rates.length === 0) {
        event.updateWith({ status: 'invalid_shipping_address' });
        return;
      }
      picked = rates[0];
      event.updateWith({
        status: 'success',
        shippingOptions: rates.map((r) => ({
          id: r.id,
          label: r.name,
          detail: r.estimatedDays ? `${r.estimatedDays} business days` : undefined,
          amount: r.amount,
        })),
        total: { label: ctx.cart.storeName, amount: ctx.cart.subtotal + rates[0].amount },
        displayItems: [...displayItems(ctx.cart), { label: 'Shipping', amount: rates[0].amount }],
      });
    } catch {
      // Any failure reads as "we can't ship there", which the sheet can
      // explain — better than a wallet UI that hangs.
      event.updateWith({ status: 'invalid_shipping_address' });
    }
  });

  pr.on('shippingoptionchange', (event: any) => {
    event.updateWith({
      status: 'success',
      total: { label: ctx.cart.storeName, amount: ctx.cart.subtotal + event.shippingOption.amount },
      displayItems: [
        ...displayItems(ctx.cart),
        { label: event.shippingOption.label, amount: event.shippingOption.amount },
      ],
    });
  });

  pr.on('paymentmethod', async (event: any) => {
    try {
      const { firstName, lastName } = splitName(
        event.shippingAddress?.recipient ?? event.payerName
      );
      const shippingAddress: WalletAddress = {
        firstName,
        lastName,
        line1: (event.shippingAddress?.addressLine ?? []).join(' ').trim() || '(wallet address)',
        city: event.shippingAddress?.city ?? '',
        state: (event.shippingAddress?.region ?? '').toUpperCase(),
        postalCode: event.shippingAddress?.postalCode ?? '',
        country: (event.shippingAddress?.country ?? ctx.cart.country).toUpperCase(),
        ...(event.shippingAddress?.phone || event.payerPhone
          ? { phone: event.shippingAddress?.phone ?? event.payerPhone }
          : {}),
      };

      const orderNumber = await placeOrder({
        paymentProviderId: 'stripe',
        paymentMethodId: event.paymentMethod.id,
        shippingAddress,
        email: event.payerEmail ?? '',
        ...(event.payerPhone ? { phone: event.payerPhone } : {}),
        ...(event.shippingOption?.id ?? picked?.id
          ? { selectedRateId: event.shippingOption?.id ?? picked?.id }
          : {}),
      });
      // Tell the sheet first: `complete()` after a navigation starts is a
      // sheet that spins until the page dies.
      event.complete('success');
      ctx.onOrder(orderNumber);
    } catch (err) {
      event.complete('fail');
      ctx.onError(err instanceof Error ? err.message : 'Wallet payment failed.');
    }
  });

  ctx.mount.appendChild(walletButton('Pay', () => pr.show()));
  return true;
}

// ── Driver: Apple Pay via Authorize.net ─────────────────────

/**
 * Apple Pay with no Stripe in the middle.
 *
 * The extra step versus the Stripe driver is `onvalidatemerchant`: Safari
 * will not show a card until our server proves, with the merchant's Apple
 * certificate, that this store is who it says it is. Everything after that
 * is the same conversation the other drivers have.
 */
export async function mountApplePayWallet(
  ctx: DriverContext,
  config: NonNullable<NonNullable<WalletProviders['authorizenet']>['applePay']>
): Promise<boolean> {
  const ApplePaySession = (window as any).ApplePaySession;
  // Not Safari, or Safari on hardware with no cards in Wallet.
  if (!ApplePaySession?.canMakePayments?.()) return false;

  const start = () => {
    const session = new ApplePaySession(3, {
      countryCode: ctx.cart.country.toUpperCase(),
      currencyCode: ctx.cart.currency.toUpperCase(),
      supportedNetworks: config.supportedNetworks,
      merchantCapabilities: config.merchantCapabilities,
      total: { label: config.displayName ?? ctx.cart.storeName, amount: money(ctx.cart.subtotal) },
      lineItems: ctx.cart.items.map((i) => ({
        label: `${i.name} × ${i.quantity}`,
        amount: money(i.totalPrice),
      })),
      requiredShippingContactFields: ['postalAddress', 'name', 'email', 'phone'],
    });

    let picked: Rate | undefined;

    session.onvalidatemerchant = async (event: any) => {
      try {
        const res = await fetch('/api/payments/apple-pay-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ validationUrl: event.validationURL }),
        });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? 'Apple Pay could not be started.');
        session.completeMerchantValidation(body.merchantSession);
      } catch (err) {
        session.abort();
        ctx.onError(err instanceof Error ? err.message : 'Apple Pay could not be started.');
      }
    };

    session.onshippingcontactselected = async (event: any) => {
      try {
        // Apple redacts the street here too — same privacy rule as Stripe.
        const rates = await ratesFor({
          city: event.shippingContact.locality,
          state: (event.shippingContact.administrativeArea ?? '').toUpperCase(),
          postalCode: event.shippingContact.postalCode,
          country: (event.shippingContact.countryCode ?? ctx.cart.country).toUpperCase(),
        });
        if (rates.length === 0) {
          session.completeShippingContactSelection(
            ApplePaySession.STATUS_INVALID_SHIPPING_POSTAL_ADDRESS,
            [],
            { label: ctx.cart.storeName, amount: money(ctx.cart.subtotal) },
            []
          );
          return;
        }
        picked = rates[0];
        session.completeShippingContactSelection(
          ApplePaySession.STATUS_SUCCESS,
          rates.map((r) => ({
            identifier: r.id,
            label: r.name,
            detail: r.estimatedDays ? `${r.estimatedDays} business days` : '',
            amount: money(r.amount),
          })),
          {
            label: config.displayName ?? ctx.cart.storeName,
            amount: money(ctx.cart.subtotal + rates[0].amount),
          },
          [
            ...ctx.cart.items.map((i) => ({
              label: `${i.name} × ${i.quantity}`,
              amount: money(i.totalPrice),
            })),
            { label: 'Shipping', amount: money(rates[0].amount) },
          ]
        );
      } catch {
        session.completeShippingContactSelection(
          ApplePaySession.STATUS_FAILURE,
          [],
          { label: ctx.cart.storeName, amount: money(ctx.cart.subtotal) },
          []
        );
      }
    };

    session.onshippingmethodselected = (event: any) => {
      picked = { id: event.shippingMethod.identifier, name: event.shippingMethod.label, amount: Math.round(Number(event.shippingMethod.amount) * 100) };
      session.completeShippingMethodSelection(
        ApplePaySession.STATUS_SUCCESS,
        {
          label: config.displayName ?? ctx.cart.storeName,
          amount: money(ctx.cart.subtotal + picked.amount),
        },
        [
          ...ctx.cart.items.map((i) => ({
            label: `${i.name} × ${i.quantity}`,
            amount: money(i.totalPrice),
          })),
          { label: event.shippingMethod.label, amount: event.shippingMethod.amount },
        ]
      );
    };

    session.onpaymentauthorized = async (event: any) => {
      try {
        const contact = event.payment.shippingContact ?? {};
        const shippingAddress: WalletAddress = {
          firstName: contact.givenName ?? 'Wallet',
          lastName: contact.familyName ?? 'Customer',
          line1: (contact.addressLines ?? []).join(' ').trim() || '(wallet address)',
          city: contact.locality ?? '',
          state: (contact.administrativeArea ?? '').toUpperCase(),
          postalCode: contact.postalCode ?? '',
          country: (contact.countryCode ?? ctx.cart.country).toUpperCase(),
          ...(contact.phoneNumber ? { phone: contact.phoneNumber } : {}),
        };

        const orderNumber = await placeOrder({
          paymentProviderId: 'authorizenet',
          // Authorize.net reads Apple's encrypted payment data as opaque
          // data; the descriptor is what tells it which wallet produced it.
          paymentMethodId: opaque('COMMON.APPLE.INAPP.PAYMENT', event.payment.token.paymentData),
          shippingAddress,
          email: contact.emailAddress ?? '',
          ...(contact.phoneNumber ? { phone: contact.phoneNumber } : {}),
          ...(picked ? { selectedRateId: picked.id } : {}),
        });

        session.completePayment(ApplePaySession.STATUS_SUCCESS);
        ctx.onOrder(orderNumber);
      } catch (err) {
        session.completePayment(ApplePaySession.STATUS_FAILURE);
        ctx.onError(err instanceof Error ? err.message : 'Apple Pay failed.');
      }
    };

    session.begin();
  };

  ctx.mount.appendChild(walletButton('Pay', start, 'apple'));
  return true;
}

/** Apple quotes money as a decimal string, not cents. */
function money(cents: number): string {
  return (cents / 100).toFixed(2);
}

// ── Driver: Google Pay via Authorize.net ────────────────────

/**
 * Google Pay tokenizing straight to Authorize.net as the gateway.
 *
 * No merchant-validation step — Google's equivalent is the gateway pair
 * (`gateway` + `gatewayMerchantId`) published in the store's config, so the
 * whole handshake happens inside Google's own sheet.
 */
export async function mountGooglePayWallet(
  ctx: DriverContext,
  config: NonNullable<NonNullable<WalletProviders['authorizenet']>['googlePay']>
): Promise<boolean> {
  await loadScript('https://pay.google.com/gp/p/js/pay.js');
  const google = (window as any).google;
  if (!google?.payments?.api) return false;

  const baseRequest = { apiVersion: 2, apiVersionMinor: 0 };
  const paymentMethod = {
    type: 'CARD',
    parameters: {
      allowedAuthMethods: config.allowedAuthMethods,
      allowedCardNetworks: config.allowedCardNetworks,
      billingAddressRequired: true,
      billingAddressParameters: { format: 'FULL' },
    },
    tokenizationSpecification: {
      type: 'PAYMENT_GATEWAY',
      parameters: { gateway: config.gateway, gatewayMerchantId: config.gatewayMerchantId },
    },
  };

  const client = new google.payments.api.PaymentsClient({
    environment: config.environment,
  });

  const ready = await client
    .isReadyToPay({ ...baseRequest, allowedPaymentMethods: [paymentMethod] })
    .catch(() => ({ result: false }));
  if (!ready?.result) return false;

  async function pay() {
    try {
      const data = await client.loadPaymentData({
        ...baseRequest,
        allowedPaymentMethods: [paymentMethod],
        merchantInfo: {
          ...(config.merchantId ? { merchantId: config.merchantId } : {}),
          merchantName: config.merchantName ?? ctx.cart.storeName,
        },
        transactionInfo: {
          totalPriceStatus: 'ESTIMATED',
          totalPrice: money(ctx.cart.subtotal),
          currencyCode: ctx.cart.currency.toUpperCase(),
          countryCode: ctx.cart.country.toUpperCase(),
        },
        emailRequired: true,
        shippingAddressRequired: true,
        shippingAddressParameters: { phoneNumberRequired: true },
      });

      const shipping = data.shippingAddress ?? {};
      const { firstName, lastName } = splitName(shipping.name);
      const shippingAddress: WalletAddress = {
        firstName,
        lastName,
        line1: [shipping.address1, shipping.address2].filter(Boolean).join(' ').trim() || '(wallet address)',
        city: shipping.locality ?? '',
        state: (shipping.administrativeArea ?? '').toUpperCase(),
        postalCode: shipping.postalCode ?? '',
        country: (shipping.countryCode ?? ctx.cart.country).toUpperCase(),
        ...(shipping.phoneNumber ? { phone: shipping.phoneNumber } : {}),
      };

      // Google's sheet has no shipping-option step in this configuration, so
      // no rate is named and the server picks the cheapest — the same answer
      // the other sheets preselect.
      const orderNumber = await placeOrder({
        paymentProviderId: 'authorizenet',
        paymentMethodId: opaque(
          'COMMON.GOOGLE.INAPP.PAYMENT',
          data.paymentMethodData.tokenizationData.token
        ),
        shippingAddress,
        email: data.email ?? '',
        ...(shipping.phoneNumber ? { phone: shipping.phoneNumber } : {}),
      });
      ctx.onOrder(orderNumber);
    } catch (err: any) {
      // The shopper closing the sheet is not an error worth shouting about.
      if (err?.statusCode === 'CANCELED') return;
      ctx.onError(err instanceof Error ? err.message : 'Google Pay failed.');
    }
  }

  ctx.mount.appendChild(walletButton('Pay', pay, 'google'));
  return true;
}

// ── The button ──────────────────────────────────────────────

/**
 * Deliberately plain. Apple and Google both publish button guidelines that
 * a real store should follow (their own marks, their own sizing); a starter
 * that shipped a fake Apple Pay logo would be teaching the wrong thing, so
 * this is an honest black button and a comment pointing at the rules.
 */
function walletButton(label: string, onClick: () => void, brand?: 'apple' | 'google'): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = brand === 'apple' ? 'Pay with Apple Pay' : brand === 'google' ? 'Pay with Google Pay' : `${label} with wallet`;
  btn.setAttribute('aria-label', btn.textContent);
  btn.style.cssText =
    'width:100%;min-height:44px;display:inline-flex;align-items:center;justify-content:center;' +
    'gap:8px;background:#000;color:#fff;font-weight:500;border:0;border-radius:10px;cursor:pointer';
  btn.addEventListener('click', onClick);
  return btn;
}
