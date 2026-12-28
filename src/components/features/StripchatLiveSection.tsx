import { useCallback, useEffect, useMemo, useState } from 'react';
import { Radio, Search, Users, RefreshCw } from 'lucide-react';
import StripchatPlayer from '@/components/features/StripchatPlayer';

type Model = {
  username?: string;
  country?: string;
  viewersCount?: number;
  snapshotUrl?: string;
  snapshot?: string;
  image?: string;
};

function extractModels(payload: any): Model[] {
  const list = Array.isArray(payload) ? payload
    : Array.isArray(payload?.models) ? payload.models
    : Array.isArray(payload?.data) ? payload.data
    : Array.isArray(payload?.result) ? payload.result
    : Array.isArray(payload?.items) ? payload.items : [];
  return list.filter((item: any) => item && typeof item.username === 'string');
}

export default function StripchatLiveSection() {
  const [models, setModels] = useState<Model[]>([]);
  const [selected, setSelected] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (quiet = false) => {
    try {
      const response = await fetch('/api/stripchat/models', { headers: { Accept: 'application/json' } });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || 'Imeshindikana kupata live models.');
      const list = extractModels(payload);
      setModels(list);
      setSelected(current => list.some(m => m.username === current) ? current : (list[0]?.username || ''));
      setError('');
    } catch (e) {
      if (!quiet) setError(e instanceof Error ? e.message : 'Hitilafu ya Stripchat API.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { void load(true); }, 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const filtered = useMemo(() => models.filter(model =>
    !search || model.username?.toLowerCase().includes(search.toLowerCase()) ||
    model.country?.toLowerCase().includes(search.toLowerCase())
  ), [models, search]);
  const current = models.find(model => model.username === selected);

  return (
    <section className="mx-4 mb-6 mt-5 overflow-hidden rounded-2xl border border-pink-500/25 bg-[#130914]">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-black text-white">
            <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
            STRIPCHAT LIVE
            <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-black text-red-300">{models.length} ONLINE</span>
          </h2>
          <p className="mt-1 text-[10px] text-gray-400">Live streams za Stripchat zinaonekana hapa pamoja na Sexy Live.</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading}
          className="flex-shrink-0 rounded-xl bg-white/10 p-2 text-white disabled:opacity-50" aria-label="Refresh Stripchat models">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div className="space-y-3 p-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" />
          <input value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Tafuta Stripchat model au nchi..."
            className="w-full rounded-full border border-white/10 bg-white/[0.06] py-2.5 pl-9 pr-3 text-sm text-white outline-none placeholder:text-gray-500 focus:border-pink-500/50" />
        </div>

        {loading && <p className="py-5 text-center text-xs text-gray-400">Inatafuta live models...</p>}
        {error && <p className="rounded-xl bg-red-500/10 p-3 text-xs text-red-200">{error}</p>}
        {!loading && !error && filtered.length === 0 && (
          <div className="rounded-xl bg-white/[0.04] px-3 py-5 text-center">
            <Radio className="mx-auto mb-2 h-7 w-7 text-gray-500" />
            <p className="text-sm font-bold text-white">Hakuna Stripchat model online kwa sasa</p>
            <p className="mt-1 text-[10px] text-gray-500">Orodha itajisasisha yenyewe baada ya sekunde 30.</p>
          </div>
        )}

        {current && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-sm font-bold text-white">@{current.username}</p>
              <span className="flex-shrink-0 text-[10px] text-gray-400"><Users className="mr-1 inline h-3 w-3" />{Number(current.viewersCount || 0).toLocaleString()}</span>
            </div>
            <StripchatPlayer modelName={current.username || ''} />
          </div>
        )}

        {filtered.length > 0 && (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
            {filtered.map(model => (
              <button key={model.username} type="button" onClick={() => setSelected(model.username || '')}
                className={`overflow-hidden rounded-xl border text-left transition ${selected === model.username ? 'border-pink-500 bg-pink-500/10' : 'border-white/10 bg-white/[0.03]'}`}>
                <div className="relative aspect-[4/5] bg-white/5">
                  {(model.snapshotUrl || model.snapshot || model.image) && (
                    <img src={model.snapshotUrl || model.snapshot || model.image} alt="" loading="lazy" className="h-full w-full object-cover" />
                  )}
                  <span className="absolute left-1 top-1 rounded-full bg-red-600 px-1.5 py-0.5 text-[8px] font-black text-white">LIVE</span>
                </div>
                <div className="p-1.5">
                  <p className="truncate text-[10px] font-bold text-white">{model.username}</p>
                  <p className="truncate text-[9px] text-gray-400">{model.country || 'Online'} · {Number(model.viewersCount || 0).toLocaleString()} viewers</p>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
