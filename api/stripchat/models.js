// Server-side Stripcash Aggregators API proxy.
// Keep STRIPCASH_API_KEY on Vercel only; never expose it to the browser.
const USER_ID = process.env.STRIPCASH_USER_ID || '24f02826f75cd22ddfc38c695feaee17558f56730b9fad5eaaca35d392d60df0';
const CACHE_TTL_MS = 30_000;
let cachedPayload = null;
let cachedAt = 0;
let inFlight = null;

const list = value => Array.isArray(value) ? value.map(v => String(v).trim().toLowerCase()).filter(Boolean) : [];
const languageBase = value => String(value || '').trim().toLowerCase().split('-')[0];

function extractModels(payload) {
  if (Array.isArray(payload)) return payload;
  for (const key of ['models', 'data', 'result', 'items']) {
    const value = payload?.[key];
    if (Array.isArray(value)) return value;
    if (value && typeof value === 'object') {
      return Object.entries(value).map(([id, model]) => ({
        id,
        ...(model && typeof model === 'object' ? model : {}),
      }));
    }
  }
  return null;
}

function applyGeobans(payload, req) {
  const models = extractModels(payload);
  if (!models) return payload;

  const country = String(req.headers['x-vercel-ip-country'] || '').toLowerCase();
  const region = String(req.headers['x-vercel-ip-country-region'] || '').toLowerCase();
  const acceptedLanguages = String(req.headers['accept-language'] || '')
    .split(',')
    .map(part => languageBase(part.split(';')[0]))
    .filter(Boolean);

  const visible = models.filter(model => {
    // Private sessions cannot be opened as public live rooms in the embedded player.
    if (String(model?.status || '').toLowerCase() === 'private') return false;
    const bans = model?.geobans || {};
    const blockedCountries = list(bans.blockedCountries);
    const blockedLanguages = list(bans.blockedLanguages);
    const blockedRegions = bans.blockedRegions && typeof bans.blockedRegions === 'object'
      ? bans.blockedRegions : {};

    if (blockedCountries.length && (!country || blockedCountries.includes(country))) return false;

    // Provider format: { "us": ["ny", "va"] }; Vercel supplies country and region separately.
    const countryRegions = list(blockedRegions[country]);
    if (countryRegions.length && (!region || countryRegions.includes(region))) return false;

    // Also tolerate a provider response using "us.tx" keys.
    const compoundRegionBans = list(Object.keys(blockedRegions));
    if (compoundRegionBans.includes(country + '.' + region)) return false;

    if (blockedLanguages.length) {
      if (!acceptedLanguages.length) return false;
      if (acceptedLanguages.some(lang => blockedLanguages.some(ban => languageBase(ban) === lang))) return false;
    }
    return true;
  });

  if (Array.isArray(payload)) return visible;
  const key = ['models', 'data', 'result', 'items'].find(k => payload?.[k] && typeof payload[k] === 'object');
  return key ? { ...payload, [key]: visible, count: visible.length, total: payload.total ?? visible.length } : payload;
}

async function fetchModels() {
  if (cachedPayload && Date.now() - cachedAt < CACHE_TTL_MS) return cachedPayload;
  if (inFlight) return inFlight;

  const apiKey = process.env.STRIPCASH_API_KEY;
  if (!apiKey) {
    if (cachedPayload) return cachedPayload;
    const error = new Error('Stripchat API haijasanidiwa kwenye Vercel.');
    error.status = 503;
    throw error;
  }

  // Respect the provider's API limit and keep the last good response available
  // if a temporary upstream/network error occurs.
  const endpoint = new URL('https://go.septaent.com/app/models-ext/models');
  endpoint.searchParams.set('userId', USER_ID);
  inFlight = (async () => {
    try {
      const response = await fetch(endpoint.toString(), {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + apiKey, Accept: 'application/json' },
      });
      const body = await response.text();
      if (!response.ok) {
        const error = new Error('Stripchat API HTTP ' + response.status);
        error.status = response.status;
        throw error;
      }
      const data = JSON.parse(body);
      cachedPayload = data;
      cachedAt = Date.now();
      return data;
    } catch (error) {
      if (cachedPayload) {
        console.warn('[stripchat/models] Serving last good cached response after upstream failure.');
        return cachedPayload;
      }
      throw error;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const payload = await fetchModels();
    return res.status(200).json(applyGeobans(payload, req));
  } catch (error) {
    console.error('[stripchat/models]', error?.message || error);
    const status = [401, 403, 503].includes(error?.status) ? error.status : 502;
    return res.status(status).json({
      error: status === 503 ? 'STRIPCASH_API_KEY haijawekwa kwenye Vercel Production.' : 'Imeshindikana kupata live models kutoka Stripchat.',
    });
  }
}
