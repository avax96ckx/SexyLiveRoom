import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
// Prefer the modern Supabase publishable key; retain legacy anon-key compatibility.
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  console.error('❌ MISSING ENV VARS: VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY / VITE_SUPABASE_ANON_KEY not set!');
}

console.log('✅ Supabase init:', supabaseUrl?.substring(0, 30));

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    flowType: 'pkce',
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storage: typeof window !== 'undefined' ? window.localStorage : undefined,
  },
});

// Resolve the actual Supabase project even when app API traffic uses an
// OnSpace backend hostname. Storage requests must use the project's own host.
function getSupabaseProjectRef(): string {
  // Prefer the project ref embedded in a legacy Supabase JWT anon key.
  // VITE_SUPABASE_URL may point at an OnSpace proxy hostname, which is not
  // necessarily the actual Supabase Storage project host.
  let projectRef = '';
  try {
    const payload = supabaseAnonKey.split('.')[1];
    if (payload) {
      const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
      const decoded = JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')));
      if (typeof decoded.ref === 'string') projectRef = decoded.ref;
    }
  } catch {}

  // If the configured key is a modern sb_publishable key, fall back to URL.
  if (!projectRef) {
    try {
      const host = new URL(supabaseUrl).hostname;
      projectRef = host.match(/^([a-z0-9-]+)\.supabase\.co$/i)?.[1] || '';
    } catch {}
  }

  // Support OnSpace backend hostnames only as the final fallback.
  if (!projectRef) {
    try {
      const host = new URL(supabaseUrl).hostname;
      projectRef = host.match(/^([a-z0-9-]+)\.backend\.onspace\.ai$/i)?.[1] || '';
    } catch {}
  }

  if (!projectRef || !/^[a-z0-9-]+$/i.test(projectRef)) {
    throw new Error('Imeshindwa kutambua Supabase project ref. Hakiki VITE_SUPABASE_URL na VITE_SUPABASE_ANON_KEY.');
  }
  return projectRef;
}

export function getSupabaseStorageApiBaseUrl(): string {
  return 'https://' + getSupabaseProjectRef() + '.supabase.co/storage/v1';
}

export type DeviceManagementRpcName =
  | 'register_my_device'
  | 'list_my_devices'
  | 'remove_my_device'
  | 'set_my_device_blocked'
  | 'check_my_device_session';

/**
 * Device-management RPCs use the project's canonical Supabase REST endpoint.
 * The normal app client may use an OnSpace proxy URL whose PostgREST schema
 * cache can lag behind the actual Supabase project's schema cache.
 */
export async function deviceManagementRpc<T = any>(
  functionName: DeviceManagementRpcName,
  args: Record<string, unknown> = {},
): Promise<{ data: T | null; error: { code?: string; message: string; details?: string; hint?: string } | null }> {
  try {
    const { data: authData, error: authError } = await supabase.auth.getSession();
    if (authError) {
      return { data: null, error: { code: 'SESSION_ERROR', message: authError.message } };
    }
    const accessToken = authData.session?.access_token;
    if (!accessToken) {
      return { data: null, error: { code: 'NO_SESSION', message: 'Hakuna session hai ya tokeni ya kuingia. Ingia tena.' } };
    }

    const endpoint = 'https://' + getSupabaseProjectRef() + '.supabase.co/rest/v1/rpc/' + functionName;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        apikey: supabaseAnonKey,
        Authorization: 'Bearer ' + accessToken,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(args),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      return {
        data: null,
        error: {
          code: payload?.code || 'HTTP_' + response.status,
          message: payload?.message || payload?.error || response.statusText || 'Ombi la vifaa limeshindwa.',
          details: payload?.details,
          hint: payload?.hint,
        },
      };
    }
    return { data: payload as T, error: null };
  } catch (error: any) {
    return {
      data: null,
      error: { code: 'DEVICE_RPC_NETWORK_ERROR', message: error?.message || 'Imeshindikana kuwasiliana na Supabase.' },
    };
  }
}

export async function createPaymentProofSignedUrl(path: string, expiresIn = 3600): Promise<string> {
  if (!path) throw new Error('Njia ya picha ya uthibitisho haipo.');
  const { data: { session } } = await supabase.auth.getSession();
  const accessToken = session?.access_token;
  if (!accessToken) throw new Error('Ingia tena ili kuona picha ya uthibitisho.');

  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  const response = await fetch(getSupabaseStorageApiBaseUrl() + '/object/sign/payment-proofs/' + encodedPath, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + accessToken,
      apikey: supabaseAnonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ expiresIn }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(result.message || result.error || 'Imeshindikana kufungua picha ya uthibitisho (HTTP ' + response.status + ').');
  }
  const signedURL = result.signedURL || result.signedUrl;
  if (!signedURL) throw new Error('Supabase haikurudisha signed URL ya picha.');
  return /^https?:\/\//i.test(signedURL)
    ? signedURL
    : getSupabaseStorageApiBaseUrl() + (signedURL.startsWith('/') ? signedURL : '/' + signedURL);
}

