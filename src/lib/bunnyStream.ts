import { supabase } from '@/lib/supabase';

export type VideoStorageDestination = 'supabase' | 'bunny';

export async function getVideoStorageDestination(): Promise<VideoStorageDestination> {
  try {
    const { data, error } = await supabase.from('app_settings').select('value').eq('key', 'video_storage_destination').maybeSingle();
    if (error) return 'supabase';
    return data?.value === 'bunny' ? 'bunny' : 'supabase';
  } catch { return 'supabase'; }
}

function encode64(value: string) {
  return btoa(unescape(encodeURIComponent(value)));
}

export async function uploadBunnyStreamVideo(
  file: File,
  title: string,
  onProgress: (percent: number) => void,
): Promise<{ mediaUrl: string; thumbnailUrl: string; embedUrl: string; videoId: string }> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Ingia tena kabla ya kupakia video.');
  const response = await fetch('/api/bunny', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'x-app-supabase-url': import.meta.env.VITE_SUPABASE_URL, 'x-app-supabase-key': import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY },
    body: JSON.stringify({ title: title || file.name }),
  });
  const info = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(info.error || 'Bunny Stream haijaanzisha upload.');
  if (!info.hlsUrl || !info.thumbnailUrl) throw new Error('CDN hostname haijasanidiwa kwenye Storage Settings.');

  await new Promise<void>((resolve, reject) => {
    const create = new XMLHttpRequest();
    create.open('POST', info.tusEndpoint);
    create.setRequestHeader('Tus-Resumable', '1.0.0');
    create.setRequestHeader('Upload-Length', String(file.size));
    create.setRequestHeader('Upload-Metadata', [
      'filename ' + encode64(file.name),
      'filetype ' + encode64(file.type || 'application/octet-stream'),
    ].join(','));
    create.setRequestHeader('AuthorizationSignature', info.authorizationSignature);
    create.setRequestHeader('AuthorizationExpire', String(info.authorizationExpire));
    create.setRequestHeader('VideoId', info.videoId);
    create.setRequestHeader('LibraryId', info.libraryId);
    create.onload = () => {
      if (create.status < 200 || create.status >= 300) return reject(new Error('Bunny TUS session imeshindwa (' + create.status + ').'));
      const location = create.getResponseHeader('Location');
      if (!location) return reject(new Error('Bunny haikurudisha upload URL.'));
      const uploadUrl = new URL(location, info.tusEndpoint).toString();
      const chunkSize = 5 * 1024 * 1024;
      let offset = 0;
      const sendChunk = () => {
        const chunk = file.slice(offset, Math.min(offset + chunkSize, file.size));
        const patch = new XMLHttpRequest();
        patch.open('PATCH', uploadUrl);
        patch.setRequestHeader('Tus-Resumable', '1.0.0');
        patch.setRequestHeader('Upload-Offset', String(offset));
        patch.setRequestHeader('Content-Type', 'application/offset+octet-stream');
        patch.setRequestHeader('AuthorizationSignature', info.authorizationSignature);
        patch.setRequestHeader('AuthorizationExpire', String(info.authorizationExpire));
        patch.setRequestHeader('VideoId', info.videoId);
        patch.setRequestHeader('LibraryId', info.libraryId);
        patch.upload.onprogress = event => {
          if (event.lengthComputable) onProgress(Math.min(99, (offset + event.loaded) / file.size * 100));
        };
        patch.onload = () => {
          if (patch.status !== 204 && patch.status !== 200) return reject(new Error('Bunny upload imesimama (' + patch.status + ').'));
          const next = Number(patch.getResponseHeader('Upload-Offset'));
          offset = Number.isFinite(next) && next > offset ? next : offset + chunk.size;
          onProgress(Math.min(99, offset / file.size * 100));
          if (offset >= file.size) { onProgress(100); resolve(); } else sendChunk();
        };
        patch.onerror = () => reject(new Error('Mtandao umekatika wakati wa kutuma video Bunny.'));
        patch.send(chunk);
      };
      sendChunk();
    };
    create.onerror = () => reject(new Error('Imeshindikana kuanzisha Bunny upload. Hakiki CORS/mtandao.'));
    create.send();
  });

  return { mediaUrl: info.hlsUrl, thumbnailUrl: info.thumbnailUrl, embedUrl: info.embedUrl, videoId: info.videoId };
}
