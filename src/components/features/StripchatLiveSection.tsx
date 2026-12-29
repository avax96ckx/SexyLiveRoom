import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, Radio, Users, Eye, Play } from 'lucide-react';
import StripchatPlayer from '@/components/features/StripchatPlayer';

type StripchatModel = {
  id?: string | number;
  username: string;
  status?: string;
  tags?: string[];
  modelsCountry?: string;
  languages?: string[];
  viewersCount?: number;
  snapshotUrl?: string;
  popularSnapshotUrl?: string;
  verifiedPopularSnapshotUrl?: string;
  avatarUrl?: string | null;
  previewUrlThumbSmall?: string;
};

function getModels(payload: any): StripchatModel[] {
  const source = Array.isArray(payload) ? payload : payload?.models;
  const rows = Array.isArray(source)
    ? source
    : source && typeof source === 'object'
      ? Object.entries(source).map(([id, model]: [string, any]) => ({ id, ...model }))
      : [];
  // The online endpoint is authoritative. Never keep showing a model that has
  // disappeared from the latest response or is explicitly marked offline.
  return rows.filter((model: any) =>
    model && typeof model.username === 'string' &&
    ['public', 'p2p', 'private', 'groupshow'].includes(String(model.status || '').toLowerCase())
  );
}

export default function StripchatLiveSection({ homeCard = false }: { homeCard?: boolean }) {
  const [models, setModels] = useState<StripchatModel[]>([]);
  const [selected, setSelected] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState('');

  const loadModels = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const response = await fetch('/api/stripchat/models', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || 'Stripchat API haipatikani.');
      const next = getModels(payload);
      setModels(next);
      setSelected(current => next.some(model => model.username === current) ? current : '');
      setError('');
      setUpdatedAt(new Date().toLocaleTimeString());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Imeshindikana kupakia live models.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadModels();
    const timer = window.setInterval(() => { void loadModels(true); }, 30_000);
    return () => window.clearInterval(timer);
  }, [loadModels]);

  const filtered = useMemo(() => models.filter(model => {
    const term = search.trim().toLowerCase();
    return !term || model.username.toLowerCase().includes(term) ||
      String(model.modelsCountry || '').toLowerCase().includes(term) ||
      (model.tags || []).some(tag => String(tag).toLowerCase().includes(term));
  }), [models, search]);

  const active = models.find(model => model.username === selected);
  const totalViewers = models.reduce((sum, model) => sum + Number(model.viewersCount || 0), 0);

  return (
    <section className={homeCard ? "mx-3 mb-4 overflow-hidden rounded-2xl border border-pink-500/30 bg-[#0d0710] shadow-[0_12px_40px_rgba(236,72,153,0.10)]" : "mt-5 px-4 pb-8"} aria-label="WORLD LIVE SEXY Stripchat live models">
      <div className={homeCard ? "space-y-3 p-3 sm:p-4" : "rounded-2xl border border-pink-500/25 bg-[#100710] p-3 sm:p-4 space-y-3"}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-white text-base sm:text-lg font-black">
              <Radio className="w-5 h-5 text-pink-400" /> WORLD LIVE SEXY
              <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[9px] font-black text-red-300">LIVE</span>
            </h2>
            <p className="mt-1 text-[11px] text-gray-400">Matangazo ya moja kwa moja kutoka Stripchat duniani kote.</p>
          </div>
          <button type="button" onClick={() => void loadModels()} disabled={loading}
            className="shrink-0 rounded-xl bg-pink-500/15 p-2 text-pink-300 disabled:opacity-50" aria-label="Refresh Stripchat models">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-white/5 p-2.5">
            <p className="text-xl font-black text-white tabular-nums">{models.length}</p>
            <p className="text-[10px] text-gray-400">Models online</p>
          </div>
          <div className="rounded-xl bg-white/5 p-2.5">
            <p className="flex items-center gap-1 text-xl font-black text-white tabular-nums"><Users className="h-4 w-4 text-pink-300" />{totalViewers.toLocaleString()}</p>
            <p className="text-[10px] text-gray-400">Watazamaji</p>
          </div>
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" />
          <input value={search} onChange={event => setSearch(event.target.value)}
            placeholder="Tafuta model, nchi au category..." aria-label="Tafuta Stripchat model"
            className="w-full rounded-xl border border-white/10 bg-black/40 py-2.5 pl-9 pr-3 text-sm text-white outline-none focus:border-pink-500/50" />
        </div>

        {error && <p className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-200">{error}</p>}
        {loading && models.length === 0 && <p className="py-5 text-center text-xs text-gray-400">Inatafuta Stripchat live...</p>}
        {!loading && !error && filtered.length === 0 && (
          <p className="py-5 text-center text-xs text-gray-400">Hakuna model live iliyopatikana kwa sasa.</p>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {filtered.map(model => {
            // API image URLs are used directly and only for models in the latest online response.
            const imageUrl = model.snapshotUrl || model.popularSnapshotUrl ||
              model.verifiedPopularSnapshotUrl || model.previewUrlThumbSmall || model.avatarUrl || '';
            const isSelected = selected === model.username;
            return (
              <button type="button" key={String(model.id || model.username)}
                onClick={() => setSelected(isSelected ? '' : model.username)}
                className={`min-w-0 overflow-hidden rounded-xl border text-left transition-colors ${isSelected ? 'border-pink-400 ring-1 ring-pink-400/50 bg-pink-500/10' : 'border-white/10 bg-white/[0.03] hover:border-pink-500/40'}`}>
                <div className="relative aspect-[4/3] bg-[#211421]">
                  {imageUrl ? <img src={imageUrl} alt={model.username} loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : (
                    <div className="flex h-full items-center justify-center text-pink-300/50"><Radio className="h-8 w-8" /></div>
                  )}
                  <span className="absolute left-2 top-2 rounded-full bg-red-600 px-2 py-0.5 text-[9px] font-black text-white">LIVE</span>
                  <span className="absolute bottom-2 right-2 flex items-center gap-1 rounded-full bg-black/70 px-2 py-1 text-[9px] text-white">
                    <Eye className="h-3 w-3" />{Number(model.viewersCount || 0).toLocaleString()}
                  </span>
                  {isSelected && <span className="absolute inset-0 flex items-center justify-center bg-black/35"><Play className="h-10 w-10 fill-white text-white" /></span>}
                </div>
                <div className="p-2">
                  <p className="truncate text-xs font-bold text-white">@{model.username}</p>
                  <p className="mt-0.5 truncate text-[10px] text-gray-400">{model.modelsCountry || 'Live now'}{model.status ? ' · ' + model.status : ''}</p>
                  {!!model.tags?.length && <p className="mt-1 truncate text-[9px] text-pink-300/80">{model.tags.slice(0, 2).join(' · ')}</p>}
                </div>
              </button>
            );
          })}
        </div>

        {active && (
          <div className="space-y-2 border-t border-white/10 pt-3">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-sm font-black text-white">WORLD LIVE SEXY · @{active.username}</p>
              <button type="button" onClick={() => setSelected('')} className="shrink-0 text-xs font-bold text-pink-300">Funga player</button>
            </div>
            <StripchatPlayer modelName={active.username} />
            <p className="text-[10px] text-gray-500">Official Stripcash Player · Video inaonyeshwa moja kwa moja kutoka Stripchat.</p>
          </div>
        )}
        <p className="text-right text-[9px] text-gray-600">Sasisho: {updatedAt || '—'} · kila sekunde 30</p>
      </div>
    </section>
  );
}
