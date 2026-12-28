import crypto from 'node:crypto';

const APP_URL = process.env.APP_SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const APP_ANON_KEY = process.env.APP_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const BUNNY_API_KEY = process.env.BUNNY_STREAM_API_KEY;

function send(res, status, body) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.status(status).json(body);
}
async function requireUser(req) {
  if (!APP_URL || !APP_ANON_KEY) throw new Error('Mipangilio ya Supabase ya Vercel haijakamilika. Hakiki VITE_SUPABASE_URL na VITE_SUPABASE_ANON_KEY kwenye Environment Variables za Production, kisha redeploy.');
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
  const url = APP_URL.replace(/\/$/, '') + '/rest/v1/app_settings?key=in.(bunny_library_id,bunny_cdn_hostname,video_storage_destination)&select=key,value';
  const response = await fetch(url, { headers: { apikey: APP_ANON_KEY, Authorization: 'Bearer ' + token } });
  if (!response.ok) throw new Error('Imeshindikana kusoma mipangilio ya Bunny Stream.');
  const rows = await response.json();
  return Object.fromEntries((rows || []).map(row => [row.key, row.value]));
}
export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  try {
    const { user, token, profile } = await requireUser(req);
    if (req.method === 'GET' && !profile.is_admin) throw new Error('FORBIDDEN');
    if (req.method === 'POST' && (profile.account_status === 'blocked' || (!profile.is_admin && !profile.is_vip && !profile.is_business))) throw new Error('FORBIDDEN');
    const settings = await getSettings(token);
    if (req.method === 'GET') {
      return send(res, 200, {
        configured: Boolean(BUNNY_API_KEY),
        libraryId: settings.bunny_library_id || '',
        cdnHostname: settings.bunny_cdn_hostname || '',
        destination: settings.video_storage_destination || 'supabase',
      });
    }
    if (!BUNNY_API_KEY) return send(res, 503, { error: 'Bunny API Key haijawekwa kwenye Vercel Environment Variables.' });
    const libraryId = String(settings.bunny_library_id || '').trim();
    if (!libraryId) return send(res, 400, { error: 'Weka Bunny Stream Library ID kwenye Storage Settings kwanza.' });
    const title = String(req.body?.title || '').trim().slice(0, 180);
    if (!title) return send(res, 400, { error: 'Jina la video linahitajika.' });
    const createRes = await fetch('https://video.bunnycdn.com/library/' + encodeURIComponent(libraryId) + '/videos', {
      method: 'POST',
      headers: { AccessKey: BUNNY_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ title }),
    });
    const created = await createRes.json().catch(() => ({}));
    if (!createRes.ok || !created.guid) {
      console.error('[Bunny] create video failed', createRes.status, created);
      return send(res, 502, { error: 'Bunny imeshindwa kuunda video. Hakiki Library ID na ruhusa za API Key.' });
    }
    const expires = Math.floor(Date.now() / 1000) + 6 * 60 * 60;
    const signature = crypto.createHash('sha256').update(libraryId + BUNNY_API_KEY + expires + created.guid).digest('hex');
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
