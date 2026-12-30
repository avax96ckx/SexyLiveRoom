import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw, Search, Radio, Users, Eye, Play, ChevronLeft, ChevronRight, X, Share2, Gift } from 'lucide-react';
import StripchatPlayer from '@/components/features/StripchatPlayer';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { PlanPickerModal } from '@/pages/Services';
import { toast } from 'sonner';

type LiveModel = {
  id?: string | number; username: string; status?: string; tags?: string[];
  modelsCountry?: string; languages?: string[]; viewersCount?: number;
  snapshotUrl?: string; popularSnapshotUrl?: string; verifiedPopularSnapshotUrl?: string;
  avatarUrl?: string | null; previewUrlThumbSmall?: string;
};

function WorldLiveGiftModal({ senderProfile, onClose }: { senderProfile: any; onClose: () => void }) {
  const { user, refreshProfile } = useAuth();
  const gifts = [
    { emoji: '🌹', name: 'Waridi', amount: 100 },
    { emoji: '💐', name: 'Maua', amount: 200 },
    { emoji: '🍫', name: 'Chokoleti', amount: 500 },
    { emoji: '💎', name: 'Almasi', amount: 1000 },
    { emoji: '🏆', name: 'Trophy', amount: 5000 },
    { emoji: '🚀', name: 'Roketi', amount: 10000 },
  ];
  const [selected, setSelected] = useState(gifts[0]);
  const [sending, setSending] = useState(false);

  const sendGift = async () => {
    if (!user) { toast.error('Ingia kwenye akaunti kwanza.'); return; }
    if (senderProfile?.is_admin) { toast.info('Admin hawezi kujitumia zawadi mwenyewe.'); return; }
    setSending(true);
    try {
      const { data: sender, error: senderReadError } = await supabase
        .from('user_profiles').select('id,username,balance,gift_balance').eq('id', user.id).single();
      if (senderReadError || !sender) throw new Error('Imeshindikana kusoma salio lako.');
      const { data: admins, error: adminReadError } = await supabase
        .from('user_profiles').select('id,username,gift_balance').eq('is_admin', true).limit(1);
      if (adminReadError || !admins?.length) throw new Error('Akaunti ya kupokea zawadi ya Admin haijapatikana.');
      const admin = admins[0];
      if (admin.id === user.id) throw new Error('Admin hawezi kujitumia zawadi mwenyewe.');

      const giftBalance = Number(sender.gift_balance || 0);
      const mainBalance = Number(sender.balance || 0);
      const useGiftBalance = giftBalance >= selected.amount;
      if (!useGiftBalance && mainBalance < selected.amount) throw new Error('Salio halitoshi kutuma zawadi hii.');

      const adminGiftBalance = Number(admin.gift_balance || 0);
      const { error: creditError } = await supabase.from('user_profiles')
        .update({ gift_balance: adminGiftBalance + selected.amount }).eq('id', admin.id);
      if (creditError) throw new Error('Zawadi haikuweza kuingia kwenye akaunti ya Admin.');

      const debitUpdate = useGiftBalance
        ? supabase.from('user_profiles').update({ gift_balance: giftBalance - selected.amount }).eq('id', user.id)
        : supabase.from('user_profiles').update({ balance: mainBalance - selected.amount }).eq('id', user.id);
      const { error: debitError } = await debitUpdate;
      if (debitError) {
        await supabase.from('user_profiles').update({ gift_balance: adminGiftBalance }).eq('id', admin.id);
        throw new Error('Malipo hayakukamilika; salio lako halijakatwa.');
      }

      const { error: txError } = await supabase.from('transactions').insert([
        { user_id: admin.id, amount: selected.amount, type: 'gift_received', status: 'approved', description: `WORLD LIVE SEXY: ${selected.emoji} ${selected.name} | Kutoka: ${sender.username || 'Mwanachama'}` },
        { user_id: user.id, amount: selected.amount, type: 'gift_sent', status: 'approved', description: `WORLD LIVE SEXY: ${selected.emoji} ${selected.name} | Kwa: Admin` },
      ]);
      if (txError) {
        if (useGiftBalance) await supabase.from('user_profiles').update({ gift_balance: giftBalance }).eq('id', user.id);
        else await supabase.from('user_profiles').update({ balance: mainBalance }).eq('id', user.id);
        await supabase.from('user_profiles').update({ gift_balance: adminGiftBalance }).eq('id', admin.id);
        throw new Error('Muamala haukuhifadhiwa; jaribu tena.');
      }

      await supabase.from('notifications').insert({
        user_id: admin.id, title: '🎁 Umepokea Zawadi ya WORLD LIVE SEXY',
        message: `${sender.username || 'Mwanachama'} ametuma ${selected.emoji} ${selected.name} yenye thamani ya TZS ${selected.amount.toLocaleString()}.`,
        type: 'gift', link: '/wallet?tab=gifts',
      });
      await refreshProfile();
      toast.success(`${selected.emoji} Zawadi imetumwa kwa Admin!`);
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Imeshindikana kutuma zawadi.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="absolute inset-0 z-[10030] flex items-end justify-center bg-black/70 p-3 sm:items-center" onClick={onClose}>
      <div className="w-full max-w-sm rounded-3xl border border-pink-500/30 bg-[#170b19] p-5 shadow-2xl" onClick={event => event.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <div><h3 className="text-lg font-black text-white">Tuma Zawadi kwa Admin 🎁</h3><p className="text-xs text-gray-400">Zawadi itaingia moja kwa moja kwenye Gift Balance ya Admin.</p></div>
          <button type="button" onClick={onClose} className="rounded-full bg-white/10 p-2 text-gray-300" aria-label="Funga zawadi"><X className="h-5 w-5" /></button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {gifts.map(gift => <button key={gift.name} type="button" onClick={() => setSelected(gift)} className={`flex flex-col items-center rounded-2xl border p-3 ${selected.name === gift.name ? 'border-pink-400 bg-pink-500/20' : 'border-white/10 bg-white/5'}`}>
            <span className="text-3xl">{gift.emoji}</span><span className="mt-1 text-xs font-bold text-white">{gift.name}</span><span className="text-[10px] text-pink-200">TZS {gift.amount.toLocaleString()}</span>
          </button>)}
        </div>
        <button type="button" disabled={sending} onClick={() => void sendGift()} className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-pink-600 to-fuchsia-500 py-3.5 font-black text-white disabled:opacity-60">
          {sending ? 'Inatuma...' : `${selected.emoji} Tuma Zawadi TZS ${selected.amount.toLocaleString()}`}
        </button>
        <p className="mt-2 text-center text-[10px] text-gray-500">Salio la Gift Balance litatumika kwanza; likikosekana, salio la kawaida litatumika.</p>
      </div>
    </div>
  );
}

function getModels(payload: any): LiveModel[] {
  const source = Array.isArray(payload) ? payload : payload?.models ?? payload?.data ?? payload?.result ?? payload?.items;
  const rows = Array.isArray(source) ? source : source && typeof source === 'object'
    ? Object.entries(source).map(([id, model]: [string, any]) => ({ id, ...model })) : [];
  const seen = new Set<string>();
  return rows.filter((model: any) => {
    if (!model || typeof model.username !== 'string' || !model.username.trim()) return false;
    if (!['public', 'p2p', 'groupshow'].includes(String(model.status || '').toLowerCase())) return false;
    const key = model.username.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export default function StripchatLiveSection({ homeCard = false }: { homeCard?: boolean }) {
  const [models, setModels] = useState<LiveModel[]>([]);
  const [selected, setSelected] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState('');
  const [visibleCount, setVisibleCount] = useState(24);
  const { profile, refreshProfile } = useAuth();
  const [paywallConfig, setPaywallConfig] = useState({ enabled: false, watchMinutes: 1 });
  const [vipSettings, setVipSettings] = useState<Record<string, string>>({});
  const [watchStartedAt, setWatchStartedAt] = useState(0);
  const [watchLocked, setWatchLocked] = useState(false);
  const [showVipPicker, setShowVipPicker] = useState(false);
  const [showGiftModal, setShowGiftModal] = useState(false);
  const isVip = Boolean(profile?.is_vip || profile?.is_business);
  const paywallActive = paywallConfig.enabled && !isVip;
  const requestInFlight = useRef(false);
  const deepLinkHandled = useRef(false);
  const lastSuccessfulLoad = useRef(0);

  const watchStorageKey = useCallback((username: string) =>
    `world_live_watch_v1:${profile?.id || 'guest'}:${username.toLowerCase()}`, [profile?.id]);

  const startOrResumeWatch = useCallback((username: string) => {
    const now = Date.now();
    const durationMs = Math.max(1, paywallConfig.watchMinutes) * 60 * 1000;
    const key = watchStorageKey(username);
    if (!paywallConfig.enabled || isVip) {
      setWatchStartedAt(now);
      setWatchLocked(false);
      return;
    }
    let saved: { startedAt?: number; blockedUntil?: number } = {};
    try { saved = JSON.parse(localStorage.getItem(key) || '{}'); } catch {}
    const startedAt = Number(saved.startedAt) || 0;
    const blockedUntil = Number(saved.blockedUntil) || 0;

    if (blockedUntil > now) {
      setWatchStartedAt(startedAt || now);
      setWatchLocked(true);
      return;
    }
    if (startedAt && now < startedAt + durationMs) {
      setWatchStartedAt(startedAt);
      setWatchLocked(false);
      return;
    }
    if (startedAt && now < startedAt + durationMs + 5 * 60 * 60 * 1000) {
      const nextBlockedUntil = startedAt + durationMs + 5 * 60 * 60 * 1000;
      try { localStorage.setItem(key, JSON.stringify({ startedAt, blockedUntil: nextBlockedUntil })); } catch {}
      setWatchStartedAt(startedAt);
      setWatchLocked(true);
      return;
    }
    try { localStorage.setItem(key, JSON.stringify({ startedAt: now, blockedUntil: 0 })); } catch {}
    setWatchStartedAt(now);
    setWatchLocked(false);
  }, [isVip, paywallConfig.enabled, paywallConfig.watchMinutes, watchStorageKey]);

  const loadModels = useCallback(async (quiet = false) => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    if (!quiet) setLoading(true);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch('/api/stripchat/models', {
        method: 'GET', headers: { Accept: 'application/json' }, cache: 'no-store', signal: controller.signal,
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || 'Live hazipatikani kwa sasa.');
      const next = getModels(payload);
      setModels(previous => {
        const same = previous.length === next.length && previous.every((model, index) =>
          model.username === next[index]?.username &&
          model.status === next[index]?.status &&
          model.viewersCount === next[index]?.viewersCount &&
          model.snapshotUrl === next[index]?.snapshotUrl &&
          model.popularSnapshotUrl === next[index]?.popularSnapshotUrl
        );
        return same ? previous : next;
      });
      setSelected(current => next.some(model => model.username === current) ? current : '');
      lastSuccessfulLoad.current = Date.now();
      setUpdatedAt(new Date().toLocaleTimeString());
    } catch (cause) {
      // Retry quietly; keep the loading indicator while no live data is available.
    } finally {
      window.clearTimeout(timeout);
      requestInFlight.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const loadPaywall = async () => {
      const { data } = await supabase.from('app_settings').select('key,value');
      if (!active) return;
      const allSettings: Record<string, string> = {};
      (data || []).forEach((row: any) => { allSettings[row.key] = row.value ?? ''; });
      setVipSettings(allSettings);
      const savedConfig = allSettings.world_live_paywall_config;
      if (!savedConfig) return;
      try { const config = typeof savedConfig === 'string' ? JSON.parse(savedConfig) : savedConfig; setPaywallConfig({ enabled: config.enabled === true, watchMinutes: Math.min(1440, Math.max(1, Number(config.watchMinutes) || 1)) }); } catch {}
    };
    void loadPaywall();
    const onSettings = (event: Event) => { const value = (event as CustomEvent<Record<string, string>>).detail?.world_live_paywall_config; if (!value) return; try { const config = JSON.parse(value); setPaywallConfig({ enabled: config.enabled === true, watchMinutes: Math.min(1440, Math.max(1, Number(config.watchMinutes) || 1)) }); } catch {} };
    window.addEventListener('app-settings-updated', onSettings);
    void loadModels();
    const timer = window.setInterval(() => { if (!document.hidden && Date.now() - lastSuccessfulLoad.current >= 30000) void loadModels(true); }, 30000);
    const onVisible = () => { if (!document.hidden && Date.now() - lastSuccessfulLoad.current >= 30000) void loadModels(true); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { active = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('app-settings-updated', onSettings); };
  }, [loadModels]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return models.filter(model => !term || model.username.toLowerCase().includes(term) ||
      String(model.modelsCountry || '').toLowerCase().includes(term) ||
      (model.tags || []).some(tag => String(tag).toLowerCase().includes(term)));
  }, [models, search]);

  useEffect(() => setVisibleCount(24), [search]);

  // Open a shared link directly on the requested public model.
  useEffect(() => {
    if (deepLinkHandled.current || !models.length) return;
    const requested = new URLSearchParams(window.location.search).get('worldLive');
    if (!requested) { deepLinkHandled.current = true; return; }
    const match = models.find(model => model.username.toLowerCase() === requested.toLowerCase());
    if (match) {
      deepLinkHandled.current = true;
      setSelected(match.username);
      startOrResumeWatch(match.username);
    }
  }, [models, startOrResumeWatch]);

  const openModel = useCallback((username: string) => {
    setSelected(username);
    startOrResumeWatch(username);
    const url = new URL(window.location.href);
    url.searchParams.set('worldLive', username);
    // Keep one dedicated history entry for the overlay; changing models must not
    // create a new Back step for every next/previous tap.
    const historyState = { ...(window.history.state || {}), slrWorldLiveOverlay: true };
    if ((window.history.state as any)?.slrWorldLiveOverlay) {
      window.history.replaceState(historyState, '', url.toString());
    } else {
      window.history.pushState(historyState, '', url.toString());
    }
  }, [startOrResumeWatch]);

  const clearPlayerState = useCallback(() => {
    setSelected('');
    setWatchStartedAt(0);
    setWatchLocked(false);
    setShowVipPicker(false);
    const url = new URL(window.location.href);
    url.searchParams.delete('worldLive');
    window.history.replaceState(window.history.state || {}, '', url.toString());
  }, []);

  const closePlayer = useCallback(() => {
    if ((window.history.state as any)?.slrWorldLiveOverlay) {
      window.history.back();
      return;
    }
    clearPlayerState();
  }, [clearPlayerState]);

  useEffect(() => {
    if (!selected) return;
    const handlePlayerBack = () => {
      if ((window.history.state as any)?.slrWorldLiveOverlay) return;
      clearPlayerState();
    };
    window.addEventListener('popstate', handlePlayerBack);
    return () => window.removeEventListener('popstate', handlePlayerBack);
  }, [selected, clearPlayerState]);

  const activeIndex = filtered.findIndex(model => model.username === selected);
  const active = activeIndex >= 0 ? filtered[activeIndex] : undefined;
  const totalViewers = models.reduce((sum, model) => sum + Number(model.viewersCount || 0), 0);
  useEffect(() => {
    if (!selected || !watchStartedAt || !paywallActive || watchLocked) return;
    const expiresAt = watchStartedAt + paywallConfig.watchMinutes * 60 * 1000;
    const lockNow = () => {
      const blockedUntil = expiresAt + 5 * 60 * 60 * 1000;
      try { localStorage.setItem(watchStorageKey(selected), JSON.stringify({ startedAt: watchStartedAt, blockedUntil })); } catch {}
      setWatchLocked(true);
    };
    const remaining = expiresAt - Date.now();
    if (remaining <= 0) { lockNow(); return; }
    const timer = window.setTimeout(lockNow, remaining);
    return () => window.clearTimeout(timer);
  }, [selected, watchStartedAt, watchLocked, paywallActive, paywallConfig.watchMinutes, watchStorageKey]);
  const showPaywall = Boolean(active && paywallActive && watchLocked);
  const movePlayer = useCallback((direction: -1 | 1) => {
    if (!filtered.length) return;
    const current = activeIndex >= 0 ? activeIndex : 0;
    openModel(filtered[(current + direction + filtered.length) % filtered.length].username);
  }, [activeIndex, filtered, openModel]);

  useEffect(() => {
    if (!selected) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closePlayer();
      if (event.key === 'ArrowRight') movePlayer(1);
      if (event.key === 'ArrowLeft') movePlayer(-1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [selected, movePlayer, closePlayer]);

  const playerOverlay = active && typeof document !== 'undefined' ? createPortal(
    <>
    <div className="fixed inset-0 z-[10000] flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label="WORLD LIVE SEXY player">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-white/10 bg-[#100710] px-3 sm:px-5">
        <button type="button" onClick={closePlayer} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10" aria-label="Funga player"><X className="h-5 w-5" /></button>
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-black">WORLD LIVE SEXY</p><p className="truncate text-[11px] text-gray-400">@{active.username} · {active.modelsCountry || 'LIVE'}</p></div>
        <button type="button" onClick={async () => {
          const url = new URL(window.location.href);
          url.searchParams.set('worldLive', active.username);
          const data = { title: 'WORLD LIVE SEXY', text: 'Tazama live ya @' + active.username + ' kwenye WORLD LIVE SEXY', url: url.toString() };
          try {
            if (navigator.share) await navigator.share(data);
            else { await navigator.clipboard.writeText(data.url); window.alert('Kiungo cha live kimenakiliwa.'); }
          } catch (error) {
            if (error instanceof Error && error.name !== 'AbortError') {
              try { await navigator.clipboard.writeText(data.url); } catch {}
            }
          }
        }} className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white" aria-label="Shiriki live"><Share2 className="h-4 w-4" /></button>
        <button type="button" onClick={() => {
          if (!profile?.id) { toast.info('Ingia kwenye akaunti ili kutuma zawadi.'); return; }
          setShowGiftModal(true);
        }} className="flex h-10 w-10 items-center justify-center rounded-full bg-pink-600/25 text-pink-200 ring-1 ring-pink-400/30" aria-label="Tuma zawadi kwa Admin"><Gift className="h-4 w-4" /></button>
        <button type="button" onClick={() => movePlayer(-1)} disabled={filtered.length < 2} className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 disabled:opacity-30" aria-label="Live iliyopita"><ChevronLeft className="h-5 w-5" /></button>
        <button type="button" onClick={() => movePlayer(1)} disabled={filtered.length < 2} className="flex h-10 w-10 items-center justify-center rounded-full bg-pink-600 text-white disabled:opacity-30" aria-label="Live inayofuata"><ChevronRight className="h-5 w-5" /></button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black">
        <StripchatPlayer key={active.username} modelName={active.username} className={"h-full w-full rounded-none border-0 transition-all duration-500 " + (showPaywall ? "scale-[1.03] blur-2xl opacity-35" : "")} />
        {showPaywall && <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/55 p-4 backdrop-blur-2xl"><div className="w-full max-w-md rounded-3xl border border-pink-400/40 bg-[#100710]/95 p-6 text-center shadow-2xl shadow-pink-950/40"><div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-pink-500/15"><Radio className="h-7 w-7 text-pink-300" /></div><h2 className="text-lg font-black leading-snug text-white">ILI KUENDELEA KUTAZAMA LIVE HII TAFADHALI JIUNGE NA VIP MEMBER KUFURAHIA LIVE BURE</h2><p className="mt-2 text-sm text-gray-300">Muda wako wa bure kwa live hii umeisha.</p><button type="button" onClick={() => setShowVipPicker(true)} className="mt-5 w-full rounded-2xl bg-gradient-to-r from-pink-600 to-fuchsia-500 px-5 py-4 text-sm font-black text-white shadow-lg shadow-pink-900/40">BONYEZA HAPA KUJIUNGA NA VIP SASA</button></div></div>}
      </div>
      <div className="flex h-12 shrink-0 items-center justify-between border-t border-white/10 bg-[#100710] px-4 text-xs text-gray-400" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <span>{activeIndex + 1} / {filtered.length} live</span>
        <button type="button" onClick={() => movePlayer(1)} className="flex items-center gap-1 font-bold text-pink-300">Live inayofuata <ChevronRight className="h-4 w-4" /></button>
      </div>
      {showVipPicker && <PlanPickerModal onClose={() => setShowVipPicker(false)} onSuccess={() => { void refreshProfile(); setShowVipPicker(false); }} settings={vipSettings as any} message="Jiunge na VIP uendelee kutazama live bila kikomo" />}
      {showGiftModal && <WorldLiveGiftModal senderProfile={profile} onClose={() => setShowGiftModal(false)} />}
    </div>
    </>
    , document.body
  ) : null;

  return (
    <section className={homeCard ? "mx-3 mb-4 overflow-hidden rounded-2xl border border-pink-500/30 bg-[#0d0710] shadow-[0_12px_40px_rgba(236,72,153,0.10)]" : "mt-5 px-4 pb-8"} aria-label="WORLD LIVE SEXY live models">
      <div className={homeCard ? "space-y-3 p-3 sm:p-4" : "rounded-2xl border border-pink-500/25 bg-[#100710] p-3 sm:p-4 space-y-3"}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-white text-base sm:text-lg font-black"><Radio className="w-5 h-5 text-pink-400" /> WORLD LIVE SEXY <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[9px] font-black text-red-300">LIVE</span></h2>
            <p className="mt-1 text-[11px] text-gray-400">Tazama matangazo ya moja kwa moja kutoka duniani kote.</p>
          </div>
          <button type="button" onClick={() => void loadModels()} disabled={loading} className="shrink-0 rounded-xl bg-pink-500/15 p-2 text-pink-300 disabled:opacity-50" aria-label="Refresh live"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-white/5 p-2.5"><p className="text-xl font-black text-white tabular-nums">{models.length}</p><p className="text-[10px] text-gray-400">Live sasa</p></div>
          <div className="rounded-xl bg-white/5 p-2.5"><p className="flex items-center gap-1 text-xl font-black text-white tabular-nums"><Users className="h-4 w-4 text-pink-300" />{totalViewers.toLocaleString()}</p><p className="text-[10px] text-gray-400">Watazamaji</p></div>
        </div>
        <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Tafuta model, nchi au category..." aria-label="Tafuta live" className="w-full rounded-xl border border-white/10 bg-black/40 py-2.5 pl-9 pr-3 text-sm text-white outline-none focus:border-pink-500/50" /></div>
        {loading && models.length === 0 && <p className="py-5 text-center text-xs text-gray-400">◌ Inatafuta live...</p>}
        {!loading && models.length === 0 && <p className="py-5 text-center text-xs text-gray-400">◌ Bado inatafuta live...</p>}
        {models.length > 0 && filtered.length === 0 && <p className="py-5 text-center text-xs text-gray-400">Hakuna live inayolingana na utafutaji wako.</p>}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {filtered.slice(0, visibleCount).map(model => {
            const imageUrl = model.snapshotUrl || model.popularSnapshotUrl || model.verifiedPopularSnapshotUrl || model.previewUrlThumbSmall || model.avatarUrl || '';
            return <button type="button" key={String(model.id || model.username)} onClick={() => openModel(model.username)} className="min-w-0 overflow-hidden rounded-xl border border-white/10 bg-white/[0.03] text-left transition-colors hover:border-pink-500/50 active:scale-[0.99]">
              <div className="relative aspect-[4/3] bg-[#211421]">
                {imageUrl ? <img src={imageUrl} alt={model.username} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-pink-300/50"><Radio className="h-8 w-8" /></div>}
                <span className="absolute left-2 top-2 rounded-full bg-red-600 px-2 py-0.5 text-[9px] font-black text-white">LIVE</span>
                <span className="absolute bottom-2 right-2 flex items-center gap-1 rounded-full bg-black/70 px-2 py-1 text-[9px] text-white"><Eye className="h-3 w-3" />{Number(model.viewersCount || 0).toLocaleString()}</span>
                <span className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors hover:bg-black/20"><span className="flex h-10 w-10 items-center justify-center rounded-full bg-black/55"><Play className="ml-0.5 h-5 w-5 fill-white text-white" /></span></span>
              </div>
              <div className="p-2"><p className="truncate text-xs font-bold text-white">@{model.username}</p><p className="mt-0.5 truncate text-[10px] text-gray-400">{model.modelsCountry || 'Live sasa'}</p>{!!model.tags?.length && <p className="mt-1 truncate text-[9px] text-pink-300/80">{model.tags.slice(0, 2).join(' · ')}</p>}</div>
            </button>;
          })}
        </div>
        {filtered.length > visibleCount && <button type="button" onClick={() => setVisibleCount(count => count + 24)} className="w-full rounded-xl border border-pink-500/30 bg-pink-500/10 py-3 text-xs font-bold text-pink-200">Onyesha live nyingine ({filtered.length - visibleCount})</button>}
        <p className="text-right text-[9px] text-gray-600">Sasisho: {updatedAt || '—'} · kila sekunde 30</p>
      </div>
      {playerOverlay}
    </section>
  );
}
