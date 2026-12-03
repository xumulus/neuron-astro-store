import type { APIRoute } from 'astro';
import { NeuronCartError } from '@neuron-cart/sdk';
import { neuron } from '../../../lib/neuron';
import { getOrCreateCart } from '../../../lib/cart';
import { findProduct } from '../../../lib/catalog';

export const prerender = false;

/**
 * Refusals worth explaining, because the person reading them is you.
 *
 * The API's own message is always shown — for a webhook rejection it quotes
 * your endpoint's `reason`, which is the useful half. These add the part a
 * message from the server can't know: which file on YOUR side decides this.
 */
const HINTS: Record<string, string> = {
  PRODUCT_VALIDATION_FAILED:
    "Your store's product.validate webhook decides what's sellable, and it turned this SKU down. The template's demo catalog is in src/lib/catalog.ts — point it at SKUs your webhook knows, or use a key from a developer-mode store, which has no webhook and prices from the catalog.",
  CART_METADATA_INVALID:
    'The metadata sent with this line exceeded the tenant limits — see the metadata block below.',
  CART_NOT_ACTIVE: 'This cart has already been checked out. Start a new one.',
};

/**
 * Turn an SDK error into a response the page can render.
 *
 * Without this the error escapes the route and Astro answers with a stack
 * trace — which tells a shopper nothing and tells a developer less than the
 * one sentence the API already sent.
 */
function failure(err: unknown) {
  if (err instanceof NeuronCartError) {
    const hint = HINTS[err.code];
    return Response.json(
      { code: err.code, error: hint ? `${err.message} — ${hint}` : err.message },
      { status: err.statusCode >= 400 ? err.statusCode : 422 }
    );
  }
  return Response.json({ error: 'Could not update the cart.' }, { status: 500 });
}

/**
 * Add an item to the cart.
 *
 * The browser sends only a SKU and quantity. Price is looked up server-side
 * from your catalog and forwarded as `metadata.unitPriceCents` — so a
 * visitor can't post their own price even while the sandbox trusts inline
 * pricing. When you go live, the product-validate webhook overrides this
 * anyway; keeping the lookup server-side means nothing changes then.
 */
export const POST: APIRoute = async ({ request, cookies }) => {
  const { sku, quantity = 1 } = (await request.json()) as { sku?: string; quantity?: number };

  const product = sku ? findProduct(sku) : undefined;
  if (!product) {
    return Response.json({ error: `Unknown SKU: ${sku}` }, { status: 400 });
  }

  try {
    const cart = await getOrCreateCart(cookies);
    const updated = await neuron.carts.addItem(cart.id, {
      sku: product.sku,
      quantity,
      metadata: {
        unitPriceCents: String(product.priceCents),
        name: product.name,
      },
    });
    return Response.json({ cart: updated });
  } catch (err) {
    return failure(err);
  }
};

/** Update quantity (0 removes) or delete a line. */
export const PATCH: APIRoute = async ({ request, cookies }) => {
  const { itemId, quantity } = (await request.json()) as { itemId: string; quantity: number };
  try {
    const cart = await getOrCreateCart(cookies);
    const updated =
      quantity > 0
        ? await neuron.carts.updateItem(cart.id, itemId, { quantity })
        : await neuron.carts.removeItem(cart.id, itemId);
    return Response.json({ cart: updated });
  } catch (err) {
    return failure(err);
  }
};
