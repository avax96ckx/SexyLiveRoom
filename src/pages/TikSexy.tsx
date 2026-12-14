import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { supabase, uploadFile } from '@/lib/supabase';
import { ArrowLeft, Home, Radio, Plus, MessageCircle, User, Send, X, Video, Search, Heart, Share2, Gift, Bookmark, WifiOff, Wifi, Download, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import BlueTick from '@/components/features/BlueTick';
import AdSlot from '@/components/features/AdSlot';
import { generateVideoThumbnail } from '@/lib/generateThumbnail';
import { renderTikSexyVideo } from '@/lib/tiksexyVideoRenderer';
import { UserProfile, Message } from '@/types';
import { useApp } from '@/contexts/AppContext';
import { PlanPickerModal } from '@/pages/Services';
import { TikPost, videoCache, isVideoFile, getSaveData, persistSaveData, TikSexyLogo, CommentPanel, TikGiftModal, NotifBell } from '@/components/features/TikSexyShared';
import { FeedItem, SearchModal, TikSexyHome } from '@/components/features/TikSexyFeed';
import { TikSexyProfile, TikSexyUserProfile } from '@/components/features/TikSexyProfile';
import LiveDiscover from '@/pages/LiveDiscover';

// ─── Persist auto-swap ───────────────────────────────────────────────────────
function getAutoSwap() { try { return localStorage.getItem('tiksexy_autoswap') === '1'; } catch { return false; } }
function persistAutoSwap(v: boolean) { try { localStorage.setItem('tiksexy_autoswap', v ? '1' : '0'); } catch {} }

// ─── TikSexy Live (shows discover INLINE - keeps bottom nav) ─────────────────
function TikSexyLive({ onGoLive }: { onGoLive: () => void }) {
  const navigate = useNavigate();
  return (
    <LiveDiscover
      inline
      onNavigate={(path) => {
        if (path === '/live/setup') onGoLive();
        else navigate(path);
      }}
    />
  );
}

// ─── Upload Step 1 - directly open gallery ───────────────────────────────────
function TikSexyUploadStep1({ onFileSelected, onGoLive }: {
  onFileSelected: (file: File, preview: string, isVideo: boolean, thumbnail?: Blob | null) => void;
  onGoLive: () => void;
}) {
  const { requireAuth } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; if (!f) return;
    const preview = URL.createObjectURL(f);
    const isVid = f.type.startsWith('video');
    // Go to step 2 IMMEDIATELY without waiting for thumbnail
    onFileSelected(f, preview, isVid, null);
    // Generate thumbnail in background
    if (isVid) {
      try {
        const thumb = await generateVideoThumbnail(f);
        if (thumb) onFileSelected(f, preview, isVid, thumb); // Update thumbnail
      } catch {}
    }
  }

  // Auto-open file picker on mount
  useEffect(() => {
    requireAuth(() => {
      fileRef.current?.click(); // Immediate - no delay
    });
  }, []);

  return (
    <div className="flex-1 flex flex-col items-center justify-center bg-black p-6">
      <TikSexyLogo size={80} />
      <p className="text-white font-bold mt-4 text-lg">Chagua picha au video...</p>
      <input ref={fileRef} type="file" accept="image/*,video/*" className="hidden" onChange={handleFileChange} />
      <button onClick={() => requireAuth(() => fileRef.current?.click())}
        className="mt-6 gradient-pink text-white font-bold px-8 py-3 rounded-full">
        Chagua Tena
      </button>
    </div>
  );
}

