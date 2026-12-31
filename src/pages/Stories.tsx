import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { ArrowLeft, Plus, X, ChevronLeft, ChevronRight, Eye, Send, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';

type Story = {
  id: string; user_id: string; media_url: string; media_type: 'image' | 'video';
  caption: string | null; created_at: string; expires_at: string;
  user_profiles?: { username?: string; avatar_url?: string | null };
};

export default function Stories() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [stories, setStories] = useState<Story[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Story | null>(null);
  const [caption, setCaption] = useState('');
  const [uploading, setUploading] = useState(false);
  const [reply, setReply] = useState('');
  const [replying, setReplying] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.from('stories')
      .select('id,user_id,media_url,media_type,caption,created_at,expires_at,user_profiles(username,avatar_url)')
      .eq('status', 'active').gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false }).limit(100);
    if (error) {
      console.error('[Stories] load failed:', error);
      toast.error('Stories bado hazijawashwa kwenye database. Migration inahitajika.');
      setStories([]);
    } else setStories((data || []) as unknown as Story[]);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const uploadStory = async (file?: File) => {
    if (!file || !user?.id) return;
    if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
      toast.error('Chagua picha au video.'); return;
    }
    if (file.size > 100 * 1024 * 1024) { toast.error('Faili limezidi 100MB.'); return; }
    setUploading(true);
    try {
      const ext = file.name.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '') || 'bin';
      const path = user.id + '/' + crypto.randomUUID() + '.' + ext;
      const { error: storageError } = await supabase.storage.from('stories').upload(path, file, { upsert: false, contentType: file.type });
      if (storageError) throw storageError;
      const { data: urlData } = supabase.storage.from('stories').getPublicUrl(path);
      const { error } = await supabase.from('stories').insert({
        user_id: user.id, media_url: urlData.publicUrl,
        media_type: file.type.startsWith('video/') ? 'video' : 'image',
        caption: caption.trim() || null, status: 'active',
      });
      if (error) throw error;
      setCaption(''); toast.success('Story imechapishwa na itaondoka baada ya saa 24.'); await load();
    } catch (error: any) {
      console.error('[Stories] upload failed:', error);
      toast.error(error?.message || 'Imeshindikana kupakia Story. Hakikisha migration ya Stories imewekwa.');
    } finally { setUploading(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  const openStory = async (story: Story) => {
    setSelected(story);
    if (user?.id && user.id !== story.user_id) {
      const { error } = await supabase.from('story_views').upsert(
        { story_id: story.id, viewer_id: user.id }, { onConflict: 'story_id,viewer_id', ignoreDuplicates: true }
      );
      if (error) console.warn('[Stories] view tracking unavailable:', error.message);
    }
  };

  const sendReply = async () => {
    if (!selected || !reply.trim()) return;
    setReplying(true);
    const { error } = await supabase.from('story_replies').insert({ story_id: selected.id, sender_id: user?.id, message: reply.trim() });
    setReplying(false);
    if (error) toast.error('Imeshindikana kutuma jibu.'); else { setReply(''); toast.success('Jibu limetumwa.'); }
  };

  const ownStories = stories.filter(s => s.user_id === user?.id);
  const others = stories.filter(s => s.user_id !== user?.id);
  const profile = (s: Story) => Array.isArray(s.user_profiles) ? s.user_profiles[0] : s.user_profiles;
  const move = (direction: number) => {
    if (!selected) return;
    const index = stories.findIndex(s => s.id === selected.id);
    const next = stories[index + direction];
    if (next) void openStory(next); else setSelected(null);
  };

  return <main className="min-h-screen bg-[#09040c] text-white p-4 pb-24">
    <header className="flex items-center gap-3 mb-5">
      <button onClick={() => navigate(-1)} className="rounded-xl bg-white/10 p-2" aria-label="Rudi"><ArrowLeft /></button>
      <div className="flex-1"><h1 className="text-xl font-black">Stories</h1><p className="text-xs text-gray-400">Picha na video zinazopotea baada ya saa 24</p></div>
      <button onClick={() => void load()} className="rounded-xl bg-white/10 p-2" aria-label="Refresh"><RefreshCw className={loading ? 'animate-spin' : ''} size={18} /></button>
    </header>

    <section className="rounded-2xl border border-pink-500/30 bg-pink-500/5 p-4 mb-5 space-y-3">
      <div className="flex items-center gap-2"><Plus className="text-pink-400" size={18}/><h2 className="font-bold">Tengeneza Story</h2></div>
      <textarea value={caption} onChange={e => setCaption(e.target.value)} maxLength={180} placeholder="Andika maelezo mafupi (hiari)..." className="w-full rounded-xl border border-white/10 bg-black/30 p-3 text-sm outline-none focus:border-pink-500" rows={2}/>
      <input ref={fileRef} type="file" accept="image/*,video/mp4,video/webm,video/quicktime" className="hidden" onChange={e => void uploadStory(e.target.files?.[0])}/>
      <button disabled={uploading || !user} onClick={() => fileRef.current?.click()} className="w-full rounded-xl bg-gradient-to-r from-pink-600 to-fuchsia-500 py-3 font-bold disabled:opacity-50">{uploading ? 'Inapakia...' : '＋ Ongeza picha au video'}</button>
    </section>

    {loading ? <p className="py-10 text-center text-gray-400">Inapakia Stories...</p> : stories.length === 0 ?
      <div className="rounded-2xl border border-white/10 bg-white/5 p-6 text-center"><p className="font-bold">Hakuna Stories kwa sasa</p><p className="mt-1 text-xs text-gray-400">Unaweza kuwa wa kwanza kuweka Story.</p></div> :
      <div className="space-y-5">
        {[{ title: 'Stories zako', data: ownStories }, { title: 'Stories za watu wengine', data: others }].map(group => group.data.length > 0 && <section key={group.title}><h2 className="mb-3 text-sm font-bold text-gray-300">{group.title}</h2><div className="flex gap-4 overflow-x-auto pb-2">{group.data.map(s => { const p = profile(s); return <button key={s.id} onClick={() => void openStory(s)} className="w-20 shrink-0 text-center"><div className="mx-auto h-16 w-16 rounded-full bg-gradient-to-tr from-pink-500 to-fuchsia-500 p-[3px]"><div className="h-full w-full overflow-hidden rounded-full bg-[#170d1a]">{p?.avatar_url ? <img src={p.avatar_url} className="h-full w-full object-cover" alt=""/> : <div className="flex h-full items-center justify-center text-xl font-black">{p?.username?.[0]?.toUpperCase() || 'S'}</div>}</div></div><span className="mt-1 block truncate text-[11px]">{s.user_id === user?.id ? 'Wewe' : p?.username || 'Member'}</span></button>; })}</div></section>)}
      </div>}

    {selected && <div className="fixed inset-0 z-[10050] flex items-center justify-center bg-black/95 p-3">
      <div className="relative flex h-[min(88vh,760px)] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#130b16]">
        <div className="absolute left-0 right-0 top-0 z-10 flex items-center justify-between bg-gradient-to-b from-black/80 to-transparent p-3"><span className="text-sm font-bold">{profile(selected)?.username || 'Story'}</span><button onClick={() => setSelected(null)} aria-label="Funga"><X/></button></div>
        <div className="flex min-h-0 flex-1 items-center justify-center bg-black">{selected.media_type === 'video' ? <video src={selected.media_url} controls autoPlay playsInline className="max-h-full max-w-full"/> : <img src={selected.media_url} alt={selected.caption || 'Story'} className="max-h-full max-w-full object-contain"/>}</div>
        {selected.caption && <p className="p-3 text-sm">{selected.caption}</p>}
        <div className="flex items-center gap-2 border-t border-white/10 p-3"><input value={reply} onChange={e => setReply(e.target.value)} placeholder="Jibu Story..." className="min-w-0 flex-1 rounded-xl bg-white/10 px-3 py-2 text-sm outline-none"/><button disabled={replying || !reply.trim() || selected.user_id === user?.id} onClick={() => void sendReply()} className="rounded-xl bg-pink-600 p-2 disabled:opacity-40" aria-label="Tuma jibu"><Send size={18}/></button></div>
        <div className="absolute inset-y-1/2 left-2 right-2 flex -translate-y-1/2 justify-between pointer-events-none"><button onClick={() => move(-1)} className="pointer-events-auto rounded-full bg-black/40 p-2"><ChevronLeft/></button><button onClick={() => move(1)} className="pointer-events-auto rounded-full bg-black/40 p-2"><ChevronRight/></button></div>
      </div>
    </div>}
  </main>;
}
