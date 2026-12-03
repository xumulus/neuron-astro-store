/**
 * Your catalog — plain data, no CMS required.
 *
 * In developer mode this file IS the pricing authority: each add-to-cart
 * forwards `unitPriceCents` inline and the sandbox honours it. When you go
 * live you implement the `product.validate` webhook and your server becomes
 * the authority — the storefront code below doesn't change.
 *
 * Swap this for your CMS/PIM fetch whenever you like; only `sku`, `name`,
 * and `priceCents` are load-bearing.
 */
export interface Product {
  sku: string;
  name: string;
  /** Integer cents — the whole API is cents, never floats. */
  priceCents: number;
  blurb: string;
  emoji: string;
}

export const PRODUCTS: Product[] = [
  { sku: 'NEURON-TEE', name: 'Neuron Tee', priceCents: 2499, blurb: 'Soft cotton, subtle logo.', emoji: '👕' },
  { sku: 'NEURON-HOODIE', name: 'Neuron Hoodie', priceCents: 5999, blurb: 'Midweight fleece.', emoji: '🧥' },
  { sku: 'NEURON-MUG', name: 'Neuron Mug', priceCents: 1499, blurb: '12oz ceramic.', emoji: '☕' },
  { sku: 'NEURON-STICKERS', name: 'Sticker Pack', priceCents: 799, blurb: 'Five vinyl stickers.', emoji: '✨' },
];

export const findProduct = (sku: string) => PRODUCTS.find((p) => p.sku === sku);
