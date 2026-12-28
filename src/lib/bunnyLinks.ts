export type BunnyResolvedLink = { mediaUrl: string; thumbnailUrl: string; source: 'bunny_stream' };

function cleanCdnHostname(value: string): string {
  const raw = String(value || '').trim().replace(/^https?:\/\//i, '').split('/')[0].replace(/\.$/, '');
  if (!raw) return '';
  let parsed: URL;
  try { parsed = new URL('https://' + raw); } catch { return ''; }
  const host = parsed.hostname.toLowerCase();
  // Bunny may use either its default *.b-cdn.net hostname or an Admin-configured custom CDN domain.
  return parsed.protocol === 'https:' && host.includes('.') && !host.startsWith('.') && !host.endsWith('.') && !parsed.port ? host : '';
}

/** Convert Bunny Stream URLs and iframe snippets to the HLS URL used by the native player. */
export function resolveBunnyVideoLink(input: string, cdnHostname = ''): BunnyResolvedLink {
  let raw = String(input || '').trim().replace(/&amp;/gi, '&');
  const iframeSrc = raw.match(/<iframe\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i);
  if (iframeSrc?.[1]) raw = iframeSrc[1].trim();
  raw = raw.replace(/^["'<\s]+|[">\s]+$/g, '');

  let parsed: URL;
  try { parsed = new URL(raw); } catch { throw new Error('Bunny link si sahihi. Bandika URL kamili inayoanza na https:// au iframe code ya Bunny.'); }
  if (parsed.protocol !== 'https:') throw new Error('Bunny link lazima ianze na https://.');
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const parts = parsed.pathname.split('/').filter(Boolean).map(part => {
    try { return decodeURIComponent(part); } catch { return part; }
  });

  // Bunny Embed/Play URL or Bunny dashboard video URL.
  let libraryId = '';
  let videoId = '';
  if (
    host === 'iframe.mediadelivery.net' ||
    host === 'player.mediadelivery.net' ||
    host === 'video.bunnycdn.com'
  ) {
    const embedIndex = parts.findIndex(part => ['embed', 'play'].includes(part.toLowerCase()));
    if (embedIndex >= 0) {
      libraryId = parts[embedIndex + 1] || '';
      videoId = parts[embedIndex + 2] || '';
    } else {
      const libraryIndex = parts.findIndex(part => part.toLowerCase() === 'library');
      const videosIndex = parts.findIndex(part => part.toLowerCase() === 'videos');
      if (libraryIndex >= 0 && videosIndex > libraryIndex) {
        libraryId = parts[libraryIndex + 1] || '';
        videoId = parts[videosIndex + 1] || '';
      }
    }
    if (!libraryId || !videoId) {
      throw new Error('Bunny URL haionyeshi Library ID na Video ID. Nakili Embed URL au Play URL kamili kutoka Bunny Stream.');
    }
    const cdn = cleanCdnHostname(cdnHostname);
    if (!cdn) throw new Error('Weka CDN Hostname ya Bunny kwenye Admin → Storage Settings (mfano vz-xxxxxx.b-cdn.net), kisha hifadhi.');
    const id = encodeURIComponent(videoId);
    return {
      mediaUrl: 'https://' + cdn + '/' + id + '/playlist.m3u8',
      thumbnailUrl: 'https://' + cdn + '/' + id + '/thumbnail.jpg',
      source: 'bunny_stream',
    };
  }

  // Bunny CDN direct link. Accept the default *.b-cdn.net hostname AND the exact
  // custom CDN hostname saved by Admin, including playlist, MP4, and video-ID paths.
  const configuredCdn = cleanCdnHostname(cdnHostname);
  if (host.endsWith('.b-cdn.net') || (configuredCdn && host === configuredCdn)) {
    if (!parts.length) throw new Error('Bunny CDN link haina Video ID au playlist.');
    const last = parts[parts.length - 1];
    let mediaPath = parsed.pathname;
    let videoFolder: string[];
    if (/\.(m3u8|mp4)$/i.test(last)) {
      videoFolder = parts.slice(0, -1);
      if (!videoFolder.length) throw new Error('Bunny CDN playlist haionyeshi Video ID kwenye folder.');
    } else if (parts.length === 1 || (parts.length === 2 && !/\.[a-z0-9]+$/i.test(last))) {
      videoFolder = parts;
      mediaPath = '/' + parts.map(encodeURIComponent).join('/') + '/playlist.m3u8';
    } else {
      throw new Error('Bunny CDN link lazima iwe playlist.m3u8, video .mp4, au link ya Video ID kwenye CDN.');
    }
    const folder = videoFolder.map(encodeURIComponent).join('/');
    return {
      mediaUrl: 'https://' + host + mediaPath + parsed.search,
      thumbnailUrl: 'https://' + host + '/' + folder + '/thumbnail.jpg',
      source: 'bunny_stream',
    };
  }

  throw new Error('Aina ya link haitambuliki. Tumia Bunny Embed/Play URL, iframe code, Bunny CDN playlist (.m3u8), MP4, au Video ID URL ya CDN.');
}
