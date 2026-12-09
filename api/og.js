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
  const canonicalUrl = new URL(requestUrl.pathname, protocol + '://' + host);
  for (const key of ['post', 'id']) {
    const value = params.get(key);
    if (value) canonicalUrl.searchParams.set(key, value);
  }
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
${safeImageTag ? `<meta property="og:image" content="${safeImageTag}"><meta property="og:image:secure_url" content="${safeImageTag}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">` : ''}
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

export default async function handler(req, res) {
  const ua = req.headers['user-agent'] || '';
  const isBot = BOT_PATTERN.test(ua);

  // Get the original request URL/path
  const reqUrl = req.url || '/';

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
