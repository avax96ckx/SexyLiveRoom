// Vercel Serverless Function - Bot detection + SPA routing
// ALL requests go through here (per vercel.json rewrite)
// Bots (WhatsApp, Facebook, Google, etc.) → og-meta edge function (dynamic OG tags)
// Regular users → serve React SPA (dist/index.html)

import fs from 'fs';
import path from 'path';

const BOT_PATTERN = /facebookexternalhit|facebookcatalog|twitterbot|telegrambot|whatsapp|discordbot|linkedinbot|slackbot|googlebot|bingbot|applebot|ia_archiver|mj12bot|yandexbot|baidu|sogou|exabot|scrapy|python-requests|curl\/|wget\/|WhatsApp|Facebook|Twitter|Telegram|Instagram|Pinterest|Snapchat|TikTok/i;

const OG_META_URL = 'https://akbbwymyporonqewakbb.backend.onspace.ai/functions/v1/og-meta';

function serveReactSPA(res) {
  try {
    // Try to serve from dist/index.html (built SPA)
    const indexPath = path.join(process.cwd(), 'dist', 'index.html');
    const html = fs.readFileSync(indexPath, 'utf8');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    return res.status(200).send(html);
  } catch (e) {
    // Fallback: read the source index.html (dev/preview mode)
    try {
      const srcPath = path.join(process.cwd(), 'index.html');
      const html = fs.readFileSync(srcPath, 'utf8');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      return res.status(200).send(html);
    } catch (e2) {
      // Last fallback: redirect to root
      res.setHeader('Location', 'https://sexy-live-room.vercel.app/');
      return res.status(302).end();
    }
  }
}