// ─── Admin config ───────────────────────────────────────────────────────────
export const ADMIN_PHONE_CLEAN = '255655299602';
export const ADMIN_GOOGLE_EMAIL = 'railaty68@gmail.com';

export function isAdminPhone(phone: string): boolean {
  const c = phone.replace(/\D/g, '');
  return c === '255655299602' || c === '0655299602' || c === '655299602';
}

export function isAdminEmail(email: string): boolean {
  return !!email && email.toLowerCase().trim() === ADMIN_GOOGLE_EMAIL.toLowerCase();
}

// ─── Phone → email helpers ───────────────────────────────────────────────────
export function normalizePhone(phone: string): string {
  const c = phone.replace(/\D/g, '');
  if (c.startsWith('255') && c.length === 12) return c;
  if (c.startsWith('0') && c.length === 10) return '255' + c.slice(1);
  if ((c.startsWith('6') || c.startsWith('7')) && c.length === 9) return '255' + c;
  return c;
}

export function phoneToEmail(phone: string): string {
  return `${normalizePhone(phone)}@slr.app`;
}

export function getAllPhoneEmails(phone: string): string[] {
  const c = phone.replace(/\D/g, '');
  const emails = new Set<string>();
  const normalized = normalizePhone(phone);
  emails.add(`${normalized}@slr.app`);
  if (c.startsWith('0') && c.length === 10) {
    emails.add(`255${c.slice(1)}@slr.app`);
    emails.add(`${c}@slr.app`);
  }
  if (c.startsWith('255') && c.length === 12) {
    emails.add(`0${c.slice(3)}@slr.app`);
    emails.add(`${c}@slr.app`);
  }
  if ((c.startsWith('6') || c.startsWith('7')) && c.length === 9) {
    emails.add(`255${c}@slr.app`);
    emails.add(`0${c}@slr.app`);
  }
  emails.add(`${c}@slr.app`);
  return Array.from(emails).filter(Boolean);
}

