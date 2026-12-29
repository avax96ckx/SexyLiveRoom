import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, Radio, Users, ExternalLink, CreditCard, Clock, Save } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';
import StripchatPlayer from '@/components/features/StripchatPlayer';

type Model = {
  username?: string;
  status?: string;
  tags?: string[] | string;
  modelsCountry?: string;
  languages?: string[] | string;
  viewersCount?: number;
  snapshotUrl?: string;
  popularSnapshotUrl?: string;
  verifiedPopularSnapshotUrl?: string;
  avatarUrl?: string | null;
  previewUrlThumbSmall?: string;
};

function extractModels(payload: any): Model[] {
  const list = Array.isArray(payload) ? payload
    : Array.isArray(payload?.models) ? payload.models
    : Array.isArray(payload?.data) ? payload.data
    : Array.isArray(payload?.result) ? payload.result
    : Array.isArray(payload?.items) ? payload.items : [];
  return list.filter((item: any) => item && typeof item.username === 'string');
}

export default function StripchatAdminPanel() {
  const [models, setModels] = useState<Model[]>([]);
  const [selected, setSelected] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState('');
  const [paywallEnabled, setPaywallEnabled] = useState(false);
  const [watchMinutes, setWatchMinutes] = useState(1);
  const [savingPaywall, setSavingPaywall] = useState(false);
  useEffect(() => {
    let active = true;
    supabase.from('app_settings').select('value').eq('key', 'world_live_paywall_config').maybeSingle().then(({ data, error }) => {
      if (!active || error || !data?.value) return;
      try { const config = typeof data.value === 'string' ? JSON.parse(data.value) : data.value; setPaywallEnabled(config.enabled === true); setWatchMinutes(Math.min(1440, Math.max(1, Number(config.watchMinutes) || 1))); } catch {}
    });
    return () => { active = false; };
  }, []);
  const savePaywall = async () => {
    setSavingPaywall(true);
    const value = JSON.stringify({ enabled: paywallEnabled, watchMinutes: Math.min(1440, Math.max(1, Number(watchMinutes) || 1)) });
    const { error } = await supabase.from('app_settings').upsert({ key: 'world_live_paywall_config', value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
    setSavingPaywall(false);
    if (error) { toast.error('Imeshindikana kuhifadhi mipangilio ya malipo: ' + error.message); return; }
    window.dispatchEvent(new CustomEvent('app-settings-updated', { detail: { world_live_paywall_config: value } }));
    toast.success(paywallEnabled ? 'Mfumo wa malipo ya WORLD LIVE SEXY umewashwa.' : 'Mfumo wa malipo umezimwa. Live zote ni bure.');
  };

  const loadModels = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const response = await fetch('/api/stripchat/models', { headers: { Accept: 'application/json' } });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || 'Imeshindikana kupata models.');
      const next = extractModels(payload);
      setModels(next);
      setSelected(current => next.some(m => m.username === current) ? current : (next[0]?.username || ''));
      setLastUpdated(new Date().toLocaleTimeString());
    } catch (error) {
      if (!quiet) toast.error(error instanceof Error ? error.message : 'Hitilafu ya Stripchat API.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadModels();
    const timer = window.setInterval(() => { void loadModels(true); }, 30_000);
    return () => window.clearInterval(timer);
  }, [loadModels]);

  const filtered = useMemo(() => models.filter(model =>
    !search || model.username?.toLowerCase().includes(search.toLowerCase()) ||
    String(model.modelsCountry || '').toLowerCase().includes(search.toLowerCase())
  ), [models, search]);
  const activeModel = models.find(model => model.username === selected);

  return (
    <div className="mt-3 space-y-4">
      <div className="content-box space-y-3 p-4 border border-pink-500/30">
        <div className="flex items-center gap-2"><CreditCard className="h-5 w-5 text-primary" /><div><h2 className="font-black text-white">Malipo ya WORLD LIVE SEXY</h2><p className="text-xs text-gray-400">Kipengele cha kwanza — dhibiti muda wa bure kwa kila live.</p></div></div>
        <div className="flex items-center justify-between rounded-xl bg-white/5 p-3"><div><p className="font-bold text-white text-sm">Mfumo wa malipo</p><p className="text-[11px] text-gray-400">{paywallEnabled ? "WASHWA — wasio VIP watawekewa kikomo" : "ZIMA — kila mtu anaangalia bure"}</p></div><button type="button" role="switch" aria-checked={paywallEnabled} onClick={() => setPaywallEnabled(v => !v)} className={"relative h-8 w-14 rounded-full transition-colors " + (paywallEnabled ? "bg-pink-600" : "bg-gray-700")}><span className={"absolute top-1 h-6 w-6 rounded-full bg-white transition-transform " + (paywallEnabled ? "translate-x-7" : "translate-x-1")} /></button></div>
        <label className="block text-sm font-semibold text-white"><span className="mb-2 flex items-center gap-2"><Clock className="h-4 w-4 text-pink-300" /> Muda wa bure kwa kila live (dakika)</span><input type="number" min={1} max={1440} step={1} value={watchMinutes} onChange={event => setWatchMinutes(Math.min(1440, Math.max(1, Number(event.target.value) || 1)))} disabled={!paywallEnabled} className="input-field w-full disabled:opacity-50" /></label>
        <p className="text-[11px] leading-relaxed text-gray-400">Muda unaanza upya kila mtumiaji anapofungua live nyingine. VIP na Business hawatawekewa kikomo. Ukizima, live zote zitakuwa bure mara moja.</p>
        <button type="button" onClick={() => void savePaywall()} disabled={savingPaywall} className="btn-primary flex w-full items-center justify-center gap-2 disabled:opacity-50"><Save className="h-4 w-4" />{savingPaywall ? "Inahifadhi..." : "Hifadhi mipangilio ya malipo"}</button>
      </div>
      <div className="content-box space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 font-black text-white"><Radio className="h-5 w-5 text-primary" /> Stripchat Live Models</h2>
            <p className="mt-1 text-xs text-gray-400">Orodha inatoka moja kwa moja kwenye Aggregators API. Inasasishwa kila sekunde 30.</p>
            <p className="mt-2 text-xs text-pink-300">Models zinaonekana moja kwa moja ndani ya ukurasa wa Sexy Live.</p>
          </div>
          <button type="button" onClick={() => void loadModels()} disabled={loading}
            className="rounded-xl bg-primary/15 p-2 text-primary disabled:opacity-50" title="Refresh models">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-white/5 p-3"><p className="text-xl font-black text-white">{models.length}</p><p className="text-[11px] text-gray-400">Models online</p></div>
          <div className="rounded-xl bg-white/5 p-3"><p className="text-xl font-black text-white">{models.reduce((sum, m) => sum + Number(m.viewersCount || 0), 0).toLocaleString()}</p><p className="flex items-center gap-1 text-[11px] text-gray-400"><Users className="h-3 w-3" /> Viewers (API)</p></div>
        </div>
        <p className="text-[10px] text-gray-500">Sasisho la mwisho: {lastUpdated || '—'}</p>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Tafuta username au nchi..." className="input-field w-full pl-9" />
        </div>
        {loading && <p className="py-4 text-center text-sm text-gray-400">Inatafuta models...</p>}
        {!loading && filtered.length === 0 && <p className="py-5 text-center text-sm text-gray-400">Hakuna model online iliyopatikana kwa sasa.</p>}
        <div className="max-h-72 space-y-2 overflow-y-auto">
          {filtered.map(model => (
            <button type="button" key={model.username} onClick={() => setSelected(model.username || '')}
              className={`flex w-full items-center gap-3 rounded-xl border p-2 text-left ${selected === model.username ? 'border-primary bg-primary/10' : 'border-white/10 bg-white/[0.03]'}`}>
              <div className="h-11 w-11 flex-shrink-0 overflow-hidden rounded-lg bg-white/10">
                {(model.status !== 'offline' && (model.snapshotUrl || model.popularSnapshotUrl || model.verifiedPopularSnapshotUrl || model.previewUrlThumbSmall || model.avatarUrl)) && <img src={model.snapshotUrl || model.popularSnapshotUrl || model.verifiedPopularSnapshotUrl || model.previewUrlThumbSmall || model.avatarUrl || ''} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />}
              </div>
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold text-white">{model.username}</span><span className="block truncate text-[10px] text-gray-400">{model.modelsCountry || 'Country haijaainishwa'} · {Number(model.viewersCount || 0).toLocaleString()} viewers</span></span>
              <span className="rounded-full bg-red-500/15 px-2 py-1 text-[9px] font-bold text-red-300">ONLINE</span>
            </button>
          ))}
        </div>
      </div>
      {activeModel && (
        <div className="content-box space-y-3 p-4">
          <div className="flex items-center justify-between gap-2"><h3 className="font-bold text-white">Player Preview: @{activeModel.username}</h3><a href={`https://go.septaent.com/${encodeURIComponent(activeModel.username || '')}`} target="_blank" rel="noreferrer" className="text-xs text-primary"><ExternalLink className="inline h-3 w-3" /> Fungua profile</a></div>
          <StripchatPlayer modelName={activeModel.username || ''} />
          <p className="text-[10px] leading-relaxed text-gray-500">Player rasmi ya Stripchat JS Mode. Stream haipakuliwi wala kuhifadhiwa kwenye Sexy Live Room.</p>
        </div>
      )}
    </div>
  );
}