// ─── Upload Step 2 ────────────────────────────────────────────────────────────
function TikSexyUploadStep2({ file, preview, isVideo, thumbnail, onBack }: {
  file: File; preview: string; isVideo: boolean; thumbnail?: Blob | null; onBack: () => void;
}) {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const [title, setTitle] = useState('');
  const [hashtags, setHashtags] = useState('');
  const [showInTiksexy, setShowInTiksexy] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadedMB, setUploadedMB] = useState(0);
  const [done, setDone] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [musicVolume, setMusicVolume] = useState(85);
  const [originalVolume, setOriginalVolume] = useState(100);
  const [rendering, setRendering] = useState(false);
  const [renderProgress, setRenderProgress] = useState(0);
  const [thumbPreview, setThumbPreview] = useState('');
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverMode, setCoverMode] = useState<'auto' | 'custom'>('auto');
  const audioRef = useRef<HTMLInputElement>(null);
  const coverRef = useRef<HTMLInputElement>(null);
  const videoPreviewRef = useRef<HTMLVideoElement>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState('');
  const [audioDuration, setAudioDuration] = useState(0);
  const [musicStart, setMusicStart] = useState(0);
  const [musicEnd, setMusicEnd] = useState(0);
  const [filterName,setFilterName]=useState('none');
  const [overlayText,setOverlayText]=useState('');
  const [sticker,setSticker]=useState('');
  const [playSpeed,setPlaySpeed]=useState(1);
  const [trimStart,setTrimStart]=useState(0);
  const [trimEnd,setTrimEnd]=useState(0);
  const [videoDuration,setVideoDuration]=useState(0);
  const [previewFadeOpacity,setPreviewFadeOpacity]=useState(1);
  const filters:Record<string,string>={none:'none',vivid:'saturate(1.5) contrast(1.1)',warm:'sepia(.3) saturate(1.2)',cool:'hue-rotate(15deg)',mono:'grayscale(1)',vintage:'sepia(.6)',bright:'brightness(1.2)',cinematic:'contrast(1.2) saturate(1.2)'};


  useEffect(() => {
    if (thumbnail) {
      const url = URL.createObjectURL(thumbnail);
      setThumbPreview(url);
      return () => URL.revokeObjectURL(url);
    }
  }, [thumbnail]);

  useEffect(() => {
    if (!audioFile) { setAudioPreviewUrl(''); return; }
    const url = URL.createObjectURL(audioFile);
    setAudioPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [audioFile]);

  useEffect(() => {
    const audio = audioElRef.current;
    if (!audio) return;
    audio.volume = Math.max(0, Math.min(1, musicVolume / 100));
  }, [musicVolume, audioPreviewUrl]);

  useEffect(() => {
    if (videoPreviewRef.current) videoPreviewRef.current.muted = isMuted;
  }, [isMuted]);
  useEffect(() => {
    if (videoPreviewRef.current) videoPreviewRef.current.volume = Math.max(0, Math.min(1, originalVolume / 100));
  }, [originalVolume]);

  useEffect(() => {
    const audio = audioElRef.current;
    if (!audio) return;
    audio.pause();
    audio.currentTime = 0;
    if (audioFile && videoPreviewRef.current && !videoPreviewRef.current.paused) {
      audio.play().catch(() => {});
    }
  }, [audioFile]);

  function captureCover() {
    const video = videoPreviewRef.current;
    if (!video || !isVideo) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 720;
      canvas.height = video.videoHeight || 1280;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(blob => {
        if (!blob) { toast.error('Imeshindikana kutengeneza cover.'); return; }
        const cover = new File([blob], 'tiksexy-cover.jpg', { type: 'image/jpeg' });
        setCoverFile(cover);
        const url = URL.createObjectURL(blob);
        setThumbPreview(current => { if (current) URL.revokeObjectURL(current); return url; });
        setCoverMode('custom');
        toast.success('Cover imetengenezwa kutoka kwenye video.');
      }, 'image/jpeg', 0.9);
    } catch { toast.error('Video bado haijawa tayari. Ichezeshe kisha jaribu tena.'); }
  }

  function addHashtag(tag: string) {
    const clean = tag.replace(/^#/, '');
    setHashtags(current => (current.trim() ? current.trim() + ' ' : '') + '#' + clean);
  }

  async function handleUpload() {
    if (!user || !profile) { navigate('/login'); return; }
    if (audioFile && audioFile.size > 30 * 1024 * 1024) {
      toast.error('Mziki uwe chini ya 30MB.'); return;
    }
    setUploading(true);
    try {
      let publishFile = file;
      if (isVideo) {
        setRendering(true);
        setRenderProgress(0);
        publishFile = await renderTikSexyVideo(file, {
          trimStart, trimEnd: trimEnd || videoDuration, speed: playSpeed,
          musicStart, musicEnd: musicEnd || audioDuration, fadeDuration: 0.35,
          filter: filters[filterName] || 'none', text: overlayText, sticker,
          originalVolume: isMuted ? 0 : originalVolume, musicVolume, musicFile: audioFile,
          onProgress: setRenderProgress,
        });
        setRendering(false);
      }
      const stamp = Date.now();
      const ext = publishFile.name.split('.').pop() || (isVideo ? 'webm' : 'jpg');
      const path = `posts/${user.id}/${stamp}.${ext}`;
      const mediaUrl = await uploadFile('content', path, publishFile, p => {
        setProgress(Math.round(p));
        setUploadedMB(publishFile.size * p / 100 / 1024 / 1024);
      });
      setProgress(100);
      setProcessing(true);

      let thumbUrl = '';
      if (isVideo) {
        try {
          const coverBlob = coverFile || await generateVideoThumbnail(publishFile);
          if (coverBlob) {
            const coverPath = `posts/${user.id}/${stamp}_cover.jpg`;
            thumbUrl = await uploadFile('content', coverPath, coverBlob);
          }
        } catch (e) { console.warn('[TikSexy] Cover upload skipped', e); }
      }

      // Original video sound and custom audio are mixed into the rendered video.
      const audioUrl = '';

      const cleanTags = hashtags.trim().split(/\s+/).filter(Boolean)
        .map(tag => tag.startsWith('#') ? tag : '#' + tag.replace(/^#+/, ''))
        .join(' ');
      const caption = [title.trim(), cleanTags].filter(Boolean).join('\n');
      const { error: postError } = await supabase.from('content_posts').insert({
        type: isVideo ? 'video' : 'malaya',
        title: caption || undefined,
        media_url: mediaUrl,
        thumbnail_url: thumbUrl || undefined,
        uploader_id: user.id,
        is_free: true,
        price: 0,
        views: 0,
        show_in_tiksexy: showInTiksexy,
        source: 'tiksexy',
        audio_url: audioUrl || null,
      } as any).select('id').single();
      if (postError) throw postError;

      try {
        const { data: follows } = await supabase.from('tik_follows').select('follower_id').eq('following_id', user.id);
        if (follows?.length) {
          const sectionLabel = isVideo ? '🎬 Video' : '💋 Photo';
          const notifs = follows.map((f: any) => ({
            user_id: f.follower_id,
            title: `📤 Upload Mpya kutoka @${profile.username}!`,
            message: `${sectionLabel}: ${title.trim() || 'Post mpya'}`,
            type: 'new_upload',
            link: '/tiksexy',
          }));
          for (let i = 0; i < notifs.length; i += 50) {
            await supabase.from('notifications').insert(notifs.slice(i, i + 50));
          }
        }
      } catch (notifyError) { console.warn('[TikSexy] Follower notifications skipped', notifyError); }

      setProcessing(false);
      setDone(true);
      toast.success('✅ Post yako imechapishwa TikSexy!');
    } catch (error: any) {
      console.error('[TikSexy Upload]', error);
      setProcessing(false);
      setRendering(false);
      toast.error(error?.message || 'Upload imeshindwa. Angalia intaneti kisha jaribu tena.');
    } finally {
      setUploading(false);
    }
  }

  if (done) return (
    <div className="flex-1 flex flex-col items-center justify-center bg-black text-center px-6">
      <div className="text-6xl mb-4">✅</div>
      <p className="text-white font-black text-2xl mb-2">Post imechapishwa!</p>
      <p className="text-gray-400 text-sm mb-5">Wafuasi wako watajulishwa kuhusu post mpya.</p>
      <button onClick={onBack} className="gradient-pink text-white font-bold px-8 py-3 rounded-full">Rudi TikSexy</button>
    </div>
  );

  return (
    <div className="flex-1 flex flex-col bg-[#07040a] text-white min-h-0">
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 bg-black/70">
        <button onClick={onBack} disabled={uploading} className="text-gray-300 disabled:opacity-40"><ArrowLeft className="w-6 h-6" /></button>
        <div className="text-center">
          <h2 className="font-black text-base">TikSexy Studio</h2>
          <p className="text-[10px] text-pink-300">Tengeneza post yako</p>
        </div>
        <button onClick={handleUpload} disabled={uploading} className="gradient-pink text-white font-black px-4 py-2.5 rounded-xl text-sm disabled:opacity-60">
          {rendering ? `Inatengeneza video ${renderProgress}%` : uploading ? (processing ? 'Inachakata...' : `${progress}%`) : 'Chapisha'}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-4 w-full max-w-3xl mx-auto">
        <div className="w-full flex flex-col items-center gap-4">
          <div className="relative rounded-2xl overflow-hidden bg-black border border-white/10 shadow-xl shadow-pink-950/20 mx-auto w-full max-w-[220px]" style={{ aspectRatio: '9/16' }}>
            {isVideo
              ? <video ref={videoPreviewRef} src={preview} onLoadedMetadata={e=>{setVideoDuration(e.currentTarget.duration);setTrimEnd(e.currentTarget.duration);setPreviewFadeOpacity(1)}} onTimeUpdate={e=>{const t=e.currentTarget.currentTime;const fadeIn=Math.min(1,Math.max(0,(t-trimStart)/.35));const fadeOut=Math.min(1,Math.max(0,((trimEnd||videoDuration)-t)/.35));setPreviewFadeOpacity(Math.min(fadeIn,fadeOut));if(audioElRef.current && audioFile){const musicTime=musicStart+Math.max(0,t-trimStart);if(musicTime < (musicEnd || audioDuration)){if(Math.abs(audioElRef.current.currentTime-musicTime)>.35)audioElRef.current.currentTime=musicTime;if(e.currentTarget.paused===false && audioElRef.current.paused)audioElRef.current.play().catch(()=>{});}else audioElRef.current.pause();}if (t >= (trimEnd || videoDuration) && !e.currentTarget.paused) { e.currentTarget.pause(); e.currentTarget.currentTime = trimStart; }}} onPlay={e=>{e.currentTarget.playbackRate=playSpeed;if(audioElRef.current){audioElRef.current.currentTime=musicStart+Math.max(0,e.currentTarget.currentTime-trimStart);audioElRef.current.play().catch(()=>{});}}} style={{filter:filters[filterName]||"none",opacity:previewFadeOpacity}} className="w-full h-full object-cover cursor-pointer" controls={false} muted={isMuted} playsInline preload="auto" poster={thumbPreview || undefined} onClick={e=>{const v=e.currentTarget;if(v.paused){v.play().catch(()=>toast.error('Imeshindikana kucheza preview.'));}else{v.pause();}}}
                  onPause={() => { audioElRef.current?.pause(); }}
                  onSeeked={() => { if (audioElRef.current) audioElRef.current.currentTime = musicStart + Math.max(0,(videoPreviewRef.current?.currentTime || trimStart)-trimStart); }} />
              : <img src={preview} alt="Post preview" style={{filter:filters[filterName]||"none"}} className="w-full h-full object-cover" />}
            {isVideo && (overlayText || sticker) && <div className="pointer-events-none absolute inset-0 z-10 font-black text-white drop-shadow-[0_2px_5px_rgba(0,0,0,.95)]" style={{opacity:previewFadeOpacity}}><div className="absolute left-3 right-3 bottom-[18%] text-center text-lg break-words">{overlayText}</div><div className="absolute right-3 top-[12%] text-4xl">{sticker}</div></div>}
          </div>
          <div className="w-full max-w-[420px] space-y-2 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
            <p className="text-xs font-bold text-white">Muonekano wa post na cover</p>
            <p className="text-[11px] text-gray-400">Angalia video au picha kabla ya kuchapisha. Unaweza kuchagua cover inayoonekana kwenye feed.</p>
            {isVideo && <button type="button" onClick={captureCover} className="w-full rounded-xl border border-pink-400/30 bg-pink-500/10 px-3 py-2.5 text-xs font-bold text-pink-100">📸 Tumia fremu ya video kama cover</button>}
            {isVideo && <button type="button" onClick={() => coverRef.current?.click()} className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-xs font-bold text-gray-200">🖼️ Chagua cover kutoka Gallery</button>}
            <input ref={coverRef} type="file" accept="image/*" className="hidden" onChange={e => {
              const f = e.target.files?.[0];
              if (!f) return;
              setCoverFile(f);
              const url = URL.createObjectURL(f);
              setThumbPreview(current => { if (current) URL.revokeObjectURL(current); return url; });
              setCoverMode('custom');
            }} />
            {thumbPreview && <div className="rounded-xl overflow-hidden border border-white/10"><img src={thumbPreview} alt="Cover preview" className="w-full aspect-[9/16] object-cover max-h-36" /><p className="text-[10px] text-emerald-300 px-2 py-1">Cover {coverMode === 'custom' ? 'uliobadilisha' : 'ya moja kwa moja'}</p></div>}
          </div>
        </div>

        {isVideo && <section className="rounded-2xl border border-pink-400/20 bg-gradient-to-br from-[#190d1b] to-[#100b14] p-4 sm:p-5 space-y-5 shadow-xl shadow-black/20">
          <div className="flex items-center justify-between gap-3"><div><h3 className="font-black text-base">TikSexy Studio</h3><p className="text-[11px] text-gray-400 mt-1">Hariri video yako kabla ya kuchapisha</p></div><span className="rounded-full bg-pink-500/15 border border-pink-400/20 px-3 py-1 text-[10px] font-bold text-pink-200">EDITOR</span></div>
          <div className="space-y-2"><p className="text-xs">Trim video · Mwanzo {trimStart.toFixed(1)}s</p><input aria-label="Mwanzo wa video" type="range" min="0" max={videoDuration||1} step=".1" value={Math.min(trimStart,videoDuration||0)} onChange={e=>setTrimStart(Math.min(+e.target.value,Math.max(0,trimEnd-.2)))} className="w-full accent-pink-500"/><p className="text-xs">Mwisho {trimEnd.toFixed(1)}s / {videoDuration.toFixed(1)}s</p><input aria-label="Mwisho wa video" type="range" min={Math.min(videoDuration,trimStart+.2)} max={videoDuration||1} step=".1" value={Math.min(trimEnd,videoDuration||1)} onChange={e=>setTrimEnd(+e.target.value)} className="w-full accent-pink-500"/></div>
          <div><p className="text-xs font-bold mb-2">🎨 Filters</p><div className="grid grid-cols-2 sm:grid-cols-4 gap-2">{Object.keys(filters).map(v=><button key={v} type="button" onClick={()=>setFilterName(v)} className={`min-h-11 rounded-xl border px-3 py-2 text-xs font-bold capitalize transition ${filterName===v?'border-pink-300 bg-pink-500/25 text-white ring-1 ring-pink-400/40':'border-white/10 bg-white/[0.04] text-gray-300 hover:bg-white/10'}`}><span className="block text-base mb-1">{v==='none'?'◉':v==='vivid'?'🌈':v==='warm'?'🌅':v==='cool'?'❄️':v==='mono'?'◐':v==='vintage'?'📷':v==='bright'?'☀️':'🎬'}</span>{v}</button>)}</div></div>
          <div><p className="text-xs font-bold mb-2">⚡ Kasi ya video</p><div className="grid grid-cols-5 gap-2">{[.5,.75,1,1.5,2].map(v=><button key={v} type="button" onClick={()=>{setPlaySpeed(v);if(videoPreviewRef.current)videoPreviewRef.current.playbackRate=v;}} className={`rounded-xl border py-2.5 text-xs font-bold ${playSpeed===v?'border-pink-300 bg-pink-500/25 text-white':'border-white/10 bg-white/[0.04] text-gray-300'}`}>{v}x</button>)}</div></div>
          <div><p className="text-xs font-bold mb-2">🔤 Maandishi juu ya video</p><input value={overlayText} maxLength={80} onChange={e=>setOverlayText(e.target.value)} placeholder="Andika maandishi..." className="w-full rounded-xl bg-black/50 border border-white/10 px-3 py-3 text-sm"/></div>
          <div><p className="text-xs font-bold mb-2">✨ Stickers</p><div className="flex flex-wrap gap-2">{['🔥','❤️','😂','😍','💯','✨','🎉','🇹🇿','💃','👑'].map(v=><button key={v} type="button" onClick={()=>setSticker(sticker===v?'':v)} className={`rounded-lg px-3 py-2 text-xl ${sticker===v?'bg-pink-500':'bg-white/10'}`}>{v}</button>)}</div></div>
          <p className="rounded-xl border border-emerald-400/15 bg-emerald-400/[0.06] p-3 text-[11px] leading-relaxed text-emerald-200">Mabadiliko ya filters, kasi, maandishi, stickers na sauti yatawekwa kwenye faili la video wakati wa kuchapisha. Gusa video yenyewe kuanza au kusimamisha preview.</p>
        </section>}

        <section className="rounded-2xl border border-white/10 bg-white/[0.04] p-3 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-extrabold text-sm">🎵 Sauti na Mziki</h3>
            {audioFile && <span className="text-[10px] text-emerald-300">Mziki umechaguliwa</span>}
          </div>
          <button type="button" onClick={() => audioRef.current?.click()} className="w-full flex items-center gap-3 rounded-xl border border-white/10 bg-black/40 p-3 text-left">
            <span className="w-10 h-10 rounded-xl gradient-pink flex items-center justify-center text-xl">♫</span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold truncate">{audioFile?.name || 'Chagua mziki kutoka kwenye simu/kompyuta'}</span>
              <span className="block text-[10px] text-gray-400">{audioFile ? `${(audioFile.size / 1024 / 1024).toFixed(1)} MB · utaambatana na post` : 'MP3, M4A, WAV na audio nyingine zinazoungwa mkono'}</span>
            </span>
            <span className="text-pink-300 text-xs font-bold">Chagua</span>
          </button>
          <input ref={audioRef} type="file" accept="audio/*" className="hidden" onChange={e => setAudioFile(e.target.files?.[0] || null)} />
          <div className="space-y-2 rounded-xl bg-black/40 p-3">
            <div className="flex items-center justify-between text-xs"><label htmlFor="tiksexy-original-volume" className="text-gray-300">🔊 Sauti original ya video</label><span className="text-pink-200 font-bold">{isMuted ? 0 : originalVolume}%</span></div>
            <input id="tiksexy-original-volume" type="range" min="0" max="100" value={originalVolume} onChange={e => {setOriginalVolume(Number(e.target.value));setIsMuted(false);}} className="w-full accent-pink-500" />
            <div className="flex items-center justify-between text-xs"><label htmlFor="tiksexy-music-volume" className="text-gray-300">🎵 Sauti ya audio custom</label><span className="text-pink-200 font-bold">{musicVolume}%</span></div>
            <input id="tiksexy-music-volume" type="range" min="0" max="100" value={musicVolume} onChange={e => setMusicVolume(Number(e.target.value))} className="w-full accent-pink-500" disabled={!audioFile}/>
            {audioFile && <div className="space-y-2 pt-2"><div className="flex justify-between text-xs"><label htmlFor="tiksexy-music-start">Anza muziki kwenye</label><b>{musicStart.toFixed(1)}s</b></div><input id="tiksexy-music-start" type="range" min="0" max={Math.max(0,audioDuration-.2)} step=".1" value={Math.min(musicStart,Math.max(0,audioDuration-.2))} onChange={e=>setMusicStart(Math.min(Number(e.target.value),Math.max(0,musicEnd-.2)))} className="w-full accent-pink-500"/><div className="flex justify-between text-xs"><label htmlFor="tiksexy-music-end">Maliza muziki kwenye</label><b>{musicEnd.toFixed(1)}s / {audioDuration.toFixed(1)}s</b></div><input id="tiksexy-music-end" type="range" min={Math.min(audioDuration,musicStart+.2)} max={audioDuration||1} step=".1" value={Math.min(musicEnd||audioDuration,audioDuration||1)} onChange={e=>setMusicEnd(Number(e.target.value))} className="w-full accent-pink-500"/></div>}
          </div>
          {audioFile && (
            <div className="space-y-2 rounded-xl bg-black/40 p-3">
              <audio ref={audioElRef} src={audioPreviewUrl} preload="metadata" className="hidden" onLoadedMetadata={e => { const d=e.currentTarget.duration||0;setAudioDuration(d);setMusicEnd(d);if (videoPreviewRef.current) e.currentTarget.currentTime = Math.min(d,musicStart+(videoPreviewRef.current.currentTime-trimStart)); }} />
              <button type="button" onClick={() => { setAudioFile(null); if (audioElRef.current) audioElRef.current.pause(); }} className="text-xs font-bold text-red-300">Ondoa mziki uliochagua</button>
            </div>
          )}
          {isVideo && <button type="button" onClick={() => setIsMuted(v => !v)} className="w-full rounded-xl border border-white/10 bg-black/30 p-3 text-left text-xs font-bold">
            {isMuted ? '🔇 Sauti ya video imezimwa kwenye preview' : '🔊 Sauti ya video imewashwa kwenye preview'} · Gusa kubadilisha
          </button>}
          <p className="text-[10px] leading-relaxed text-gray-500">Kumbuka: sauti ya video na audio uliyochagua huchanganywa ndani ya faili jipya la video wakati wa kuchapisha. Hakikisha una haki ya kutumia muziki unaopakia.</p>
        </section>
        <section className="rounded-2xl border border-white/10 bg-white/[0.04] p-3 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-extrabold text-sm">✍️ Maelezo ya post</h3>
            <span className="text-[10px] text-gray-500">{title.length}/220</span>
          </div>
          <textarea value={title} maxLength={220} onChange={e => setTitle(e.target.value)} placeholder="Andika caption yako... ongeza maelezo ya video" rows={4}
            className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-3 text-white text-sm outline-none focus:border-pink-400 resize-none" />
          <div>
            <p className="text-[11px] text-gray-400 mb-2">Hashtags za kuongeza kwenye post</p>
            <div className="flex flex-wrap gap-2 mb-2">
              {['ForYou', 'TikSexy', 'Tanzania', 'Trending', 'Dance'].map(tag => (
                <button key={tag} type="button" onClick={() => addHashtag(tag)} className="rounded-full border border-pink-400/20 bg-pink-500/10 px-3 py-1.5 text-[11px] font-bold text-pink-200">#{tag}</button>
              ))}
            </div>
            <input value={hashtags} onChange={e => setHashtags(e.target.value)} placeholder="#Tanzania #TikSexy" className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm outline-none focus:border-pink-400" />
          </div>
        </section>



        <label className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-3 text-sm text-gray-200">
          <input type="checkbox" checked={showInTiksexy} onChange={e => setShowInTiksexy(e.target.checked)} className="h-4 w-4 accent-pink-500" />
          <span><strong className="block">Onyesha kwenye TikSexy feed</strong><span className="text-[10px] text-gray-400">Post itaonekana kwenye TikSexy ikiwa chaguo hili limewashwa.</span></span>
        </label>

        {uploading && (
          <div className="bg-[#170b18] rounded-2xl p-4 border border-pink-500/20">
            <div className="flex justify-between text-sm mb-2">
              <span className="text-white font-semibold">{processing ? '⏳ Inachakata...' : '📤 Inapakia...'}</span>
              <span className="text-pink-300 font-black">{processing ? 'Karibu imalizike' : `${progress}%`}</span>
            </div>
            <div className="h-2 bg-black/50 rounded-full overflow-hidden"><div className="h-full gradient-pink rounded-full transition-all" style={{ width: `${Math.max(2, progress)}%` }} /></div>
            <div className="flex justify-between mt-1 text-[10px] text-gray-500"><span>{uploadedMB.toFixed(1)} MB / {(file.size / 1024 / 1024).toFixed(1)} MB</span><span>{progress}%</span></div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Go Live (redirects to setup page) ──────────────────────────────────────
function TikSexyGoLive({ onBack }: { onBack: () => void }) {
  const navigate = useNavigate();
  useEffect(() => { navigate('/live/setup'); }, []);
  return (
    <div className="flex-1 flex items-center justify-center bg-black">
      <div className="w-10 h-10 border-2 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

// ─── Inbox (mirrors Chat) ─────────────────────────────────────────────────────
function TikSexyInbox() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { t, language } = useApp();
  const [threads, setThreads] = useState<any[]>([]);
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'chats' | 'members'>('chats');
  const [loading, setLoading] = useState(true);
  const [showPlanPicker, setShowPlanPicker] = useState(false);
  const [planSettings, setPlanSettings] = useState<any>({});

  useEffect(() => {
    if (!user) { setLoading(false); return; }
    fetchThreads(); fetchMembers();
    supabase.from('app_settings').select('*').then(({ data }) => { const m: any = {}; data?.forEach((r: any) => { m[r.key] = r.value; }); setPlanSettings(m); });
    const interval = setInterval(fetchThreads, 4000);
    const updateOnline = () => supabase.from('user_profiles').update({ is_online: !document.hidden, last_seen: new Date().toISOString() }).eq('id', user.id);
    updateOnline();
    const oi = setInterval(updateOnline, 8000);
    const hv = () => supabase.from('user_profiles').update({ is_online: !document.hidden, last_seen: new Date().toISOString() }).eq('id', user.id);
    document.addEventListener('visibilitychange', hv);
    return () => { clearInterval(interval); clearInterval(oi); document.removeEventListener('visibilitychange', hv); };
  }, [user]);

  async function fetchThreads() {
    if (!user) return;
    const { data: msgs } = await supabase.from('messages')
      .select('*, sender:sender_id(id,username,avatar_url,blue_tick,is_vip,last_seen,is_online), receiver:receiver_id(id,username,avatar_url,blue_tick,is_vip,last_seen,is_online)')
      .or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`).order('created_at', { ascending: false });
    if (!msgs) return;
    const map = new Map<string, any>();
    msgs.forEach((msg: any) => {
      const other = msg.sender_id === user.id ? msg.receiver : msg.sender;
      if (!other?.id) return;
      if (!map.has(other.id)) {
        const diff = other.last_seen ? Date.now() - new Date(other.last_seen).getTime() : 999999;
        map.set(other.id, { user: other, lastMessage: msg, unreadCount: 0, isOnline: !!other.is_online && diff < 30000 });
      }
      if (msg.receiver_id === user.id && !msg.read) map.get(other.id)!.unreadCount++;
    });
    setThreads(Array.from(map.values())); setLoading(false);
  }

  async function fetchMembers() {
    if (!user) return;
    const { data } = await supabase.from('user_profiles').select('*').neq('id', user.id).eq('account_status', 'active')
      .order('is_admin', { ascending: false }).order('is_business', { ascending: false }).limit(200);
    setMembers((data || []) as UserProfile[]);
  }

  const handleOpenChat = (userId: string, targetUser?: UserProfile) => {
    const isPriv = profile?.is_vip || profile?.is_business || profile?.is_admin;
    if (!isPriv && targetUser && !targetUser.is_admin && !targetUser.is_business) {
      setShowPlanPicker(true); return;
    }
    navigate(`/chat/${userId}`);
  };

  const ft = threads.filter(th => th.user.username?.toLowerCase().includes(search.toLowerCase()));
  const fm = members.filter(m => m.username?.toLowerCase().includes(search.toLowerCase()));

  if (!user) return (
    <div className="flex-1 flex flex-col items-center justify-center bg-[#050208] p-6 text-center">
      <MessageCircle className="w-16 h-16 text-primary/30 mb-4" />
      <p className="text-white font-bold text-lg">Ingia Kwanza</p>
      <button onClick={() => navigate('/login')} className="mt-4 gradient-pink text-white font-bold px-8 py-3 rounded-full">Ingia</button>
    </div>
  );

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#050208]">
      <div className="px-4 py-2 flex-shrink-0">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
          <input type="text" placeholder="Tafuta member..." value={search} onChange={e => setSearch(e.target.value)} className="input-field pl-10 py-2" />
        </div>
      </div>
      <div className="flex px-4 gap-2 mb-2 flex-shrink-0">
        {(['chats', 'members'] as const).map(tk => (
          <button key={tk} onClick={() => setTab(tk)}
            className={`flex-1 py-2 rounded-xl font-semibold text-sm ${tab === tk ? 'gradient-pink text-white' : 'text-gray-400 bg-[#1a0a1a]'}`}>
            {tk === 'chats' ? (language === 'en' ? 'Chats' : 'Mazungumzo') : t('members')}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto">
        {tab === 'chats' ? (
          ft.length === 0 ? <div className="flex items-center justify-center h-40 text-gray-500"><p>{t('chat_no_msgs')}</p></div> :
          ft.map((th: any) => (
            <button key={th.user.id} onClick={() => handleOpenChat(th.user.id, th.user)}
              className="w-full flex items-center gap-3 px-4 py-3 hover:bg-white/5 border-b border-[#1a0a1a]">
              <div className="relative">
                <div className="w-12 h-12 rounded-full overflow-hidden border border-primary/30">
                  {th.user.avatar_url ? <img src={th.user.avatar_url} alt="" className="w-full h-full object-cover" /> :
                    <div className="w-full h-full gradient-pink flex items-center justify-center"><span className="text-white font-bold">{th.user.username?.[0]?.toUpperCase()}</span></div>}
                </div>
                {th.unreadCount > 0 && <span className="absolute -top-1 -right-1 bg-primary text-white text-[10px] font-bold w-5 h-5 rounded-full flex items-center justify-center">{th.unreadCount}</span>}
              </div>
              <div className="flex-1 min-w-0 text-left">
                <div className="flex items-center gap-1">
                  <span className={`font-semibold ${th.unreadCount > 0 ? 'text-white' : 'text-gray-200'}`}>{th.user.username}</span>
                  {th.user.blue_tick && <BlueTick tickId={th.user.blue_tick} size={14} />}
                </div>
                <p className={`text-sm truncate ${th.unreadCount > 0 ? 'text-white font-semibold' : 'text-gray-400'}`}>
                  {th.lastMessage?.content ? (th.lastMessage.sender_id === th.user.id ? '' : 'Wewe: ') + th.lastMessage.content : 'Bonyeza kuanza'}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <div className={`w-2 h-2 rounded-full ${th.isOnline ? 'bg-green-400' : 'bg-gray-600'}`} />
                <span className={`text-[10px] ${th.isOnline ? 'text-green-400' : 'text-gray-500'}`}>{th.isOnline ? 'Online' : ''}</span>
              </div>
            </button>
          ))
        ) : (
          fm.map((member: UserProfile) => (
            <button key={member.id} onClick={() => handleOpenChat(member.id, member)}
              className="w-full flex items-center gap-3 px-4 py-3 hover:bg-white/5 border-b border-[#1a0a1a]">
              <div className="w-12 h-12 rounded-full overflow-hidden border border-primary/30">
                {member.avatar_url ? <img src={member.avatar_url} alt="" className="w-full h-full object-cover" /> :
                  <div className="w-full h-full gradient-pink flex items-center justify-center"><span className="text-white font-bold">{member.username?.[0]?.toUpperCase()}</span></div>}
              </div>
              <div className="flex-1 text-left">
                <div className="flex items-center gap-1">
                  <span className="text-white font-semibold">{member.username}</span>
                  {member.blue_tick && <BlueTick tickId={member.blue_tick} size={14} />}
                </div>
                <p className="text-gray-500 text-xs">{member.is_business ? 'Business Account' : 'Member'}</p>
              </div>
              <div className="text-primary text-sm">{t('send')}</div>
            </button>
          ))
        )}
      </div>
      {showPlanPicker && <PlanPickerModal onClose={() => setShowPlanPicker(false)} settings={planSettings} message="Unahitaji VIP au Business Account" onSuccess={() => setShowPlanPicker(false)} />}
    </div>
  );
}

// ─── Bottom Nav ───────────────────────────────────────────────────────────────
function TikBottomNav({ activeTab, onTab, liveBadge, inboxBadge, profileBadge }: { activeTab: string; onTab: (t: string) => void; liveBadge?: number; inboxBadge?: number; profileBadge?: number }) {
  return (
    <div className="tiksexy-mobile-nav flex-shrink-0 flex items-center justify-around bg-black border-t border-white/10 h-14 px-2">
      {[
        { key: 'home', Icon: Home, label: 'home', badge: 0 },
        { key: 'live', Icon: Radio, label: 'live', badge: liveBadge || 0 },
        { key: 'upload', Icon: Plus, label: '', isCenter: true, badge: 0 },
        { key: 'inbox', Icon: MessageCircle, label: 'inbox', badge: inboxBadge || 0 },
        { key: 'profile', Icon: User, label: 'profile', badge: profileBadge || 0 },
      ].map(item => (
        <button key={item.key} onClick={() => onTab(item.key)} className="flex flex-col items-center gap-0.5 flex-1 py-2">
          {item.isCenter ? (
            <div className="flex items-center justify-center" style={{ width: 44, height: 28, background: 'linear-gradient(90deg, #69C9D0 0%, #69C9D0 40%, #ff0050 60%, #ff0050 100%)', borderRadius: 8, position: 'relative' }}>
              <div className="absolute inset-0.5 rounded-md bg-black flex items-center justify-center">
                <Plus className="w-5 h-5 text-white" />
              </div>
            </div>
          ) : (
            <div className="relative">
              <item.Icon className={`w-6 h-6 ${activeTab === item.key ? 'text-white' : 'text-gray-500'}`} />
              {(item.badge || 0) > 0 && (
                <span style={{ position: 'absolute', top: -7, right: -9, background: '#ef4444', color: '#fff', fontSize: 9, fontWeight: 900, minWidth: 17, height: 17, borderRadius: 9, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 3px', zIndex: 9999, border: '1.5px solid #000', lineHeight: 1, pointerEvents: 'none', boxShadow: '0 2px 6px rgba(0,0,0,0.8)' }}>
                  {(item.badge || 0) > 99 ? '99+' : item.badge}
                </span>
              )}
            </div>
          )}
          {!item.isCenter && (
            <span className={`text-[10px] font-semibold ${activeTab === item.key ? 'text-white' : 'text-gray-500'}`}>{item.label}</span>
          )}
        </button>
      ))}
    </div>
  );
}

// ─── Desktop navigation: TikTok-style left rail ──────────────────────────────
function TikSexyDesktopNav({ activeTab, onTab }: { activeTab: string; onTab: (tab: string) => void }) {
  const items = [
    { key: 'home', Icon: Home, label: 'Kwako' },
    { key: 'live', Icon: Radio, label: 'LIVE' },
    { key: 'upload', Icon: Plus, label: 'Pakia' },
    { key: 'inbox', Icon: MessageCircle, label: 'Inbox' },
    { key: 'profile', Icon: User, label: 'Wasifu' },
  ];
  return (
    <aside className="tiksexy-desktop-nav" aria-label="TikSexy navigation">
      <div className="tiksexy-desktop-brand"><TikSexyLogo size={36} /><span>TikSexy</span></div>
      <nav className="tiksexy-desktop-links">
        {items.map(({ key, Icon, label }) => (
          <button key={key} type="button" onClick={() => onTab(key)}
            className={`tiksexy-desktop-link ${activeTab === key ? 'is-active' : ''} ${key === 'upload' ? 'is-upload' : ''}`}
            aria-current={activeTab === key ? 'page' : undefined}>
            <Icon size={key === 'upload' ? 23 : 22} strokeWidth={activeTab === key ? 2.6 : 2} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
      <div className="tiksexy-desktop-footer">SEXY LIVE ROOM</div>
    </aside>
  );
}

// ─── Post Viewer Overlay (from profile grid click) ────────────────────────────
function PostViewer({ posts, startIdx, onClose, myProfile, saveData, autoSwap }: {
  posts: TikPost[]; startIdx: number; onClose: () => void; myProfile: any; saveData: boolean; autoSwap: boolean;
}) {
  const [activeIdx, setActiveIdx] = useState(startIdx);
  const containerRef = useRef<HTMLDivElement>(null);
  const goNext = useCallback(() => setActiveIdx(i => Math.min(i + 1, posts.length - 1)), [posts.length]);
  const goPrev = useCallback(() => setActiveIdx(i => Math.max(i - 1, 0)), []);

  useEffect(() => {
    const el = containerRef.current; if (!el) return;
    let lw = 0;
    const h = (e: WheelEvent) => { e.preventDefault(); const n = Date.now(); if (n - lw < 400) return; lw = n; if (e.deltaY > 0) goNext(); else goPrev(); };
    el.addEventListener('wheel', h, { passive: false });
    return () => el.removeEventListener('wheel', h);
  }, [goNext, goPrev]);

  return (
    <div className="absolute inset-0 z-40 bg-black flex flex-col" ref={containerRef}>
      <div className="absolute top-3 left-3 z-50">
        <button onClick={onClose} className="w-9 h-9 rounded-full bg-black/50 flex items-center justify-center">
          <ArrowLeft className="w-5 h-5 text-white" />
        </button>
      </div>
      {posts.map((post, idx) => (
        <div key={post.id} className="absolute inset-0 transition-transform duration-300" style={{ transform: `translateY(${(idx - activeIdx) * 100}%)` }}>
          <FeedItem post={post} isActive={idx === activeIdx} onNext={goNext} onPrev={goPrev}
            myProfile={myProfile} onOpenProfile={() => {}} saveData={saveData} autoSwap={autoSwap} />
        </div>
      ))}
    </div>
  );
}

// ─── Main ─────────────────────────────────────────────────────────────────────
export default function TikSexy() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, profile } = useAuth();
  const { settings } = useApp();
  const [showFeatureAccessPicker, setShowFeatureAccessPicker] = useState(false);
  const [activeTab, setActiveTab] = useState('home');
  const [showGoLive, setShowGoLive] = useState(false);
  const [uploadFileState, setUploadFileState] = useState<File | null>(null);
  const [uploadPreview, setUploadPreview] = useState('');
  const [uploadIsVideo, setUploadIsVideo] = useState(false);
  const [uploadThumbnail, setUploadThumbnail] = useState<Blob | null>(null);
  const [uploadStep, setUploadStep] = useState<1 | 2>(1);
  const [openProfileId, setOpenProfileId] = useState<string | null>(null);
  const [postViewer, setPostViewer] = useState<{ posts: TikPost[]; idx: number } | null>(null);
  const [saveData, setSaveDataState] = useState(getSaveData());
  const [autoSwap, setAutoSwapState] = useState(getAutoSwap());
  const [feedTab, setFeedTab] = useState<'foryou' | 'following'>('foryou');
  const [showSearch, setShowSearch] = useState(false);
  const [tikLiveBadge, setTikLiveBadge] = useState(0);
  const [tikInboxBadge, setTikInboxBadge] = useState(0);
  const [tikProfileBadge, setTikProfileBadge] = useState(0);

  // Poll badges for TikSexy bottom nav
  useEffect(() => {
    if (!user) return;
    const fetchBadges = async () => {
      try {
        // Live badge: active live sessions
        const { count: lc } = await supabase.from('live_sessions').select('*', { count: 'exact', head: true }).eq('status', 'live');
        setTikLiveBadge(Math.min(lc || 0, 99));
        // Inbox badge: unread messages
        const { count: mc } = await supabase.from('messages').select('*', { count: 'exact', head: true }).eq('receiver_id', user.id).eq('read', false);
        setTikInboxBadge(Math.min(mc || 0, 99));
        // Profile badge: new followers
        const lastCheck = parseInt(localStorage.getItem('slr_tik_follower_check') || '0');
        const since = lastCheck > 0 ? new Date(lastCheck).toISOString() : new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        const { count: fc } = await supabase.from('tik_follows').select('*', { count: 'exact', head: true }).eq('following_id', user.id).gt('created_at', since);
        setTikProfileBadge(Math.min(fc || 0, 99));
      } catch {}
    };
    fetchBadges();
    const iv = setInterval(fetchBadges, 8000);
    return () => clearInterval(iv);
  }, [user?.id]);

  function handleSetSaveData(v: boolean) { setSaveDataState(v); persistSaveData(v); }
  function handleSetAutoSwap(v: boolean) { setAutoSwapState(v); persistAutoSwap(v); }

  function handleTabChange(tab: string) {
    if (tab === 'go_live') { setShowGoLive(true); return; }
    if (tab !== 'upload') { setUploadStep(1); setUploadFileState(null); if (uploadPreview) URL.revokeObjectURL(uploadPreview); setUploadPreview(''); setUploadThumbnail(null); }
    if (tab === 'live') setTikLiveBadge(0);
    if (tab === 'inbox') setTikInboxBadge(0);
    if (tab === 'profile') { setTikProfileBadge(0); try { localStorage.setItem('slr_tik_follower_check', Date.now().toString()); } catch {} }
    setActiveTab(tab); setShowGoLive(false);
  }

  function handleFileSelected(file: File, preview: string, isVideo: boolean, thumbnail?: Blob | null) {
    setUploadFileState(file); setUploadPreview(preview); setUploadIsVideo(isVideo); setUploadThumbnail(thumbnail || null); setUploadStep(2);
  }

  function handleUploadBack() {
    if (uploadStep === 2) { setUploadStep(1); setUploadFileState(null); if (uploadPreview) URL.revokeObjectURL(uploadPreview); setUploadPreview(''); setUploadThumbnail(null); }
    else setActiveTab('home');
  }

  // Hide top bar when: upload step2 showing, go live, user profile open, search open
  const showTopBar = !(activeTab === 'upload' && uploadStep === 2) && !showGoLive && !openProfileId && !showSearch;

  const renderContent = () => {
    if (showGoLive) return <TikSexyGoLive onBack={() => setShowGoLive(false)} />;
    switch (activeTab) {
      case 'home': {
        const mode = settings.feature_mode_tiksexy || 'free';
        const hasPaidAccess = Boolean(profile?.is_admin || profile?.is_vip || profile?.is_business);
        if (mode === 'payment' && !hasPaidAccess) return (
          <div className="flex-1 flex flex-col items-center justify-center bg-black px-6 text-center">
            <div className="text-5xl mb-4">🔒</div>
            <h2 className="text-white text-xl font-black">TikSexy inahitaji mpango wa kulipia</h2>
            <p className="text-gray-400 text-sm mt-2">Fungua VIP au Business Account ili kuendelea kutumia TikSexy.</p>
            {settings.payments_enabled === 'false'
              ? <p className="text-amber-300 text-xs mt-4">Malipo yamesitishwa kwa sasa. Jaribu tena baadaye.</p>
              : <button onClick={() => setShowFeatureAccessPicker(true)} className="mt-5 rounded-full gradient-pink px-7 py-3 text-white font-bold">Angalia Mipango</button>}
          </div>
        );
        return (
          <TikSexyHome
            onTabChange={handleTabChange}
            onOpenProfile={id => setOpenProfileId(id)}
            saveData={saveData}
            feedTab={feedTab}
            setFeedTab={setFeedTab}
            autoSwap={autoSwap}
            showSearch={showSearch}
            setShowSearch={setShowSearch}
            initialPostId={searchParams.get('post')}
          />
        );
      }
      case 'live': return <TikSexyLive onGoLive={() => setShowGoLive(true)} />;
      case 'upload':
        if (uploadStep === 2 && uploadFileState) return (
          <TikSexyUploadStep2 file={uploadFileState} preview={uploadPreview} isVideo={uploadIsVideo} thumbnail={uploadThumbnail} onBack={handleUploadBack} />
        );
        return <TikSexyUploadStep1 onFileSelected={handleFileSelected} onGoLive={() => setShowGoLive(true)} />;
      case 'inbox': return <TikSexyInbox />;
      case 'profile': return (
        <div className="flex-1 flex flex-col" style={{ minHeight: 0, overflow: 'hidden' }}>
          <TikSexyProfile
            onOpenProfile={id => setOpenProfileId(id)}
            onOpenPost={(post, posts, idx) => setPostViewer({ posts, idx })}
            saveData={saveData}
            setSaveData={handleSetSaveData}
            autoSwap={autoSwap}
            setAutoSwap={handleSetAutoSwap}
          />
        </div>
      );
      default: return (
        <TikSexyHome
          onTabChange={handleTabChange}
          onOpenProfile={id => setOpenProfileId(id)}
          saveData={saveData}
          feedTab={feedTab}
          setFeedTab={setFeedTab}
          autoSwap={autoSwap}
          showSearch={showSearch}
          setShowSearch={setShowSearch}
          initialPostId={searchParams.get('post')}
        />
      );
    }
  };

  const isFullscreen = activeTab === 'home';

  // Profile and other non-fullscreen tabs need proper scroll container
  const contentClass = isFullscreen && !showGoLive
    ? 'flex-1 relative overflow-hidden'
    : activeTab === 'profile' || activeTab === 'inbox' || activeTab === 'live' || activeTab === 'upload'
      ? 'flex-1 flex flex-col overflow-hidden'
      : 'flex-1 flex flex-col overflow-hidden';

  return (
    <div className="tiksexy-shell fixed inset-0 z-[100] flex flex-row bg-black" style={{ fontFamily: 'system-ui, sans-serif' }}>
      <TikSexyDesktopNav activeTab={activeTab} onTab={handleTabChange} />
      <div className="tiksexy-main-area">
      {/* Top bar */}
      {showTopBar && (
        <div className="tiksexy-topbar flex-shrink-0 flex items-center gap-2 px-3"
          style={{
            height: 52, zIndex: 50,
            background: isFullscreen ? '#000000' : 'rgba(0,0,0,0.9)',
            // Keep the top navigation in the normal layout so the entire
            // TikSexy feed starts below it instead of sliding underneath it.
            position: 'relative',
            top: 0, left: 0, right: 0,
          }}>
          {/* Back button */}
          <button onClick={() => navigate('/')}
            className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0"
            style={{ background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(8px)' }}>
            <ArrowLeft className="w-5 h-5 text-white" />
          </button>

          {/* Home: tabs + search in same row */}
          {activeTab === 'home' && (
            <>
              <div className="flex-1 flex items-center justify-center gap-4">
                <button onClick={() => setFeedTab('following')}
                  className={`text-sm font-semibold drop-shadow-md ${feedTab === 'following' ? 'text-white font-black border-b-2 border-white pb-0.5' : 'text-white/60'}`}>
                  Wafuasi
                </button>
                <div className="w-px h-4 bg-white/30" />
                <button onClick={() => setFeedTab('foryou')}
                  className={`text-sm font-semibold drop-shadow-md ${feedTab === 'foryou' ? 'text-white font-black border-b-2 border-white pb-0.5' : 'text-white/60'}`}>
                  Kwako
                </button>
              </div>
              <button
                onClick={() => setShowSearch(true)}
                className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0"
                style={{ background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(8px)' }}>
                <Search className="w-5 h-5 text-white" />
              </button>
            </>
          )}

          {/* Live tab */}
          {activeTab === 'live' && <span className="flex-1 text-center text-white font-black text-base">LIVE</span>}
          {activeTab === 'inbox' && <span className="flex-1 text-center text-white font-black text-base">Inbox</span>}

          {/* Profile tab: title + Save Data toggle + Auto-swap toggle */}
          {activeTab === 'profile' && (
            <>
              <span className="flex-1 text-center text-white font-black text-base">Profaili</span>
              {/* Auto-swap toggle */}
              <button onClick={() => { const v = !autoSwap; handleSetAutoSwap(v); toast.info(v ? '🔄 Auto-Swap: ON' : '⏸ Auto-Swap: OFF'); }}
                className="flex items-center gap-1 bg-white/10 px-2 py-1 rounded-full flex-shrink-0" title="Auto Swap">
                <RefreshCw className={`w-3.5 h-3.5 ${autoSwap ? 'text-green-400' : 'text-gray-400'}`} />
                <span className={`text-[10px] font-bold ${autoSwap ? 'text-green-400' : 'text-gray-400'}`}>{autoSwap ? 'ON' : 'OFF'}</span>
              </button>
              {/* Save Data toggle */}
              <button onClick={() => { const v = !saveData; handleSetSaveData(v); toast.info(v ? '💾 Data Saver: ON' : '📶 Data Saver: OFF'); }}
                className="flex items-center gap-1 bg-white/10 px-2 py-1 rounded-full flex-shrink-0">
                {saveData ? <WifiOff className="w-3.5 h-3.5 text-yellow-400" /> : <Wifi className="w-3.5 h-3.5 text-green-400" />}
                <span className={`text-[10px] font-bold ${saveData ? 'text-yellow-400' : 'text-green-400'}`}>{saveData ? 'ON' : 'OFF'}</span>
              </button>
            </>
          )}
          {activeTab === 'upload' && <span className="flex-1 text-center text-white font-black text-base">Pakia</span>}

          {activeTab !== 'home' && activeTab !== 'profile' && <div className="w-9 h-9 flex-shrink-0" />}
        </div>
      )}

      {/* Content */}
      {activeTab !== 'upload' && (settings.feature_mode_tiksexy || 'free') === 'ads' && !showGoLive && <AdSlot placement="tiksexy" />}
      <div className={`${isFullscreen && !showGoLive ? 'flex-1 relative' : 'flex-1 flex flex-col'}`}
        style={isFullscreen && !showGoLive ? { display: 'flex', flexDirection: 'column' } : {}}>
        {renderContent()}
      </div>

      {/* Bottom nav - always visible (including live tab now inline) */}
      {!showGoLive && <TikBottomNav activeTab={activeTab} onTab={handleTabChange} liveBadge={tikLiveBadge} inboxBadge={tikInboxBadge} profileBadge={tikProfileBadge} />}

      </div>

      {showFeatureAccessPicker && <PlanPickerModal onClose={() => setShowFeatureAccessPicker(false)} settings={settings} message="Fungua TikSexy kwa VIP au Business" />}

      {/* User Profile overlay */}
      {openProfileId && (
        <div className="absolute inset-0 z-[200] bg-black">
          <TikSexyUserProfile userId={openProfileId} onClose={() => setOpenProfileId(null)}
            onOpenPost={(post, posts, idx) => { setOpenProfileId(null); setPostViewer({ posts, idx }); }} />
        </div>
      )}

      {/* Post viewer from profile grid */}
      {postViewer && (
        <PostViewer posts={postViewer.posts} startIdx={postViewer.idx} onClose={() => setPostViewer(null)}
          myProfile={profile} saveData={saveData} autoSwap={autoSwap} />
      )}
    </div>
  );
}