// ─── Global upload session tracker ─────────────────────────────────────────
export const globalUploadTracker = {
  speedMap: new Map<string, { lastBytes: number; lastTime: number; speed: number }>(),
  getSpeed(sessionId: string): number { return this.speedMap.get(sessionId)?.speed || 0; },

  // ── Upload Queue ──────────────────────────────────────────────────────────
  MAX_CONCURRENT: 2,
  queue: [] as Array<{
    sessionId: string;
    bucket: string;
    path: string;
    file: File;
    onProgress: (pct: number) => void;
    contentType: string;
    resolve: (url: string) => void;
    reject: (err: Error) => void;
  }>,
  activeCount: 0,

  // Get queue position (1-based) or 0 if currently uploading
  getQueuePosition(sessionId: string): number {
    const idx = this.queue.findIndex(q => q.sessionId === sessionId);
    return idx >= 0 ? idx + 1 : 0;
  },

  // Called after an upload finishes (success or fail) to drain the queue
  _drainQueue() {
    this.activeCount = Math.max(0, this.activeCount - 1);
    this._startNext();
  },

  _startNext() {
    while (this.activeCount < this.MAX_CONCURRENT && this.queue.length > 0) {
      const item = this.queue.shift()!;
      const s = this.sessions.get(item.sessionId);
      if (!s || s.cancelled) {
        item.reject(new Error("Upload cancelled"));
        continue;
      }
      if (s.paused) {
        this.queue.push(item);
        break;
      }
      this.activeCount++;
      this.notify();
      s.resumeInfo = { bucket: item.bucket, path: item.path, file: item.file, onProgress: item.onProgress, contentType: item.contentType };
      _xhrUpload(item.bucket, item.path, item.file, item.onProgress, item.sessionId, item.contentType)
        .then(url => { item.resolve(url); this._drainQueue(); })
        .catch(err => { item.reject(err); this._drainQueue(); });
    }
  },

  // Enqueue an upload — returns a promise that resolves with the public URL
  enqueue(bucket: string, path: string, file: File, onProgress: (pct: number) => void, sessionId: string, contentType: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const s = this.sessions.get(sessionId);
      if (s) s.resumeInfo = { bucket, path, file, onProgress, contentType };
      if (this.activeCount < this.MAX_CONCURRENT) {
        this.activeCount++;
        this.notify();
        _xhrUpload(bucket, path, file, onProgress, sessionId, contentType)
          .then(url => { resolve(url); this._drainQueue(); })
          .catch(err => { reject(err); this._drainQueue(); });
      } else {
        this.queue.push({ sessionId, bucket, path, file, onProgress, contentType, resolve, reject });
        this.notify();
      }
    });
  },

  sessions: new Map<string, {
    sessionId: string;
    fileName: string;
    fileSize: number;
    progress: number;
    uploadedBytes: number;
    section: string;
    userId: string;
    username: string;
    contentType: string;
    startedAt: number;
    cancelled: boolean;
    paused: boolean;
    abortController: AbortController | null;
    // Stored so we can restart after resume
    resumeInfo: { bucket: string; path: string; file: File; onProgress: (pct: number) => void; contentType: string } | null;
  }>(),

  // Active XHR references — used to abort on pause
  xhrMap: new Map<string, XMLHttpRequest>(),
  progressPersistAt: new Map<string, number>(),

  listeners: new Set<() => void>(),
  recovered: [] as Array<{
    id: string; file_name: string; file_size: number; section: string; content_type: string;
    status: string; progress: number; uploaded_bytes: number; bucket_name: string | null;
    object_path: string | null; file_last_modified: number | null; created_at: string;
  }>,
  notify() { this.listeners.forEach(l => { try { l(); } catch {} }); },

  async loadRecoveries(userId: string) {
    if (!userId) { this.recovered = []; this.notify(); return; }
    const { data, error } = await supabase.from("upload_sessions")
      .select("id,file_name,file_size,section,content_type,status,progress,uploaded_bytes,bucket_name,object_path,file_last_modified,created_at")
      .eq("user_id", userId)
      .in("status", ["uploading", "paused", "failed"])
      .not("bucket_name", "is", null)
      .not("object_path", "is", null)
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) { console.warn("[Upload recovery] Could not load sessions:", error.message); return; }
    this.recovered = (data || []) as typeof this.recovered;
    this.notify();
  },

  async resumeRecovered(sessionId: string, file: File): Promise<string> {
    const item = this.recovered.find(entry => entry.id === sessionId);
    if (!item || !item.bucket_name || !item.object_path) throw new Error("Taarifa za upload hazijapatikana.");
    if (file.name !== item.file_name || file.size !== Number(item.file_size) ||
        (item.file_last_modified != null && file.lastModified !== Number(item.file_last_modified))) {
      throw new Error("Faili ulilochagua halilingani na faili la awali. Chagua faili lilelile bila kulibadilisha.");
    }
    const { data: { user } } = await supabase.auth.getUser();
    if (!user?.id) throw new Error("Ingia tena kabla ya kurejesha upload.");
    const session = {
      sessionId, fileName: item.file_name, fileSize: Number(item.file_size), progress: Number(item.progress || 0),
      uploadedBytes: Number(item.uploaded_bytes || 0), section: item.section, userId: user.id, username: "", contentType: item.content_type,
      startedAt: Date.now(), cancelled: false, paused: false, abortController: new AbortController(), resumeInfo: null,
    };
    this.sessions.set(sessionId, session);
    this.notify();
    await supabase.from("upload_sessions").update({ status: "uploading" }).eq("id", sessionId).eq("user_id", user.id);
    try {
      const url = await this.enqueue(item.bucket_name, item.object_path, file, (pct) => {
        this.updateProgress(sessionId, pct, Math.round(file.size * pct / 100));
      }, sessionId, item.content_type || file.type || "application/octet-stream");
      this.complete(sessionId, url);
      this.recovered = this.recovered.filter(entry => entry.id !== sessionId);
      this.notify();
      return url;
    } catch (error) {
      this.fail(sessionId);
      await this.loadRecoveries(user.id);
      throw error;
    }
  },

  register(sessionId: string, info: { fileName: string; fileSize: number; section: string; userId: string; username: string; contentType: string }) {
    this.sessions.set(sessionId, {
      sessionId, ...info,
      progress: 0, uploadedBytes: 0, startedAt: Date.now(),
      cancelled: false, paused: false,
      abortController: new AbortController(),
      resumeInfo: null,
    });
    this.notify();
    void Promise.resolve(supabase.from('upload_sessions').insert({
      id: sessionId, user_id: info.userId || null, username: info.username || null,
      file_name: info.fileName, file_size: info.fileSize, section: info.section,
      content_type: info.contentType, status: 'uploading', progress: 0,
    })).catch(() => {});
  },

  updateProgress(sessionId: string, pct: number, uploadedBytes?: number) {
    const s = this.sessions.get(sessionId);
    if (s) {
      s.progress = Math.max(0, Math.min(100, pct));
      const now = Date.now();
      const loaded = Math.max(0, Math.min(s.fileSize, uploadedBytes ?? Math.round(s.fileSize * pct / 100)));
      s.uploadedBytes = loaded;
      const prev = this.speedMap.get(sessionId);
      if (prev && now - prev.lastTime >= 500) {
        const deltaBytes = loaded - prev.lastBytes;
        const deltaSec = (now - prev.lastTime) / 1000;
        const speed = deltaSec > 0 ? deltaBytes / deltaSec : 0;
        this.speedMap.set(sessionId, { lastBytes: loaded, lastTime: now, speed });
      } else if (!prev) {
        this.speedMap.set(sessionId, { lastBytes: loaded, lastTime: now, speed: 0 });
      }
      this.notify();
    }
    // Keep the UI responsive: progress events can fire many times per second.
    // Persist at most once per 1.2s, but always save the final 100% state.
    const now = Date.now();
    const lastPersist = this.progressPersistAt.get(sessionId) || 0;
    if (pct >= 100 || now - lastPersist >= 1200) {
      this.progressPersistAt.set(sessionId, now);
      void Promise.resolve(supabase.from('upload_sessions').update({
        progress: pct, uploaded_bytes: uploadedBytes ?? 0,
        status: pct >= 100 ? 'completed' : 'uploading',
        completed_at: pct >= 100 ? new Date().toISOString() : null,
      }).eq('id', sessionId)).catch(() => {});
    }
  },

  complete(sessionId: string, mediaUrl?: string, contentPostId?: string) {
    const s = this.sessions.get(sessionId);
    if (s) { s.progress = 100; this.notify(); }
    void Promise.resolve(supabase.from('upload_sessions').update({
      progress: 100, status: 'completed', media_url: mediaUrl || null,
      content_post_id: contentPostId || null, completed_at: new Date().toISOString(),
    }).eq('id', sessionId)).catch(() => {});
    setTimeout(() => { this.sessions.delete(sessionId); this.xhrMap.delete(sessionId); this.notify(); }, 2000);
  },

  cancel(sessionId: string) {
    const s = this.sessions.get(sessionId);
    if (s) {
      s.cancelled = true;
      s.abortController?.abort();
      this.xhrMap.get(sessionId)?.abort();
      this.sessions.delete(sessionId);
      this.speedMap.delete(sessionId);
      this.progressPersistAt.delete(sessionId);
      this.xhrMap.delete(sessionId);
      // Reject a queued promise as well; otherwise callers can wait forever.
      const queued = this.queue.filter(q => q.sessionId === sessionId);
      this.queue = this.queue.filter(q => q.sessionId !== sessionId);
      queued.forEach(item => item.reject(new Error("Upload cancelled")));
      this.notify();
    }
    void Promise.resolve(supabase.from('upload_sessions').update({ status: 'cancelled', completed_at: new Date().toISOString() })
      .eq('id', sessionId)).catch(() => {});
  },

  pause(sessionId: string) {
    const s = this.sessions.get(sessionId);
    if (!s || s.paused || s.cancelled) return;
    s.paused = true;
    // Abort live XHR — this stops the transfer mid-way
    this.xhrMap.get(sessionId)?.abort();
    this.xhrMap.delete(sessionId);
    void Promise.resolve(supabase.from('upload_sessions').update({ status: 'paused' }).eq('id', sessionId)).catch(() => {});
    this.notify();
  },

  async resume(sessionId: string): Promise<void> {
    const s = this.sessions.get(sessionId);
    if (!s || !s.paused || !s.resumeInfo) return;
    s.paused = false;
    s.abortController = new AbortController();
    // TUS resumes from the server-confirmed Upload-Offset; keep prior progress.
    void Promise.resolve(supabase.from('upload_sessions').update({ status: 'uploading', progress: s.progress }).eq('id', sessionId)).catch(() => {});
    this.notify();
    this._startNext();
    // The original TUS loop remains alive while paused and resumes from server offset.
  },

  fail(sessionId: string) {
    const userId = this.sessions.get(sessionId)?.userId;
    this.sessions.delete(sessionId);
    this.speedMap.delete(sessionId);
    this.progressPersistAt.delete(sessionId);
    this.xhrMap.delete(sessionId);
    this.notify();
    void Promise.resolve(supabase.from('upload_sessions').update({ status: 'failed', completed_at: new Date().toISOString() })
      .eq('id', sessionId).then(() => {
        if (userId) void this.loadRecoveries(userId);
      })).catch(() => {});
  },

  startBackgroundSync() {
    setInterval(() => {
      if (this.sessions.size === 0) return;
      this.sessions.forEach((s, sessionId) => {
        if (s.cancelled || s.paused) return;
        void Promise.resolve(supabase.from('upload_sessions').update({
          progress: s.progress,
          status: s.progress >= 100 ? 'completed' : 'uploading',
          uploaded_bytes: Math.round(s.fileSize * s.progress / 100),
        }).eq('id', sessionId)).catch(() => {});
      });
    }, 5000);
  }
};

