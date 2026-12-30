import { useEffect, useState } from 'react';
import { supabase, uploadFile } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import { Cloud, Save, Upload, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';
import { resolveBunnyVideoLink } from '@/lib/bunnyLinks';

type BunnyConfig = { configured: boolean; libraryId: string; cdnHostname: string; destination: 'supabase' | 'bunny' };
type VideoCategoryOption = { id: string; name: string };
const keys = ['bunny_library_id', 'bunny_cdn_hostname', 'video_storage_destination'];

function encode64(value: string) {
  return btoa(unescape(encodeURIComponent(value)));
}
function uploadTus(file: File, info: any, onProgress: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const metadata = ['filename ' + encode64(file.name), 'filetype ' + encode64(file.type || 'application/octet-stream')].join(',');
    xhr.open('POST', info.tusEndpoint);
    xhr.setRequestHeader('Tus-Resumable', '1.0.0');
    xhr.setRequestHeader('Upload-Length', String(file.size));
    xhr.setRequestHeader('Upload-Metadata', metadata);
    xhr.setRequestHeader('AuthorizationSignature', info.authorizationSignature);
    xhr.setRequestHeader('AuthorizationExpire', String(info.authorizationExpire));
    xhr.setRequestHeader('VideoId', info.videoId);
    xhr.setRequestHeader('LibraryId', info.libraryId);
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) return reject(new Error('Bunny TUS session imeshindwa (' + xhr.status + ').'));
      const location = xhr.getResponseHeader('Location');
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
          if (event.lengthComputable) onProgress(Math.min(99, ((offset + event.loaded) / file.size) * 100));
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
    xhr.onerror = () => reject(new Error('Imeshindikana kuanzisha Bunny upload. Hakiki CORS/mtandao.'));
    xhr.send();
  });
}

