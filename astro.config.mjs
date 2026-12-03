import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

// SSR: the cart/checkout routes hold the API key server-side, so they can
// never be prerendered. Swap the adapter for your host (Vercel, Netlify,
// Cloudflare) — nothing else in the template changes.
export default defineConfig({
  output: 'server',
  adapter: node({ mode: 'standalone' }),
});