globalUploadTracker.startBackgroundSync();

// ─── Internal XHR upload with tracker integration ────────────────────────────
async function _xhrUpload(
  bucket: string,
  path: string,
  file: File,
  onProgress: (pct: number) => void,
  sessionId: string,
  contentType: string
): Promise<string> {
  // Smaller TUS chunks provide frequent, visible progress updates on slow connections.
  const TUS_CHUNK_SIZE = 2 * 1024 * 1024;

  // Storage uploads must target the real Supabase project, even when
  // database/auth traffic uses an OnSpace backend proxy.
  const endpoint = `${getSupabaseStorageApiBaseUrl()}/upload/resumable`;
  const fingerprint = "slr-tus:" + bucket + ":" + path + ":" + file.size + ":" + file.lastModified;
  let uploadUrl: string | null = null;
  // Never reuse a persisted TUS URL from an old proxy host or another project.
  // It carries the user's bearer token, so the target must be this project's Storage origin.
  const storageOrigin = new URL(endpoint).origin;
  try {
    const savedUrl = localStorage.getItem(fingerprint);
    if (savedUrl) {
      const parsed = new URL(savedUrl, endpoint);
      if (parsed.origin === storageOrigin && parsed.pathname.includes('/upload/resumable/')) {
        uploadUrl = parsed.toString();
      } else {
        localStorage.removeItem(fingerprint);
      }
    }
  } catch {
    try { localStorage.removeItem(fingerprint); } catch {}
  }

  const sessionResult = await supabase.auth.getSession();
  const accessToken = sessionResult.data.session?.access_token;
  if (!accessToken) throw new Error("Ingia tena kabla ya kupakia faili.");
  const headers = { Authorization: "Bearer " + accessToken, apikey: supabaseAnonKey };
  const encode = (value: string) => btoa(unescape(encodeURIComponent(value)));

  const createTusSession = async (): Promise<string> => {
    let create: Response;
    try {
      create = await fetch(endpoint, {
      method: "POST",
      headers: {
        ...headers,
        "Tus-Resumable": "1.0.0",
        "Upload-Length": String(file.size),
        "Upload-Metadata": [
          "bucketName " + encode(bucket),
          "objectName " + encode(path),
          "contentType " + encode(contentType),
          "cacheControl " + encode("3600"),
        ].join(","),
        "x-upsert": "true",
      },
      });
    } catch (networkError) {
      const detail = networkError instanceof Error ? networkError.message : String(networkError);
      throw new Error("Browser imeshindwa kuifikia Supabase Storage (" + new URL(endpoint).host + "). Kagua DNS/CORS au ruhusa za mtandao. Maelezo: " + detail);
    }
    if (!create.ok) {
      const message = await create.text().catch(() => "");
      throw new Error("TUS create failed (" + create.status + ") kwenye " + new URL(endpoint).host + ": " + (message || create.statusText));
    }
    const location = create.headers.get("Location");
    if (!location) throw new Error("Storage haikurudisha upload URL.");
    const created = new URL(location, endpoint);
    if (created.origin !== storageOrigin || !created.pathname.includes('/upload/resumable/')) {
      throw new Error('Supabase Storage imerudisha anwani ya upload isiyo salama. Upload imesitishwa.');
    }
    const createdUrl = created.toString();
    try { localStorage.setItem(fingerprint, createdUrl); } catch {}
    return createdUrl;
  };
  // Compatibility fallback: some browser/network combinations block the TUS
  // session-creation fetch (CORS/preflight), although the normal Storage upload
  // endpoint remains reachable. Keep TUS as the primary large-file transport.
  const uploadDirectFallback = async (): Promise<string> => {
    const storageBase = getSupabaseStorageApiBaseUrl();
    const objectPath = [bucket, ...path.split("/")].map(encodeURIComponent).join("/");
    const storageUrl = storageBase + "/object/" + objectPath;
    const directResult = await new Promise<{ ok: boolean; message?: string }>((resolve) => {
      const xhr = new XMLHttpRequest();
      globalUploadTracker.xhrMap.set(sessionId, xhr);
      xhr.open("POST", storageUrl);
      xhr.setRequestHeader("Authorization", "Bearer " + accessToken);
      xhr.setRequestHeader("apikey", supabaseAnonKey);
      xhr.setRequestHeader("Content-Type", contentType);
      xhr.setRequestHeader("x-upsert", "true");
      xhr.setRequestHeader("Cache-Control", "3600");
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          const pct = Math.round((event.loaded / event.total) * 100);
          onProgress(pct);
          globalUploadTracker.updateProgress(sessionId, pct, event.loaded);
        }
      };
      xhr.onload = () => {
        globalUploadTracker.xhrMap.delete(sessionId);
        resolve(xhr.status >= 200 && xhr.status < 300
          ? { ok: true }
          : { ok: false, message: "HTTP " + xhr.status + ": " + (xhr.responseText || xhr.statusText) });
      };
      xhr.onerror = () => {
        globalUploadTracker.xhrMap.delete(sessionId);
        resolve({ ok: false, message: "Browser imeshindwa kufikia endpoint ya kawaida ya Storage." });
      };
      xhr.onabort = () => {
        globalUploadTracker.xhrMap.delete(sessionId);
        resolve({ ok: false, message: "Upload cancelled." });
      };
      xhr.send(file);
    });

    if (!directResult.ok) {
      // Last compatibility path uses the official Supabase SDK transport.
      const { error } = await supabase.storage.from(bucket).upload(path, file, {
        cacheControl: "3600", upsert: true, contentType,
      });
      if (error) throw new Error("TUS na direct upload zimeshindwa. " + directResult.message + " SDK: " + error.message);
    }

    const { data: urlData } = supabase.storage.from(bucket).getPublicUrl(path);
    onProgress(100);
    globalUploadTracker.updateProgress(sessionId, 100, file.size);
    globalUploadTracker.complete(sessionId, urlData.publicUrl);
    return urlData.publicUrl;
  };

  if (!uploadUrl) {
    try {
      uploadUrl = await createTusSession();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.startsWith("Browser imeshindwa kuifikia Supabase Storage")) throw error;
      console.warn("[Upload] TUS session creation failed; using standard Storage upload fallback.", error);
      try { localStorage.removeItem(fingerprint); } catch {}
      return uploadDirectFallback();
    }
  }

  const getOffset = async (): Promise<number> => {
    const response = await fetch(uploadUrl!, {
      method: "HEAD",
      headers: { ...headers, "Tus-Resumable": "1.0.0", "Cache-Control": "no-store" },
    });
    if (!response.ok) {
      if (response.status === 404 || response.status === 410) {
        try { localStorage.removeItem(fingerprint); } catch {}
        throw new Error("Muda wa session ya upload umeisha. Tafadhali chagua faili tena.");
      }
      throw new Error("Imeshindwa kuendelea na upload (" + response.status + ").");
    }
    return Number(response.headers.get("Upload-Offset") || 0);
  };

  let offset: number;
  try {
    offset = await getOffset();
  } catch (error) {
    // A saved TUS URL may have expired or belonged to the old, incorrect API host.
    // Discard only that stale URL and create a fresh session on the correct Storage host.
    if (!(error instanceof Error) || !/session ya upload umeisha/i.test(error.message)) throw error;
    uploadUrl = await createTusSession();
    offset = await getOffset();
  }
  const update = (loaded: number) => {
    const pct = file.size ? Math.min(99, Math.round((loaded / file.size) * 100)) : 0;
    onProgress(pct);
    globalUploadTracker.updateProgress(sessionId, pct, loaded);
  };
  // Always trust the server offset after reload/reselection, not the last browser-side percentage.
  update(offset);

  while (offset < file.size) {
    const current = globalUploadTracker.sessions.get(sessionId);
    if (current?.cancelled) throw new Error("Upload cancelled");
    while (globalUploadTracker.sessions.get(sessionId)?.paused) {
      await new Promise<void>((resolve, reject) => {
        const check = () => {
          const state = globalUploadTracker.sessions.get(sessionId);
          if (!state || state.cancelled) { cleanup(); reject(new Error("Upload cancelled")); }
          else if (!state.paused) { cleanup(); resolve(); }
        };
        const cleanup = () => globalUploadTracker.listeners.delete(check);
        globalUploadTracker.listeners.add(check);
        check();
      });
      offset = await getOffset();
    }
    if (!navigator.onLine) {
      await new Promise<void>((resolve, reject) => {
        const online = () => { cleanup(); resolve(); };
        const abort = () => { cleanup(); reject(new Error("Upload paused")); };
        const cleanup = () => {
          window.removeEventListener("online", online);
          current?.abortController?.signal.removeEventListener("abort", abort);
        };
        window.addEventListener("online", online, { once: true });
        current?.abortController?.signal.addEventListener("abort", abort, { once: true });
      });
      offset = await getOffset();
      continue;
    }

    const chunk = file.slice(offset, Math.min(offset + TUS_CHUNK_SIZE, file.size));
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      globalUploadTracker.xhrMap.set(sessionId, xhr);
      xhr.open("PATCH", uploadUrl!);
      xhr.setRequestHeader("Authorization", "Bearer " + accessToken);
      xhr.setRequestHeader("apikey", supabaseAnonKey);
      xhr.setRequestHeader("Tus-Resumable", "1.0.0");
      xhr.setRequestHeader("Upload-Offset", String(offset));
      xhr.setRequestHeader("Content-Type", "application/offset+octet-stream");
      xhr.upload.onprogress = (event) => { if (event.lengthComputable) update(offset + event.loaded); };
      xhr.onload = () => {
        globalUploadTracker.xhrMap.delete(sessionId);
        if (xhr.status >= 200 && xhr.status < 300) {
          const nextOffset = Number(xhr.getResponseHeader("Upload-Offset"));
          if (!Number.isFinite(nextOffset) || nextOffset <= offset) {
            reject(new Error("Storage haikuthibitisha maendeleo ya upload."));
            return;
          }
          offset = nextOffset;
          update(offset);
          resolve();
        } else if (xhr.status === 409) {
          getOffset().then(value => { offset = value; resolve(); }).catch(reject);
        } else {
          reject(new Error("Upload chunk failed (" + xhr.status + "): " + (xhr.responseText || xhr.statusText)));
        }
      };
      xhr.onerror = () => {
        globalUploadTracker.xhrMap.delete(sessionId);
        reject(new Error("Mtandao umekatika wakati wa kupakia. Bonyeza Endelea kuendelea pale ilipofika."));
      };
      xhr.onabort = () => {
        globalUploadTracker.xhrMap.delete(sessionId);
        const state = globalUploadTracker.sessions.get(sessionId);
        if (state?.paused) resolve();
        else reject(new Error("Upload cancelled"));
      };
      xhr.send(chunk);
    }).catch(async (error) => {
      if (!navigator.onLine) {
        await new Promise<void>((resolve, reject) => {
          const online = () => { cleanup(); resolve(); };
          const state = globalUploadTracker.sessions.get(sessionId);
          const abort = () => { cleanup(); reject(new Error("Upload paused")); };
          const cleanup = () => {
            window.removeEventListener("online", online);
            state?.abortController?.signal.removeEventListener("abort", abort);
          };
          window.addEventListener("online", online, { once: true });
          state?.abortController?.signal.addEventListener("abort", abort, { once: true });
        });
        offset = await getOffset();
        return;
      }
      throw error;
    });
  }

  try { localStorage.removeItem(fingerprint); } catch {}
  onProgress(100);
  globalUploadTracker.updateProgress(sessionId, 100, file.size);
  const result = supabase.storage.from(bucket).getPublicUrl(path);
  return result.data.publicUrl;
}

