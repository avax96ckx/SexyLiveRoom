
import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { Download as DlType } from '@/types';
import { ArrowLeft, Download, Trash2, Play, Image, X, Clock, Grid3X3, Images, Video, CheckSquare, Square } from 'lucide-react';
import { toast } from 'sonner';
import { PlanPickerModal } from '@/pages/Services';
import { generateVideoThumbnail } from '@/lib/generateThumbnail';

// ─── Persistent, resumable download manager ───────────────────────────────────
type DownloadJob = {
  id: string; url: string; name: string; type: string; userId: string;
  thumbUrl?: string; loaded: number; total: number; status: 'downloading' | 'paused' | 'completed' | 'failed';
  updatedAt: number; autoResume?: boolean;
};
type ActiveDownload = {
  progress: number; name: string; controller: AbortController; speed?: number;
  remaining?: number; loaded?: number; total?: number; status: 'downloading' | 'paused'; autoResume?: boolean;
};

const DOWNLOAD_CHUNK_SIZE = 1024 * 1024;

// Bunny Stream stores the public playback URL as HLS (playlist.m3u8).
// HLS playlists are not a single video file, so the chunk downloader cannot
// resume them as byte ranges. Resolve Bunny playback URLs to an encoded MP4.
async function resolveDownloadSource(url: string, signal: AbortSignal): Promise<{ url: string; size?: number }> {
  if (!url.toLowerCase().includes('/playlist.m3u8')) return { url };
  const base = url.slice(0, url.toLowerCase().indexOf('/playlist.m3u8'));
  const resolutions = ['1080p', '720p', '480p', '360p', '240p'];
  for (const resolution of resolutions) {
    const candidate = base + '/play_' + resolution + '.mp4';
    try {
      const response = await fetch(candidate, { method: 'HEAD', signal, cache: 'no-store' });
      if (response.ok) {
        const size = Number(response.headers.get('content-length') || 0);
        return { url: candidate, size: size > 0 ? size : undefined };
      }
    } catch (error: any) {
      if (error?.name === 'AbortError') throw error;
    }
  }
  throw new Error('Bunny bado haijakamilisha MP4 ya video hii au CDN haijaruhusu download. Jaribu tena baada ya video kumaliza kuchakatwa.');
}
let currentDownloadUserId: string | null = null;