function hasPostSpecificOgImage(html) {
  const tags = String(html || '').match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    if (!/\bproperty\s*=\s*["']og:image["']/i.test(tag)) continue;
    const content = tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i)?.[1] || '';
    if (!content || !/^https:\/\//i.test(content)) continue;
    // Never accept the site's generic artwork as a post preview image.
    let imagePath = '';
    try { imagePath = new URL(content).pathname.toLowerCase(); } catch { continue; }
    if (/og-image|\/seo\/|\/logo(?:[-.]|\/)|favicon|default[-_]?image/i.test(imagePath)) continue;
    return true;
  }
  return false;
}

function resolvePublicAssetUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/^https:\/\//i.test(raw)) return raw;
  if (/^http:\/\//i.test(raw)) return raw.replace(/^http:\/\//i, 'https://');
  if (raw.startsWith('/')) return 'https://sexy-live-room.vercel.app' + raw;
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
  return supabaseUrl ? supabaseUrl.replace(/\/$/, '') + '/storage/v1/object/public/' + raw.replace(/^\/+/, '') : '';
}

function isPreviewImageUrl(value) {
  const url = String(value || '').trim();
  if (!/^https:\/\//i.test(url)) return false;
  if (/\.(mp4|m4v|mov|webm|avi|mkv|m3u8)(?:[?#]|$)/i.test(url)) return false;
  return true;
}

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

function serveSharePreview(req, res, reqUrl) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'sexy-live-room.vercel.app';
  const protocol = req.headers['x-forwarded-proto'] || 'https';
  const requestUrl = new URL(reqUrl, protocol + '://' + host);
  const params = requestUrl.searchParams;
  const title = params.get('og_title') || 'SEXY LIVE ROOM 💋';
  const creator = params.get('og_creator') || 'SEXY LIVE ROOM';
  const description = params.get('og_desc') || 'Tazama video, live na machapisho ndani ya SEXY LIVE ROOM.';
  const image = params.get('og_image') || 'https://akbbwymyporonqewakbb.backend.onspace.ai/storage/v1/object/public/content/seo/og-image_1786125988124.png';
  const safeImage = /^https:\/\//i.test(image) ? image : '';
  // Keep the metadata query in the canonical URL so crawlers that
  // refetch og:url receive the same post-specific preview.
  const canonicalUrl = new URL(requestUrl.toString());
  const pageTitle = title + ' | ' + creator + ' - SEXY LIVE ROOM';
  const safeTitle = escapeHtml(pageTitle);
  const safeDescription = escapeHtml(description);
  const safeCanonical = escapeHtml(canonicalUrl.toString());
  const safeImageTag = escapeHtml(safeImage);
  const ogType = params.get('og_type') === 'malaya' ? 'article' : 'video.other';
  const html = `<!doctype html><html lang="sw"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${safeTitle}</title>
<meta name="description" content="${safeDescription}">
<link rel="canonical" href="${safeCanonical}">
<meta property="og:site_name" content="SEXY LIVE ROOM">
<meta property="og:type" content="${ogType}">
<meta property="og:title" content="${safeTitle}">
<meta property="og:description" content="${safeDescription}">
<meta property="og:url" content="${safeCanonical}">
${safeImageTag ? `<meta property="og:image" content="${safeImageTag}"><meta property="og:image:secure_url" content="${safeImageTag}">` : ''}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${safeTitle}">
<meta name="twitter:description" content="${safeDescription}">
${safeImageTag ? `<meta name="twitter:image" content="${safeImageTag}">` : ''}
</head><body><p>${safeTitle}</p><p>${safeDescription}</p><a href="${safeCanonical}">Fungua post ndani ya SEXY LIVE ROOM</a></body></html>`;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
  res.setHeader('X-Served-By', 'slr-share-preview-fallback');
  return res.status(200).send(html);
}


function getShortShare(reqUrl, host, protocol, explicitKind = '', explicitId = '') {
  try {
    const url = new URL(reqUrl, protocol + '://' + host);
    // Vercel rewrites /p/:kind/:id to /api/og. Prefer rewrite query values
    // instead of relying on path-regex parsing after the rewrite.
    let kind = String(explicitKind || '');
    let rawId = String(explicitId || '');
    if (!kind || !rawId) {
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length === 3 && parts[0] === 'p') {
        kind = parts[1];
        rawId = parts[2];
      }
    }
    if (!['v', 'm', 't', 'l'].includes(kind) || !rawId) return null;
    let id;
    try { id = decodeURIComponent(rawId); } catch { return null; }
    if (!id || id.length > 200) return null;
    const route = kind === 'm' ? '/malaya' : kind === 't' ? '/tiksexy' : kind === 'l' ? '/live' : '/video';
    const encodedId = encodeURIComponent(id);
    return {
      id, kind, route,
      shortUrl: url.origin + '/p/' + kind + '/' + encodedId,
      targetUrl: url.origin + route + (kind === 'l' ? '?opt=' : '?post=') + encodedId
    };
  } catch {
    return null;
  }
}

async function fetchPublicPost(id) {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) return null;
  const endpoint = new URL('/rest/v1/content_posts', supabaseUrl);
  endpoint.searchParams.set('id', 'eq.' + id);
  endpoint.searchParams.set('select', 'id,type,title,description,media_url,media_urls,thumbnail_url,thumb_urls,uploader:uploader_id(username)');
  endpoint.searchParams.set('limit', '1');
  try {
    const response = await fetch(endpoint.toString(), {
      headers: { apikey: anonKey, Authorization: 'Bearer ' + anonKey, Accept: 'application/json' },
    });
    if (!response.ok) return null;
    const rows = await response.json();
    return Array.isArray(rows) ? rows[0] || null : null;
  } catch (error) {
    console.error('[og] Public post lookup failed:', error?.message || error);
    return null;
  }
}

async function fetchPublicLiveOption(id) {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) return null;
  const endpoint = new URL('/rest/v1/live_options', supabaseUrl);
  endpoint.searchParams.set('id', 'eq.' + id);
  endpoint.searchParams.set('select', '*');
  endpoint.searchParams.set('limit', '1');
  try {
    const response = await fetch(endpoint.toString(), { headers: { apikey: anonKey, Authorization: 'Bearer ' + anonKey, Accept: 'application/json' } });
    if (!response.ok) return null;
    const rows = await response.json();
    return Array.isArray(rows) ? rows[0] || null : null;
  } catch (error) {
    console.error('[og] Public live lookup failed:', error?.message || error);
    return null;
  }
}

function renderLivePreview(option, share, res) {
  const name = option.name || 'SEXY LIVE ROOM';
  const creator = option.uploader?.username || 'SEXY LIVE ROOM';
  const actionText = option.type === 'live_room' ? 'Ingia Live sasa' : 'Tazama Live sasa';
  const detail = String(option.description || option.bio || '').trim();
  const priceText = Number(option.price || 0) > 0 ? 'Bei: TZS ' + Number(option.price).toLocaleString('en-US') : 'Huduma inapatikana ndani ya SEXY LIVE ROOM';
  const description = [actionText + ': ' + name, detail, priceText, option.is_online ? 'IKO LIVE SASA' : 'Tazama maelezo na uwasiliane sasa'].filter(Boolean).join(' • ');
  const rawImage = [option.thumbnail_url, ...(Array.isArray(option.thumb_urls) ? option.thumb_urls : []), option.cover_url, option.image_url].find(url => typeof url === 'string' && url.trim() && !/\\.(mp4|m4v|mov|webm|avi|mkv|m3u8)(?:[?#]|$)/i.test(url)) || '';
  const imageUrl = /^https:\/\//i.test(rawImage) ? rawImage
    : rawImage.startsWith('/') ? 'https://sexy-live-room.vercel.app' + rawImage
    : rawImage ? (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '') + '/storage/v1/object/public/' + rawImage.replace(/^\/+/, '')
    : 'https://akbbwymyporonqewakbb.backend.onspace.ai/storage/v1/object/public/content/seo/og-image_1786125988124.png';
  const title = escapeHtml(name + ' | ' + creator + ' - SEXY LIVE ROOM');
  const desc = escapeHtml(description);
  const image = escapeHtml(imageUrl);
  const canonical = escapeHtml(share.shortUrl);
  const html = `<!doctype html><html lang="sw"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><meta name="description" content="${desc}"><link rel="canonical" href="${canonical}">
<meta property="og:site_name" content="SEXY LIVE ROOM"><meta property="og:type" content="article">
<meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:url" content="${canonical}">
<meta property="og:image" content="${image}"><meta property="og:image:secure_url" content="${image}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${title}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${desc}"><meta name="twitter:image" content="${image}">
</head><body><main><img src="${image}" alt=""><h1>${title}</h1><p>${desc}</p><a href="${escapeHtml(share.targetUrl)}">Fungua Live ndani ya SEXY LIVE ROOM</a></main></body></html>`;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
  res.setHeader('X-Served-By', 'slr-live-share-preview');
  return res.status(200).send(html);
}

async function fetchPublicService(id) {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) return null;
  const endpoint = new URL('/rest/v1/services', supabaseUrl);
  endpoint.searchParams.set('id', 'eq.' + id);
  endpoint.searchParams.set('select', '*');
  endpoint.searchParams.set('type', 'eq.admin_service');
  endpoint.searchParams.set('is_active', 'eq.true');
  endpoint.searchParams.set('limit', '1');
  try {
    const response = await fetch(endpoint.toString(), {
      headers: { apikey: anonKey, Authorization: 'Bearer ' + anonKey, Accept: 'application/json' },
    });
    if (!response.ok) return null;
    const rows = await response.json();
    return Array.isArray(rows) ? rows[0] || null : null;
  } catch (error) {
    console.error('[og] Public service lookup failed:', error?.message || error);
    return null;
  }
}

function renderServicePreview(service, shortUrl, targetUrl, res) {
  const name = service.name || 'Huduma ya SEXY LIVE ROOM';
  const description = service.description || 'Angalia huduma hii ndani ya SEXY LIVE ROOM.';
  const rawImage = [service.thumbnail_url, ...(Array.isArray(service.thumb_urls) ? service.thumb_urls : []), service.image_url].find(url => typeof url === 'string' && url.trim() && !/\\.(mp4|m4v|mov|webm|avi|mkv|m3u8)(?:[?#]|$)/i.test(url)) || '';
  const imageUrl = /^https:\/\//i.test(rawImage) ? rawImage
    : rawImage.startsWith('/') ? 'https://sexy-live-room.vercel.app' + rawImage
    : rawImage ? (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '') + '/storage/v1/object/public/' + rawImage.replace(/^\/+/, '')
    : 'https://akbbwymyporonqewakbb.backend.onspace.ai/storage/v1/object/public/content/seo/og-image_1786125988124.png';
  const title = escapeHtml(name + ' | Huduma za Admin - SEXY LIVE ROOM');
  const desc = escapeHtml(description.slice(0, 500));
  const image = escapeHtml(imageUrl);
  const canonical = escapeHtml(shortUrl);
  const target = escapeHtml(targetUrl);
  const html = `<!doctype html><html lang="sw"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><meta name="description" content="${desc}"><link rel="canonical" href="${canonical}">
<meta property="og:site_name" content="SEXY LIVE ROOM"><meta property="og:type" content="article">
<meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:url" content="${canonical}">
<meta property="og:image" content="${image}"><meta property="og:image:secure_url" content="${image}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${title}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${desc}"><meta name="twitter:image" content="${image}">
</head><body><main><img src="${image}" alt=""><h1>${title}</h1><p>${desc}</p><a href="${target}">Fungua huduma ndani ya SEXY LIVE ROOM</a></main></body></html>`;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
  res.setHeader('X-Served-By', 'slr-admin-service-preview');
  return res.status(200).send(html);
}

async function fetchPublicProfile(id) {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) return null;
  const endpoint = new URL('/rest/v1/user_profiles', supabaseUrl);
  endpoint.searchParams.set('id', 'eq.' + id);
  // Public share cards intentionally omit phone, email and private account fields.
  endpoint.searchParams.set('select', 'id,username,avatar_url,thumbnail_url,thumb_urls,blue_tick,is_vip,is_business');
  endpoint.searchParams.set('limit', '1');
  try {
    const response = await fetch(endpoint.toString(), {
      headers: { apikey: anonKey, Authorization: 'Bearer ' + anonKey, Accept: 'application/json' },
    });
    if (!response.ok) return null;
    const rows = await response.json();
    return Array.isArray(rows) ? rows[0] || null : null;
  } catch (error) {
    console.error('[og] Public profile lookup failed:', error?.message || error);
    return null;
  }
}

function renderProfilePreview(profile, canonicalUrl, res) {
  const username = profile.username || 'SEXY LIVE ROOM user';
  const title = escapeHtml(username + ' | Profaili ya SEXY LIVE ROOM');
  const description = escapeHtml('Wasiliana nami kwenye SEXY LIVE ROOM nikupe utamu. Angalia profaili ya ' + username + '.');
  const avatarValue = String(profile.thumbnail_url || (Array.isArray(profile.thumb_urls) ? profile.thumb_urls.find(url => typeof url === 'string' && url.trim()) : '') || profile.avatar_url || profile.avatar || '').trim();
  const avatarUrl = /^https:\/\//i.test(avatarValue) ? avatarValue
    : avatarValue.startsWith('/') ? 'https://sexy-live-room.vercel.app' + avatarValue
    : avatarValue ? (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '') + '/storage/v1/object/public/' + avatarValue.replace(/^\/+/, '') : '';
  const image = escapeHtml(/^https:\/\//i.test(avatarUrl) ? avatarUrl : 'https://akbbwymyporonqewakbb.backend.onspace.ai/storage/v1/object/public/content/seo/og-image_1786125988124.png');
  const safeUrl = escapeHtml(canonicalUrl);
  const html = `<!doctype html><html lang="sw"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><meta name="description" content="${description}">
<link rel="canonical" href="${safeUrl}">
<meta property="og:site_name" content="SEXY LIVE ROOM">
<meta property="og:type" content="profile">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${safeUrl}">
<meta property="og:image" content="${image}">
<meta property="og:image:secure_url" content="${image}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="1200">
<meta property="og:image:alt" content="Picha ya profaili ya ${escapeHtml(username)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${description}">
<meta name="twitter:image" content="${image}">
</head><body><main><img src="${image}" alt="Picha ya profaili"><h1>${title}</h1><p>${description}</p><a href="${safeUrl}">Fungua profaili ndani ya SEXY LIVE ROOM</a></main></body></html>`;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
  res.setHeader('X-Served-By', 'slr-profile-share-preview');
  return res.status(200).send(html);
}

function renderPostPreview(post, share, res) {
  const title = post.title || 'SEXY LIVE ROOM';
  const creator = post.uploader?.username || 'SEXY LIVE ROOM';
  const description = (post.description || title || 'Tazama post hii ndani ya SEXY LIVE ROOM') + ' • Imewekwa na ' + creator;
  const media = Array.isArray(post.media_urls) ? post.media_urls : [];
  const videoPattern = /\.(mp4|m4v|mov|webm|avi|mkv|m3u8)(?:[?#]|$)/i;
  const mediaCandidates = [post.media_url, ...media].map(resolvePublicAssetUrl).filter(Boolean);
  const thumbCandidates = [post.thumbnail_url, ...(Array.isArray(post.thumb_urls) ? post.thumb_urls : [])]
    .map(resolvePublicAssetUrl).filter(isPreviewImageUrl);
  const detectedVideoUrl = mediaCandidates.find(url => videoPattern.test(url)) || '';
  // Some uploaded video URLs are signed/CDN URLs without a visible file extension.
  // The database post type is the authoritative fallback for classifying them.
  const isVideoPost = ['video', 'tiksexy', 'admin_video'].includes(String(post.type || '').toLowerCase());
  const videoUrl = detectedVideoUrl || (isVideoPost ? mediaCandidates[0] || '' : '');
  // Prefer a public poster/thumbnail. If it is missing, use any separate image
  // attached to the post before falling back to the site's default artwork.
  const originalPhoto = mediaCandidates.find(url => !videoPattern.test(url) && url !== videoUrl);
  const fallbackImage = 'https://akbbwymyporonqewakbb.backend.onspace.ai/storage/v1/object/public/content/seo/og-image_1786125988124.png';
  // Prefer the exact post thumbnail, including per-media thumb_urls; for a
  // photo post use its first image media, and never publish a video as og:image.
  const candidateImage = thumbCandidates[0] || originalPhoto || '';
  const imageUrl = isPreviewImageUrl(candidateImage) ? candidateImage : fallbackImage;
  const safeTitle = escapeHtml(title + ' | ' + creator + ' - SEXY LIVE ROOM');
  const safeDescription = escapeHtml(description.slice(0, 500));
  const safeImage = escapeHtml(/^https:\/\//i.test(imageUrl) ? imageUrl : '');
  const safeVideo = escapeHtml(/^https:\/\//i.test(videoUrl) ? videoUrl : '');
  const videoMime = /\.m3u8(?:[?#]|$)/i.test(videoUrl) ? 'application/x-mpegURL' : 'video/mp4';
  const playerUrl = new URL('/embed/v/' + encodeURIComponent(share.id), share.shortUrl).toString();
  const videoTags = safeVideo ? `
<meta property="og:video" content="${safeVideo}">
<meta property="og:video:url" content="${safeVideo}">
<meta property="og:video:secure_url" content="${safeVideo}">
<meta property="og:video:type" content="${videoMime}">
<meta property="og:video:width" content="720">
<meta property="og:video:height" content="1280">
<meta property="og:video:thumbnail" content="${safeImage}">

<meta name="twitter:player" content="${playerUrl}">
<meta name="twitter:player:width" content="720">
<meta name="twitter:player:height" content="1280">
<meta name="twitter:player:stream" content="${safeVideo}">
<meta name="twitter:player:stream:content_type" content="${videoMime}">` : '';
  const html = `<!doctype html><html lang="sw"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${safeTitle}</title><meta name="description" content="${safeDescription}">
<link rel="canonical" href="${share.shortUrl}">
<meta property="og:site_name" content="SEXY LIVE ROOM">
<meta property="og:type" content="${safeVideo ? 'video.other' : 'article'}">
<meta property="og:title" content="${safeTitle}">
<meta property="og:description" content="${safeDescription}">
<meta property="og:url" content="${share.shortUrl}">
<meta property="og:image" content="${safeImage}">
<meta property="og:image:secure_url" content="${safeImage}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:alt" content="${safeTitle}">
<meta name="twitter:image:alt" content="${safeTitle}">
${videoTags}
<meta name="twitter:card" content="${safeVideo ? 'player' : 'summary_large_image'}">
<meta name="twitter:title" content="${safeTitle}">
<meta name="twitter:description" content="${safeDescription}">
<meta name="twitter:image" content="${safeImage}">
</head><body><main><h1>${safeTitle}</h1><p>${safeDescription}</p>${safeVideo ? `<video controls playsinline preload="metadata" poster="${safeImage}" src="${safeVideo}"></video>` : ''}<p><a href="${share.targetUrl}">Fungua post ndani ya SEXY LIVE ROOM</a></p></main></body></html>`;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
  res.setHeader('X-Served-By', 'slr-short-post-preview');
  return res.status(200).send(html);
}


async function renderEntityMetadataPreview(type, id, path, canonicalUrl, req, res) {
  try {
    const params = new URLSearchParams({ path, type, id: String(id) });
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const response = await fetch(`${OG_META_URL}?${params.toString()}`, {
      headers: {
        'User-Agent': req.headers['user-agent'] || 'SEXY-LIVE-ROOM-Preview',
        Accept: 'text/html',
        'x-forwarded-host': req.headers['x-forwarded-host'] || req.headers.host || 'sexy-live-room.vercel.app',
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!response.ok) return false;
    let html = await response.text();
    if (!/property=["']og:title["']/i.test(html) || !hasPostSpecificOgImage(html)) return false;
    const safeCanonical = escapeHtml(canonicalUrl);
    html = html.replace(/(<meta[^>]+property=["']og:url["'][^>]+content=["'])[^"']*(["'][^>]*>)/i, '$1' + safeCanonical + '$3');
    html = html.replace(/(<link[^>]+rel=["']canonical["'][^>]+href=["'])[^"']*(["'][^>]*>)/i, '$1' + safeCanonical + '$3');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
    res.setHeader('X-Served-By', 'slr-og-meta-entity-preview');
    res.status(200).send(html);
    return true;
  } catch (error) {
    console.error('[og] Entity metadata lookup failed:', error?.message || error);
    return false;
  }
}

async function renderLegacyPreview(share, req, res) {
  try {
    const path = share.route + '?post=' + encodeURIComponent(share.id);
    const ogUrl = `${OG_META_URL}?path=${encodeURIComponent(path)}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    const response = await fetch(ogUrl, {
      headers: { 'User-Agent': req.headers['user-agent'] || 'SEXY-LIVE-ROOM-Preview', Accept: 'text/html' },
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!response.ok) return false;
    let html = await response.text();
    if (!/property=["']og:title["']/i.test(html) || !hasPostSpecificOgImage(html)) return false;
    html = html.replace(/(<meta[^>]+property=["']og:url["'][^>]+content=["'])[^"']*(["'][^>]*>)/i, '$1' + share.shortUrl + '$3');
    html = html.replace(/(<link[^>]+rel=["']canonical["'][^>]+href=["'])[^"']*(["'][^>]*>)/i, '$1' + share.shortUrl + '$3');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
    res.setHeader('X-Served-By', 'slr-short-share-legacy');
    res.status(200).send(html);
    return true;
  } catch (error) {
    console.error('[og] Legacy preview lookup failed:', error?.message || error);
    return false;
  }
}

export default async function handler(req, res) {
  const ua = req.headers['user-agent'] || '';
  const isBot = BOT_PATTERN.test(ua);

  // Get the original request URL/path
  const reqUrl = req.url || '/';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'sexy-live-room.vercel.app';
  const protocol = req.headers['x-forwarded-proto'] || 'https';
  // Vercel rewrites may expose /api/og as req.url; recover the original
  // short path from the explicit rewrite query parameters when present.
  const query = req.query || {};
  const requestQuery = new URL(reqUrl, protocol + '://' + host).searchParams;
  const shareKind = query.shareKind || requestQuery.get('shareKind') || '';
  const shareId = query.shareId || requestQuery.get('shareId') || '';
  const profileId = query.profileId || requestQuery.get('profileId') || '';
  const sharedProfileId = query.sharedProfileId || requestQuery.get('sharedProfileId') || '';
  const sharePath = shareKind && shareId ? '/p/' + String(shareKind) + '/' + String(shareId) : reqUrl;
  const share = getShortShare(String(sharePath), host, protocol, shareKind, shareId);
  const embedId = query.embedId || requestQuery.get('embedId') || '';
  const embedMatch = embedId ? [String(embedId)] : new URL(reqUrl, protocol + '://' + host).pathname.match(/^\/embed\/v\/([^/]+)\/?$/);

  // Twitter/X player cards can load this dedicated inline video player.
  if (embedMatch) {
    const resolvedEmbedId = decodeURIComponent(embedMatch[1] || embedMatch[0]);
    const post = await fetchPublicPost(resolvedEmbedId);
    if (post) {
      const media = Array.isArray(post.media_urls) ? post.media_urls : [];
      const videoUrl = [post.media_url, ...media].find(url => typeof url === 'string' && /\.(mp4|m4v|mov|webm|avi|mkv|m3u8)(?:[?#]|$)/i.test(url));
      if (videoUrl && /^https:\/\//i.test(videoUrl)) {
        const poster = escapeHtml(post.thumbnail_url || '');
        const video = escapeHtml(videoUrl);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('X-Frame-Options', 'ALLOWALL');
        res.setHeader('Content-Security-Policy', "frame-ancestors *");
        res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
        return res.status(200).send(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;width:100%;height:100%;background:#000}video{width:100%;height:100%;object-fit:contain}</style></head><body><video controls autoplay playsinline poster="${poster}" src="${video}"></video></body></html>`);
      }
    }
    return serveReactSPA(res);
  }

  const serviceId = query.serviceId || requestQuery.get('serviceId') || '';
  if (serviceId) {
    const target = '/admin-services?service=' + encodeURIComponent(String(serviceId));
    const canonical = protocol + '://' + host + '/s/' + encodeURIComponent(String(serviceId));
    if (!isBot) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Location', target);
      return res.status(302).end();
    }
    // Use the same original metadata backend as the working Malaya/Video previews.
    // The newer Supabase project does not contain the app's content/live tables.
    if (await renderEntityMetadataPreview('admin_service', serviceId, target, canonical, req, res)) return;
    return serveSharePreview(req, res, canonical);
  }

  // Short links open the exact post for people, while crawlers receive
  // server-rendered Open Graph metadata for the same post.
  if (share) {
    if (!isBot) {
      // Do not try to read dist/index.html from a serverless function bundle.
      // Redirect the visitor to the real SPA route; Vercel serves /index.html
      // and its hashed JS/CSS assets as static files.
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Location', share.targetUrl);
      return res.status(302).end();
    }
    if (share.kind === 'l') {
      const target = '/live?opt=' + encodeURIComponent(share.id);
      // Resolve the actual live cover through the original app metadata source
      // first. The connected Supabase project has no live_options records.
      if (await renderEntityMetadataPreview('live', share.id, target, share.shortUrl, req, res)) return;
      const option = await fetchPublicLiveOption(share.id);
      if (option) return renderLivePreview(option, share, res);
      return serveSharePreview(req, res, share.shortUrl);
    }
    if (share.kind === 't') {
      const target = '/tiksexy?post=' + encodeURIComponent(share.id);
      // Use the same original metadata backend as Malaya and Video.
      if (await renderEntityMetadataPreview('tiksexy', share.id, target, share.shortUrl, req, res)) return;
      const tikSexyPost = await fetchPublicPost(share.id);
      if (tikSexyPost) return renderPostPreview(tikSexyPost, share, res);
      return serveSharePreview(req, res, share.shortUrl);
    }
    // Resolve Malaya and Video by their exact IDs through the original app
    // metadata backend before attempting the newer Supabase content tables.
    const entityType = share.kind === 'm' ? 'malaya' : 'video';
    const entityPath = share.route + '?post=' + encodeURIComponent(share.id);
    if (await renderEntityMetadataPreview(entityType, share.id, entityPath, share.shortUrl, req, res)) return;
    const post = await fetchPublicPost(share.id);
    if (post) return renderPostPreview(post, share, res);
    if (await renderLegacyPreview(share, req, res)) return;
    return serveSharePreview(req, res, share.shortUrl);
  }

  // Dedicated profile share route avoids rewriting /profile/:id back into
  // this handler (which caused a redirect loop for normal visitors).
  const resolvedProfileId = sharedProfileId || profileId;
  if (resolvedProfileId) {
    const target = '/profile/' + encodeURIComponent(String(resolvedProfileId)) + '?shared=1';
    const canonical = protocol + '://' + host + '/share/profile/' + encodeURIComponent(String(resolvedProfileId));
    if (!isBot) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Location', target);
      return res.status(302).end();
    }
    // Resolve profile metadata through the original app backend, matching
    // the same working metadata flow used by Malaya and Video.
    if (await renderEntityMetadataPreview('profile', resolvedProfileId, target, canonical, req, res)) return;
    return serveSharePreview(req, res, canonical);
  }


  if (isBot) {
    // New share links carry the post's public preview fields. Render them
    // directly so crawlers do not depend on a third-party metadata service.
    try {
      const shareParams = new URL(reqUrl, 'https://' + (req.headers.host || 'sexy-live-room.vercel.app')).searchParams;
      if (shareParams.has('og_title')) return serveSharePreview(req, res, reqUrl);
    } catch (e) {
      console.error('[og] Invalid share URL:', e?.message || e);
    }

    try {
      // Call og-meta edge function with the full path (including query params)
      const encodedPath = encodeURIComponent(reqUrl);
      const ogUrl = `${OG_META_URL}?path=${encodedPath}`;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);

      const r = await fetch(ogUrl, {
        headers: {
          'User-Agent': ua,
          'Accept': 'text/html',
          'x-forwarded-host': req.headers['x-forwarded-host'] || req.headers['host'] || 'sexy-live-room.vercel.app',
        },
        signal: controller.signal,
      });

      clearTimeout(timeout);

      if (r.ok) {
        const html = await r.text();
        if (html && /property=["']og:title["']/i.test(html) && /property=["']og:image["']/i.test(html)) {
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
          res.setHeader('X-Served-By', 'slr-bot-handler');
          return res.status(200).send(html);
        }
      }
    } catch (e) {
      console.error('[og] Bot handler error:', e?.message || e);
      // Fall through to serve SPA for bots if og-meta fails
    }
  }

  // If the metadata service is unavailable, crawlers still receive a useful
  // server-rendered preview from the metadata embedded in the shared URL.
  if (isBot) return serveSharePreview(req, res, reqUrl);

  // Regular visitors receive the SPA; its router opens the exact post.
  return serveReactSPA(res);
}