// Compress payment receipts before upload to reduce mobile-camera failures.
// HEIC/HEIF and unsupported browser decoders safely fall back to the original file.
async function compressPaymentProof(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type) || typeof createImageBitmap !== 'function') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const maxDimension = 1800;
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) { bitmap.close(); return file; }
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (!blob || blob.size >= file.size) return file;
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'payment-proof';
    return new File([blob], baseName + '.jpg', { type: 'image/jpeg', lastModified: file.lastModified });
  } catch (error) {
    console.warn('[PaymentProof] Image compression skipped; uploading original.', error);
    return file;
  }
}

// Payment screenshots use the same proven upload pipeline as ordinary images/videos.
// Keep the bucket private; only the stored object path is returned for admin review.
export async function uploadPaymentProof(
  userId: string,
  file: File,
  onProgress?: (pct: number) => void,
): Promise<{ bucket: string; path: string; publicUrl: string | null }> {
  if (!userId) throw new Error("Akaunti haijatambuliwa. Ingia tena.");
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type)) {
    throw new Error("Aina ya picha haikubaliki. Tumia JPG, PNG, WEBP au HEIC.");
  }
  if (file.size > 8 * 1024 * 1024) throw new Error("Picha ya uthibitisho isizidi 8MB.");

  const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
  const safeExt = /^[a-z0-9]+$/.test(ext) ? ext : "jpg";
  const path = `${userId}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${safeExt}`;

  // Reuse uploadFile() so payment proofs follow exactly the same Storage host,
  // auth headers, transport fallback, and upload tracking as normal media.
  const uploadImage = await compressPaymentProof(file);
  if (uploadImage.size > 8 * 1024 * 1024) throw new Error('Picha ya uthibitisho bado ni kubwa kuliko 8MB baada ya compression. Chagua picha ndogo zaidi.');
  const uploadPath = uploadImage === file ? path : path.replace(/\.[^.]+$/, '.jpg');
  await uploadFile('payment-proofs', uploadPath, uploadImage, onProgress);

  return { bucket: "payment-proofs", path: uploadPath, publicUrl: null };
}