export default function StorageSettingsPanel() {
  const { user } = useAuth();
  const [config, setConfig] = useState<BunnyConfig>({ configured: false, libraryId: '', cdnHostname: '', destination: 'supabase' });
  const [loading, setLoading] = useState(true);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [savingApiKey, setSavingApiKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState('');
  const [categories, setCategories] = useState<VideoCategoryOption[]>([]);
  const [section, setSection] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [inputMode, setInputMode] = useState<'upload' | 'link'>('upload');
  const [bunnyLink, setBunnyLink] = useState('');
  const [target, setTarget] = useState<'supabase' | 'bunny'>('supabase');
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);

  const refresh = async () => {
    const { data, error } = await supabase.from('app_settings').select('key,value').in('key', keys);
    if (error) throw error;
    const values = Object.fromEntries((data || []).map((row: any) => [row.key, row.value]));
    // Storage settings must remain usable even if the optional Bunny status endpoint is temporarily unavailable.
    let server: any = {};
    try {
      const response = await fetch('/api/bunny', { headers: await authHeaders() });
      server = await response.json().catch(() => ({}));
      if (!response.ok) console.warn('[Bunny] status endpoint unavailable:', server.error || response.status);
    } catch (statusError) {
      console.warn('[Bunny] status check failed; using saved app settings.', statusError);
    }
    const next = {
      configured: Boolean(server.configured || config.configured),
      libraryId: String(values.bunny_library_id || server.libraryId || ''),
      cdnHostname: String(values.bunny_cdn_hostname || server.cdnHostname || ''),
      destination: (values.video_storage_destination === 'bunny' || server.destination === 'bunny' ? 'bunny' : 'supabase') as 'supabase' | 'bunny',
    };
    setConfig(next); setTarget(next.destination);
  };
  async function authHeaders() {
    const { data } = await supabase.auth.getSession();
    if (!data.session?.access_token) throw new Error('Ingia tena kama Admin.');
    return {
      Authorization: 'Bearer ' + data.session.access_token,
      'Content-Type': 'application/json',
      'x-app-supabase-url': import.meta.env.VITE_SUPABASE_URL,
      'x-app-supabase-key': import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY,
    };
  }
  useEffect(() => {
    // Bunny status ni huduma ya ziada: ikikosekana, isizuie categories wala button ya kuweka link.
    refresh().catch(error => {
      console.warn('[StorageSettings] settings refresh failed:', error);
    });
    void Promise.resolve(supabase.from('video_categories').select('id,name').order('display_order'))
      .then(({ data, error }) => {
        if (error) throw error;
        const rows = (data || []) as VideoCategoryOption[];
        setCategories(rows);
        setSection(current => current || rows[0]?.name || '');
      })
      .catch(error => {
        console.error('[StorageSettings] category load failed:', error);
        toast.error(error.message || 'Imeshindikana kupakia categories.');
      })
      .finally(() => setLoading(false));
  }, []);

  const saveApiKey = async () => {
    if (!apiKeyInput.trim()) return toast.error('Weka Bunny Stream API Key kwanza.');
    setSavingApiKey(true);
    try {
      const response = await fetch('/api/bunny', { method: 'PUT', headers: await authHeaders(), body: JSON.stringify({ apiKey: apiKeyInput.trim() }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'API Key haijahifadhiwa.');
      setApiKeyInput('');
      setConfig(p => ({ ...p, configured: true }));
      toast.success('Bunny API Key imehifadhiwa kwa usimbaji salama.');
    } catch (error: any) { toast.error(error?.message || 'Imeshindikana kuhifadhi API Key.'); }
    finally { setSavingApiKey(false); }
  };

  const save = async () => {
    if (!config.libraryId.trim()) return toast.error('Weka Bunny Stream Library ID.');
    if (!config.cdnHostname.trim()) return toast.error('Weka CDN hostname.');
    setSaving(true);
    const rows = [
      { key: 'bunny_library_id', value: config.libraryId.trim() },
      { key: 'bunny_cdn_hostname', value: config.cdnHostname.trim().replace(/^https?:\/\//i, '').replace(/\/$/, '') },
      { key: 'video_storage_destination', value: config.destination },
    ];
    const { error } = await supabase.from('app_settings').upsert(rows, { onConflict: 'key' });
    setSaving(false);
    if (error) return toast.error('Mipangilio haijahifadhiwa: ' + error.message);
    toast.success('Storage Settings zimehifadhiwa.');
    setTarget(config.destination);
    refresh().catch(e => toast.error(e.message));
  };

  const startUpload = async () => {
    if (!user?.id) return toast.error('Akaunti ya Admin haijatambuliwa. Ingia tena.');
    if (!title.trim()) return toast.error('Andika jina la video.');
    if (!section) return toast.error('Chagua Category ya video ili ionekane kwenye ukurasa wa Video.');
    if (inputMode === 'upload' && !file) return toast.error('Chagua video kwanza.');
    if (inputMode === 'upload' && target === 'bunny' && (!config.configured || !config.libraryId || !config.cdnHostname)) return toast.error('Bunny haijakamilika. Weka Library ID, CDN hostname na API Key kwenye Storage Settings.');
    if (inputMode === 'link' && !bunnyLink.trim()) return toast.error('Bandika Bunny Video Link kwanza.');
    setUploading(true); setProgress(0);
    try {
      let mediaUrl = '';
      let thumbUrl = '';
      let source: 'bunny_stream' | 'supabase' = 'supabase';

      if (inputMode === 'link') {
        const resolved = resolveBunnyVideoLink(bunnyLink, config.cdnHostname);
        mediaUrl = resolved.mediaUrl;
        thumbUrl = resolved.thumbnailUrl;
        source = resolved.source;
      } else if (target === 'bunny') {
        const headers = await authHeaders();
        const response = await fetch('/api/bunny', { method: 'POST', headers, body: JSON.stringify({ title: title.trim() }) });
        const created = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(created.error || 'Bunny haikuunda video.');
        await uploadTus(file!, created, setProgress);
        mediaUrl = created.hlsUrl;
        thumbUrl = created.thumbnailUrl;
        source = 'bunny_stream';
      } else {
        const ext = file!.name.split('.').pop() || 'mp4';
        mediaUrl = await uploadFile('content', 'video/admin/' + user.id + '/' + Date.now() + '.' + ext, file!, setProgress);
      }

      if (!mediaUrl) throw new Error('Video URL haijapatikana. Kagua Bunny CDN Hostname.');
      const { error } = await supabase.from('content_posts').insert({
        type: 'video', section, title: title.trim(), description: '', media_url: mediaUrl,
        media_urls: [mediaUrl], thumbnail_url: thumbUrl || null, thumb_urls: [thumbUrl || ''],
        uploader_id: user.id, is_free: true, price: 0, views: 0, show_in_tiksexy: true, source,
      });
      if (error) throw new Error('Video imeandaliwa lakini kuhifadhi post kumeshindwa: ' + error.message);
      toast.success(inputMode === 'link' ? 'Bunny video link imeongezwa!' : 'Video imepakiwa na kuhifadhiwa!');
      setTitle(''); setFile(null); setBunnyLink(''); setProgress(0);
    } catch (error: any) {
      toast.error(error?.message || 'Imeshindikana kuongeza video.');
    } finally { setUploading(false); }
  };

  if (loading) return <div className="p-5 text-gray-400 text-sm">Inapakia Storage Settings...</div>;
  return <div className="mt-4 space-y-4">
    <section className="content-box p-4 space-y-3">
      <div className="flex items-center gap-2"><Cloud className="w-5 h-5 text-primary"/><h3 className="text-white font-bold">Storage Settings</h3></div>
      <p className="text-xs text-gray-400">API Key inasimbwa kabla ya kuhifadhiwa na haisomwi tena kwenye ukurasa wa Admin. BUNNY_STREAM_API_KEY ya Vercel hutumika kama ufunguo mkuu wa usimbaji.</p>
      <div className="space-y-2"><label className="text-xs text-gray-400 block">Bunny Stream API Key</label><input className="input-field" type="password" autoComplete="new-password" value={apiKeyInput} onChange={e=>setApiKeyInput(e.target.value)} placeholder={config.configured ? 'API Key tayari imewekwa — weka mpya kubadilisha' : 'Bandika Bunny Stream API Key'}/><button onClick={saveApiKey} disabled={savingApiKey || !apiKeyInput.trim()} className="btn-outline w-full flex items-center justify-center gap-2">{savingApiKey ? <><Loader2 className="w-4 h-4 animate-spin"/>Inahifadhi API Key...</> : 'Hifadhi API Key'}</button></div>
      <div><label className="text-xs text-gray-400 block mb-1">Bunny Stream Library ID</label><input className="input-field" value={config.libraryId} onChange={e=>setConfig(p=>({...p,libraryId:e.target.value}))} placeholder="Library ID"/></div>
      <div><label className="text-xs text-gray-400 block mb-1">CDN Hostname (bila https://)</label><input className="input-field" value={config.cdnHostname} onChange={e=>setConfig(p=>({...p,cdnHostname:e.target.value}))} placeholder="vz-xxxxxx.b-cdn.net"/></div>
      <div><label className="text-xs text-gray-400 block mb-1">Global Video Upload Destination</label><select className="input-field" value={config.destination} onChange={e=>setConfig(p=>({...p,destination:e.target.value as any}))}><option value="supabase">Supabase Storage</option><option value="bunny">Bunny Stream</option></select></div>
      <div className="flex items-center gap-2 text-xs">{config.configured ? <><CheckCircle2 className="w-4 h-4 text-green-400"/> <span className="text-green-400">Bunny API Key imesanidiwa kwenye server</span></> : <><AlertTriangle className="w-4 h-4 text-yellow-400"/><span className="text-yellow-300">Bunny API Key haijawekwa bado</span></>}</div>
      <button onClick={save} disabled={saving} className="btn-primary w-full flex items-center justify-center gap-2"><Save className="w-4 h-4"/>{saving?'Inahifadhi...':'Hifadhi Storage Settings'}</button>
      {!config.configured && <p className="text-yellow-200/80 text-xs">Weka BUNNY_STREAM_API_KEY kwenye Vercel kama ufunguo mkuu wa usimbaji mara ya kwanza, kisha unaweza kuweka au kubadilisha Bunny API Key hapa Admin.</p>}
    </section>
    <section className="content-box p-4 space-y-3">
      <h3 className="text-white font-bold flex items-center gap-2"><Upload className="w-5 h-5 text-primary"/> Admin Video Upload</h3>
      <div><label className="text-xs text-gray-400 block mb-1">Njia ya kuongeza video</label><select className="input-field" value={inputMode} onChange={e=>setInputMode(e.target.value as 'upload' | 'link')}><option value="upload">Pakia video kutoka kwenye kifaa</option><option value="link">Weka Bunny Video Link</option></select></div>
      <input className="input-field" value={title} onChange={e=>setTitle(e.target.value)} placeholder="Jina la video"/>
      <div><label className="text-xs text-gray-400 block mb-1">Category ya video (inahitajika)</label><select className="input-field" value={section} onChange={e=>setSection(e.target.value)}><option value="">Chagua Category</option>{categories.map(category=><option key={category.id} value={category.name}>{category.name}</option>)}</select>{categories.length===0 && <p className="text-yellow-300 text-[11px] mt-1">Hakuna category zilizopatikana. Ongeza category kwanza kwenye ukurasa wa Video.</p>}</div>
      {inputMode === 'upload' ? <>
        <div><label className="text-xs text-gray-400 block mb-1">Hifadhi upload kupitia</label><select className="input-field" value={target} onChange={e=>setTarget(e.target.value as any)}><option value="supabase">Supabase Storage</option><option value="bunny">Bunny Stream</option></select></div>
        <input className="input-field" type="file" accept="video/*" onChange={e=>setFile(e.target.files?.[0] || null)}/>
        {file && <p className="text-gray-400 text-xs">{file.name} · {(file.size/1024/1024).toFixed(1)} MB</p>}
      </> : <>
        <div><label className="text-xs text-gray-400 block mb-1">Bunny Stream Video Link</label><input className="input-field" type="url" value={bunnyLink} onChange={e=>setBunnyLink(e.target.value)} placeholder="https://vz-xxxx.b-cdn.net/VIDEO_ID/playlist.m3u8"/></div>
        <p className="text-[11px] text-gray-500">Unaweza kubandika Bunny CDN playlist link (.m3u8) au Bunny Embed link. Kwa Embed link, CDN Hostname lazima iwe imewekwa kwenye Storage Settings.</p>
      </>}
      {uploading && <div className="space-y-1"><div className="flex justify-between text-xs text-gray-400"><span>{inputMode === 'link' ? 'Inaongeza link...' : 'Inapakia...'}</span><b>{Math.round(progress)}%</b></div><div className="h-2 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-primary transition-all" style={{width:progress+'%'}}/></div></div>}
      <button onClick={startUpload} disabled={uploading || !title.trim() || (inputMode === 'upload' ? !file : !bunnyLink.trim())} className="btn-primary w-full flex items-center justify-center gap-2 disabled:opacity-50">{uploading?<><Loader2 className="w-4 h-4 animate-spin"/>{inputMode === 'link' ? 'Inaongeza...' : 'Inapakia...'}</>:<><Upload className="w-4 h-4"/>{inputMode === 'link' ? 'Ongeza Video Link' : 'Pakia Video'}</>}</button>
      <p className="text-[11px] text-gray-500">Video zote zitaonekana kwenye orodha ya Video. Upload ya Supabase/Bunny inaendelea kutumia mfumo wa sasa; kuweka link hakupakii faili tena.</p>
    </section>
  </div>;
}
