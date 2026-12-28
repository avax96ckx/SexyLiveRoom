import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Radio, Search, Users } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import StripchatPlayer from '@/components/features/StripchatPlayer';

type Model = {
  username?: string; status?: string; country?: string; viewersCount?: number;
  snapshotUrl?: string; snapshot?: string; image?: string; tags?: string[] | string;
};

function extractModels(payload: any): Model[] {
  const list = Array.isArray(payload) ? payload
    : Array.isArray(payload?.models) ? payload.models
    : Array.isArray(payload?.data) ? payload.data
    : Array.isArray(payload?.result) ? payload.result
    : Array.isArray(payload?.items) ? payload.items : [];
  return list.filter((item: any) => item && typeof item.username === 'string');
}

export default function StripchatLive() {
  const navigate = useNavigate();
  const [models, setModels] = useState<Model[]>([]);
  const [selected, setSelected] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/stripchat/models');
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || 'Imeshindikana kupata live models.');
      const list = extractModels(payload);
      setModels(list);
      setSelected(current => list.some(m => m.username === current) ? current : (list[0]?.username || ''));
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Hitilafu ya kuwasiliana na Stripchat.');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { void load(); }, 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const filtered = useMemo(() => models.filter(m =>
    !search || m.username?.toLowerCase().includes(search.toLowerCase()) ||
    m.country?.toLowerCase().includes(search.toLowerCase())
  ), [models, search]);
  const current = models.find(m => m.username === selected);

  return (
    <main className="min-h-screen bg-[#08050b] pb-10 text-white">
      <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-white/10 bg-[#100914]/95 px-4 py-3 backdrop-blur">
        <button type="button" onClick={() => navigate(-1)} className="rounded-full bg-white/10 p-2" aria-label="Rudi nyuma"><ArrowLeft className="h-5 w-5" /></button>
        <div className="flex-1"><h1 className="font-black">Stripchat Live</h1><p className="text-[11px] text-gray-400">Live models · Official JS Player</p></div>
        <span className="rounded-full bg-red-500/15 px-3 py-1 text-xs font-bold text-red-300"><Radio className="mr-1 inline h-3 w-3" /> LIVE {models.length}</span>
      </header>
      <div className="mx-auto max-w-5xl space-y-4 px-3 py-4 sm:px-5">
        <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Tafuta model..." className="input-field w-full pl-9" /></div>
        {loading && <p className="py-8 text-center text-sm text-gray-400">Inatafuta live models...</p>}
        {error && <div className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-200">{error}</div>}
        {!loading && !error && models.length === 0 && <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-8 text-center"><Radio className="mx-auto mb-3 h-10 w-10 text-gray-500" /><p className="font-bold">Hakuna model online sasa hivi</p><p className="mt-1 text-xs text-gray-400">Tafadhali jaribu tena baada ya muda.</p></div>}
        {current && <section className="space-y-2"><div className="flex items-center justify-between"><h2 className="font-bold">@{current.username}</h2><span className="text-xs text-gray-400"><Users className="mr-1 inline h-3 w-3" />{Number(current.viewersCount || 0).toLocaleString()}</span></div><StripchatPlayer modelName={current.username || ''} /></section>}
        {filtered.length > 0 && <section className="space-y-2"><h2 className="text-sm font-bold text-gray-300">Models online</h2><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">{filtered.map(model => <button type="button" key={model.username} onClick={() => setSelected(model.username || '')} className={`overflow-hidden rounded-xl border text-left ${selected === model.username ? 'border-pink-500 bg-pink-500/10' : 'border-white/10 bg-white/[0.03]'}`}><div className="aspect-[4/3] bg-white/5">{(model.snapshotUrl || model.snapshot || model.image) && <img src={model.snapshotUrl || model.snapshot || model.image} alt="" loading="lazy" className="h-full w-full object-cover" />}</div><div className="p-2"><p className="truncate text-xs font-bold">{model.username}</p><p className="mt-1 truncate text-[10px] text-gray-400">{model.country || 'Online'}</p></div></button>)}</div></section>}
        <p className="text-center text-[10px] text-gray-600">Player rasmi ya Stripchat. Picha na hali ya model zinaonyeshwa kulingana na taarifa za API wakati akiwa online.</p>
      </div>
    </main>
  );
}