export async function uploadLegacyPaymentProof(
  userId: string,
  file: File,
  onProgress?: (pct: number) => void,
): Promise<{ bucket: string; path: string; publicUrl: string }> {
  if (!userId) throw new Error("Akaunti haijatambuliwa. Ingia tena.");
  const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
  const safeExt = /^[a-z0-9]+$/.test(ext) ? ext : "jpg";
  const path = `screenshots/${userId}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${safeExt}`;
  const { data, error } = await supabase.storage.from("transactions").upload(path, file, {
    cacheControl: "3600", upsert: false, contentType: file.type || "image/jpeg",
  });
  if (error) throw error;
  onProgress?.(100);
  return { bucket: "transactions", path: data.path, publicUrl: supabase.storage.from("transactions").getPublicUrl(data.path).data.publicUrl };
}

// ─── File upload (public API) ─────────────────────────────────────────────────
export async function uploadFile(
  bucket: string,
  path: string,
  file: File,
  onProgress?: (pct: number) => void,
  sessionId?: string,
  selectedVideoStorage?: 'supabase' | 'bunny'
): Promise<string> {
  // Determine proper content type
  let contentType = file.type;
  if (!contentType || contentType === 'application/octet-stream') {
    const ext = path.split('.').pop()?.toLowerCase() || '';
    const mimeMap: Record<string, string> = {
      mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', avi: 'video/avi',
      mkv: 'video/x-matroska', '3gp': 'video/3gpp', m4v: 'video/x-m4v',
      jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
      gif: 'image/gif', heic: 'image/heic', heif: 'image/heif',
      mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', aac: 'audio/aac', flac: 'audio/flac',
    };
    contentType = mimeMap[ext] || 'application/octet-stream';
  }

  const reportProgress = onProgress || (() => {});
  if (contentType.startsWith('video/')) {
    let destination = selectedVideoStorage;
    if (!destination && typeof window !== 'undefined' && (window as any).__videoStorageChooserReady) {
      destination = await new Promise<'supabase' | 'bunny'>(resolve => {
        window.dispatchEvent(new CustomEvent('video-storage-choice-request', { detail: { resolve } }));
      });
    }
    if (!destination) {
      const { getVideoStorageDestination } = await import('@/lib/bunnyStream');
      destination = await getVideoStorageDestination();
    }
    if (destination === 'bunny') {
      const { uploadBunnyStreamVideo } = await import('@/lib/bunnyStream');
      const uploaded = await uploadBunnyStreamVideo(file, file.name.replace(/\\.[^.]+$/, ''), reportProgress);
      return uploaded.mediaUrl;
    }
  }
  const ownsSession = !sessionId;
  const uploadId = sessionId || `upload_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  let s = globalUploadTracker.sessions.get(uploadId);
  if (!s) {
    const { data: { user } } = await supabase.auth.getUser();
    globalUploadTracker.register(uploadId, {
      fileName: file.name, fileSize: file.size, section: bucket,
      userId: user?.id || "", username: user?.user_metadata?.username || "",
      contentType,
    });
    s = globalUploadTracker.sessions.get(uploadId);
  }
  if (s) s.resumeInfo = { bucket, path, file, onProgress: reportProgress, contentType };
  if (ownsSession) {
    await supabase.from("upload_sessions").update({
      bucket_name: bucket, object_path: path, file_last_modified: file.lastModified,
      file_name: file.name, file_size: file.size, content_type: contentType,
    }).eq("id", uploadId);
  }
  try {
    const result = await globalUploadTracker.enqueue(bucket, path, file, reportProgress, uploadId, contentType);
    if (ownsSession) globalUploadTracker.complete(uploadId, result);
    return result;
  } catch (error) {
    if (ownsSession) globalUploadTracker.fail(uploadId);
    throw error;
  }
}
