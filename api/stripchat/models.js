// Secure server-side proxy for the Stripchat Aggregators API.
// The affiliate API key is read only from Vercel environment variables.
const USER_ID = process.env.STRIPCASH_USER_ID || '24f02826f75cd22ddfc38c695feaee17558f56730b9fad5eaaca35d392d60df0';
const CACHE_TTL_MS = 30_000;
let cachedPayload = null;
let cachedAt = 0;
let inFlight = null;

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.STRIPCASH_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: 'Stripchat API haijasanidiwa kwenye server environment.' });
  }

  if (cachedPayload && Date.now() - cachedAt < CACHE_TTL_MS) {
    res.setHeader('X-Stripchat-Cache', 'HIT');
    return res.status(200).json(cachedPayload);
  }

  try {
    if (!inFlight) {
      const endpoint = new URL('https://go.septaent.com/api/models/online');
      endpoint.searchParams.set('userId', USER_ID);
      inFlight = fetch(endpoint.toString(), {
        method: 'GET',
        headers: {
          Authorization: 'Bearer ' + apiKey,
          Accept: 'application/json',
        },
      }).then(async (response) => {
        const body = await response.text();
        if (!response.ok) {
          const error = new Error('Stripchat API imerudisha HTTP ' + response.status);
          error.status = response.status;
          error.details = body.slice(0, 500);
          throw error;
        }
        try { return JSON.parse(body); }
        catch { throw new Error('Jibu la Stripchat API si JSON halali.'); }
      }).finally(() => { inFlight = null; });
    }

    const payload = await inFlight;
    cachedPayload = payload;
    cachedAt = Date.now();
    res.setHeader('X-Stripchat-Cache', 'MISS');
    return res.status(200).json(payload);
  } catch (error) {
    console.error('[stripchat/models]', error?.message || error);
    return res.status(error?.status === 401 || error?.status === 403 ? error.status : 502).json({
      error: 'Imeshindikana kupata orodha ya live models kutoka Stripchat.',
      detail: process.env.NODE_ENV === 'development' ? String(error?.message || error) : undefined,
    });
  }
}
