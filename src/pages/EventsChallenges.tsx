import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { CalendarDays, Trophy, Plus, Users, Clock, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';

type Activity = {
  id: string; title: string; description: string | null; kind: 'challenge' | 'event';
  category: string | null; reward: string | null; starts_at: string; ends_at: string;
  status: 'draft' | 'published' | 'completed' | 'cancelled'; created_by: string;
  participant_count?: number; joined?: boolean;
};

export default function EventsChallenges({ adminMode = false }: { adminMode?: boolean }) {
  const { user, isAdmin } = useAuth();
  const [items, setItems] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [kind, setKind] = useState<'all' | 'challenge' | 'event'>('all');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Creator');
  const [reward, setReward] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [newKind, setNewKind] = useState<'challenge' | 'event'>('challenge');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.from('community_activities')
       .select('*')
      .order('starts_at', { ascending: true });
    if (error) {
      console.error('[EventsChallenges] load failed:', error);
      toast.error('Data za Events & Challenges hazipatikani. Database migration inahitajika.');
      setItems([]);
    } else {
      const { data: counts } = await supabase.from('community_activity_counts').select('activity_id,participant_count');
      const countMap = new Map((counts || []).map((x: any) => [x.activity_id, Number(x.participant_count) || 0]));
      const rows = (data || []).map((row: any) => ({ ...row, participant_count: countMap.get(row.id) || 0 }));
      if (user?.id) {
        const { data: joined } = await supabase.from('community_activity_participants')
          .select('activity_id').eq('user_id', user.id);
        const joinedIds = new Set((joined || []).map((x: any) => x.activity_id));
        setItems(rows.map((x: Activity) => ({ ...x, joined: joinedIds.has(x.id) })));
      } else setItems(rows);
    }
    setLoading(false);
  }, [user?.id]);

  useEffect(() => { load(); }, [load]);

  const createActivity = async () => {
    if (!isAdmin) return;
    if (!title.trim() || !startsAt || !endsAt || new Date(endsAt) <= new Date(startsAt)) {
      toast.error('Jaza jina na muda sahihi wa kuanza na kumaliza.'); return;
    }
    setSaving(true);
    const { error } = await supabase.from('community_activities').insert({
      title: title.trim(), description: description.trim() || null, kind: newKind,
      category, reward: reward.trim() || null, starts_at: new Date(startsAt).toISOString(),
      ends_at: new Date(endsAt).toISOString(), status: 'published', created_by: user?.id,
    });
    setSaving(false);
    if (error) { toast.error('Imeshindikana kuhifadhi. Hakikisha database migration imewekwa.'); console.error(error); return; }
    toast.success('Event/Challenge imechapishwa!');
    setTitle(''); setDescription(''); setReward(''); setStartsAt(''); setEndsAt('');
    load();
  };

  const join = async (activity: Activity) => {
    if (!user) { toast.error('Ingia kwenye akaunti kwanza.'); return; }
    const { error } = await supabase.from('community_activity_participants')
      .insert({ activity_id: activity.id, user_id: user.id });
    if (error) {
      if (error.code === '23505') toast.info('Tayari umeshajiunga.');
      else toast.error('Imeshindikana kujiunga. Jaribu tena.');
    } else { toast.success('Umejiunga kikamilifu!'); load(); }
  };

  const visible = items.filter(x => (kind === 'all' || x.kind === kind) &&
    (adminMode ? true : x.status === 'published'));
  const canJoin = (activity: Activity) => activity.status === 'published' &&
    new Date(activity.ends_at).getTime() > Date.now();
  const activityStatusLabel = (activity: Activity) => {
    if (activity.status === 'cancelled') return 'Imefutwa';
    if (activity.status === 'completed' || new Date(activity.ends_at).getTime() <= Date.now()) return 'Imekamilika';
    if (new Date(activity.starts_at).getTime() > Date.now()) return 'Inakuja';
    return 'Inaendelea';
  };

  return <div className="min-h-screen bg-background text-white p-4 space-y-4">
    <div className="flex items-center gap-3">
      <div className="w-11 h-11 rounded-2xl gradient-pink flex items-center justify-center"><Trophy className="w-6 h-6" /></div>
      <div className="flex-1"><h1 className="text-xl font-black">Events & Challenges</h1><p className="text-xs text-gray-400">Jiunge na mashindano, challenges na matukio ya jamii.</p></div>
      <button onClick={load} className="p-2 rounded-xl bg-white/5"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
    </div>

    {adminMode && isAdmin && <section className="rounded-2xl border border-pink-500/30 bg-pink-500/5 p-4 space-y-3">
      <h2 className="font-bold flex items-center gap-2"><Plus className="w-4 h-4 text-pink-400" /> Tengeneza Event / Challenge</h2>
      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => setNewKind('challenge')} className={`rounded-xl p-2 text-sm font-bold ${newKind === 'challenge' ? 'gradient-pink' : 'bg-white/5'}`}>🏆 Challenge</button>
        <button onClick={() => setNewKind('event')} className={`rounded-xl p-2 text-sm font-bold ${newKind === 'event' ? 'gradient-pink' : 'bg-white/5'}`}>📅 Event</button>
      </div>
      <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Jina la challenge/event" className="input-field w-full" />
      <textarea value={description} onChange={e => setDescription(e.target.value)} placeholder="Maelezo na masharti ya kushiriki..." className="input-field w-full min-h-20" />
      <div className="grid grid-cols-2 gap-2">
        <select value={category} onChange={e => setCategory(e.target.value)} className="input-field"><option>Creator</option><option>Video</option><option>Live</option><option>Community</option><option>Weekend</option></select>
        <input value={reward} onChange={e => setReward(e.target.value)} placeholder="Zawadi (hiari)" className="input-field" />
      </div>
      <label className="block text-xs text-gray-400">Muda wa kuanza<input type="datetime-local" value={startsAt} onChange={e => setStartsAt(e.target.value)} className="input-field w-full mt-1" /></label>
      <label className="block text-xs text-gray-400">Muda wa kumaliza<input type="datetime-local" value={endsAt} onChange={e => setEndsAt(e.target.value)} className="input-field w-full mt-1" /></label>
      <button disabled={saving} onClick={createActivity} className="w-full gradient-pink rounded-xl py-3 font-bold disabled:opacity-50">{saving ? 'Inahifadhi...' : 'Chapisha sasa'}</button>
    </section>}

    <div className="flex gap-2">
      {(['all', 'challenge', 'event'] as const).map(v => <button key={v} onClick={() => setKind(v)} className={`px-4 py-2 rounded-full text-xs font-bold ${kind === v ? 'gradient-pink text-white' : 'bg-white/5 text-gray-400'}`}>{v === 'all' ? 'Zote' : v === 'challenge' ? 'Challenges' : 'Events'}</button>)}
    </div>
    {loading ? <div className="text-center py-10 text-gray-400">Inapakia...</div> : visible.length === 0 ? <div className="rounded-2xl bg-white/5 p-8 text-center"><CalendarDays className="w-9 h-9 mx-auto mb-2 text-pink-400" /><p className="font-bold">Hakuna {kind === 'all' ? 'Events au Challenges' : kind === 'challenge' ? 'Challenges' : 'Events'} kwa sasa</p><p className="text-xs text-gray-500 mt-1">Rudi tena baadaye kuona shughuli mpya.</p></div> :
      <div className="space-y-3">{visible.map(item => <article key={item.id} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 space-y-3">
        <div className="flex items-start gap-3"><div className="w-10 h-10 rounded-xl bg-pink-500/15 flex items-center justify-center text-xl">{item.kind === 'challenge' ? '🏆' : '📅'}</div><div className="flex-1 min-w-0"><div className="flex items-center gap-2 flex-wrap"><h3 className="font-bold">{item.title}</h3><span className="text-[10px] uppercase rounded-full bg-pink-500/15 text-pink-300 px-2 py-1">{activityStatusLabel(item)}</span></div><p className="text-xs text-pink-300 mt-1">{item.category || 'Community'} {item.reward ? ' • Zawadi: ' + item.reward : ''}</p></div></div>
        {item.description && <p className="text-sm text-gray-300 whitespace-pre-wrap">{item.description}</p>}
        <div className="flex flex-wrap gap-3 text-[11px] text-gray-400"><span className="flex items-center gap-1"><Clock className="w-3 h-3" />Mwanzo: {new Date(item.starts_at).toLocaleString()}</span><span className="flex items-center gap-1"><Clock className="w-3 h-3" />Mwisho: {new Date(item.ends_at).toLocaleString()}</span><span className="flex items-center gap-1"><Users className="w-3 h-3" />{item.participant_count || 0} washiriki</span></div>
        {!adminMode && <button disabled={!!item.joined || !canJoin(item)} onClick={() => join(item)} className="w-full rounded-xl py-2.5 font-bold text-sm gradient-pink disabled:opacity-50">{item.joined ? '✓ Umejiunga' : canJoin(item) ? 'Jiunge sasa' : 'Ushiriki umefungwa'}</button>}
      </article>)}</div>}
  </div>;
}
