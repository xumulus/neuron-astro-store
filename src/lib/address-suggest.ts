import type { StorefrontConfig } from '@neuron-cart/sdk';

/**
 * Address type-ahead, in the browser.
 *
 * There is no autocomplete endpoint on Neuron Cart — the storefront talks to
 * the provider your store chose, and `/v1/config` publishes which one plus
 * the key. Those keys are browser keys (restrict them by origin at the
 * provider); the tenant API key is a different thing entirely and still must
 * never leave the server.
 *
 * Adding a provider means adding a case here. The rest of the page doesn't
 * change: everything returns the same `Suggestion[]`.
 */

export interface Suggestion {
  label: string;
  sublabel: string;
  line1: string;
  city: string;
  state: string;
  postalCode: string;
}

type AddressConfig = Pick<
  StorefrontConfig,
  'addressProvider' | 'googlePlacesApiKey' | 'mapboxApiKey'
>;

/** US state names → USPS codes: the API wants two letters, providers vary. */
const STATE_CODES: Record<string, string> = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA',
  colorado: 'CO', connecticut: 'CT', delaware: 'DE', 'district of columbia': 'DC',
  florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL',
  indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY', louisiana: 'LA',
  maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI',
  minnesota: 'MN', mississippi: 'MS', missouri: 'MO', montana: 'MT',
  nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ',
  'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC',
  'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR',
  pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC',
  'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT',
  vermont: 'VT', virginia: 'VA', washington: 'WA', 'west virginia': 'WV',
  wisconsin: 'WI', wyoming: 'WY',
};

export const toStateCode = (value: string) =>
  value.length === 2 ? value.toUpperCase() : (STATE_CODES[value.trim().toLowerCase()] ?? '');

/**
 * Photon — OSM-backed, no API key, run by komoot under fair use. Good for
 * cities, weaker on rural addresses; self-host for production volume.
 */
async function photon(query: string, signal: AbortSignal): Promise<Suggestion[]> {
  const params = new URLSearchParams({ q: query, limit: '6', lang: 'en' });
  const res = await fetch(`https://photon.komoot.io/api/?${params}`, { signal });
  if (!res.ok) return [];
  const json = (await res.json()) as { features?: { properties: Record<string, string> }[] };
  return (json.features ?? [])
    // A suggestion with no street is a city or a landmark — it can't fill the
    // form, so offering it wastes a tap.
    .filter((f) => f.properties.street || f.properties.name)
    .map((f) => {
      const p = f.properties;
      const line1 = [p.housenumber, p.street ?? p.name].filter(Boolean).join(' ');
      return {
        label: line1,
        sublabel: [p.city ?? p.locality ?? p.district, p.state, p.postcode].filter(Boolean).join(', '),
        line1,
        city: p.city ?? p.locality ?? p.district ?? '',
        state: toStateCode(p.state ?? ''),
        postalCode: p.postcode ?? '',
      };
    });
}

/** Mapbox Search Box — needs the tenant's browser token. */
async function mapbox(query: string, token: string, signal: AbortSignal): Promise<Suggestion[]> {
  const params = new URLSearchParams({
    q: query,
    access_token: token,
    types: 'address',
    country: 'us',
    limit: '6',
    // Mapbox scopes suggestions to a session for billing; any stable id works.
    session_token: sessionId(),
  });
  const res = await fetch(`https://api.mapbox.com/search/searchbox/v1/forward?${params}`, { signal });
  if (!res.ok) return [];
  const json = (await res.json()) as {
    features?: { properties: { name?: string; full_address?: string; context?: Record<string, { name?: string }> } }[];
  };
  return (json.features ?? []).map((f) => {
    const ctx = f.properties.context ?? {};
    return {
      label: f.properties.name ?? '',
      sublabel: f.properties.full_address ?? '',
      line1: f.properties.name ?? '',
      city: ctx.place?.name ?? '',
      state: toStateCode(ctx.region?.name ?? ''),
      postalCode: ctx.postcode?.name ?? '',
    };
  });
}

function sessionId(): string {
  const KEY = 'nc_addr_session';
  let id = sessionStorage.getItem(KEY);
  if (!id) {
    id = crypto.randomUUID();
    sessionStorage.setItem(KEY, id);
  }
  return id;
}

/**
 * Ask the configured provider. Returns [] for `none` and for Google, which
 * needs its own SDK loaded rather than a plain fetch — wire it here when you
 * need it, and the page below stays as it is.
 */
export async function suggest(
  config: AddressConfig,
  query: string,
  signal: AbortSignal
): Promise<Suggestion[]> {
  if (query.trim().length < 4) return [];
  try {
    switch (config.addressProvider) {
      case 'photon':
        return await photon(query, signal);
      case 'mapbox':
        return config.mapboxApiKey ? await mapbox(query, config.mapboxApiKey, signal) : [];
      default:
        return [];
    }
  } catch {
    // A provider that's down or rate-limiting must never block typing.
    return [];
  }
}
