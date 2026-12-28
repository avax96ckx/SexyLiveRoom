export type BunnyResolvedLink = { mediaUrl: string; thumbnailUrl: string; source: 'bunny_stream' };

/** Accept Bunny Stream embed/play URLs, iframe snippets, and Bunny CDN HLS/MP4 URLs. */
export function resolveBunnyVideoLink(input: string, cdnHostname = ''): BunnyResolvedLink {
  let raw = String(input || '').trim().replace(/&amp;/gi, '&');
  const iframeSrc = raw.match(/<iframe\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i);
  if (iframeSrc?.[1]) raw = iframeSrc[1].trim();
  raw = raw.replace(/^["'<\s]+|[">\s]+$/g, '');
  let parsed: URL;
  try { parsed = new URL(raw); } catch { throw new Error('Bunny link si sahihi. Bandika URL kamili au iframe code ya Bunny Stream.'); }
  if (parsed.protocol !== 'https:') throw new Error('Bunny link lazima ianze na https://.');
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const parts = parsed.pathname.split('/').filter(Boolean).map(part => {
    try { return decodeURIComponent(part); } catch { return part; }
  });

  if (host === 'iframe.mediadelivery.net' || host === 'video.bunnycdn.com') {
    const embedIndex = parts.findIndex(part => ['embed', 'play'].includes(part.toLowerCase()));
    const libraryId = embedIndex >= 0 ? parts[embedIndex + 1] : '';
    const videoId = embedIndex >= 0 ? parts[embedIndex + 2] : '';
    const cdn = String(cdnHostname || '').trim().replace(/^https?:\/\//i, '').replace(/\/$/, '');
    if (!libraryId || !videoId) throw new Error('Bunny Embed/Play link haijakamilika. Tumia link yenye Library ID na Video ID.');
    if (!cdn || !/^[a-z0-9.-]+$/i.test(cdn) || !cdn.toLowerCase().endsWith('.b-cdn.net')) {
      throw new Error('Weka Bunny CDN Hostname sahihi kwenye Admin → Storage Settings ili kutengeneza video URL.');
    }
    const id = encodeURIComponent(videoId);
    return { mediaUrl: 'https://' + cdn + '/' + id + '/playlist.m3u8', thumbnailUrl: 'https://' + cdn + '/' + id + '/thumbnail.jpg', source: 'bunny_stream' };
  }

  if (host.endsWith('.b-cdn.net') && parts.length >= 2) {
    const last = parts[parts.length - 1];
    if (!/\.(m3u8|mp4)$/i.test(last)) throw new Error('Bunny CDN link lazima iwe playlist.m3u8 au video ya .mp4.');
    const mediaUrl = 'https://' + host + parsed.pathname;
    const folder = /\.(m3u8|mp4)$/i.test(last) ? parts.slice(0, -1).map(encodeURIComponent).join('/') : '';
    const thumbnailUrl = folder ? 'https://' + host + '/' + folder + '/thumbnail.jpg' : '';
    return { mediaUrl, thumbnailUrl, source: 'bunny_stream' };
  }
  throw new Error('Link haitambuliki. Tumia Bunny Embed/Play link, iframe code, au Bunny CDN link (.m3u8/.mp4).');
}
