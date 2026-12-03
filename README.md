# Neuron Astro Store

**An Astro storefront with a real cart and checkout. No platform behind it.**

Catalog, product pages, cart, a four-step checkout and an order page, all wired to
[Neuron Cart](https://neuroncommerce.com/developers) and all server-side.
Your Astro site owns every pixel. Neuron Cart owns the cart, checkout, payments, tax,
shipping and orders.

![Adding two items, checking out as a guest and landing on the order page, in the starter as scaffolded](demo.gif)

## Try it in one command

```bash
npm create neuron-astro-store@latest my-store
cd my-store && npm install && npm run dev
```

No key needed. Leave it blank and the store runs on our shared demo store, so you
can place a test order straight away (mock payments, nothing is charged). When you
want your own store and admin, get a free key at
**[cart-admin.neuroncommerce.com/signup](https://cart-admin.neuroncommerce.com/signup?ref=github)**
and paste it into `.env`. No card, no time limit.

Cloning this repo instead? Copy `.env.example` to `.env` and paste your key there.

## How it works

```
browser ──▶ your Astro routes (src/pages/api/*) ──▶ Neuron Cart API
            the API key lives here, never in the browser
```

- Product pages are prerendered: static HTML off the CDN, so only the cart costs a request.
- Prices come from your catalog on the server, never from the browser.
- One httpOnly cookie holds the cart.
- Built with AI coding agents, and made for them too: point yours at
  [`/llms.txt`](https://neuroncommerce.com/llms.txt) and the
  [OpenAPI spec](https://cart-api.neuroncommerce.com/openapi.json) to wire up a
  different framework the same way.

## Make it yours

1. **Your catalog:** replace `src/lib/catalog.ts` with your CMS or PIM.
2. **Your key:** sign up, paste the key into `.env`, and orders land in your own admin.
3. **Going live:** implement the `product.validate` webhook so your server sets prices,
   then add a payment provider, tax (Kintsugi, Avalara, TaxJar) and shipping in the admin.
4. **Your host:** the template uses the Node adapter. Swap it in `astro.config.mjs`
   for Vercel, Netlify or Cloudflare; nothing else changes.

Docs: **[neuroncommerce.com/developers](https://neuroncommerce.com/developers)**

> This repository is a published copy of the template in the Neuron Cart monorepo,
> updated on each release. Issues and pull requests are welcome here.

---

# Neuron Store

An Astro storefront wired to **[Neuron Cart](https://neuroncommerce.com)** — cart,
checkout, and orders, all server-side.

```bash
npm install
npm run dev          # http://localhost:4321
```

Scaffolded without a key? The store runs on Neuron's **shared demo store**, so checkout
works right away, and a banner says so. To make it yours, sign up at
**https://cart-admin.neuroncommerce.com/signup?ref=astro-template** and paste your key into
`NEURON_CART_KEY` in `.env`; the banner goes away by itself. New stores start in **developer mode**: sandbox pricing, mock payments,
free shipping — a complete checkout that works before you configure anything.

> **Not at :4321?** Read the URL your terminal prints. If 4321 is busy Astro
> takes 4322, 4323… — two stores run side by side happily. Each project tracks
> its own server in `.astro/dev.json`, so `npx astro dev status` tells you
> what's running here and `npx astro dev stop` stops it.
>
> Two ways to end up looking at the wrong thing: **copying a project folder**
> (the copy inherits `.astro/dev.json` and will report the original's server —
> delete `.astro` in the copy), and running `npm run dev` **on a remote box**,
> where the server binds to localhost only. For the latter, forward the port
> (`ssh -L 4321:localhost:4321 you@host`) rather than `--host`, which puts an
> unauthenticated dev server on the network.

## Your store's admin

Your storefront is what customers see. Orders, payments, shipping rules, and
providers are managed in the **Neuron Cart admin**, on a different domain:

**https://cart-admin.neuroncommerce.com**

This template gives you a shortcut so nobody has to remember that:

| On your store | Goes to |
|---|---|
| `/cart-admin` | Your admin login, with your store already picked |
| `/order-admin` | Same place — whichever name you reach for |

Both are `noindex` and disallowed in `robots.txt`, and nothing links to them —
they're a convenience for you and your merchant operators, not a public page.
They redirect to a **login**, so they grant no access on their own. Rename them
in `src/pages/` if you prefer (`/staff`, `/backoffice`); update `robots.txt.ts`
to match.

## What's here

| Path | Does |
|---|---|
| `src/lib/catalog.ts` | **Your products.** Plain data — replace with your CMS/PIM fetch. |
| `src/lib/neuron.ts` | The `@neuron-cart/sdk` client. **Server-side only.** |
| `src/lib/cart.ts` | Cart session: one httpOnly cookie holding the `sessionToken`. |
| `src/lib/session.ts` | Who the shopper is: the customer token cookie, and the guest fallback. |
| `src/lib/address-suggest.ts` | Address type-ahead against the provider your store picked. |
| `src/lib/checkout-flow.ts` | Which checkout step you're on, derived from the cart. |
| `src/pages/api/cart/items.ts` | Add / update / remove lines. Price is looked up **server-side** from your catalog. |
| `src/pages/api/cart.ts` | Read-only cart, for the prerendered pages that can't read a cookie. |
| `src/pages/api/checkout/*.ts` | One route per step — identify, address, shipping, payment-intent, place-order, plus `wallet` for the express lane. |
| `src/lib/wallet-express.ts` | Apple Pay / Google Pay drivers — one per gateway, same ending. |
| `src/pages/api/order-sms.ts` | "Text me when it ships", from the confirmation page. |
| `src/pages/checkout/*.astro` | The four checkout steps. |
| `src/pages/cart-admin.ts` | The operator shortcut described above. |
| `src/pages/product/[sku].astro` | **Prerendered** product page — static HTML, no API call to render. |
| `src/pages/*.astro` | Shop, cart, order confirmation. |

### The checkout is four steps, and the cart is the state

```
/checkout            → routes you to the first unanswered step
  identify   →  phone (or email)          auth.requestOtp + verifyOtp
  address    →  where it's going          checkout.initiate + setShippingAddress
  shipping   →  which delivery option     checkout.getShippingRates + setShippingRate
  review     →  billing + place order     checkout.createPaymentIntent + confirm
```

Each step is a real server-rendered page, and **none of them hold state**.
Which step you're on is computed from the cart itself — has it an email or a
customer, an address, a chosen rate — so a refresh, a back button, a second
tab, or a link opened tomorrow all resume in the right place with no session
juggling. `/checkout` is a router, not a page.

That is also why there's no wizard component and no client-side store: the
API already is the state machine. Deleting a step is deleting a file and a
line from `STEPS`.

### Static catalog, dynamic cart

The product page carries `export const prerender = true`, so it's built once at
deploy and served as plain HTML — no server render, no API call in the critical
path. Everything visitor-specific (the header's cart count, the developer-mode
banner) arrives afterwards in **one** `GET /api/cart`, which is why `Layout`
takes a `static` prop: without it those values would be baked into CDN HTML at
build time and served to the wrong person.

The other pages are the reverse — they carry `prerender = false` because they
need request-time cookies. `output: 'server'` makes SSR the default, so
opting *out* is the deliberate act.

## Phone-first identity

Checkout opens by asking for **one thing**: a phone number. A texted code
both identifies the shopper and satisfies the fraud gate, and the customer it
creates carries the order — so a phone-first checkout never has to ask for an
email at all. Type an email instead and you're a guest, which is the older
path and still works.

Your store's setting arrives with `getConfig()`, and the step draws itself
accordingly:

| `phoneVerificationPolicy` | Checkout does |
|---|---|
| `off` | The field takes a phone or an email; no code is sent. |
| `optional` (default) | Phone-led, email accepted. A phone gets a code. |
| `required` | Phone only. No code, no order — enforced server-side too. |

Change it in **Admin → Settings**. Stores start at `optional`, so the verify
step appears as soon as the store can send a text — and stays hidden while it
can't. `required` quietly falls back to `optional` under the same condition,
so nobody gets stranded at a step they can't finish.

Three things in this template are load-bearing, and worth keeping if you
rewrite the page:

- **The phone goes on the shipping address.** That's the number the gate
  checks, and the one your carrier calls.
- **A verified phone means no email is required.** `confirm` accepts a
  customer instead of an email, and the OTP created one. A shopper who
  identifies by email is a guest, and guests must give an email — which is
  why the email path asks for one and the phone path doesn't.
- **The disclosure comes from `SMS_DISCLOSURE.OTP_CHECKOUT`**, rendered
  before the number is asked for, with the matching key passed to
  `requestOtp`. The store's consent log records that exact wording — retype
  it and the log stops matching what was on screen, which is the whole point
  of having one.
- **The refusal is server-side.** `PHONE_VERIFICATION_REQUIRED` can come
  back even when the page thought everything was fine, so `api/checkout.ts`
  returns the `code` and the page sends the shopper back to the verify step.
  Your own checks are a courtesy; this one is the control.

The confirmation page then offers delivery texts —
`orders.enableSmsNotifications`, which takes no phone number (it reads the
one on the order) and works for guests.

## Address type-ahead

The address step suggests as you type, filling city, state and ZIP from the
chosen result. Which provider answers is **your store's setting**, published
on `/v1/config` and read by the page:

| `addressProvider` | Needs |
|---|---|
| `none` (default) | nothing — the field stays a plain input |
| `photon` | **no key.** OSM-backed, free public endpoint |
| `mapbox` | your Mapbox token, published for the browser |
| `google` | wire it in `address-suggest.ts` — Places needs its own SDK |

Set it in **Admin → Settings**. There's no autocomplete endpoint on Neuron
Cart: the browser talks to the provider directly, which is why those keys are
published. They're *browser* keys — restrict them by origin at the provider.
Your `NEURON_CART_KEY` is a different credential and never leaves the server.

Three details worth keeping if you rewrite the step: requests are debounced
(every keystroke spends someone's rate limit), a chosen suggestion overwrites
city/state/ZIP **including with blanks** (a leftover ZIP from a previous pick
is a plausible wrong address), and a provider that's down or throttling
returns nothing rather than blocking the form.

## Taking a card

The payment step doesn't decide anything. It asks the server what to mount:
`/api/checkout/payment-intent` opens a payment session and returns a
`clientType`, and the review page renders the matching UI.

| `clientType` | What appears | Where the card goes |
|---|---|---|
| `custom_webhook` | nothing — just the button | nowhere; developer mode charges no one |
| `stripe_elements` | Stripe's Payment Element | Stripe, confirmed in the browser against that session's client secret |
| `hosted_fields` | plain card inputs | Authorize.net via Accept.js, which hands back an opaque token |

So switching providers in **Admin → Payments** changes this page with no code
change here. The card inputs deliberately have **no `name` attributes**: the
form is serialized wholesale to `place-order`, and a card number has no
business in that payload — it goes to the gateway's script, never to your
server.

**Authorize.net needs HTTPS, even in development.** Accept.js refuses to
tokenize on `http://localhost` and returns *"A HTTPS connection is required."*
That is their guard, not a bug here — run `astro dev` behind a local TLS proxy
(Caddy, `mkcert`, a tunnel) to exercise that path. Stripe and developer mode
work over plain `http` locally.

## The one-tap lane

The cart offers Apple Pay / Google Pay when two things are true: the store
configured a wallet, and the shopper's device has one. Both checks fail
quietly — no store setting, no markup; no wallet on the device, no button —
so the normal checkout is never competing with a control that can't work.

One tap does the whole thing. The wallet supplies the address, the contact
and a payment token; `/api/checkout/wallet` hands them to Neuron Cart, and
the server runs initiate → address → rates → tax → confirm in a single call.
The browser never computes a total: what the sheet shows is an **estimate**,
and the amount charged is the order that comes back, priced with the store's
real shipping and tax.

| Store's gateway | What runs |
|---|---|
| Stripe | Stripe's `paymentRequest` — covers Apple Pay and Google Pay, and handles Apple's merchant validation itself |
| Authorize.net | Apple Pay or Google Pay directly, tokenized against Authorize.net as the gateway |

**Authorize.net Apple Pay needs a merchant identity certificate**, because
Safari won't open a sheet until a server proves the store is who it says it
is. `/api/payments/apple-pay-session` relays that handshake to Neuron Cart,
which holds the certificate. Until the merchant loads one in admin the store
publishes no Apple Pay config and the button never appears — deliberately, so
a sheet never opens that can't be validated. Stripe stores get this for free;
Stripe registers domains under its own merchant identity.

The buttons here are plain black rectangles on purpose. Apple and Google both
publish button guidelines — their marks, their sizing, their wording — and a
starter shipping a lookalike would be teaching you to breach them. Swap in the
real thing from their design kits before you go live.

## The one rule

`NEURON_CART_KEY` **never reaches the browser.** Astro only ships variables
prefixed `PUBLIC_`, so keep the key unprefixed and use it only in `.astro`
frontmatter or `src/pages/api/*`. Browser code calls *your* routes; your routes
call Neuron Cart.

## Going live

| Sandbox default | Replace with |
|---|---|
| Sandbox pricing (trusts `metadata.unitPriceCents`) | Your `product.validate` webhook — your server becomes the pricing authority |
| Mock payments | Stripe / Authorize.net / PayPal in Admin → Payments |
| Free shipping | Real rates in Admin → Shipping |
| `developerMode` banner | Disappears on its own once the sandbox config is replaced |

Full documentation: **https://neuroncommerce.com/developers**
