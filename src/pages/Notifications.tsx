/**
 * Notifications.tsx — v3 (Trigger bug fixed + simplified push)
 *
 * ROOT CAUSE WAS FIXED: database trigger "on_notification_insert" on notifications table
 * was calling ensure_admin_notifications() which references NEW.amount — a field that
 * doesn't exist on notifications. Every INSERT was failing with 400.
 * Fix: DROP TRIGGER on_notification_insert ON notifications (was placed on wrong table).
 *
 * Browser push strategy (simplified):
 * - Use new Notification() directly — most reliable when permission is granted
 * - SW is only needed for background (tab closed) push — not needed for foreground alerts
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { ArrowLeft, Bell, Trash2, ExternalLink, CheckCheck, RefreshCw } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { toast } from 'sonner';

// ─── Constants ────────────────────────────────────────────────────────────────
const POLL_MS = 4000;
const deletedKey = (userId: string) => `slr_del_notifs_v4_${userId}`;
const readKey = (userId: string) => `slr_read_notifs_${userId}`;
function getRead(userId: string): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(readKey(userId)) || '[]')); }
  catch { return new Set(); }
}
function addRead(userId: string, id: string) {
  try {
    const s = getRead(userId); s.add(id);
    localStorage.setItem(readKey(userId), JSON.stringify([...s].slice(-3000)));
  } catch {}
}
// Session-scoped set — resets on page reload (allows re-notification after refresh)
const SESSION_SHOWN = new Set<string>();

// ─── Icon + Route maps ────────────────────────────────────────────────────────
const ICONS: Record<string, string> = {
  general: '🔔', payment_request: '💰', payment_approved: '✅', payment_rejected: '❌',
  bonus: '🎁', welcome: '🎉', vip: '👑', vip_expiry: '⚠️', message: '💬', system: '⚙️',
  app_update: '📱', call: '📞', withdrawal_approved: '💸', withdrawal_rejected: '❌',
  withdrawal_request: '💸', sale: '💰', gift: '🎁', gift_card: '🎫', live: '🔴',
  follow: '👤', like: '❤️', comment: '💬', upload: '📤', new_upload: '📤',
  tiksexy: '🎬', malaya: '💋', video: '🎬',
  challenge: '🏆', challenge_joined: '🏆', challenge_completed: '🥇',
  event: '📅', event_reminder: '⏰',
};
const ROUTES: Record<string, string> = {
  payment_approved: '/wallet', payment_rejected: '/wallet', bonus: '/wallet',
  message: '/chat', vip: '/services', vip_expiry: '/wallet', withdrawal_approved: '/wallet',
  withdrawal_rejected: '/wallet', sale: '/wallet', gift: '/wallet?tab=gifts',
  gift_card: '/gift', live: '/sexyroom', follow: '/settings', like: '/tiksexy',
  tiksexy: '/tiksexy', upload: '/tiksexy', new_upload: '/tiksexy',
  malaya: '/malaya', video: '/video',
  challenge: '/events-challenges', challenge_joined: '/events-challenges',
  challenge_completed: '/events-challenges', event: '/events-challenges',
  event_reminder: '/events-challenges',
};
const COLORS: Record<string, string> = {
  payment_approved: 'border-green-400/40 bg-green-500/5',
  payment_rejected: 'border-red-400/40 bg-red-500/5',
  payment_request: 'border-yellow-400/40 bg-yellow-500/5',
  bonus: 'border-yellow-400/40 bg-yellow-500/5',
  welcome: 'border-primary/40 bg-primary/5',
  vip: 'border-yellow-400/40 bg-yellow-500/5',
  vip_expiry: 'border-orange-400/40 bg-orange-500/5',
  call: 'border-blue-400/40 bg-blue-500/5',
  sale: 'border-green-400/40 bg-green-500/5',
  withdrawal_approved: 'border-green-400/40 bg-green-500/5',
  withdrawal_rejected: 'border-red-400/40 bg-red-500/5',
  gift: 'border-orange-400/40 bg-orange-500/5',
  gift_card: 'border-yellow-400/40 bg-yellow-500/5',
  live: 'border-red-400/40 bg-red-500/5',
  follow: 'border-primary/40 bg-primary/5',
  like: 'border-red-400/40 bg-red-500/5',
  upload: 'border-blue-400/40 bg-blue-500/5',
  new_upload: 'border-blue-400/40 bg-blue-500/5',
  challenge: 'border-yellow-400/40 bg-yellow-500/5',
  challenge_joined: 'border-yellow-400/40 bg-yellow-500/5',
  challenge_completed: 'border-green-400/40 bg-green-500/5',
  event: 'border-pink-400/40 bg-pink-500/5',
  event_reminder: 'border-pink-400/40 bg-pink-500/5',
};

// ─── localStorage helpers ─────────────────────────────────────────────────────
function getDeleted(userId: string): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(deletedKey(userId)) || '[]')); }
  catch { return new Set(); }
}
function addDeleted(id: string, userId: string) {
  try {
    const s = getDeleted(userId); s.add(id);
    localStorage.setItem(deletedKey(userId), JSON.stringify([...s].slice(-3000)));
  } catch {}
}

// ─── Browser push (simplified — uses new Notification() directly) ─────────────
export async function showBrowserNotif(id: string, title: string, body: string, url = '/notifications') {
  if (SESSION_SHOWN.has(id)) return;
  SESSION_SHOWN.add(id);

  if (!('Notification' in window)) { console.log('[Push] Not supported'); return; }
  if (Notification.permission !== 'granted') { console.log('[Push] No permission:', Notification.permission); return; }

  console.log('[Push] Showing:', title);

  // PRIMARY: new Notification() — works immediately when permission granted, no SW needed
  try {
    const n = new Notification(title || 'SEXY LIVE ROOM', {
      body: body || 'Arifa mpya!',
      icon: '/icon-192.png',
      tag: `slr-${id}`,
      silent: false,
    });
    n.onclick = () => {
      window.focus();
      if (url && url !== '/notifications') window.location.href = url;
      n.close();
    };
    console.log('[Push] ✅ new Notification() shown');
    return;
  } catch (e) {
    console.warn('[Push] new Notification() failed:', e);
  }

  // FALLBACK: SW showNotification
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      if (reg?.active) {
        await reg.showNotification(title || 'SEXY LIVE ROOM', {
          body: body || 'Arifa mpya!',
          icon: '/icon-192.png',
          tag: `slr-${id}`,
          data: { url },
        });
        console.log('[Push] ✅ SW showNotification() shown');
      }
    }
  } catch (e2) {
    console.warn('[Push] SW fallback failed:', e2);
  }
}

export async function requestPushPermission(): Promise<boolean> {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  const r = await Notification.requestPermission();
  console.log('[Push] Permission result:', r);
  return r === 'granted';
}

// ─── Main Component ───────────────────────────────────────────────────────────
export default function Notifications() {
  const navigate = useNavigate();
  const { user, isAdmin } = useAuth() as any;

  const [notifications, setNotifications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [perm, setPerm] = useState<NotificationPermission | 'unsupported'>('default');
  const [supportWhatsapp, setSupportWhatsapp] = useState('');
  const [adminChatId, setAdminChatId] = useState('');

  const seenIds = useRef(new Set<string>());
  const isFirstFetch = useRef(true);
  const localDel = useRef(new Set<string>());

  const updatePerm = useCallback(() => {
    if (!('Notification' in window)) { setPerm('unsupported'); return; }
    setPerm(Notification.permission);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      supabase.from('app_settings').select('value').eq('key', 'whatsapp_support').maybeSingle(),
      supabase.from('user_profiles').select('id').or('is_admin.eq.true,phone.eq.0655299602,phone.eq.255655299602,email.eq.railaty68@gmail.com,google_email.eq.railaty68@gmail.com').limit(1).maybeSingle(),
    ]).then(([settingsResult, adminResult]) => {
      if (!active) return;
      const raw = String(settingsResult.data?.value || '').replace(/[^0-9]/g, '');
      setSupportWhatsapp(raw.startsWith('0') ? '255' + raw.slice(1) : raw);
      setAdminChatId(adminResult.data?.id || '');
    });
    return () => { active = false; };
  }, []);

  // Admin payment alerts are synchronized from fetchNotifs polling below.

  const filterByRole = useCallback((data: any[]) => {
    if (isAdmin) return data;
    return data.filter(n => !['payment_request', 'withdrawal_request', 'admin_only'].includes(n.type));
  }, [isAdmin]);

  const fetchNotifs = useCallback(async (manual = false) => {
    if (!user) return;
    if (manual) setRefreshing(true);

    // Payment-request notifications are written by the database trigger on transaction insert.

    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .or(`user_id.eq.${user.id},user_id.is.null`)
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) {
      console.error('[Notif] Fetch error:', error.message);
      if (manual) setRefreshing(false);
      return;
    }

    const deleted = getDeleted(user.id);
    const readIds = getRead(user.id);
    const lastReadAt = Number(localStorage.getItem(`slr_notif_last_read_${user.id}`) || 0);
    let list = filterByRole(data || [])
      .filter(n => !deleted.has(n.id) && !localDel.current.has(n.id))
      .map(n => ({ ...n, read: !!n.read || readIds.has(n.id) || (n.user_id == null && new Date(n.created_at).getTime() <= lastReadAt) }));

    if (isFirstFetch.current) {
      isFirstFetch.current = false;
      const cutoff = Date.now() - 15000; // 15 seconds window for "just arrived"
      for (const n of list) {
        seenIds.current.add(n.id);
        // Push browser notification only for very fresh unread ones
        if (!n.read && new Date(n.created_at).getTime() > cutoff) {
          const link = n.link || ROUTES[n.type] || '/notifications';
          await showBrowserNotif(n.id, n.title, n.message, link);
        }
      }
    } else {
      // New notifications = not in seenIds yet
      const newOnes = list.filter(n => !seenIds.current.has(n.id));
      for (const n of newOnes) {
        seenIds.current.add(n.id);
        if (!n.read) {
          const link = n.link || ROUTES[n.type] || '/notifications';
          await showBrowserNotif(n.id, n.title, n.message, link);
        }
      }
      // Add any remaining to seenIds
      list.forEach(n => seenIds.current.add(n.id));
    }

    setNotifications(list);
    setLoading(false);
    if (manual) setRefreshing(false);
  }, [user, isAdmin, filterByRole]);

  useEffect(() => {
    if (!user) { navigate('/login'); return; }

    updatePerm();

    // Register SW in background (needed for background push later)
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }

    // If permission not yet decided, ask now
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().then(r => {
        console.log('[Push] Permission from notifications page:', r);
        updatePerm();
      });
    }

    // Read state for broadcast rows is per-account and stays in this browser.
    // Only update rows owned by the signed-in account in the shared database.
    const markAllReadOnOpen = async () => {
      const now = Date.now();
      try {
        localStorage.setItem(`slr_notif_last_read_${user.id}`, now.toString());
        localStorage.setItem('slr_notif_last_read', now.toString());
      } catch {}
      await supabase.from('notifications').update({ read: true })
        .eq('user_id', user.id).eq('read', false);
    };
    markAllReadOnOpen();
    fetchNotifs();
    const interval = setInterval(() => fetchNotifs(), POLL_MS);

    return () => clearInterval(interval);
  }, [user, fetchNotifs, navigate, updatePerm]);

  async function markRead(id: string) {
    const target = notifications.find(n => n.id === id);
    if (!target) return;
    if (target.user_id == null) addRead(user.id, id);
    else await supabase.from('notifications').update({ read: true }).eq('id', id).eq('user_id', user.id);
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
  }

  async function markAllRead() {
    const ids = notifications.filter(n => !n.read).map(n => n.id);
    if (!ids.length) { toast.info('Zote zimeshasomwa'); return; }
    const ownIds = notifications.filter(n => ids.includes(n.id) && n.user_id === user.id).map(n => n.id);
    notifications.filter(n => ids.includes(n.id) && n.user_id == null).forEach(n => addRead(user.id, n.id));
    if (ownIds.length) await supabase.from('notifications').update({ read: true }).eq('user_id', user.id).in('id', ownIds);
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
    toast.success(`✅ ${ids.length} arifa zimesomwa!`);
  }

  async function deleteNotif(id: string, e?: React.MouseEvent) {
    e?.stopPropagation();
    addDeleted(id, user.id); localDel.current.add(id);
    setNotifications(prev => prev.filter(n => n.id !== id));
    const target = notifications.find(n => n.id === id);
    if (target && target.user_id === user.id) {
      await Promise.resolve(supabase.from('notifications').delete().eq('id', id).eq('user_id', user.id)).catch(() => {});
    }
  }

  async function clearAll() {
    if (!notifications.length) return;
    const ids = notifications.map(n => n.id);
    ids.forEach(id => { addDeleted(id, user.id); localDel.current.add(id); });
    setNotifications([]);
    const ownIds = notifications.filter(n => ids.includes(n.id) && n.user_id === user.id).map(n => n.id);
    if (ownIds.length) await Promise.resolve(supabase.from('notifications').delete().eq('user_id', user.id).in('id', ownIds)).catch(() => {});
    toast.success('🗑️ Arifa zote zimefutwa!');
  }

  async function handleClick(notif: any) {
    if (!notif.read) await markRead(notif.id);
    const link = notif.link;
    if (link) {
      if (link.startsWith('http')) window.open(link, '_blank');
      else navigate(link);
      return;
    }
    const route = ROUTES[notif.type];
    if (route) navigate(route);
  }

  async function handleAskPermission() {
    const ok = await requestPushPermission();
    updatePerm();
    if (ok) {
      toast.success('✅ Arifa za browser zimewashwa!');
      // Show a test notification immediately to confirm it works
      setTimeout(() => {
        showBrowserNotif('test-' + Date.now(), '🔔 SEXY LIVE ROOM', 'Arifa za browser zimewashwa vizuri!', '/notifications');
      }, 500);
    } else {
      toast.error('Ruhusa imekataliwa. Badilisha kwenye mipangilio ya browser.');
    }
  }

  const unread = notifications.filter(n => !n.read).length;

  return (
    <div className="min-h-screen bg-background pb-24">
      {/* Top Bar */}
      <div className="top-bar px-4 py-3 flex items-center gap-2 sticky top-0 z-40">
        <button onClick={() => navigate(-1)} className="text-gray-400 active:scale-90 transition-transform">
          <ArrowLeft className="w-6 h-6" />
        </button>
        <h1 className="text-white font-bold text-xl flex-1">🔔 Arifa</h1>
        {isAdmin && (
          <span className="text-xs text-yellow-400 bg-yellow-400/10 px-2 py-1 rounded-full border border-yellow-400/30 font-bold">Admin</span>
        )}
        {unread > 0 && (
          <span className="text-xs text-white bg-red-500 px-2 py-0.5 rounded-full font-black">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
        <button onClick={() => fetchNotifs(true)} disabled={refreshing} className="text-gray-400 active:scale-90">
          <RefreshCw className={`w-5 h-5 ${refreshing ? 'animate-spin text-primary' : ''}`} />
        </button>
        {unread > 0 && (
          <button onClick={markAllRead} className="flex items-center gap-1 text-xs text-blue-400 font-semibold active:scale-95">
            <CheckCheck className="w-4 h-4" />Soma
          </button>
        )}
        {notifications.length > 0 && (
          <button onClick={clearAll} className="text-red-400 text-xs font-semibold active:scale-95">Futa</button>
        )}
      </div>

      <div className="max-w-md mx-auto px-4">
        {/* Permission banners */}
        {perm === 'denied' && (
          <div className="mb-3 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-center">
            <p className="text-red-400 text-xs font-semibold">
              ⚠️ Arifa zimezuiwa kwenye browser. Nenda <strong>Settings → Site Settings → Notifications → Allow</strong>
            </p>
          </div>
        )}
        {perm === 'default' && (
          <div className="mb-3 p-3 rounded-xl bg-blue-500/10 border border-blue-500/30">
            <p className="text-blue-300 text-xs mb-2 text-center font-semibold">
              🔔 Washa arifa za browser ili upate taarifa za zawadi, ujumbe na mengine
            </p>
            <button onClick={handleAskPermission} className="w-full py-2 rounded-xl bg-blue-600 text-white font-bold text-sm active:scale-95">
              Washa Arifa za Browser
            </button>
          </div>
        )}
        {perm === 'granted' && (
          <div className="mb-3 px-3 py-2 rounded-xl bg-green-500/10 border border-green-500/20 flex items-center gap-2">
            <span className="text-green-400 text-sm">✅</span>
            <p className="text-green-400 text-xs font-semibold">Arifa za browser zimewashwa</p>
          </div>
        )}

        {/* List */}
        {loading ? (
          <div className="flex flex-col items-center justify-center h-48 gap-3">
            <div className="w-10 h-10 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            <p className="text-gray-500 text-sm">Inapakia arifa...</p>
          </div>
        ) : notifications.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 text-gray-500 gap-3">
            <Bell className="w-14 h-14 opacity-20" />
            <p className="font-semibold">Hakuna arifa bado</p>
            <p className="text-xs text-gray-600 text-center">Tuma zawadi au pata ujumbe — itaonekana hapa</p>
          </div>
        ) : (
          <div className="space-y-2 pb-4">
            {notifications.map(notif => {
              const colorClass = COLORS[notif.type] || 'border-[#3d0b3d]';
              return (
                <div key={notif.id}
                  className={`content-box p-4 flex items-start gap-3 cursor-pointer active:scale-[0.98] transition-all ${colorClass} ${!notif.read ? 'border-primary/60' : ''}`}
                  onClick={() => handleClick(notif)}>
                  <div className="flex-shrink-0 w-10 h-10 rounded-full flex items-center justify-center text-xl"
                    style={{ background: 'rgba(255,255,255,0.05)' }}>
                    {ICONS[notif.type] || '🔔'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <h3 className="text-white font-semibold text-sm leading-snug">{notif.title}</h3>
                      {!notif.read && <div className="w-2 h-2 rounded-full bg-primary flex-shrink-0 animate-pulse" />}
                    </div>
                    <p className="text-gray-400 text-sm leading-relaxed">{notif.message}</p>
                    {notif.type === 'payment_rejected' && (
                      <div className="mt-3 grid grid-cols-2 gap-2" onClick={e => e.stopPropagation()}>
                        <button onClick={() => navigate(adminChatId ? '/chat/' + adminChatId : '/chat')} className="flex items-center justify-center gap-1.5 rounded-xl border border-pink-400/30 bg-pink-500/10 px-2 py-2.5 text-[11px] font-bold text-pink-200">💬 Inbox</button>
                        <a href={supportWhatsapp ? 'https://wa.me/' + supportWhatsapp + '?text=' + encodeURIComponent('Habari Admin, naomba msaada kuhusu ombi langu la malipo lililokataliwa.') : undefined} target="_blank" rel="noreferrer" onClick={e => { if (!supportWhatsapp) { e.preventDefault(); toast.error('WhatsApp ya msaada haijawekwa.'); } }} className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-2 py-2.5 text-[11px] font-bold text-emerald-200">WhatsApp</a>
                      </div>
                    )}
                    {notif.link && (
                      <div className="flex items-center gap-1 mt-1.5">
                        <ExternalLink className="w-3 h-3 text-primary" />
                        <span className="text-primary text-xs font-semibold">Bonyeza kufungua</span>
                      </div>
                    )}
                    <p className="text-gray-600 text-xs mt-1.5">
                      {formatDistanceToNow(new Date(notif.created_at), { addSuffix: true })}
                    </p>
                  </div>
                  <button onClick={(e) => deleteNotif(notif.id, e)} className="text-gray-600 hover:text-red-400 flex-shrink-0 p-1 active:scale-90">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
