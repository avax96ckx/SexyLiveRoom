import crypto from 'node:crypto';

const APP_URL = process.env.APP_SUPABASE_URL || process.env.VITE_SUPABASE_URL;
// Accept both modern Supabase publishable keys (sb_publishable_...) and legacy anon JWT keys.
const APP_ANON_KEY = process.env.APP_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || process.env.APP_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const BUNNY_MASTER_KEY = process.env.BUNNY_STREAM_API_KEY;

function encryptBunnyKey(value) {
  if (!BUNNY_MASTER_KEY) throw new Error('Weka BUNNY_STREAM_API_KEY kwenye Vercel mara moja ili kulinda API Key utakayohifadhi hapa Admin.');
  const key = crypto.createHash('sha256').update(BUNNY_MASTER_KEY).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.');
}
function decryptBunnyKey(value) {
  if (!value) return '';
  if (!BUNNY_MASTER_KEY) return '';
  try {
    const [ivText, tagText, dataText] = String(value).split('.');
    const key = crypto.createHash('sha256').update(BUNNY_MASTER_KEY).digest();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivText, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(dataText, 'base64url')), decipher.final()]).toString('utf8');
  } catch { return ''; }
}

function send(res, status, body) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.status(status).json(body);
}
async function requireUser(req) {
  if (!APP_URL || !APP_ANON_KEY) throw new Error('Mipangilio ya Supabase ya Vercel haijakamilika. Hakiki VITE_SUPABASE_URL pamoja na VITE_SUPABASE_PUBLISHABLE_KEY (au VITE_SUPABASE_ANON_KEY ya zamani) kwenye Environment Variables za Vercel Production, kisha redeploy.');
  const auth = String(req.headers.authorization || '');
  if (!auth.startsWith('Bearer ')) throw new Error('UNAUTHORIZED');
  const token = auth.slice(7);
  const userRes = await fetch(APP_URL.replace(/\/$/, '') + '/auth/v1/user', {
    headers: { apikey: APP_ANON_KEY, Authorization: 'Bearer ' + token }
  });
  if (!userRes.ok) throw new Error('UNAUTHORIZED');
  const user = await userRes.json();
  const profileRes = await fetch(APP_URL.replace(/\/$/, '') + '/rest/v1/user_profiles?id=eq.' + encodeURIComponent(user.id) + '&select=is_admin,is_vip,is_business,account_status', {
    headers: { apikey: APP_ANON_KEY, Authorization: 'Bearer ' + token }
  });
  if (!profileRes.ok) throw new Error('ADMIN_CHECK_FAILED');
  const profiles = await profileRes.json();
  if (!profiles?.[0]) throw new Error('FORBIDDEN');
  return { user, token, profile: profiles[0] };
}
async function getSettings(token) {
  const url = APP_URL.replace(/\/$/, '') + '/rest/v1/app_settings?key=in.(bunny_library_id,bunny_cdn_hostname,video_storage_destination,bunny_api_key_encrypted)&select=key,value';
  const response = await fetch(url, { headers: { apikey: APP_ANON_KEY, Authorization: 'Bearer ' + token } });
  if (!response.ok) throw new Error('Imeshindikana kusoma mipangilio ya Bunny Stream.');
  const rows = await response.json();
  return Object.fromEntries((rows || []).map(row => [row.key, row.value]));
}
export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST' && req.method !== 'PUT') return send(res, 405, { error: 'Method not allowed' });
  try {
    const { user, token, profile } = await requireUser(req);
    if ((req.method === 'GET' || req.method === 'PUT') && !profile.is_admin) throw new Error('FORBIDDEN');
    if (req.method === 'POST' && (profile.account_status === 'blocked' || (!profile.is_admin && !profile.is_vip && !profile.is_business))) throw new Error('FORBIDDEN');
    if (req.method === 'PUT') {
      const submittedKey = String(req.body?.apiKey || '').trim();
      if (!submittedKey) return send(res, 400, { error: 'Weka Bunny Stream API Key.' });
      const encrypted = encryptBunnyKey(submittedKey);
      const saveRes = await fetch(APP_URL.replace(/\/$/, '') + '/rest/v1/app_settings?on_conflict=key', {
        method: 'POST',
        headers: { apikey: APP_ANON_KEY, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify([{ key: 'bunny_api_key_encrypted', value: encrypted }]),
      });
      if (!saveRes.ok) { const detail = await saveRes.text(); console.error('[Bunny] secure key save failed', saveRes.status, detail); return send(res, 500, { error: 'API Key haijahifadhiwa. Hakiki ruhusa za Admin kwenye app_settings.' }); }
      return send(res, 200, { saved: true, configured: true });
    }
    const settings = await getSettings(token);
    const bunnyApiKey = decryptBunnyKey(settings.bunny_api_key_encrypted) || BUNNY_MASTER_KEY;
    if (req.method === 'GET') {
      return send(res, 200, {
        configured: Boolean(bunnyApiKey),
        libraryId: settings.bunny_library_id || '',
        cdnHostname: settings.bunny_cdn_hostname || '',
        destination: settings.video_storage_destination || 'supabase',
      });
    }
    if (!bunnyApiKey) return send(res, 503, { error: 'Bunny API Key haijawekwa. Ingia Admin → Storage Settings uweke API Key; hakikisha BUNNY_STREAM_API_KEY ipo Vercel kwa usimbaji salama.' });
    const libraryId = String(settings.bunny_library_id || '').trim();
    if (!libraryId) return send(res, 400, { error: 'Weka Bunny Stream Library ID kwenye Storage Settings kwanza.' });
    const title = String(req.body?.title || '').trim().slice(0, 180);
    if (!title) return send(res, 400, { error: 'Jina la video linahitajika.' });
    const createRes = await fetch('https://video.bunnycdn.com/library/' + encodeURIComponent(libraryId) + '/videos', {
      method: 'POST',
      headers: { AccessKey: bunnyApiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ title }),
    });
    const created = await createRes.json().catch(() => ({}));
    if (!createRes.ok || !created.guid) {
      console.error('[Bunny] create video failed', createRes.status, created);
      return send(res, 502, { error: 'Bunny imeshindwa kuunda video. Hakiki Library ID na ruhusa za API Key.' });
    }
    const expires = Math.floor(Date.now() / 1000) + 6 * 60 * 60;
    const signature = crypto.createHash('sha256').update(libraryId + bunnyApiKey + expires + created.guid).digest('hex');
    const cdn = String(settings.bunny_cdn_hostname || '').trim().replace(/^https?:\/\//i, '').replace(/\/$/, '');
    return send(res, 200, {
      videoId: created.guid,
      libraryId,
      authorizationSignature: signature,
      authorizationExpire: expires,
      tusEndpoint: 'https://video.bunnycdn.com/tusupload',
      hlsUrl: cdn ? 'https://' + cdn + '/' + created.guid + '/playlist.m3u8' : '',
      thumbnailUrl: cdn ? 'https://' + cdn + '/' + created.guid + '/thumbnail.jpg' : '',
      embedUrl: 'https://iframe.mediadelivery.net/embed/' + libraryId + '/' + created.guid,
      createdBy: user.id,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Hitilafu isiyojulikana ya Bunny API.';
    console.error('[Bunny API]', message);
    const status = message === 'UNAUTHORIZED' ? 401
      : message === 'FORBIDDEN' ? 403
      : message.startsWith('Mipangilio ya Supabase ya Vercel') ? 503
      : 500;
    return send(res, status, { error: message });
  }
}