export const downloadManager = {
  activeDownloads: new Map<string, ActiveDownload>(),
  listeners: new Set<() => void>(),
  notify() { this.listeners.forEach(l => { try { l(); } catch {} }); },

  async startDownload(item: { id: string; url: string; name: string; type: string; userId: string; size?: number; thumbUrl?: string }) {
    if (this.activeDownloads.has(item.id)) return;
    currentDownloadUserId = item.userId;
    const saved = await getDownloadJob(item.id);
    const job: DownloadJob = saved || {
      ...item, loaded: 0, total: item.size || 0, status: 'downloading', updatedAt: Date.now(),
    };
    job.url = item.url || job.url;
    job.userId = item.userId || job.userId;
    job.name = item.name || job.name;
    job.type = item.type || job.type;
    job.thumbUrl = item.thumbUrl || job.thumbUrl;
    job.status = 'downloading';
    await saveDownloadJob(job);

    const controller = new AbortController();
    const active: ActiveDownload = {
      progress: job.total ? Math.round(job.loaded / job.total * 100) : 0,
      name: job.name, controller, loaded: job.loaded, total: job.total || undefined, status: 'downloading', autoResume: false,
    };
    this.activeDownloads.set(item.id, active);
    this.notify();

    await supabase.from('user_downloads').upsert({
      id: item.id, user_id: job.userId, content_url: job.url,
      content_name: job.name, content_type: job.type,
      file_size: job.total || item.size || 0, progress: active.progress, status: 'downloading',
      thumbnail_url: job.thumbUrl || null, created_at: new Date().toISOString(),
    }, { onConflict: 'id' });

    try {
      // IndexedDB chunks are the source of truth after a tab/browser crash.
      const existingChunks = await getDownloadChunks(item.id);
      let offset = existingChunks.reduce((sum, chunk) => sum + chunk.blob.size, 0);
      job.loaded = offset;
      const resolvedSource = await resolveDownloadSource(job.url, controller.signal);
      const sourceUrl = resolvedSource.url;
      if (resolvedSource.size) job.total = resolvedSource.size;
      let response = await fetch(sourceUrl, {
        signal: controller.signal,
        headers: offset > 0 ? { Range: `bytes=${offset}-` } : undefined,
        cache: 'no-store',
      });

      // If the storage/CDN does not honor Range, safely restart instead of corrupting the file.
      if (offset > 0 && response.status !== 206) {
        await clearDownloadChunks(item.id);
        offset = 0;
        job.loaded = 0;
        await saveDownloadJob(job);
        response = await fetch(sourceUrl, { signal: controller.signal, cache: 'no-store' });
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      if (!response.body) throw new Error('Browser haiwezi kusoma stream ya faili hii');

      const range = response.headers.get('content-range') || '';
      const rangeTotal = Number(range.split('/')[1]);
      const responseLength = Number(response.headers.get('content-length') || 0);
      const total = Number.isFinite(rangeTotal) && rangeTotal > 0
        ? rangeTotal : (response.status === 206 ? offset + responseLength : responseLength);
      if (total > 0) job.total = total;

      const reader = response.body.getReader();
      let lastTime = Date.now();
      let lastBytes = offset;
      let pending = new Uint8Array(0);
      let loaded = offset;
      let lastPersist = Date.now();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (controller.signal.aborted) throw new DOMException('Paused', 'AbortError');
        const merged = new Uint8Array(pending.length + value.length);
        merged.set(pending); merged.set(value, pending.length);
        let cursor = 0;
        while (merged.length - cursor >= DOWNLOAD_CHUNK_SIZE) {
          const part = merged.slice(cursor, cursor + DOWNLOAD_CHUNK_SIZE);
          await saveDownloadChunk(item.id, loaded, new Blob([part]));
          loaded += part.length;
          cursor += part.length;
        }
        pending = merged.slice(cursor);
        const now = Date.now();
        const elapsed = (now - lastTime) / 1000;
        const speed = elapsed >= 0.5 ? (loaded + pending.length - lastBytes) / elapsed : 0;
        const currentLoaded = loaded + pending.length;
        const pct = job.total ? Math.min(99, Math.round(currentLoaded / job.total * 100)) : 0;
        const entry = this.activeDownloads.get(item.id);
        if (entry) {
          entry.progress = pct; entry.loaded = currentLoaded; entry.total = job.total || undefined;
          if (speed > 0) {
            entry.speed = speed;
            entry.remaining = job.total && speed ? Math.max(0, (job.total - currentLoaded) / speed) : undefined;
          }
          this.notify();
        }
        if (elapsed >= 0.5) { lastTime = now; lastBytes = currentLoaded; }
        if (now - lastPersist > 1200) {
          job.loaded = currentLoaded; job.updatedAt = now; await saveDownloadJob(job);
          await supabase.from('user_downloads').update({
            progress: pct, file_size: job.total || currentLoaded, status: 'downloading',
          }).eq('id', item.id);
          lastPersist = now;
        }
      }

      if (pending.length) {
        await saveDownloadChunk(item.id, loaded, new Blob([pending]));
        loaded += pending.length;
      }
      job.loaded = loaded;
      job.total = job.total || loaded;
      job.updatedAt = Date.now();
      await saveDownloadJob(job);

      const chunks = await getDownloadChunks(item.id);
      const blob = new Blob(chunks.map(chunk => chunk.blob), {
        type: response.headers.get('content-type') || (job.type === 'video' ? 'video/mp4' : 'image/jpeg'),
      });
      if (job.total && blob.size !== job.total) throw new Error('Faili haijakamilika; unaweza kuendelea ku-download');
      let thumbUrl = job.thumbUrl || '';
      if (job.type === 'video') {
        try {
          let thumbBlob = await getFromIndexedDB(`${item.id}_thumb`);
          if (!thumbBlob) {
            const file = new File([blob], job.name || 'video.mp4', { type: blob.type || 'video/mp4' });
            thumbBlob = await generateVideoThumbnail(file);
            if (thumbBlob) await storeInIndexedDB(`${item.id}_thumb`, thumbBlob, `${job.name}_thumb`, 'image/jpeg');
          }
          if (thumbBlob) thumbUrl = `idb:${item.id}_thumb`;
        } catch (e) { console.warn('Video thumbnail generation skipped:', e); }
      }
      await storeInIndexedDB(item.id, blob, job.name, job.type);
      await clearDownloadChunks(item.id);
      job.status = 'completed'; job.loaded = blob.size; job.total = blob.size;
      await saveDownloadJob(job);
      await supabase.from('user_downloads').update({
        progress: 100, status: 'completed', file_size: blob.size,
        thumbnail_url: thumbUrl || null,
      }).eq('id', item.id);
      this.activeDownloads.delete(item.id);
      this.notify();
      toast.success(`✅ "${job.name}" imedownload!`);
      await supabase.from('notifications').insert({
        user_id: job.userId, title: '⬇️ Download Imekamilika!',
        message: `"${job.name}" imedownload na iko tayari kuchezwa offline.`, type: 'general',
      });
    } catch (err: any) {
      const paused = err?.name === 'AbortError' || !navigator.onLine;
      const savedChunks = await getDownloadChunks(item.id);
      const currentEntry = this.activeDownloads.get(item.id);
      // An immediate resume may already have started a newer request for this same file.
      if (currentEntry && currentEntry.controller !== controller) return;
      job.loaded = savedChunks.reduce((sum, chunk) => sum + chunk.blob.size, 0);
      job.status = paused ? 'paused' : 'failed';
      job.autoResume = paused ? !!currentEntry?.autoResume : false;
      job.updatedAt = Date.now();
      await saveDownloadJob(job);
      if (currentEntry?.controller === controller) this.activeDownloads.delete(item.id);
      this.notify();
      await supabase.from('user_downloads').update({
        status: paused ? 'paused' : 'failed',
        progress: job.total ? Math.floor(job.loaded / job.total * 100) : 0,
        file_size: job.total || job.loaded,
      }).eq('id', item.id);
      if (!paused) {
        console.error('Download error:', err);
        toast.error('Download imesimama. Bonyeza Endeleza kujaribu tena.');
      }
    }
  },

  pauseDownload(id: string, autoResume = false) {
    const entry = this.activeDownloads.get(id);
    if (!entry) return;
    entry.status = 'paused';
    entry.autoResume = autoResume;
    entry.controller.abort();
    this.notify();
  },

  resumeDownload(item: { id: string; url: string; name: string; type: string; userId: string; size?: number; thumbUrl?: string }) {
    if (!navigator.onLine) { toast.error('Washa data au Wi-Fi ili kuendelea.'); return; }
    const current = this.activeDownloads.get(item.id);
    if (current?.status === 'paused') {
      current.autoResume = false;
      current.controller.abort();
      this.activeDownloads.delete(item.id);
      this.notify();
    }
    void this.startDownload(item);
  },

  cancelDownload(id: string) {
    const dl = this.activeDownloads.get(id);
    if (dl) { dl.controller.abort(); this.activeDownloads.delete(id); this.notify(); }
    void clearDownloadChunks(id);
    void deleteDownloadJob(id);
  },

  async resumeSavedJobs(userId: string) {
    currentDownloadUserId = userId;
    if (!navigator.onLine) return;
    const jobs = await getAllDownloadJobs();
    for (const job of jobs) {
      const interrupted = job.status === 'downloading' && !this.activeDownloads.has(job.id);
      const wasNetworkPaused = job.status === 'paused' && job.autoResume;
      if (job.userId === userId && (interrupted || wasNetworkPaused)) {
        void this.startDownload({
          id: job.id, url: job.url, name: job.name, type: job.type,
          userId: job.userId, size: job.total, thumbUrl: job.thumbUrl,
        });
      }
    }
  },
};

// Resume automatically when connectivity returns while the app is open.
if (typeof window !== 'undefined') {
  window.addEventListener('offline', () => {
    downloadManager.activeDownloads.forEach((entry, id) => downloadManager.pauseDownload(id, true));
  });
  window.addEventListener('online', () => {
    if (currentDownloadUserId) void downloadManager.resumeSavedJobs(currentDownloadUserId);
  });
}

// ─── IndexedDB: files + durable download chunks/jobs ──────────────────────────
async function getDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('slr-downloads', 4);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('chunks')) db.createObjectStore('chunks', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('jobs')) db.createObjectStore('jobs', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveDownloadJob(job: DownloadJob) {
  const db = await getDB();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('jobs', 'readwrite');
    tx.objectStore('jobs').put(job);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
async function getDownloadJob(id: string): Promise<DownloadJob | null> {
  const db = await getDB();
  return new Promise(resolve => {
    const req = db.transaction('jobs', 'readonly').objectStore('jobs').get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => resolve(null);
  });
}
async function getAllDownloadJobs(): Promise<DownloadJob[]> {
  const db = await getDB();
  return new Promise(resolve => {
    const req = db.transaction('jobs', 'readonly').objectStore('jobs').getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => resolve([]);
  });
}
async function deleteDownloadJob(id: string) {
  const db = await getDB();
  db.transaction('jobs', 'readwrite').objectStore('jobs').delete(id);
}
async function saveDownloadChunk(id: string, start: number, blob: Blob) {
  const db = await getDB();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('chunks', 'readwrite');
    tx.objectStore('chunks').put({ key: `${id}:${String(start).padStart(16, '0')}`, id, start, blob });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
async function getDownloadChunks(id: string): Promise<Array<{ id: string; start: number; blob: Blob }>> {
  const db = await getDB();
  return new Promise(resolve => {
    const req = db.transaction('chunks', 'readonly').objectStore('chunks').getAll();
    req.onsuccess = () => resolve((req.result || []).filter((row: any) => row.id === id).sort((a: any, b: any) => a.start - b.start));
    req.onerror = () => resolve([]);
  });
}
async function clearDownloadChunks(id: string) {
  const db = await getDB();
  const rows = await getDownloadChunks(id);
  if (!rows.length) return;
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('chunks', 'readwrite');
    rows.forEach(row => tx.objectStore('chunks').delete(`${id}:${String(row.start).padStart(16, '0')}`));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function storeInIndexedDB(id: string, blob: Blob, name: string, type: string) {
  const db = await getDB();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').put({ id, blob, name, type, savedAt: Date.now() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getFromIndexedDB(id: string): Promise<Blob | null> {
  try {
    const db = await getDB();
    return new Promise((resolve) => {
      const tx = db.transaction('files', 'readonly');
      const req = tx.objectStore('files').get(id);
      req.onsuccess = () => resolve(req.result?.blob || null);
      req.onerror = () => resolve(null);
    });
  } catch { return null; }
}


async function deleteFromIndexedDB(id: string) {
  try {
    const db = await getDB();
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').delete(id);
    tx.objectStore('files').delete(`${id}_thumb`);
  } catch { }
}

function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

export async function triggerDownload(item: {
  id?: string; url: string; name: string; type: 'video' | 'image';
  userId: string; size?: number; thumbUrl?: string;
}) {
  const id = item.id || generateUUID();
  void downloadManager.startDownload({ ...item, id });
}

// Format file size
function formatSize(bytes: number) {
  if (!bytes || bytes === 0) return '';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// Format speed
function formatSpeed(bytesPerSec: number) {
  if (!bytesPerSec || bytesPerSec <= 0) return '';
  if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(0)} KB/s`;
  return `${(bytesPerSec / 1024 / 1024).toFixed(1)} MB/s`;
}

// Format remaining time
function formatRemaining(seconds: number) {
  if (!seconds || seconds <= 0 || !isFinite(seconds)) return '';
  if (seconds < 60) return `${Math.ceil(seconds)}s`;
  return `${Math.floor(seconds / 60)}m ${Math.ceil(seconds % 60)}s`;
}

// ─── In-Progress download card ─────────────────────────────────────────────────
function ActiveDownloadBar({ dl, progress, speed, remaining, loaded, total, paused, onPause, onResume, onCancel }: {
  dl: DlType; progress: number; speed?: number; remaining?: number; loaded?: number; total?: number;
  paused?: boolean; onPause: () => void; onResume: () => void; onCancel: () => void;
}) {
  return (
    <div className="bg-[#100812] border border-[#4b1450]/70 rounded-2xl overflow-hidden shadow-lg shadow-black/20">
      <div className="flex items-center gap-3 px-4 py-3">
        <div className="w-11 h-11 rounded-xl bg-[#28102c] flex items-center justify-center flex-shrink-0">
          {dl.content_type === 'video' ? <Video className="w-5 h-5 text-primary" /> : <Image className="w-5 h-5 text-blue-400" />}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-white text-sm font-semibold truncate">{dl.content_name || 'Faili'}</p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
            <span className={`text-xs font-bold ${paused ? 'text-yellow-400' : 'text-primary'}`}>{paused ? 'Imesitishwa' : `${Math.round(progress)}%`}</span>
            {loaded !== undefined && <span className="text-gray-400 text-xs">{formatSize(loaded)}{total ? ` / ${formatSize(total)}` : ''}</span>}
            {!paused && speed && speed > 100 && <span className="text-green-400 text-xs">{formatSpeed(speed)}</span>}
            {!paused && remaining && remaining > 0 && isFinite(remaining) && <span className="text-gray-500 text-xs">~{formatRemaining(remaining)}</span>}
          </div>
        </div>
        {paused ? (
          <button onClick={onResume} aria-label="Endeleza download" className="w-9 h-9 bg-green-500/20 rounded-xl flex items-center justify-center"><Play className="w-4 h-4 text-green-400 fill-green-400" /></button>
        ) : (
          <button onClick={onPause} aria-label="Sitisha download" className="w-9 h-9 bg-yellow-500/20 rounded-xl flex items-center justify-center"><span className="text-yellow-300 font-black">Ⅱ</span></button>
        )}
        <button onClick={onCancel} aria-label="Futa download" className="w-9 h-9 bg-red-500/15 rounded-xl flex items-center justify-center"><X className="w-4 h-4 text-red-400" /></button>
      </div>
      <div className="h-1.5 bg-[#241027]">
        <div className={`h-full transition-all duration-300 rounded-full ${paused ? 'bg-yellow-400' : 'gradient-pink'}`} style={{ width: `${Math.max(2, progress)}%` }} />
      </div>
    </div>
  );
}

// ─── Gallery grid item with select mode ────────────────────────────────────────
function GalleryItem({ dl, onPlay, onDelete, isSelectMode, isSelected, onToggleSelect, onEnterSelectMode }: {
  dl: DlType & { localThumb?: string };
  onPlay: (dl: DlType) => void;
  onDelete: (id: string) => void;
  isSelectMode: boolean;
  isSelected: boolean;
  onToggleSelect: (id: string) => void;
  onEnterSelectMode: (id: string) => void;
}) {
  const [thumb, setThumb] = useState<string | null>(dl.localThumb || null);
  const isVideo = dl.content_type === 'video';
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let alive = true;
    let objectUrl = '';
    const loadLocalThumb = async () => {
      const local = await getFromIndexedDB(isVideo ? `${dl.id}_thumb` : dl.id);
      if (local && alive) {
        objectUrl = URL.createObjectURL(local);
        setThumb(objectUrl);
      } else if (alive && dl.thumbnail_url && !dl.thumbnail_url.startsWith('idb:')) {
        setThumb(dl.thumbnail_url);
      }
    };
    if (!thumb) void loadLocalThumb();
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [dl.id, dl.thumbnail_url, isVideo]);

  const handleClick = () => {
    if (isSelectMode) {
      onToggleSelect(dl.id);
    } else {
      onPlay(dl);
    }
  };

  // Clicking checkbox icon directly enters select mode (even when not in select mode)
  const handleCheckboxClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isSelectMode) {
      onToggleSelect(dl.id);
    } else {
      onEnterSelectMode(dl.id);
    }
  };

  // Long press to enter select mode
  const handleTouchStart = () => {
    if (!isSelectMode) {
      longPressTimer.current = setTimeout(() => {
        onEnterSelectMode(dl.id);
      }, 600);
    }
  };
  const handleTouchEnd = () => {
    if (longPressTimer.current) { clearTimeout(longPressTimer.current); longPressTimer.current = null; }
  };

  return (
    <div className="min-w-0">
    <div className={`relative rounded-2xl overflow-hidden bg-[#0d0d0d] cursor-pointer transition-all shadow-md shadow-black/20 ${isSelected ? 'ring-2 ring-primary scale-[0.97]' : ''}`}
      style={{ aspectRatio: '0.75' }}
      onClick={handleClick}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}>
      {thumb ? (
        <img src={thumb} alt={dl.content_name || ''} className="w-full h-full object-cover object-top" loading="lazy" />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-[#1a0a1a]">
          {isVideo ? <Video className="w-8 h-8 text-gray-600" /> : <Image className="w-8 h-8 text-gray-600" />}
        </div>
      )}
      {isVideo && !isSelectMode && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/25">
          <div className="w-10 h-10 rounded-full bg-black/60 flex items-center justify-center">
            <Play className="w-5 h-5 text-white fill-white ml-0.5" />
          </div>
        </div>
      )}
      {dl.file_size > 0 && !isSelectMode && (
        <div className="absolute bottom-1 left-1 bg-black/70 text-white text-[9px] px-1.5 py-0.5 rounded-full">
          {formatSize(dl.file_size)}
        </div>
      )}
      {/* Checkbox icon - always visible in top-left corner, clicking it directly enters select mode */}
      <div
        className={`absolute top-1.5 left-1.5 w-7 h-7 rounded-full border-2 flex items-center justify-center transition-all z-20 active:scale-90
          ${isSelectMode
            ? (isSelected ? 'bg-primary border-primary shadow-lg shadow-primary/40' : 'bg-black/60 border-white/70')
            : 'bg-black/50 border-white/50 hover:border-primary hover:bg-primary/20'}`}
        onClick={handleCheckboxClick}
        title={isSelectMode ? (isSelected ? 'Ondoa' : 'Chagua') : 'Chagua kufuta'}>
        {isSelected
          ? <span className="text-white font-black text-xs">✓</span>
          : <span className="text-white/70 font-black text-[10px]">☐</span>}
      </div>
      {/* Type badge - right corner */}
      {!isSelectMode && (
        <div className={`absolute top-1 right-1 text-[9px] font-bold px-1.5 py-0.5 rounded-full ${isVideo ? 'bg-primary/80 text-white' : 'bg-blue-500/80 text-white'}`}>
          {isVideo ? '🎬' : '🖼️'}
        </div>
      )}
      {/* Select mode dim overlay */}
      {isSelectMode && !isSelected && (
        <div className="absolute inset-0 bg-black/30" />
      )}
      {isSelectMode && isSelected && (
        <div className="absolute inset-0 bg-primary/20" />
      )}
    </div>
    <div className="px-1 pt-1.5 pb-1">
      <p className="text-white text-[11px] font-semibold leading-snug line-clamp-2">{dl.content_name || (isVideo ? 'Video' : 'Picha')}</p>
      <p className="text-gray-500 text-[10px] mt-0.5">{isVideo ? 'Video ya offline' : 'Picha ya offline'}{dl.file_size > 0 ? ` · ${formatSize(dl.file_size)}` : ''}</p>
    </div>
    </div>
  );
}

// ─── Downloads Page ───────────────────────────────────────────────────────────
export default function Downloads() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const [downloads, setDownloads] = useState<DlType[]>([]);
  const [activeProgress, setActiveProgress] = useState<Map<string, { progress: number; speed?: number; remaining?: number; loaded?: number; total?: number }>>(new Map());
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'gallery' | 'downloading'>('gallery');
  const [galleryFilter, setGalleryFilter] = useState<'all' | 'video' | 'image'>('all');
  const [showPlanPicker, setShowPlanPicker] = useState(false);
  const [settings] = useState<any>({});
  const [lightboxImage, setLightboxImage] = useState<{ src: string; title: string } | null>(null);
  // Multi-select mode
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  // Save to device with save code
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [saveCode, setSaveCode] = useState('');
  const [saving, setSaving] = useState(false);

  const isPrivileged = profile?.is_vip || profile?.is_business || profile?.is_admin;

  // Add watermark to image blob using Canvas API
  async function addWatermarkToImage(blob: Blob): Promise<Blob> {
    return new Promise((resolve) => {
      const img = document.createElement('img');
      const url = URL.createObjectURL(blob);
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        // Semi-transparent watermark background
        const text = '💋SEXY LIVE ROOM💋';
        const fontSize = Math.max(20, Math.min(48, canvas.width / 14));
        ctx.font = `bold ${fontSize}px system-ui, -apple-system, sans-serif`;
        const textW = ctx.measureText(text).width;
        const padX = 16, padY = 10;
        const x = (canvas.width - textW) / 2;
        const y = canvas.height - fontSize - 20;
        // Background pill
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.beginPath();
        ctx.roundRect(x - padX, y - fontSize, textW + padX * 2, fontSize + padY * 2, 8);
        ctx.fill();
        // Text
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.fillText(text, x, y);
        URL.revokeObjectURL(url);
        canvas.toBlob(b => resolve(b || blob), 'image/jpeg', 0.92);
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(blob); };
      img.src = url;
    });
  }

  // Helper: download a blob/URL directly to device
  async function downloadBlobToDevice(url: string, filename: string) {
    try {
      // Try fetch+blob for proper download (works better on mobile)
      const resp = await fetch(url, { mode: 'cors' });
      if (resp.ok) {
        const blob = await resp.blob();
        const objUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objUrl; a.download = filename;
        document.body.appendChild(a); a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
        return;
      }
    } catch {}
    // Fallback: direct anchor click
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    a.target = '_blank';
    document.body.appendChild(a); a.click();
    document.body.removeChild(a);
  }

  async function saveSelectedToDevice() {
    setSaving(true);
    try {
      const selectedItems = galleryItems.filter(d => selectedIds.has(d.id));
      const isVipOrAdmin = (profile as any)?.is_vip || (profile as any)?.is_admin;
      const giftSaveCredits = user ? parseInt(localStorage.getItem(`gift_save_credits_${user.id}`) || '0') : 0;

      // Validate: require VIP/admin OR valid save code OR gift credits
      if (!isVipOrAdmin && giftSaveCredits < selectedItems.length && !saveCode.trim()) {
        toast.error('Weka Save Code au pata VIP membership!');
        setSaving(false);
        return;
      }

      // Validate save code against database (admin-created codes only)
      let sc: any = null;
      if (saveCode.trim()) {
        const { data: scData } = await supabase.from('save_codes').select('*').eq('code', saveCode.trim().toUpperCase()).eq('is_active', true).maybeSingle();
        if (!scData) { toast.error('Code si sahihi! Tumia code halisi kutoka kwa Admin.'); setSaving(false); return; }
        if (scData.expires_at && new Date(scData.expires_at) < new Date()) { toast.error('Code imeisha muda!'); setSaving(false); return; }
        if ((scData.use_count || 0) >= (scData.max_uses || 1)) { toast.error('Code imefika kikomo cha matumizi!'); setSaving(false); return; }
        if (selectedItems.length > scData.max_items) { toast.error(`Code inaruhusu vitu ${scData.max_items} tu. Umechagua ${selectedItems.length}.`); setSaving(false); return; }
        sc = scData;
      } else if (!isVipOrAdmin && giftSaveCredits < selectedItems.length) {
        toast.error('Salio la zawadi halitooshi! Weka save code.');
        setSaving(false);
        return;
      }

      // Save files using File System Access API (showSaveFilePicker) or fallback
      for (const dl of selectedItems) {
        const blob = await getFromIndexedDB(dl.id);
        const isVideo = dl.content_type === 'video';
        const ext = isVideo ? 'mp4' : 'jpg';
        const filename = (dl.content_name || (isVideo ? 'video' : 'image')) + '.' + ext;
        const sourceUrl = dl.content_url;

        // Apply watermark for non-VIP/non-admin/non-code users on images
        let finalBlob: Blob | null = blob;
        const hasCodeOrCredits = !!sc || giftSaveCredits > 0;
        if (!isVideo && !isVipOrAdmin && !hasCodeOrCredits) {
          if (finalBlob) {
            try { finalBlob = await addWatermarkToImage(finalBlob); } catch {}
          } else if (sourceUrl) {
            try { const r = await fetch(sourceUrl); if (r.ok) finalBlob = await addWatermarkToImage(await r.blob()); } catch {}
          }
        }

        try {
          // Try File System Access API (native file manager picker)
          if ('showSaveFilePicker' in window) {
            const fileHandle = await (window as any).showSaveFilePicker({
              suggestedName: filename,
              types: isVideo
                ? [{ description: 'Video', accept: { 'video/mp4': ['.mp4'], 'video/webm': ['.webm'] } }]
                : [{ description: 'Image', accept: { 'image/jpeg': ['.jpg', '.jpeg'], 'image/png': ['.png'] } }],
            });
            const data = finalBlob || (sourceUrl ? await (await fetch(sourceUrl)).blob() : null);
            if (data) {
              const writable = await fileHandle.createWritable();
              await writable.write(data);
              await writable.close();
            }
          } else if (finalBlob) {
            // Fallback: create object URL and trigger download
            const objUrl = URL.createObjectURL(finalBlob);
            const a = document.createElement('a');
            a.href = objUrl; a.download = filename;
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
          } else if (sourceUrl) {
            const a = document.createElement('a');
            a.href = sourceUrl; a.download = filename; a.target = '_blank';
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
          }
          await new Promise(r => setTimeout(r, 600));
        } catch (e: any) {
          if (e?.name === 'AbortError') continue; // User cancelled this file
          // Fallback to direct download
          if (finalBlob) {
            const objUrl = URL.createObjectURL(finalBlob);
            const a = document.createElement('a');
            a.href = objUrl; a.download = filename;
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
          }
        }
      }

      // Update save code usage
      if (sc && user) {
        const uses: any[] = sc.uses || [];
        const myUse = uses.find((u: any) => u.user_id === user.id);
        const newUses = myUse
          ? uses.map((u: any) => u.user_id === user.id ? { ...u, items_used: u.items_used + selectedItems.length } : u)
          : [...uses, { user_id: user.id, items_used: selectedItems.length, used_at: new Date().toISOString() }];
        // Increment use_count only if first time this user uses it
        const newUseCount = myUse ? sc.use_count : (sc.use_count || 0) + 1;
        await supabase.from('save_codes').update({ uses: newUses, use_count: newUseCount }).eq('id', sc.id);
      } else if (saveCode.trim() === '' && giftSaveCredits >= selectedItems.length && user) {
        const newCreds = Math.max(0, giftSaveCredits - selectedItems.length);
        try { localStorage.setItem(`gift_save_credits_${user.id}`, String(newCreds)); } catch {}
      }

      toast.success(`✅ Vitu ${selectedItems.length} vimehifadhiwa!`);
      setShowSaveModal(false); setSaveCode(''); setSelectedIds(new Set()); setIsSelectMode(false);
    } catch { toast.error('Hitilafu ya kuhifadhi'); }
    finally { setSaving(false); }
  }

  useEffect(() => {
    if (!user) { navigate('/login'); return; }
    if ('storage' in navigator && 'persist' in navigator.storage) {
      void navigator.storage.persist().catch(() => false);
    }
    fetchDownloads().then(() => { void downloadManager.resumeSavedJobs(user.id); });

    const listener = () => {
      const prog = new Map<string, any>();
      downloadManager.activeDownloads.forEach((v, k) => prog.set(k, {
        progress: v.progress, speed: v.speed, remaining: v.remaining,
        loaded: v.loaded, total: v.total, status: v.status,
      }));
      setActiveProgress(new Map(prog));
    };
    downloadManager.listeners.add(listener);
    const interval = setInterval(fetchDownloads, 4000);
    return () => { clearInterval(interval); downloadManager.listeners.delete(listener); };
  }, [user, navigate]); // Added navigate to dependencies

  async function fetchDownloads() {
    if (!user) return;
    let remoteRows: any[] = [];
    if (navigator.onLine) {
      const { data, error } = await supabase.from('user_downloads').select('*')
        .eq('user_id', user.id).order('created_at', { ascending: false });
      if (!error && data) remoteRows = data;
    }

    // Migrate older completed downloads into the per-user local index only when
    // their local file exists; never expose orphaned files from another account.
    let jobs = await getAllDownloadJobs();
    const knownJobIds = new Set(jobs.map(job => job.id));
    const legacyCompleted = remoteRows.filter(row => row.user_id === user.id &&
      row.status === 'completed' && !knownJobIds.has(row.id));
    await Promise.all(legacyCompleted.map(async row => {
      const localBlob = await getFromIndexedDB(row.id);
      if (!localBlob) return;
      const job: DownloadJob = {
        id: row.id, url: row.content_url || '', name: row.content_name || 'Faili',
        type: row.content_type || 'video', userId: user.id,
        thumbUrl: row.thumbnail_url || undefined, loaded: localBlob.size, total: localBlob.size,
        status: 'completed', updatedAt: new Date(row.created_at || Date.now()).getTime(),
      };
      await saveDownloadJob(job);
      jobs.push(job);
    }));

    // Keep a per-user local index so Gallery works without data/Wi-Fi.
    const localRows: any[] = jobs.filter(job => job.userId === user.id).map(job => ({
      id: job.id, user_id: job.userId, content_url: job.url, content_name: job.name,
      content_type: job.type, file_size: job.total || job.loaded, progress: job.status === 'completed' ? 100 :
        (job.total ? Math.floor(job.loaded / job.total * 100) : 0),
      status: job.status, thumbnail_url: job.thumbUrl || null,
      created_at: new Date(job.updatedAt).toISOString(),
    }));

    const merged = new Map<string, any>();
    remoteRows.forEach(row => merged.set(row.id, row));
    localRows.forEach(row => merged.set(row.id, { ...merged.get(row.id), ...row,
      content_url: row.content_url || merged.get(row.id)?.content_url,
    }));
    setDownloads(Array.from(merged.values()).sort((a, b) =>
      new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
    ) as DlType[]);
    setLoading(false);
  }

  async function deleteDownload(id: string) {
    downloadManager.cancelDownload(id);
    await deleteFromIndexedDB(id);
    await supabase.from('user_downloads').delete().eq('id', id);
    setDownloads(prev => prev.filter(d => d.id !== id));
  }

  async function deleteSelected() {
    const ids = Array.from(selectedIds);
    for (const id of ids) {
      downloadManager.cancelDownload(id);
      await deleteFromIndexedDB(id);
      await supabase.from('user_downloads').delete().eq('id', id);
    }
    setDownloads(prev => prev.filter(d => !selectedIds.has(d.id)));
    setSelectedIds(new Set());
    setIsSelectMode(false);
    setShowDeleteConfirm(false);
    toast.success(`✅ ${ids.length} faili zimefutwa!`);
  }

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  async function playItem(dl: DlType) {
    if (!isPrivileged) { setShowPlanPicker(true); return; }
    const blob = await getFromIndexedDB(dl.id);
    if (!blob) {
      toast.error('Faili hili halipo kwenye hifadhi ya simu. Pakua tena ukiwa na intaneti.');
      return;
    }
    const blobUrl = URL.createObjectURL(blob);
    if (dl.content_type === 'video') {
      navigate('/play', { state: { url: blobUrl, title: dl.content_name, offline: true } });
    } else {
      setLightboxImage({ src: blobUrl, title: dl.content_name || 'Picha' });
    }
  }

  const getProgress = (id: string) => activeProgress.get(id)?.progress ?? 0;
  const getProgressData = (id: string) => activeProgress.get(id) || {};
  const activeCount = downloadManager.activeDownloads.size;

  const inProgressDownloads = downloads.filter(d =>
    d.status === 'downloading' || d.status === 'paused' || d.status === 'failed' || downloadManager.activeDownloads.has(d.id)
  );
  const completedDownloads = downloads.filter(d =>
    d.status === 'completed' && !downloadManager.activeDownloads.has(d.id)
  );

  const galleryItems = completedDownloads.filter(d => {
    if (galleryFilter === 'video') return d.content_type === 'video';
    if (galleryFilter === 'image') return d.content_type === 'image';
    return true;
  });

  const videoCount = completedDownloads.filter(d => d.content_type === 'video').length;
  const imageCount = completedDownloads.filter(d => d.content_type === 'image').length;

  return (
    <div className="min-h-screen bg-background pb-20">
      <div className="top-bar px-4 py-3 sticky top-0 z-40">
        <div className="flex items-center gap-3">
          <button onClick={() => { if (isSelectMode) { setIsSelectMode(false); setSelectedIds(new Set()); } else navigate(-1); }} className="text-gray-400">
            <ArrowLeft className="w-6 h-6" />
          </button>
          <h1 className="text-white font-bold text-xl flex-1">⬇️ Downloads</h1>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 bg-[#1a0a1a] rounded-full px-2.5 py-1">
              <Video className="w-3.5 h-3.5 text-primary" />
              <span className="text-white text-xs font-bold">{videoCount}</span>
            </div>
            <div className="flex items-center gap-1 bg-[#1a0a1a] rounded-full px-2.5 py-1">
              <Images className="w-3.5 h-3.5 text-blue-400" />
              <span className="text-white text-xs font-bold">{imageCount}</span>
            </div>
            {activeCount > 0 && (
              <span className="bg-primary text-white text-xs font-black px-2 py-0.5 rounded-full animate-pulse">{activeCount}</span>
            )}
            {/* Select mode toggle */}
            {tab === 'gallery' && galleryItems.length > 0 && (
              <button onClick={() => { setIsSelectMode(!isSelectMode); setSelectedIds(new Set()); }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${isSelectMode ? 'gradient-pink text-white' : 'bg-[#1a0a1a] text-gray-400'}`}>
                {isSelectMode ? 'Ghairi' : 'Chagua'}
              </button>
            )}
          </div>
        </div>
        {/* Select mode action bar */}
        {isSelectMode && (
          <div className="flex items-center justify-between mt-2">
            <span className="text-gray-400 text-sm">{selectedIds.size} zilizochaguliwa</span>
            <div className="flex gap-2">
              <button onClick={() => setSelectedIds(new Set(galleryItems.map(d => d.id)))}
                className="text-primary text-sm font-semibold">Chagua Zote</button>
              {selectedIds.size > 0 && (
                <div className="flex gap-2">
                  <button onClick={() => setShowSaveModal(true)}
                    className="gradient-pink text-white text-sm font-bold px-3 py-1.5 rounded-xl flex items-center gap-1">
                    <Download className="w-3.5 h-3.5" /> Hifadhi ({selectedIds.size})
                  </button>
                  <button onClick={() => setShowDeleteConfirm(true)}
                    className="bg-red-600 text-white text-sm font-bold px-3 py-1.5 rounded-xl flex items-center gap-1">
                    <Trash2 className="w-3.5 h-3.5" /> Futa ({selectedIds.size})
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="px-4 pt-3 flex gap-2">
        <button onClick={() => setTab('gallery')}
          className={`flex-1 py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all ${tab === 'gallery' ? 'gradient-pink text-white' : 'bg-[#1a0a1a] text-gray-400'}`}>
          <Grid3X3 className="w-4 h-4" /> Gallery
          {completedDownloads.length > 0 && (
            <span className={`text-xs font-black px-1.5 py-0.5 rounded-full ${tab === 'gallery' ? 'bg-white/20 text-white' : 'bg-primary/20 text-primary'}`}>{completedDownloads.length}</span>
          )}
        </button>
        <button onClick={() => setTab('downloading')}
          className={`flex-1 py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all ${tab === 'downloading' ? 'gradient-pink text-white' : 'bg-[#1a0a1a] text-gray-400'}`}>
          <Clock className="w-4 h-4" /> Zinadownload
          {inProgressDownloads.length > 0 && (
            <span className={`text-xs font-black px-1.5 py-0.5 rounded-full ${tab === 'downloading' ? 'bg-white/20 text-white' : 'bg-yellow-500/20 text-yellow-400'}`}>{inProgressDownloads.length}</span>
          )}
        </button>
      </div>

      <div className="max-w-5xl mx-auto">
        {/* GALLERY TAB */}
        {tab === 'gallery' && (
          <div className="px-4 pt-3">
            <div className="flex gap-2 mb-4">
              {([
                { key: 'all', label: `Zote (${completedDownloads.length})`, icon: Grid3X3 },
                { key: 'video', label: `Video (${videoCount})`, icon: Video },
                { key: 'image', label: `Picha (${imageCount})`, icon: Images },
              ] as const).map(f => (
                <button key={f.key} onClick={() => setGalleryFilter(f.key)}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all ${galleryFilter === f.key ? 'gradient-pink text-white' : 'bg-[#1a0a1a] text-gray-400'}`}>
                  <f.icon className="w-3.5 h-3.5" />
                  {f.label}
                </button>
              ))}
            </div>

            {loading ? (
              <div className="flex justify-center py-12">
                <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              </div>
            ) : galleryItems.length === 0 ? (
              <div className="text-center py-16 text-gray-500">
                <Grid3X3 className="w-16 h-16 mx-auto mb-4 opacity-20 text-primary" />
                <p className="font-semibold text-lg">Gallery tupu</p>
                <p className="text-xs text-gray-600 mt-2">Downloads zitaonekana hapa kama gallery</p>
                <button onClick={() => navigate('/')} className="btn-primary text-sm px-6 mt-4">Rudi Nyumbani</button>
              </div>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-2">
                {galleryItems.map(dl => (
                  <GalleryItem
                    key={dl.id}
                    dl={dl as any}
                    onPlay={playItem}
                    onDelete={deleteDownload}
                    isSelectMode={isSelectMode}
                    isSelected={selectedIds.has(dl.id)}
                    onToggleSelect={toggleSelect}
                    onEnterSelectMode={(id) => {
                      setIsSelectMode(true);
                      setSelectedIds(new Set([id]));
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* DOWNLOADING TAB */}
        {tab === 'downloading' && (
          <div className="px-4 pt-3 space-y-2">
            {loading ? (
              <div className="flex justify-center py-12">
                <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              </div>
            ) : inProgressDownloads.length === 0 ? (
              <div className="text-center py-16 text-gray-500">
                <Clock className="w-16 h-16 mx-auto mb-4 opacity-20" />
                <p className="font-semibold">Hakuna downloads zinazoendelea</p>
                <p className="text-xs text-gray-600 mt-2">Bonyeza ⬇️ kwenye video au picha yoyote kuanza</p>
                <button onClick={() => navigate('/')} className="btn-primary text-sm px-6 mt-4">Rudi Nyumbani</button>
              </div>
            ) : (
              inProgressDownloads.map(dl => {
                const active = downloadManager.activeDownloads.has(dl.id);
                const pd = getProgressData(dl.id) as any;
                const paused = pd.status === 'paused' || dl.status === 'paused' || (!active && dl.status === 'failed');

                if (active || paused) {
                  return (
                    <ActiveDownloadBar
                      key={dl.id} dl={dl}
                      progress={pd.progress ?? dl.progress ?? 0}
                      speed={pd.speed} remaining={pd.remaining}
                      loaded={pd.loaded ?? (dl.file_size ? dl.file_size * ((dl.progress || 0) / 100) : 0)}
                      total={pd.total ?? dl.file_size}
                      paused={paused}
                      onPause={() => downloadManager.pauseDownload(dl.id)}
                      onResume={() => user && downloadManager.resumeDownload({
                        id: dl.id, url: dl.content_url, name: dl.content_name || 'file',
                        type: dl.content_type, userId: user.id, size: dl.file_size, thumbUrl: dl.thumbnail_url || undefined,
                      })}
                      onCancel={() => deleteDownload(dl.id)}
                    />
                  );
                }

                return (
                  <div key={dl.id} className="content-box p-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-green-500/20 flex items-center justify-center flex-shrink-0">
                        <span className="text-xl">⚠️</span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-white font-semibold text-sm truncate">{dl.content_name}</p>
                        <p className="text-green-400 text-xs">✓ Hifadhi Gallery</p>
                      </div>
                      <button onClick={() => deleteDownload(dl.id)} className="w-8 h-8 bg-red-500/20 rounded-lg flex items-center justify-center">
                        <Trash2 className="w-4 h-4 text-red-400" />
                      </button>
                    </div>
                    <button onClick={() => {
                      if (dl.content_url && user) triggerDownload({ id: dl.id, url: dl.content_url, name: dl.content_name || 'file', type: dl.content_type as any, userId: user.id });
                    }} className="w-full gradient-pink text-white font-semibold py-2 rounded-xl text-xs mt-3">
                      🔄 Jaribu Tena
                    </button>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Save to device modal */}
      {showSaveModal && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-[#0d0d0d] border border-[#3d0b3d] rounded-2xl p-6 w-full max-w-sm">
            <h3 className="text-white font-bold text-lg mb-2">💾 Hifadhi kwenye Simu</h3>
            <p className="text-gray-400 text-sm mb-4">Hifadhi vitu {selectedIds.size} kwenye simu yako moja kwa moja.</p>
            {user && parseInt(localStorage.getItem(`gift_save_credits_${user.id}`) || '0') > 0 ? (
              <div className="bg-green-500/10 border border-green-500/20 rounded-xl p-3 mb-3">
                <p className="text-green-400 text-sm font-semibold">🎁 Gift Credits: {localStorage.getItem(`gift_save_credits_${user.id}`)} zilizobaki</p>
                <p className="text-gray-400 text-xs mt-1">Bonyeza Hifadhi Sasa bila code</p>
              </div>
            ) : (
              <input value={saveCode} onChange={e => setSaveCode(e.target.value.toUpperCase())} placeholder="Mfano: SAVE1234" className="input-field text-center font-mono text-lg tracking-widest mb-3" autoCapitalize="characters" />
            )}
            <div className="flex gap-3">
              <button onClick={() => { setShowSaveModal(false); setSaveCode(''); }} className="flex-1 py-3 rounded-xl border border-gray-600 text-gray-400 font-semibold">Ghairi</button>
              <button onClick={saveSelectedToDevice} disabled={saving} className="flex-1 py-3 rounded-xl gradient-pink text-white font-black disabled:opacity-40">
                {saving ? 'Inafanya...' : '💾 Hifadhi Sasa'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showPlanPicker && (
        <PlanPickerModal onClose={() => setShowPlanPicker(false)} settings={settings} onSuccess={() => setShowPlanPicker(false)} />
      )}

      {/* Image lightbox */}
      {lightboxImage && (
        <div className="fixed inset-0 z-[200] bg-black flex items-center justify-center" onClick={() => setLightboxImage(null)}>
          <button className="absolute top-4 right-4 w-10 h-10 rounded-full bg-black/60 flex items-center justify-center z-10" onClick={() => setLightboxImage(null)}>
            <X className="w-5 h-5 text-white" />
          </button>
          <img src={lightboxImage.src} alt={lightboxImage.title} className="max-w-full max-h-full object-contain" onClick={e => e.stopPropagation()} />
        </div>
      )}

      {/* Bulk delete confirm */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-[#0d0d0d] border border-[#3d0b3d] rounded-2xl p-6 w-full max-w-sm text-center">
            <Trash2 className="w-12 h-12 text-red-400 mx-auto mb-3" />
            <h3 className="text-white font-bold text-lg mb-2">Futa {selectedIds.size} faili?</h3>
            <p className="text-gray-400 text-sm mb-6">Mabadiliko hayabadilishwi. Faili zitafutwa kabisa.</p>
            <div className="flex gap-3">
              <button onClick={() => setShowDeleteConfirm(false)} className="flex-1 py-3 rounded-xl border border-gray-600 text-gray-400 font-semibold">Ghairi</button>
              <button onClick={deleteSelected} className="flex-1 py-3 rounded-xl bg-red-600 text-white font-black">Futa</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
