
import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { supabase, uploadPaymentProof, createPaymentProofSignedUrl } from '@/lib/supabase';
import { AppSettings, Transaction } from '@/types';
import { ArrowLeft, Upload, Play, BookOpen, Send, CheckCircle, ArrowDownCircle, X, Gift, ArrowRightLeft, Users, Copy } from 'lucide-react';
import { toast } from 'sonner';
import UploadProgress from '@/components/features/UploadProgress';

// ── Live Balance Modals ────────────────────────────────────────────────────────

function LiveWithdrawModal({ profile, liveBalance, settings, onClose, onSuccess }: { profile: any; liveBalance: number; settings: any; onClose: () => void; onSuccess: () => void }) {
  const [phone, setPhone] = useState('');
  const [accountName, setAccountName] = useState('');
  const [network, setNetwork] = useState('TIGOPESA');
  const [amount, setAmount] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const { user, refreshProfile } = useAuth();
  const requested = parseFloat(amount) || 0;

  async function handleSubmit() {
    if (!phone.trim()) return toast.error('Weka namba ya simu');
    if (!accountName.trim()) return toast.error('Weka jina la akaunti');
    if (requested <= 0) return toast.error('Weka kiasi cha kutoa');
    if (requested > liveBalance) return toast.error('Salio la Live halitooshi');
    if (profile?.wallet_password && password !== profile.wallet_password) return toast.error('Password ya wallet si sahihi!');
    setLoading(true);
    try {
      const { data: balanceUpdate, error: balanceError } = await supabase.from('user_profiles').update({ live_balance: liveBalance - requested }).eq('id', user!.id).eq('live_balance', liveBalance).select('id').maybeSingle();
      if (balanceError) throw balanceError;
      if (!balanceUpdate) throw new Error('Salio limebadilika. Onyesha upya Wallet ujaribu tena.');
      const { data: request, error: requestError } = await supabase.from('withdrawal_requests').insert({ user_id: user!.id, amount: requested, phone_number: phone, account_name: accountName, network, status: 'pending' }).select('id').single();
      if (requestError) {
        await supabase.from('user_profiles').update({ live_balance: liveBalance }).eq('id', user!.id);
        throw requestError;
      }
      const { error: txError } = await supabase.from('transactions').insert({ user_id: user!.id, amount: requested, type: 'withdrawal', status: 'pending', description: `Toa Pesa ya Live → ${network} ${phone}` });
      if (txError) {
        await supabase.from('withdrawal_requests').delete().eq('id', request.id);
        await supabase.from('user_profiles').update({ live_balance: liveBalance }).eq('id', user!.id);
        throw txError;
      }
      if (refreshProfile) await refreshProfile();
      toast.success('✅ Ombi la kutoa pesa ya Live limetumwa!');
      onSuccess();
    } catch { toast.error('Hitilafu. Jaribu tena.'); }
    finally { setLoading(false); }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/85 flex items-end justify-center" onClick={onClose}>
      <div className="w-full max-w-md bg-[#0d0d0d] border border-red-900 rounded-t-3xl p-6 max-h-[90vh] overflow-y-auto slide-up" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between mb-4"><h3 className="text-white font-bold text-lg flex items-center gap-2"><span className="text-xl">🔴</span> Toa Pesa ya Live</h3><button onClick={onClose}><X className="w-5 h-5 text-gray-400" /></button></div>
        <div className="bg-red-900/30 border border-red-700/40 rounded-xl p-3 mb-4 text-center"><p className="text-gray-400 text-xs">Salio la Live</p><p className="text-red-300 font-black text-2xl">TZS {liveBalance.toLocaleString()}</p></div>
        <div className="space-y-3">
          <input value={phone} onChange={e => setPhone(e.target.value)} placeholder="Namba ya simu ya kupokea" className="input-field" type="tel" />
          <input value={accountName} onChange={e => setAccountName(e.target.value)} placeholder="Jina la usajili wa ile namba" className="input-field" />
          <select value={network} onChange={e => setNetwork(e.target.value)} className="input-field">
            <option>TIGOPESA</option><option>MPESA</option><option>AIRTEL</option><option>HALOPESA</option>
          </select>
          <div className="relative"><input value={amount} onChange={e => setAmount(e.target.value)} placeholder="Kiasi (TZS)" className="w-full rounded-xl border border-white/10 bg-[#090710] px-4 py-4 pr-16 text-xl font-black text-white outline-none transition placeholder:text-gray-600 focus:border-pink-400/60 focus:ring-2 focus:ring-pink-500/10" type="number" /><span className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 text-sm">TZS</span></div>
          {requested > liveBalance && requested > 0 && <p className="text-red-400 text-xs">⚠️ Kiasi kinazidi salio la Live</p>}
          <input value={password} onChange={e => setPassword(e.target.value)} placeholder="Password ya wallet" className="input-field" type="password" />
          <button onClick={handleSubmit} disabled={loading || requested <= 0 || requested > liveBalance || !phone || !accountName} className="btn-primary w-full disabled:opacity-40" style={{ background: 'linear-gradient(135deg,#dc2626,#7f1d1d)' }}>
            {loading ? 'Inatuma...' : '✅ Toa Pesa ya Live'}
          </button>
        </div>
      </div>
    </div>
  );
}

function LiveTransferModal({ profile, liveBalance, onClose, onSuccess }: { profile: any; liveBalance: number; onClose: () => void; onSuccess: () => void }) {
  const [amount, setAmount] = useState('');
  const [dest, setDest] = useState<'main' | 'gift'>('main');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const { user, refreshProfile } = useAuth();
  const requested = parseFloat(amount) || 0;

  async function handleTransfer() {
    if (requested <= 0) return toast.error('Weka kiasi');
    if (requested > liveBalance) return toast.error('Salio la Live halitooshi');
    if (profile?.wallet_password && password !== profile.wallet_password) return toast.error('Password si sahihi!');
    setLoading(true);
    try {
      const update: any = { live_balance: liveBalance - requested };
      if (dest === 'main') update.balance = (profile?.balance || 0) + requested;
      else update.gift_balance = (profile?.gift_balance || 0) + requested;
      await supabase.from('user_profiles').update(update).eq('id', user!.id);
      await supabase.from('transactions').insert({ user_id: user!.id, amount: requested, type: 'gift_transfer', status: 'approved', description: `Uhamisho: Live → ${dest === 'main' ? 'Akaunti Kuu' : 'Zawadi'}` });
      if (refreshProfile) await refreshProfile();
      toast.success(`✅ TZS ${requested.toLocaleString()} imehamishiwa kwenye ${dest === 'main' ? 'Akaunti Kuu' : 'Zawadi'}!`);
      onSuccess();
    } catch { toast.error('Hitilafu ya uhamisho'); }
    finally { setLoading(false); }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/85 flex items-end justify-center" onClick={onClose}>
      <div className="w-full max-w-md bg-[#0d0d0d] border border-red-900 rounded-t-3xl p-6 slide-up" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between mb-4"><h3 className="text-white font-bold text-lg flex items-center gap-2"><ArrowRightLeft className="w-5 h-5 text-red-400" /> Hamisha Pesa ya Live</h3><button onClick={onClose}><X className="w-5 h-5 text-gray-400" /></button></div>
        <div className="bg-red-900/30 border border-red-700/40 rounded-xl p-3 mb-4 text-center"><p className="text-gray-400 text-xs">Salio la Live</p><p className="text-red-300 font-black text-2xl">TZS {liveBalance.toLocaleString()}</p></div>
        <div className="space-y-3">
          <div>
            <p className="text-gray-400 text-xs mb-2">Hamisha kwenda:</p>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => setDest('main')} className={`py-2 rounded-xl text-sm font-bold transition-all ${dest === 'main' ? 'bg-green-600/80 text-white' : 'bg-white/10 text-gray-400'}`}>💰 Salio Kuu</button>
              <button onClick={() => setDest('gift')} className={`py-2 rounded-xl text-sm font-bold transition-all ${dest === 'gift' ? 'bg-orange-600/80 text-white' : 'bg-white/10 text-gray-400'}`}>🎁 Zawadi</button>
            </div>
          </div>
          <div className="relative"><input value={amount} onChange={e => setAmount(e.target.value)} placeholder="Kiasi (TZS)" className="w-full rounded-xl border border-white/10 bg-[#090710] px-4 py-4 pr-16 text-xl font-black text-white outline-none transition placeholder:text-gray-600 focus:border-pink-400/60 focus:ring-2 focus:ring-pink-500/10" type="number" /><span className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 text-sm">TZS</span></div>
          {profile?.wallet_password && <input value={password} onChange={e => setPassword(e.target.value)} placeholder="Password ya wallet" className="input-field" type="password" />}
          <button onClick={handleTransfer} disabled={loading || requested <= 0 || requested > liveBalance} className="btn-primary w-full disabled:opacity-40" style={{ background: 'linear-gradient(135deg,#dc2626,#7f1d1d)' }}>
            {loading ? 'Inahamisha...' : '✅ Hamisha Sasa'}
          </button>
        </div>
      </div>
    </div>
  );
}

function LiveSendModal({ profile, liveBalance, onClose, onSuccess }: { profile: any; liveBalance: number; onClose: () => void; onSuccess: () => void }) {
  const [search, setSearch] = useState('');
  const [members, setMembers] = useState<any[]>([]);
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [amount, setAmount] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const { user, refreshProfile } = useAuth();
  const requested = parseFloat(amount) || 0;

  useEffect(() => {
    if (search.length >= 2) {
      supabase.from('user_profiles').select('id,username,avatar_url').ilike('username', `%${search}%`).neq('id', user?.id).limit(10).then(({ data }) => setMembers(data || []));
    }
  }, [search]);

  async function handleSend() {
    if (!selectedUser) return toast.error('Chagua mtu wa kutuma');
    if (requested <= 0) return toast.error('Weka kiasi');
    if (requested > liveBalance) return toast.error('Salio la Live halitooshi');
    if (profile?.wallet_password && password !== profile.wallet_password) return toast.error('Password si sahihi!');
    setLoading(true);
    try {
      await supabase.from('user_profiles').update({ live_balance: liveBalance - requested }).eq('id', user!.id);
      const { data: recv } = await supabase.from('user_profiles').select('gift_balance').eq('id', selectedUser.id).single();
      await supabase.from('user_profiles').update({ gift_balance: ((recv as any)?.gift_balance || 0) + requested }).eq('id', selectedUser.id);
      await supabase.from('transactions').insert([
        { user_id: user!.id, amount: requested, type: 'gift_sent', status: 'approved', description: `Zawadi 🔴 | Kwa: ${selectedUser.username} | Chanzo: Live Balance` },
        { user_id: selectedUser.id, amount: requested, type: 'gift_received', status: 'approved', description: `Zawadi 🔴 | Kutoka: ${profile?.username} | Chanzo: Live Balance` },
      ]);
      await supabase.from('notifications').insert({ user_id: selectedUser.id, title: '🔴 Umepata Pesa ya Live!', message: `${profile?.username} amekutumia TZS ${requested.toLocaleString()} kutoka Live!`, type: 'gift', link: '/wallet?tab=gifts' });
      if (refreshProfile) await refreshProfile();
      toast.success(`✅ TZS ${requested.toLocaleString()} imetumwa kwa ${selectedUser.username}!`);
      onSuccess();
    } catch { toast.error('Hitilafu ya kutuma'); }
    finally { setLoading(false); }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/85 flex items-end justify-center" onClick={onClose}>
      <div className="w-full max-w-md bg-[#0d0d0d] border border-red-900 rounded-t-3xl p-6 max-h-[90vh] overflow-y-auto slide-up" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between mb-4"><h3 className="text-white font-bold text-lg flex items-center gap-2"><Send className="w-5 h-5 text-red-400" /> Tuma Pesa ya Live</h3><button onClick={onClose}><X className="w-5 h-5 text-gray-400" /></button></div>
        <div className="bg-red-900/30 border border-red-700/40 rounded-xl p-3 mb-4 text-center"><p className="text-gray-400 text-xs">Salio la Live</p><p className="text-red-300 font-black text-2xl">TZS {liveBalance.toLocaleString()}</p></div>
        {!selectedUser ? (
          <div className="space-y-3">
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Tafuta jina la member..." className="input-field" />
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {members.map(m => (
                <button key={m.id} onClick={() => setSelectedUser(m)} className="w-full flex items-center gap-3 p-3 bg-[#1a0a1a] rounded-xl hover:bg-primary/10 transition-colors">
                  <div className="w-10 h-10 rounded-full overflow-hidden flex-shrink-0">{m.avatar_url ? <img src={m.avatar_url} className="w-full h-full object-cover" alt="" /> : <div className="w-full h-full gradient-pink flex items-center justify-center text-white font-bold">{m.username?.[0]?.toUpperCase()}</div>}</div>
                  <span className="text-white font-semibold">{m.username}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-3 p-3 bg-red-500/10 rounded-xl border border-red-500/30">
              <div className="w-10 h-10 rounded-full overflow-hidden flex-shrink-0">{selectedUser.avatar_url ? <img src={selectedUser.avatar_url} className="w-full h-full object-cover" alt="" /> : <div className="w-full h-full gradient-pink flex items-center justify-center text-white font-bold">{selectedUser.username?.[0]?.toUpperCase()}</div>}</div>
              <span className="text-white font-bold flex-1">{selectedUser.username}</span>
              <button onClick={() => setSelectedUser(null)} className="text-gray-400"><X className="w-4 h-4" /></button>
            </div>
            <div className="relative"><input value={amount} onChange={e => setAmount(e.target.value)} placeholder="Kiasi (TZS)" className="input-field text-xl font-bold pr-16" type="number" /><span className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 text-sm">TZS</span></div>
            {profile?.wallet_password && <input value={password} onChange={e => setPassword(e.target.value)} placeholder="Password ya wallet" className="input-field" type="password" />}
            <button onClick={handleSend} disabled={loading || requested <= 0 || requested > liveBalance} className="btn-primary w-full disabled:opacity-40" style={{ background: 'linear-gradient(135deg,#dc2626,#7f1d1d)' }}>
              {loading ? 'Inatuma...' : `🔴 Tuma TZS ${requested > 0 ? requested.toLocaleString() : 0}`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// Gift Balance Withdrawal Form
function GiftWithdrawForm({ giftBalance, profile, onClose, onSuccess }: { giftBalance: number; profile: any; onClose: () => void; onSuccess: () => void }) {
  const [phone, setPhone] = useState('');
  const [accountName, setAccountName] = useState('');
  const [network, setNetwork] = useState('TIGOPESA');
  const [amount, setAmount] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const { user, refreshProfile } = useAuth();
  const requested = parseFloat(amount) || 0;

  async function handleSubmit() {
    if (!phone.trim()) return toast.error('Weka namba ya simu');
    if (!accountName.trim()) return toast.error('Weka jina la akaunti');
    if (requested <= 0) return toast.error('Weka kiasi cha kutoa');
    if (requested > giftBalance) return toast.error('Salio la zawadi halitooshi');
    if (profile?.wallet_password && password !== profile.wallet_password) return toast.error('Password ya wallet si sahihi!');
    setLoading(true);
    try {
      const { data: balanceUpdate, error: balanceError } = await supabase.from('user_profiles').update({ gift_balance: giftBalance - requested }).eq('id', user!.id).eq('gift_balance', giftBalance).select('id').maybeSingle();
      if (balanceError) throw balanceError;
      if (!balanceUpdate) throw new Error('Salio limebadilika. Onyesha upya Wallet ujaribu tena.');
      const { data: request, error: requestError } = await supabase.from('withdrawal_requests').insert({ user_id: user!.id, amount: requested, phone_number: phone, account_name: accountName, network, status: 'pending' }).select('id').single();
      if (requestError) {
        await supabase.from('user_profiles').update({ gift_balance: giftBalance }).eq('id', user!.id);
        throw requestError;
      }
      const { error: txError } = await supabase.from('transactions').insert({ user_id: user!.id, amount: requested, type: 'withdrawal', status: 'pending', description: `Toa Pesa za Zawadi → ${network} ${phone}` });
      if (txError) {
        await supabase.from('withdrawal_requests').delete().eq('id', request.id);
        await supabase.from('user_profiles').update({ gift_balance: giftBalance }).eq('id', user!.id);
        throw txError;
      }
      await supabase.from('notifications').insert({ title: '💸 Ombi Jipya la Kutoa Pesa (Zawadi)', message: `${profile?.username} ametaka kutoa TZS ${requested.toLocaleString()} kutoka Zawadi kwa ${network} ${phone}`, type: 'withdrawal_request', user_id: null });
      if (refreshProfile) await refreshProfile();
      toast.success('✅ Ombi la kutoa pesa za zawadi limetumwa!');
      onSuccess();
    } catch { toast.error('Hitilafu. Jaribu tena.'); }
    finally { setLoading(false); }
  }

  return (
    <div className="space-y-3">
      <input value={phone} onChange={e => setPhone(e.target.value)} placeholder="Namba ya simu ya kupokea" className="input-field" type="tel" />
      <input value={accountName} onChange={e => setAccountName(e.target.value)} placeholder="Jina la usajili wa ile namba" className="input-field" />
      <select value={network} onChange={e => setNetwork(e.target.value)} className="input-field">
        <option>TIGOPESA</option><option>MPESA</option><option>AIRTEL</option><option>HALOPESA</option>
      </select>
      <div className="relative"><input value={amount} onChange={e => setAmount(e.target.value)} placeholder="Kiasi (TZS)" className="input-field text-xl font-bold pr-16" type="number" /><span className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 text-sm">TZS</span></div>
      {requested > giftBalance && requested > 0 && <p className="text-red-400 text-xs">⚠️ Kiasi kinazidi salio la zawadi</p>}
      {profile?.wallet_password && <input value={password} onChange={e => setPassword(e.target.value)} placeholder="Password ya wallet" className="input-field" type="password" />}
      <button onClick={handleSubmit} disabled={loading || requested <= 0 || requested > giftBalance || !phone || !accountName}
        className="btn-primary w-full disabled:opacity-40" style={{ background: 'linear-gradient(135deg,#d97706,#92400e)' }}>
        {loading ? 'Inatuma...' : '✅ Toa Pesa za Zawadi'}
      </button>
    </div>
  );
}

// Withdrawal Modal
function WithdrawalModal({ profile, settings, onClose, onSuccess }: { profile: any; settings: AppSettings; onClose: () => void; onSuccess: () => void }) {
  const [phone, setPhone] = useState('');
  const [accountName, setAccountName] = useState('');
  const [network, setNetwork] = useState('TIGOPESA');
  const [amount, setAmount] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const { user, refreshProfile } = useAuth();
  const balance = profile?.balance || 0;
  const requested = parseFloat(amount) || 0;
  const canAfford = requested > 0 && requested <= balance;

  async function handleSubmit() {
    if (!phone.trim()) return toast.error('Weka namba ya simu');
    if (!accountName.trim()) return toast.error('Weka jina la akaunti');
    if (requested <= 0) return toast.error('Weka kiasi cha kutoa');
    if (requested > balance) return toast.error('Salio halitooshi');
    if (!password.trim()) return toast.error('Weka password ya wallet');
    if (profile?.wallet_password && password !== profile.wallet_password) return toast.error('Password ya wallet si sahihi!');
    setLoading(true);
    try {
      const { data: balanceUpdate, error: balanceError } = await supabase.from('user_profiles').update({ balance: balance - requested }).eq('id', user!.id).eq('balance', balance).select('id').maybeSingle();
      if (balanceError) throw balanceError;
      if (!balanceUpdate) throw new Error('Salio limebadilika. Onyesha upya Wallet ujaribu tena.');
      const { error: requestError } = await supabase.from('withdrawal_requests').insert({ user_id: user!.id, amount: requested, phone_number: phone, account_name: accountName, network, status: 'pending' });
      if (requestError) {
        await supabase.from('user_profiles').update({ balance }).eq('id', user!.id);
        throw requestError;
      }
      await supabase.from('notifications').insert({ title: '💸 Ombi Jipya la Kutoa Pesa', message: `${profile?.username} ametaka kutoa TZS ${requested.toLocaleString()} kwa ${network} ${phone}`, type: 'withdrawal_request', user_id: null });
      if (refreshProfile) await refreshProfile();
      toast.success('✅ Ombi limetumwa! Admin atakutumia pesa hivi karibuni.');
      onSuccess();
    } catch { toast.error('Hitilafu. Jaribu tena.'); }
    finally { setLoading(false); }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/85 flex items-end justify-center" onClick={onClose}>
      <div className="w-full max-w-md bg-[#0d0d0d] border border-[#3d0b3d] rounded-t-3xl p-6 max-h-[90vh] overflow-y-auto slide-up" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between mb-4"><h3 className="text-white font-bold text-lg flex items-center gap-2"><ArrowDownCircle className="w-5 h-5 text-primary" /> Toa Pesa</h3><button onClick={onClose}><X className="w-5 h-5 text-gray-400" /></button></div>
        <div className="bg-[#1a0a1a] rounded-xl p-3 mb-4 text-center"><p className="text-gray-400 text-xs">Salio Lako</p><p className="text-white font-black text-2xl">TZS {balance.toLocaleString()}</p></div>
        <div className="space-y-3">
          <input value={phone} onChange={e => setPhone(e.target.value)} placeholder="Namba ya simu ya kupokea" className="input-field" type="tel" />
          <input value={accountName} onChange={e => setAccountName(e.target.value)} placeholder="Jina la usajili wa ile namba" className="input-field" />
          <select value={network} onChange={e => setNetwork(e.target.value)} className="input-field">
            <option value="TIGOPESA">TIGOPESA</option><option value="MPESA">MPESA</option><option value="AIRTEL">AIRTEL MONEY</option><option value="HALOPESA">HALOPESA</option>
          </select>
          <div className="relative"><input value={amount} onChange={e => setAmount(e.target.value)} placeholder="Kiasi (TZS)" className="input-field text-xl font-bold pr-16" type="number" /><span className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 text-sm">TZS</span></div>
          {requested > balance && requested > 0 && <p className="text-red-400 text-xs">⚠️ Kiasi kinazidi salio</p>}
          <input value={password} onChange={e => setPassword(e.target.value)} placeholder="Password ya wallet" className="input-field" type="password" />
          <button onClick={handleSubmit} disabled={loading || !canAfford || !phone || !accountName || !password} className="btn-primary w-full disabled:opacity-40">
            {loading ? 'Inatuma...' : '✅ Thibitisha na Tuma Ombi'}
          </button>
        </div>
      </div>
    </div>
  );
}

// Transfer gift → main balance
function TransferModal({ profile, onClose, onSuccess }: { profile: any; onClose: () => void; onSuccess: () => void }) {
  const [amount, setAmount] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const { user, refreshProfile } = useAuth();
  const giftBal = profile?.gift_balance || 0;
  const requested = parseFloat(amount) || 0;

  async function handleTransfer() {
    if (requested <= 0) return toast.error('Weka kiasi');
    if (requested > giftBal) return toast.error('Salio la zawadi halitooshi');
    if (profile?.wallet_password && password !== profile.wallet_password) return toast.error('Password si sahihi!');
    setLoading(true);
    try {
      await supabase.from('user_profiles').update({ gift_balance: giftBal - requested, balance: (profile?.balance || 0) + requested }).eq('id', user!.id);
      await supabase.from('transactions').insert({ user_id: user!.id, amount: requested, type: 'gift_transfer', status: 'approved', description: `Uhamisho: Zawadi → Akaunti Kuu` });
      if (refreshProfile) await refreshProfile();
      toast.success(`✅ TZS ${requested.toLocaleString()} imehamishiwa kwenye akaunti kuu!`);
      onSuccess();
    } catch { toast.error('Hitilafu ya uhamisho'); }
    finally { setLoading(false); }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/85 flex items-end justify-center" onClick={onClose}>
      <div className="w-full max-w-md bg-[#0d0d0d] border border-[#3d0b3d] rounded-t-3xl p-6 slide-up" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between mb-4"><h3 className="text-white font-bold text-lg flex items-center gap-2"><ArrowRightLeft className="w-5 h-5 text-orange-400" /> Hamisha Pesa</h3><button onClick={onClose}><X className="w-5 h-5 text-gray-400" /></button></div>
        <div className="bg-[#1a0a1a] rounded-xl p-3 mb-4 text-center"><p className="text-gray-400 text-xs">Salio la Zawadi</p><p className="text-orange-400 font-black text-2xl">TZS {giftBal.toLocaleString()}</p></div>
        <p className="text-gray-400 text-sm mb-3 text-center">Hamisha pesa kutoka Zawadi → Akaunti Kuu</p>
        <div className="space-y-3">
          <div className="relative"><input value={amount} onChange={e => setAmount(e.target.value)} placeholder="Kiasi (TZS)" className="input-field text-xl font-bold pr-16" type="number" /><span className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 text-sm">TZS</span></div>
          {profile?.wallet_password && <input value={password} onChange={e => setPassword(e.target.value)} placeholder="Password ya wallet" className="input-field" type="password" />}
          <button onClick={handleTransfer} disabled={loading || requested <= 0 || requested > giftBal} className="btn-primary w-full disabled:opacity-40">
            {loading ? 'Inahamisha...' : '✅ Hamisha Sasa'}
          </button>
        </div>
      </div>
    </div>
  );
}

// Send gift to another user
function SendGiftModal({ profile, onClose, onSuccess }: { profile: any; onClose: () => void; onSuccess: () => void }) {
  const [members, setMembers] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [amount, setAmount] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const { user, refreshProfile } = useAuth();
  const giftBal = profile?.gift_balance || 0;
  const mainBal = profile?.balance || 0;
  const requested = parseFloat(amount) || 0;

  useEffect(() => {
    if (search.length >= 2) {
      supabase.from('user_profiles').select('id,username,avatar_url').ilike('username', `%${search}%`).neq('id', user?.id).limit(10).then(({ data }) => setMembers(data || []));
    }
  }, [search]);

  async function handleSend() {
    if (!selectedUser) return toast.error('Chagua mtu wa kupokea zawadi');
    if (requested <= 0) return toast.error('Weka kiasi');
    const useGift = giftBal >= requested;
    if (!useGift && mainBal < requested) return toast.error('Salio halitooshi');
    if (profile?.wallet_password && password !== profile.wallet_password) return toast.error('Password si sahihi!');
    setLoading(true);
    try {
      // Deduct from sender (prefer gift balance, then main)
      if (useGift) {
        await supabase.from('user_profiles').update({ gift_balance: giftBal - requested }).eq('id', user!.id);
      } else {
        await supabase.from('user_profiles').update({ balance: mainBal - requested }).eq('id', user!.id);
      }
      // Add to receiver gift balance
      const { data: recvProf } = await supabase.from('user_profiles').select('gift_balance').eq('id', selectedUser.id).single();
      await supabase.from('user_profiles').update({ gift_balance: (recvProf?.gift_balance || 0) + requested }).eq('id', selectedUser.id);
    // Send gift: record with clear sender info format for history visibility
      await supabase.from('transactions').insert({ user_id: selectedUser.id, amount: requested, type: 'gift_received', status: 'approved', description: `Zawadi 🎁 | Kutoka: ${profile?.username} | Chanzo: Wallet` });
      await supabase.from('transactions').insert({ user_id: user!.id, amount: requested, type: 'gift_sent', status: 'approved', description: `Zawadi 🎁 | Kwa: ${selectedUser.username} | Chanzo: Wallet` });
      await supabase.from('notifications').insert({ user_id: selectedUser.id, title: '🎁 Umepata Zawadi!', message: `${profile?.username} amekutumia zawadi ya TZS ${requested.toLocaleString()} (Wallet)!`, type: 'gift', link: '/wallet?tab=gifts' });
      if (refreshProfile) await refreshProfile();
      toast.success(`🎁 Zawadi ya TZS ${requested.toLocaleString()} imetumwa kwa ${selectedUser.username}!`);
      onSuccess();
    } catch { toast.error('Hitilafu ya kutuma zawadi'); }
    finally { setLoading(false); }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/85 flex items-end justify-center" onClick={onClose}>
      <div className="w-full max-w-md bg-[#0d0d0d] border border-[#3d0b3d] rounded-t-3xl p-6 max-h-[90vh] overflow-y-auto slide-up" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between mb-4"><h3 className="text-white font-bold text-lg flex items-center gap-2"><Gift className="w-5 h-5 text-orange-400" /> Tuma Zawadi</h3><button onClick={onClose}><X className="w-5 h-5 text-gray-400" /></button></div>
        <div className="grid grid-cols-2 gap-2 mb-4">
          <div className="bg-[#1a0a1a] rounded-xl p-3 text-center"><p className="text-gray-400 text-xs">Zawadi</p><p className="text-orange-400 font-black">TZS {giftBal.toLocaleString()}</p></div>
          <div className="bg-[#1a0a1a] rounded-xl p-3 text-center"><p className="text-gray-400 text-xs">Salio Kuu</p><p className="text-green-400 font-black">TZS {mainBal.toLocaleString()}</p></div>
        </div>
        {!selectedUser ? (
          <div className="space-y-3">
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Tafuta jina la mtu..." className="input-field" />
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {members.map(m => (
                <button key={m.id} onClick={() => setSelectedUser(m)} className="w-full flex items-center gap-3 p-3 bg-[#1a0a1a] rounded-xl hover:bg-primary/10 transition-colors">
                  <div className="w-10 h-10 rounded-full overflow-hidden flex-shrink-0">
                    {m.avatar_url ? <img src={m.avatar_url} className="w-full h-full object-cover" alt="" /> : <div className="w-full h-full gradient-pink flex items-center justify-center"><span className="text-white font-bold">{m.username?.[0]?.toUpperCase()}</span></div>}
                  </div>
                  <span className="text-white font-semibold">{m.username}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-3 p-3 bg-primary/10 rounded-xl border border-primary/30">
              <div className="w-10 h-10 rounded-full overflow-hidden flex-shrink-0">
                {selectedUser.avatar_url ? <img src={selectedUser.avatar_url} className="w-full h-full object-cover" alt="" /> : <div className="w-full h-full gradient-pink flex items-center justify-center"><span className="text-white font-bold">{selectedUser.username?.[0]?.toUpperCase()}</span></div>}
              </div>
              <span className="text-white font-bold flex-1">{selectedUser.username}</span>
              <button onClick={() => setSelectedUser(null)} className="text-gray-400"><X className="w-4 h-4" /></button>
            </div>
            <div className="relative"><input value={amount} onChange={e => setAmount(e.target.value)} placeholder="Kiasi cha zawadi (TZS)" className="input-field text-xl font-bold pr-16" type="number" /><span className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 text-sm">TZS</span></div>
            {profile?.wallet_password && <input value={password} onChange={e => setPassword(e.target.value)} placeholder="Password ya wallet" className="input-field" type="password" />}
            <p className="text-gray-500 text-xs text-center">Pesa zitatoka kwenye: {(profile?.gift_balance || 0) >= requested ? '🎁 Zawadi' : '💰 Salio Kuu'}</p>
            <button onClick={handleSend} disabled={loading || requested <= 0 || (!selectedUser)} className="btn-primary w-full disabled:opacity-40">
              {loading ? 'Inatuma...' : `🎁 Tuma TZS ${requested > 0 ? requested.toLocaleString() : 0}`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// Gift History Component - shows full sender details with source location
function GiftHistoryTab({ userId }: { userId: string }) {
  const [gifts, setGifts] = useState<any[]>([]);
  const [liveGifts, setLiveGifts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'received' | 'sent' | 'live'>('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'week' | 'month'>('all');

  useEffect(() => { if (userId) { fetchGifts(); fetchLiveGifts(); } }, [userId, filter, dateFilter]);

  async function fetchLiveGifts() {
    // Fetch both received (as host) and sent (as viewer)
    const [{ data: received }, { data: sent }] = await Promise.all([
      supabase.from('live_gift_history')
        .select('*, sender:sender_id(id,username,avatar_url), session:session_id(title)')
        .eq('host_id', userId)
        .order('created_at', { ascending: false })
        .limit(100),
      supabase.from('live_gift_history')
        .select('*, host:host_id(id,username,avatar_url), session:session_id(title)')
        .eq('sender_id', userId)
        .order('created_at', { ascending: false })
        .limit(100),
    ]);
    const receivedTagged = (received || []).map((g: any) => ({ ...g, _dir: 'received' }));
    const sentTagged = (sent || []).map((g: any) => ({ ...g, _dir: 'sent' }));
    // Merge and sort by created_at
    const merged = [...receivedTagged, ...sentTagged].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    setLiveGifts(merged);
  }

  async function fetchGifts() {
    setLoading(true);
    // Fetch ALL gift-related transactions - both received, sent, and transfers
    let query = supabase.from('transactions')
      .select('*')
      .eq('user_id', userId)
      .in('type', ['gift_received', 'gift_sent', 'gift_transfer', 'malaya_sale', 'video_sale', 'live_sale']);
    if (filter === 'received') query = query.in('type', ['gift_received', 'malaya_sale', 'video_sale', 'live_sale']);
    if (filter === 'sent') query = query.eq('type', 'gift_sent');
    if (filter === 'live') { setGifts([]); setLoading(false); return; }
    const now = new Date();
    if (dateFilter === 'today') {
      const start = new Date(now); start.setHours(0,0,0,0);
      query = query.gte('created_at', start.toISOString());
    } else if (dateFilter === 'week') {
      query = query.gte('created_at', new Date(Date.now() - 7*24*60*60*1000).toISOString());
    } else if (dateFilter === 'month') {
      query = query.gte('created_at', new Date(Date.now() - 30*24*60*60*1000).toISOString());
    }
    const { data } = await query.order('created_at', { ascending: false }).limit(200);
    setGifts(data || []);
    setLoading(false);
  }

  const totalReceived = gifts.filter(g => g.type === 'gift_received').reduce((s, g) => s + g.amount, 0);
  const totalSent = gifts.filter(g => g.type === 'gift_sent').reduce((s, g) => s + g.amount, 0);
  const totalTransfer = gifts.filter(g => g.type === 'gift_transfer').reduce((s, g) => s + g.amount, 0);
  const totalLiveGifts = liveGifts.reduce((s: number, g: any) => s + (g.coin_value || 0), 0);

  const [liveGiftTab, setLiveGiftTab] = useState<'received' | 'sent' | 'all'>('all');
  const LiveGiftsList = () => {
    const filtered = liveGifts.filter((g: any) =>
      liveGiftTab === 'all' ? true : liveGiftTab === 'received' ? g._dir === 'received' : g._dir === 'sent'
    );
    const totalReceived = liveGifts.filter((g: any) => g._dir === 'received').reduce((s: number, g: any) => s + (g.coin_value || 0), 0);
    const totalSent = liveGifts.filter((g: any) => g._dir === 'sent').reduce((s: number, g: any) => s + (g.coin_value || 0), 0);
    return (
      <div>
        {/* Summary */}
        <div className="grid grid-cols-2 gap-2 mb-3">
          <div className="bg-green-500/10 border border-green-500/20 rounded-xl p-2.5 text-center">
            <p className="text-green-400 text-[10px] font-semibold">Zilizopokelewa</p>
            <p className="text-green-400 font-black text-base">{totalReceived.toLocaleString()} coins</p>
          </div>
          <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-2.5 text-center">
            <p className="text-red-400 text-[10px] font-semibold">Zilizotumwa</p>
            <p className="text-red-400 font-black text-base">{totalSent.toLocaleString()} coins</p>
          </div>
        </div>
        {/* Filter tabs */}
        <div className="flex gap-1.5 mb-3">
          {(['all','received','sent'] as const).map(t => (
            <button key={t} onClick={() => setLiveGiftTab(t)} className={`flex-1 py-1.5 rounded-xl text-xs font-bold ${liveGiftTab === t ? 'gradient-pink text-white' : 'bg-[#1a0a1a] text-gray-400'}`}>
              {t === 'all' ? 'Zote' : t === 'received' ? '🎁 Zilizopokelewa' : '💸 Zilizotumwa'}
            </button>
          ))}
        </div>
        <div className="space-y-2">
          {filtered.length === 0 ? (
            <div className="text-center py-10 text-gray-500">
              <p className="text-3xl mb-2">🔴</p><p className="text-sm">Hakuna zawadi za Live</p>
            </div>
          ) : filtered.map((g: any, i: number) => {
            const isSent = g._dir === 'sent';
            const person = isSent ? g.host : g.sender;
            return (
              <div key={`${g.id}_${i}`} className="content-box p-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-full overflow-hidden flex-shrink-0 bg-primary/20">
                    {person?.avatar_url
                      ? <img src={person.avatar_url} className="w-full h-full object-cover" alt="" />
                      : <div className="w-full h-full gradient-pink flex items-center justify-center text-white font-bold text-sm">{person?.username?.[0]?.toUpperCase() || '?'}</div>}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-0.5">
                      <p className="text-white font-bold text-sm">{g.gift_emoji || '🎁'} {g.gift_type}</p>
                      <p className={`font-black ${isSent ? 'text-red-400' : 'text-yellow-400'}`}>
                        {isSent ? '-' : '+'}{(g.coin_value || 0).toLocaleString()} coins
                      </p>
                    </div>
                    <p className={`text-xs font-semibold ${isSent ? 'text-red-300' : 'text-primary'}`}>
                      {isSent ? `💸 Kwa: @${person?.username || 'Host'}` : `👤 Kutoka: @${person?.username || 'Mtu'}`}
                    </p>
                    {g.session?.title && <p className="text-blue-400 text-xs">📺 Live: {g.session.title}</p>}
                    <p className="text-gray-600 text-xs mt-0.5">{new Date(g.created_at).toLocaleString('sw-TZ')}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // Parse sender name from description field
  // Supports formats:
  // New: "Zawadi 🌹 Waridi | Kutoka: NAME | Chanzo: SOURCE"
  // New sent: "Zawadi 🌹 Waridi | Kwa: NAME | Chanzo: SOURCE"
  // Old: "Zawadi kutoka kwa NAME kwenye SOURCE"
  // Old sent: "Zawadi kwa NAME: ..."
  function parseSender(desc: string, type: string): string {
    if (!desc) return '';
    // New format: pipe-separated
    let m = desc.match(/\|\s*Kutoka:\s*([^|]+)/i);
    if (m) return m[1].trim();
    m = desc.match(/\|\s*Kwa:\s*([^|]+)/i);
    if (m) return m[1].trim();
    // Old format: "kutoka kwa NAME kwenye"
    m = desc.match(/kutoka\s+kwa\s+(.+?)(?:\s+kwenye|$)/i);
    if (m) return m[1].trim();
    // Old format sent: "Zawadi kwa NAME:"
    m = desc.match(/^Zawadi\s+kwa\s+([^:]+):/i);
    if (m) return m[1].trim();
    return '';
  }

  // Parse source/location from description
  function parseSource(desc: string): string {
    if (!desc) return '';
    // New format: | Chanzo: SOURCE
    const m = desc.match(/\|\s*Chanzo:\s*(.+?)(?:\s*$)/i);
    if (m) return m[1].trim();
    // Old format: "kwenye SOURCE"
    const m2 = desc.match(/kwenye\s+(.+)$/i);
    if (m2) return m2[1].trim();
    // Keywords
    if (/SexyRoom/i.test(desc)) return 'SexyRoom';
    if (/Live/i.test(desc)) return 'Live';
    if (/Messenger/i.test(desc)) return 'Messenger';
    if (/Profaili/i.test(desc)) return 'Profaili';
    if (/Malaya/i.test(desc)) return 'Malaya';
    if (/TikSexy/i.test(desc)) return 'TikSexy';
    return '';
  }

  function parseGiftEmoji(desc: string): string {
    if (!desc) return '🎁';
    // Match emoji characters
    const m = desc.match(/([\u{1F300}-\u{1FFFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F9FF}])/u);
    return m ? m[1] : '🎁';
  }

  function typeToLabel(type: string): string {
    const labels: Record<string, string> = {
      gift_received: '🎁 Zawadi Iliyopokelewa',
      gift_sent: '💸 Zawadi Iliyotumwa',
      gift_transfer: '⇄ Hamisha kwa Akaunti Kuu',
      malaya_sale: '💋 Mapato ya Malaya',
      video_sale: '🎬 Mapato ya Video',
      live_sale: '🔴 Mapato ya Live',
    };
    return labels[type] || type;
  }

  // Build weekly chart data (last 7 days)
  const weeklyData = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(Date.now() - (6 - i) * 24 * 60 * 60 * 1000);
    const dayStart = new Date(date); dayStart.setHours(0,0,0,0);
    const dayEnd = new Date(date); dayEnd.setHours(23,59,59,999);
    const dayGifts = gifts.filter(g => {
      const d = new Date(g.created_at);
      return d >= dayStart && d <= dayEnd && g.type === 'gift_received';
    });
    return { label: ['Ju','It','Ju','Al','Ij','Sa','Li'][date.getDay()], amount: dayGifts.reduce((s, g) => s + g.amount, 0) };
  });
  const maxWeekly = Math.max(...weeklyData.map(d => d.amount), 1);


  return (
    <div className="px-4 py-2">
      {/* Weekly chart */}
      <div className="content-box p-4 mb-4">
        <h4 className="text-white font-bold text-sm mb-3 flex items-center gap-2">📈 Zawadi za Wiki Hii (Zilizopokelewa)</h4>
        <div className="flex items-end gap-1.5 h-24">
          {weeklyData.map((d, i) => (
            <div key={i} className="flex-1 flex flex-col items-center gap-1">
              <div className="w-full rounded-t-lg transition-all" style={{ height: `${Math.max(4, (d.amount / maxWeekly) * 80)}px`, background: d.amount > 0 ? 'linear-gradient(to top, #FF1493, #ff69b4)' : 'rgba(255,255,255,0.1)' }} />
              <span className="text-[9px] text-gray-500">{d.label}</span>
              {d.amount > 0 && <span className="text-[8px] text-primary font-bold">{d.amount >= 1000 ? `${(d.amount/1000).toFixed(1)}K` : d.amount}</span>}
            </div>
          ))}
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-3 gap-2 mb-4">
        <div className="bg-green-500/10 border border-green-500/20 rounded-xl p-3 text-center">
          <p className="text-green-400 text-[10px] font-semibold">Zilizopokelewa</p>
          <p className="text-green-400 font-black text-base">TZS {totalReceived.toLocaleString()}</p>
        </div>
        <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-3 text-center">
          <p className="text-red-400 text-[10px] font-semibold">Zilizotumwa</p>
          <p className="text-red-400 font-black text-base">TZS {totalSent.toLocaleString()}</p>
        </div>
        <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-3 text-center">
          <p className="text-blue-400 text-[10px] font-semibold">Uhamisho</p>
          <p className="text-blue-400 font-black text-base">TZS {totalTransfer.toLocaleString()}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex gap-1.5 mb-3 overflow-x-auto pb-1 scrollbar-hide">
        {(['all','received','sent','live'] as const).map(f => (
          <button key={f} onClick={() => setFilter(f)} className={`flex-shrink-0 px-3 py-1.5 rounded-xl text-xs font-semibold ${
            filter === f ? 'gradient-pink text-white' : 'bg-[#1a0a1a] text-gray-400'
          }`}>
            {f === 'all' ? 'Zote' : f === 'received' ? '🎁 Zilizopokelewa' : f === 'sent' ? '💸 Zilizotumwa' : '🔴 Live Gifts'}
          </button>
        ))}
        <div className="w-px bg-gray-700 mx-1" />
        {(['all','today','week','month'] as const).map(f => (
          <button key={f} onClick={() => setDateFilter(f)} className={`flex-shrink-0 px-3 py-1.5 rounded-xl text-xs font-semibold ${
            dateFilter === f ? 'bg-blue-600/80 text-white' : 'bg-[#1a0a1a] text-gray-400'
          }`}>
            {f === 'all' ? 'Wakati Wote' : f === 'today' ? 'Leo' : f === 'week' ? 'Wiki' : 'Mwezi'}
          </button>
        ))}
      </div>

      {/* Live gifts summary banner */}
      {liveGifts.length > 0 && filter !== 'sent' && filter !== 'live' && (
        <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-3 mb-3 flex items-center gap-3">
          <span className="text-2xl">🔴</span>
          <div className="flex-1">
            <p className="text-red-300 font-bold text-sm">Zawadi za Live Streams</p>
            <p className="text-gray-400 text-xs">{liveGifts.length} zawadi · {totalLiveGifts.toLocaleString()} coins jumla</p>
          </div>
          <button onClick={() => setFilter('live')} className="text-red-400 text-xs font-bold px-2 py-1 rounded-lg bg-red-500/20">Angalia</button>
        </div>
      )}

      {/* Gift list */}
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      ) : filter === 'live' ? (
        <LiveGiftsList />
      ) : gifts.length === 0 ? (
        <div className="text-center py-16 text-gray-500">
          <p className="text-4xl mb-3">🎁</p>
          <p>Hakuna historia ya zawadi bado</p>
          <p className="text-xs mt-1 text-gray-600">Tuma au pokea zawadi ili ionekane hapa</p>
        </div>
      ) : (
        <div className="space-y-2">
          {gifts.map(tx => {
            const isReceived = ['gift_received', 'malaya_sale', 'video_sale', 'live_sale'].includes(tx.type);
            const isTransfer = tx.type === 'gift_transfer';
            const sender = parseSender(tx.description || '', tx.type);
            const source = parseSource(tx.description || '');
            const emoji = parseGiftEmoji(tx.description || '');
            const amtColor = isReceived ? 'text-green-400' : isTransfer ? 'text-blue-400' : 'text-red-400';
            const bgColor = isReceived ? 'bg-green-500/15' : isTransfer ? 'bg-blue-500/15' : 'bg-red-500/15';
            return (
              <div key={tx.id} className="content-box p-4">
                <div className="flex items-center gap-3">
                  <div className={`w-12 h-12 rounded-full flex items-center justify-center flex-shrink-0 text-2xl ${bgColor}`}>
                    {emoji}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-0.5">
                      <p className="text-white font-bold text-sm">{typeToLabel(tx.type)}</p>
                      <p className={`font-black text-base ${amtColor}`}>
                        {isReceived ? '+' : '-'}TZS {Number(tx.amount).toLocaleString()}
                      </p>
                    </div>
                    {/* Sender info */}
                    {sender && (
                      <p className="text-primary text-xs font-semibold">
                        {isReceived ? `👤 Kutoka: ${sender}` : `👤 Kwa: ${sender}`}
                      </p>
                    )}
                    {/* Source location */}
                    {source && (
                      <p className="text-blue-400 text-xs font-semibold">
                        📍 Chanzo: {source}
                      </p>
                    )}
                    {/* Full description */}
                    {tx.description && (
                      <p className="text-gray-500 text-xs mt-0.5 line-clamp-2">{tx.description}</p>
                    )}
                    <div className="flex items-center justify-between mt-1">
                      <p className="text-gray-600 text-xs">{new Date(tx.created_at).toLocaleString('sw-TZ')}</p>
                      <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${
                        tx.status === 'approved' ? 'bg-green-500/20 text-green-400' : 'bg-yellow-500/20 text-yellow-400'
                      }`}>
                        {tx.status === 'approved' ? '✓ Imekamilika' : '⏳ Inasubiri'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="h-4" />
    </div>
  );
}

// Gift Card Credits Component - shows remaining unlock credits from gift cards
function GiftCardCreditsDisplay({ userId }: { userId: string }) {
  const [credits, setCredits] = useState<{ video: number; malaya: number; live: number; cards: any[] }>({ video: 0, malaya: 0, live: 0, cards: [] });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!userId) return;
    loadCredits();
  }, [userId]);

  async function loadCredits() {
    setLoading(true);
    // Fetch gift cards used by this user that have unlock credits
    const { data } = await supabase
      .from('gift_card_uses')
      .select('card_id, gift_cards(*)')
      .eq('user_id', userId);

    let videoTotal = 0, malayaTotal = 0, liveTotal = 0;
    const activeCards: any[] = [];

    (data || []).forEach((use: any) => {
      const card = use.gift_cards;
      if (!card) return;
      const isExpired = card.expires_at && new Date(card.expires_at) < new Date();
      if (isExpired) return;

      if (card.type === 'unlock_video' && card.unlock_video_count > 0) {
        videoTotal += card.unlock_video_count;
        activeCards.push({ ...card, label: `🎬 Video x${card.unlock_video_count}` });
      }
      if (card.type === 'unlock_malaya' && card.unlock_malaya_count > 0) {
        malayaTotal += card.unlock_malaya_count;
        activeCards.push({ ...card, label: `💋 Malaya x${card.unlock_malaya_count}` });
      }
      if (card.type === 'unlock_live' && card.unlock_live_count > 0) {
        liveTotal += card.unlock_live_count;
        activeCards.push({ ...card, label: `🔴 Live x${card.unlock_live_count}` });
      }
      if (card.type === 'vip') {
        activeCards.push({ ...card, label: `👑 VIP ${card.duration_days} siku` });
      }
    });

    setCredits({ video: videoTotal, malaya: malayaTotal, live: liveTotal, cards: activeCards });
    setLoading(false);
  }

  if (loading) return null;
  if (credits.cards.length === 0 && credits.video === 0 && credits.malaya === 0 && credits.live === 0) return null;

  return (
    <>
      {credits.video > 0 && (
        <div className="flex items-center justify-between py-2 border-b border-[#1a0a1a]">
          <span className="text-gray-400 text-sm">🎬 Video Unlock Credits</span>
          <span className="text-blue-400 font-bold">{credits.video} video</span>
        </div>
      )}
      {credits.malaya > 0 && (
        <div className="flex items-center justify-between py-2 border-b border-[#1a0a1a]">
          <span className="text-gray-400 text-sm">💋 Malaya Unlock Credits</span>
          <span className="text-pink-400 font-bold">{credits.malaya} namba</span>
        </div>
      )}
      {credits.live > 0 && (
        <div className="flex items-center justify-between py-2 border-b border-[#1a0a1a]">
          <span className="text-gray-400 text-sm">🔴 Live Room Credits</span>
          <span className="text-red-400 font-bold">{credits.live} room</span>
        </div>
      )}
      {credits.cards.length > 0 && (
        <div className="mt-2 space-y-1.5">
          <p className="text-gray-500 text-xs font-semibold">Gift Cards Zilizotumika:</p>
          {credits.cards.map((card, i) => (
            <div key={i} className="flex items-center justify-between bg-[#0d0d0d] rounded-lg px-3 py-2">
              <span className="text-gray-300 text-xs">{card.label} - <span className="font-mono text-primary">{card.code}</span></span>
              {card.expires_at && (
                <span className="text-gray-500 text-[10px]">Hadi {new Date(card.expires_at).toLocaleDateString('sw-TZ')}</span>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// Mauzo Tab - Sales history from TikSexy, Malaya, Video
function MauzaoTab({ userId }: { userId: string }) {
  const [sales, setSales] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'week' | 'month'>('all');

  useEffect(() => { if (userId) loadSales(); }, [userId, dateFilter]);

  async function loadSales() {
    setLoading(true);
    let q = supabase.from('transactions').select('*').eq('user_id', userId)
      .in('type', ['malaya_sale', 'video_sale', 'live_sale', 'gift_received']);
    const now = new Date();
    if (dateFilter === 'today') { const s = new Date(now); s.setHours(0,0,0,0); q = q.gte('created_at', s.toISOString()); }
    else if (dateFilter === 'week') q = q.gte('created_at', new Date(Date.now()-7*24*3600*1000).toISOString());
    else if (dateFilter === 'month') q = q.gte('created_at', new Date(Date.now()-30*24*3600*1000).toISOString());
    const { data } = await q.order('created_at', { ascending: false }).limit(200);
    setSales(data || []);
    setLoading(false);
  }

  const totalMalaya = sales.filter(s => s.type === 'malaya_sale').reduce((a, s) => a + s.amount, 0);
  const totalVideo = sales.filter(s => s.type === 'video_sale').reduce((a, s) => a + s.amount, 0);
  const totalLive = sales.filter(s => s.type === 'live_sale').reduce((a, s) => a + s.amount, 0);
  const totalGifts = sales.filter(s => s.type === 'gift_received').reduce((a, s) => a + s.amount, 0);
  const grandTotal = totalMalaya + totalVideo + totalLive + totalGifts;

  // Daily totals for chart (last 7 days)
  const dailyData = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(Date.now() - (6 - i) * 24 * 3600 * 1000);
    const start = new Date(date); start.setHours(0,0,0,0);
    const end = new Date(date); end.setHours(23,59,59,999);
    const total = sales.filter(s => { const d = new Date(s.created_at); return d >= start && d <= end; }).reduce((a, s) => a + s.amount, 0);
    return { label: ['Ju','It','Ju','Al','Ij','Sa','Li'][date.getDay()], total };
  });
  const maxDay = Math.max(...dailyData.map(d => d.total), 1);

  const typeLabel = (type: string) => ({ malaya_sale: '💋 Malaya', video_sale: '🎬 Video', live_sale: '🔴 Live', gift_received: '🎁 Zawadi' })[type] || type;

  return (
    <div className="px-4 py-2">
      {/* Summary */}
      <div className="grid grid-cols-2 gap-2 mb-4">
        <div className="bg-primary/10 border border-primary/20 rounded-xl p-3 col-span-2 text-center">
          <p className="text-gray-400 text-xs">Jumla ya Mauzo</p>
          <p className="text-primary font-black text-2xl">TZS {grandTotal.toLocaleString()}</p>
        </div>
        <div className="bg-pink-500/10 border border-pink-500/20 rounded-xl p-3 text-center">
          <p className="text-gray-400 text-xs">💋 Malaya</p>
          <p className="text-pink-400 font-black">TZS {totalMalaya.toLocaleString()}</p>
        </div>
        <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-3 text-center">
          <p className="text-gray-400 text-xs">🎬 Video</p>
          <p className="text-blue-400 font-black">TZS {totalVideo.toLocaleString()}</p>
        </div>
        <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-3 text-center">
          <p className="text-gray-400 text-xs">🔴 Live</p>
          <p className="text-red-400 font-black">TZS {totalLive.toLocaleString()}</p>
        </div>
        <div className="bg-orange-500/10 border border-orange-500/20 rounded-xl p-3 text-center">
          <p className="text-gray-400 text-xs">🎁 Zawadi</p>
          <p className="text-orange-400 font-black">TZS {totalGifts.toLocaleString()}</p>
        </div>
      </div>

      {/* Daily chart */}
      <div className="content-box p-4 mb-4">
        <h4 className="text-white font-bold text-sm mb-3">📈 Mauzo ya Wiki Hii</h4>
        <div className="flex items-end gap-1.5 h-24">
          {dailyData.map((d, i) => (
            <div key={i} className="flex-1 flex flex-col items-center gap-1">
              <div className="w-full rounded-t-lg" style={{ height: `${Math.max(4, (d.total/maxDay)*80)}px`, background: d.total > 0 ? 'linear-gradient(to top,#FF1493,#ff69b4)' : 'rgba(255,255,255,0.1)' }} />
              <span className="text-[9px] text-gray-500">{d.label}</span>
              {d.total > 0 && <span className="text-[8px] text-primary font-bold">{d.total >= 1000 ? `${(d.total/1000).toFixed(1)}K` : d.total}</span>}
            </div>
          ))}
        </div>
      </div>

      {/* Date filter */}
      <div className="flex gap-1.5 mb-3 overflow-x-auto pb-1">
        {(['all','today','week','month'] as const).map(f => (
          <button key={f} onClick={() => setDateFilter(f)} className={`flex-shrink-0 px-3 py-1.5 rounded-xl text-xs font-semibold ${
            dateFilter === f ? 'gradient-pink text-white' : 'bg-[#1a0a1a] text-gray-400'
          }`}>
            {f === 'all' ? 'Wakati Wote' : f === 'today' ? 'Leo' : f === 'week' ? 'Wiki' : 'Mwezi'}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>
      ) : sales.length === 0 ? (
        <div className="text-center py-16 text-gray-500">
          <p className="text-4xl mb-3">💳</p><p>Hakuna mauzo bado</p>
          <p className="text-xs mt-1 text-gray-600">Pakia content kwenye TikSexy, Malaya au Video ili upate mapato</p>
        </div>
      ) : (
        <div className="space-y-2">
          {sales.map(tx => (
            <div key={tx.id} className="content-box p-4">
              <div className="flex justify-between items-center">
                <div>
                  <p className="text-white font-semibold text-sm">{typeLabel(tx.type)}</p>
                  {tx.description && <p className="text-gray-500 text-xs truncate mt-0.5">{tx.description}</p>}
                  <p className="text-gray-600 text-xs">{new Date(tx.created_at).toLocaleString('sw-TZ')}</p>
                </div>
                <p className="text-green-400 font-black text-lg">+TZS {tx.amount.toLocaleString()}</p>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="h-4" />
    </div>
  );
}

async function copyPaymentDetail(value: string, label: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(label + ' imenakiliwa!');
  } catch {
    toast.error('Imeshindikana kunakili. Tafadhali nakili mwenyewe.');
  }
}

export default function Wallet() {
  const navigate = useNavigate();
  const { user, profile, refreshProfile } = useAuth();
  const [searchParams] = useSearchParams();
  const [settings, setSettings] = useState<AppSettings>({});
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [tab, setTab] = useState<'main' | 'deposit' | 'history' | 'gifts' | 'mauzo'>((searchParams.get('tab') as any) || 'main');
  const [screenshot, setScreenshot] = useState<File | null>(null);
  const [screenshotPreview, setScreenshotPreview] = useState('');
  const [amount, setAmount] = useState('');
  const [depositMethod, setDepositMethod] = useState<'mobile' | 'bank'>('mobile');
  const [depositSenderName, setDepositSenderName] = useState('');
  const [depositSenderProvider, setDepositSenderProvider] = useState('');
  const [depositSenderReference, setDepositSenderReference] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [depositDone, setDepositDone] = useState(false);
  const [showWithdrawModal, setShowWithdrawModal] = useState(searchParams.get('withdraw') === '1');
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [showSendGiftModal, setShowSendGiftModal] = useState(false);
  const [showLiveWithdrawModal, setShowLiveWithdrawModal] = useState(false);
  const [showLiveTransferModal, setShowLiveTransferModal] = useState(false);
  const [showLiveSendModal, setShowLiveSendModal] = useState(false);

  const [showGiftWithdrawModal, setShowGiftWithdrawModal] = useState(false);
  const [showGiftCardModal, setShowGiftCardModal] = useState(false);
  const [giftCardCode, setGiftCardCode] = useState('');
  const [redeemingCard, setRedeemingCard] = useState(false);
  const [redeemResult, setRedeemResult] = useState<{success: boolean; message: string} | null>(null);

  const isBusiness = profile?.is_business || profile?.is_admin;
  const giftBalance = (profile as any)?.gift_balance || 0;
  const liveBalance = (profile as any)?.live_balance || 0;
  // Live balance always visible for all users

  useEffect(() => {
    if (!user) { navigate('/login'); return; }
    fetchData();
  }, [user]);

  useEffect(() => {
    const handleSettingsUpdate = (event: Event) => {
      const detail = (event as CustomEvent<AppSettings>).detail;
      if (detail) setSettings(prev => ({ ...prev, ...detail }));
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== 'slr_settings_cache' || !event.newValue) return;
      try { setSettings(JSON.parse(event.newValue) as AppSettings); } catch { /* ignore invalid cache */ }
    };
    window.addEventListener('app-settings-updated', handleSettingsUpdate);
    window.addEventListener('storage', handleStorage);
    const settingsChannel = supabase.channel('wallet-payment-settings')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'app_settings' }, payload => {
        const row = (payload.new || payload.old) as { key?: string; value?: string };
        if (row?.key) {
          if (payload.eventType === 'DELETE') setSettings(prev => { const next = { ...prev }; delete next[row.key!]; return next; });
          else if (row.value !== undefined) setSettings(prev => ({ ...prev, [row.key!]: row.value! }));
        }
      }).subscribe();
    return () => {
      window.removeEventListener('app-settings-updated', handleSettingsUpdate);
      window.removeEventListener('storage', handleStorage);
      void supabase.removeChannel(settingsChannel);
    };
  }, []);

  async function fetchData() {
    const { data: s } = await supabase.from('app_settings').select('*');
    const m: AppSettings = {}; s?.forEach((r: any) => { m[r.key] = r.value; }); setSettings(m);
    const { data: t } = await supabase.from('transactions').select('*').eq('user_id', user!.id).order('created_at', { ascending: false }).limit(40);
    const transactionsWithProofs = await Promise.all((t || []).map(async (tx: any) => {
      if (!tx.screenshot_url && tx.proof_path) {
        try {
          const signedUrl = await createPaymentProofSignedUrl(tx.proof_path, 3600);
          return { ...tx, screenshot_url: signedUrl };
        } catch (proofError) {
          console.error('[Wallet] Could not load payment proof:', proofError);
          return { ...tx, screenshot_url: null };
        }
      }
      return tx;
    }));
    setTransactions(transactionsWithProofs as Transaction[]);
    const { data: w } = await supabase.from('withdrawal_requests').select('*').eq('user_id', user!.id).order('created_at', { ascending: false }).limit(10);
    setWithdrawals(w || []);
  }

async function handleDeposit() {
    const requestedAmount = Number(amount);
    if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) return toast.error('Weka kiasi sahihi cha pesa');
    if (!user) return toast.error('Ingia kwenye akaunti kwanza');
    if (!screenshot) return toast.error('Piga picha au pakia uthibitisho wa muamala');
    const mobileNumber = settings.payment_mobile_number || settings.payment_number || '';
    const mobileName = settings.payment_mobile_name || settings.payment_name || '';
    const bankName = settings.payment_bank_name || 'NMB Bank';
    const bankAccount = settings.payment_bank_account || '22450004636';
    const bankAccountName = settings.payment_bank_account_name || 'IVANY LAURENTI RICHARD';
    if (depositMethod === 'mobile' && (!(settings.payment_mobile_network || settings.payment_network) || !mobileNumber || !mobileName)) {
      return toast.error('Admin bado hajaweka namba, jina na mtandao wa kupokea Mobile Money.');
    }
    if (depositMethod === 'bank' && (!bankName || !bankAccount || !bankAccountName || !depositSenderProvider)) {
      return toast.error('Chagua benki uliyotumia na hakikisha taarifa za benki zimekamilika.');
    }
    if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(screenshot.type) || screenshot.size > 8 * 1024 * 1024) {
      return toast.error('Tumia picha ya JPG, PNG, WEBP au HEIC isiyozidi 8MB');
    }

    setUploading(true);
    setUploadPct(0);
    try {
      const proof = await uploadPaymentProof(user.id, screenshot, pct => setUploadPct(pct));
      if (proof.bucket !== 'payment-proofs') throw new Error('Hifadhi salama ya uthibitisho haipatikani. Tafadhali jaribu tena baadaye.');
      const provider = depositMethod === 'mobile'
        ? (depositSenderProvider || settings.payment_mobile_network || settings.payment_network || 'Mobile Money')
        : depositSenderProvider;
      const description = depositMethod === 'bank'
        ? `Weka salio TZS ${requestedAmount.toLocaleString()} • Bank: ${provider}`
        : `Weka salio TZS ${requestedAmount.toLocaleString()} • Mobile Money: ${provider}`;

      const { data: created, error: transactionError } = await supabase.rpc('create_manual_payment_request', {
        p_amount: requestedAmount,
        p_type: 'deposit',
        p_plan_name: '',
        p_description: description,
        p_proof_path: proof.path,
        p_payment_method: depositMethod === 'bank' ? 'bank' : 'mobile_money',
        p_sender_provider: provider,
        p_sender_name: depositSenderName.trim(),
        p_sender_reference: depositSenderReference.trim(),
      });
      if (transactionError) throw transactionError;

      setDepositDone(true);
      toast.success('Uthibitisho umetumwa. Subiri Admin akague muamala wako.');
    } catch (error: any) {
      console.error('Manual deposit submission failed:', error);
      toast.error(error?.message || 'Imeshindikana kutuma uthibitisho. Jaribu tena.');
    } finally {
      setUploading(false);
    }
  }

  const typeLabel = (type: string) => {
    const labels: Record<string, string> = { deposit: '➕ Weka Pesa', withdrawal: '➖ Toa Pesa', vip: '👑 VIP', business: '💼 Business', boost: '🚀 Boost', phone_view: '📞 Ona Namba', video_purchase: '🎬 Video', malaya_sale: '💋 Malaya', video_sale: '🎬 Malipo', gift_received: '🎁 Zawadi', gift_transfer: '↔️ Hamisha', boost_post: '🚀 Boost Post' };
    return labels[type] || type;
  };
  const isIncome = (type: string) => ['deposit', 'malaya_sale', 'video_sale', 'live_sale', 'gift_received'].includes(type);

  return (
    <div className="min-h-screen bg-background">
      <div className="top-bar px-4 py-3 flex items-center gap-3 sticky top-0 z-40">
        <button onClick={() => navigate(-1)} className="text-gray-400"><ArrowLeft className="w-6 h-6" /></button>
        <h1 className="text-white font-bold text-xl flex-1">💰 Wallet</h1>
      </div>
      <div className="max-w-md mx-auto">

        {/* ── MAIN WALLET TAB ── */}
        {tab === 'main' && (
          <div className="px-4 space-y-4 py-2">
            {/* Live Balance card - single card below main balance */}
            <div className="rounded-2xl p-5" style={{ background: 'linear-gradient(135deg,#92400e,#d97706)' }}>
              <div className="flex items-center gap-3 mb-3">
                <Gift className="w-8 h-8 text-white" />
                <div>
                  <p className="text-white/70 text-xs uppercase tracking-wider">Salio la Zawadi</p>
                  <p className="text-white font-black text-3xl">TZS {giftBalance.toLocaleString()}</p>
                </div>
              </div>
              {/* Action buttons */}
              <div className="grid grid-cols-3 gap-2">
                <button onClick={() => setShowGiftWithdrawModal(true)} className="flex flex-col items-center gap-1 py-2.5 px-1 rounded-xl bg-white/20 text-white font-semibold text-xs active:scale-95 transition-transform">
                  <ArrowDownCircle className="w-5 h-5" />Toa Pesa
                </button>
                <button onClick={() => setShowTransferModal(true)} className="flex flex-col items-center gap-1 py-2.5 px-1 rounded-xl bg-white/20 text-white font-semibold text-xs active:scale-95 transition-transform">
                  <ArrowRightLeft className="w-5 h-5" />Hamisha
                </button>
                <button onClick={() => setShowSendGiftModal(true)} className="flex flex-col items-center gap-1 py-2.5 px-1 rounded-xl bg-white/20 text-white font-semibold text-xs active:scale-95 transition-transform">
                  <Gift className="w-5 h-5" />Tuma Zawadi
                </button>
              </div>
            </div>

            {/* Main balance */}
            <div className="rounded-2xl p-4" style={{ background: 'linear-gradient(135deg,#7C3AED,#FF1493)' }}>
              <p className="text-white/70 text-sm uppercase tracking-wider">Salio la Akaunti</p>
              <p className="text-white font-black text-3xl mt-1">TZS {(profile?.balance || 0).toLocaleString()}</p>
              {profile?.is_vip && <p className="text-white/60 text-xs mt-1">👑 VIP {profile.vip_expires_at ? `• Muda: ${new Date(profile.vip_expires_at).toLocaleDateString('sw-TZ')}` : ''}</p>}
              <div className="flex gap-2 mt-3">
                <button onClick={() => setTab('deposit')} className="flex-1 py-2.5 rounded-xl bg-white/20 text-white font-bold text-sm flex items-center justify-center gap-1 active:scale-95">
                  <Upload className="w-4 h-4" /> Weka Pesa
                </button>
                {isBusiness && (
                  <button onClick={() => setShowWithdrawModal(true)} className="flex-1 py-2.5 rounded-xl bg-white text-purple-700 font-bold text-sm flex items-center justify-center gap-1 active:scale-95">
                    <ArrowDownCircle className="w-4 h-4" /> Toa Pesa
                  </button>
                )}
              </div>
            </div>

            {/* Live Balance card - always visible, below main balance */}
            <div className="rounded-2xl p-4" style={{ background: 'linear-gradient(135deg,#7f1d1d,#dc2626)' }}>
              <div className="flex items-center gap-3 mb-2">
                <span className="text-2xl">🔴</span>
                <div>
                  <p className="text-white/70 text-xs uppercase tracking-wider">Salio la Live</p>
                  <p className="text-white font-black text-2xl">TZS {liveBalance.toLocaleString()}</p>
                  <p className="text-white/50 text-xs">Mapato ya ada za kuingia live</p>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <button onClick={() => setShowLiveWithdrawModal(true)} className="flex flex-col items-center gap-1 py-2 px-1 rounded-xl bg-white/20 text-white font-semibold text-xs active:scale-95 transition-transform">
                  <ArrowDownCircle className="w-4 h-4" />Toa Pesa
                </button>
                <button onClick={() => setShowLiveTransferModal(true)} className="flex flex-col items-center gap-1 py-2 px-1 rounded-xl bg-white/20 text-white font-semibold text-xs active:scale-95 transition-transform">
                  <ArrowRightLeft className="w-4 h-4" />Hamisha
                </button>
                <button onClick={() => setShowLiveSendModal(true)} className="flex flex-col items-center gap-1 py-2 px-1 rounded-xl bg-white/20 text-white font-semibold text-xs active:scale-95 transition-transform">
                  <Send className="w-4 h-4" />Tuma
                </button>
              </div>
            </div>

            {/* Gifts/rewards breakdown */}
            {giftBalance > 0 && (
              <div className="content-box p-4 space-y-2">
                <h3 className="text-white font-bold flex items-center gap-2"><Gift className="w-4 h-4 text-orange-400" /> Zawadi Zangu</h3>
                <div className="flex items-center justify-between py-2 border-b border-[#1a0a1a]">
                  <span className="text-gray-400 text-sm">💰 Pesa za Zawadi</span>
                  <span className="text-orange-400 font-bold">TZS {giftBalance.toLocaleString()}</span>
                </div>
                {/* VIP credits from gifts */}
                {profile?.is_vip && (
                  <div className="flex items-center justify-between py-2 border-b border-[#1a0a1a]">
                    <span className="text-gray-400 text-sm">👑 VIP Status</span>
                    <span className="text-yellow-400 font-bold text-sm">Hadi {profile.vip_expires_at ? new Date(profile.vip_expires_at).toLocaleDateString('sw-TZ') : 'Daima'}</span>
                  </div>
                )}
                <GiftCardCreditsDisplay userId={user?.id || ''} />
                <div className="flex gap-2 pt-2">
                  <button onClick={() => setShowTransferModal(true)} className="flex-1 py-2 rounded-xl bg-orange-500/20 text-orange-300 font-semibold text-xs border border-orange-500/30">↔️ Hamisha</button>
                  <button onClick={() => setShowSendGiftModal(true)} className="flex-1 py-2 rounded-xl bg-orange-500/20 text-orange-300 font-semibold text-xs border border-orange-500/30">🎁 Tuma</button>
                </div>
              </div>
            )}

            {/* Quick links */}
            <div className="grid grid-cols-2 gap-3">
        <button onClick={() => setShowGiftCardModal(true)} className="content-box p-4 flex flex-col items-center gap-2 active:scale-95 transition-transform">
                <span className="text-3xl">🎁</span>
                <span className="text-white text-sm font-semibold">Tumia Gift Card</span>
                <span className="text-gray-500 text-xs">Weka code ya zawadi</span>
              </button>
              <button onClick={() => setTab('history')} className="content-box p-4 flex flex-col items-center gap-2 active:scale-95 transition-transform">
                <span className="text-3xl">📊</span>
                <span className="text-white text-sm font-semibold">Historia</span>
                <span className="text-gray-500 text-xs">Muamala wote</span>
              </button>
            </div>
          </div>
        )}

        {/* ── DEPOSIT TAB ── */}
        {tab === 'deposit' && (
          <div className="px-4 py-4">
            <button onClick={() => setTab('main')} className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-2 text-xs font-bold text-gray-300 transition hover:bg-white/10"><ArrowLeft className="w-4 h-4" /> Rudi</button>
            {depositDone ? (
              <div className="text-center py-10">
                <CheckCircle className="w-20 h-20 text-green-400 mx-auto mb-4" />
                <h3 className="text-white font-bold text-2xl mb-2">Ombi Limetumwa!</h3>
                <p className="text-gray-400 mb-6">Admin atakagua na kuthibitisha salio lako hivi karibuni.</p>
                <button onClick={() => { setDepositDone(false); setScreenshot(null); setScreenshotPreview(''); setAmount(''); setDepositSenderName(''); setDepositSenderProvider(''); setDepositSenderReference(''); setDepositMethod('mobile'); fetchData(); }} className="btn-primary w-full">Tuma Ombi Lingine</button>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#21132d] to-[#100b18] p-4 shadow-xl shadow-black/20"><p className="text-[10px] font-bold uppercase tracking-[.2em] text-pink-300">Wallet top up</p><h2 className="mt-1 text-xl font-black text-white">Ongeza salio lako</h2><p className="mt-1 text-xs leading-5 text-gray-400">Chagua njia ya malipo, tuma pesa kwenye taarifa zilizo hapa chini na ambatisha risiti.</p></div>
                <div className="rounded-2xl border border-pink-400/20 bg-pink-500/[0.06] p-4">
                  <label className="mb-1 block text-sm font-semibold text-gray-200">Kiasi unachotaka kuongeza</label>
                  <div className="relative"><input type="number" min="1" step="1" inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value)} placeholder="Weka kiasi cha TZS" className="input-field pr-16 text-xl font-bold" /><span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm text-gray-400">TZS</span></div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <button type="button" onClick={() => { setDepositMethod('mobile'); setDepositSenderProvider(''); }} className={`rounded-2xl border p-4 text-sm font-extrabold transition-all ${depositMethod === 'mobile' ? 'border-pink-400/70 bg-pink-500/15 text-white shadow-lg shadow-pink-950/30' : 'border-white/10 bg-white/[0.03] text-gray-400 hover:bg-white/[0.07]'}`}>📱 Mobile Money</button>
                  <button type="button" onClick={() => { setDepositMethod('bank'); setDepositSenderProvider(''); }} className={`rounded-2xl border p-4 text-sm font-extrabold transition-all ${depositMethod === 'bank' ? 'border-violet-400/70 bg-violet-500/15 text-white shadow-lg shadow-violet-950/30' : 'border-white/10 bg-white/[0.03] text-gray-400 hover:bg-white/[0.07]'}`}>🏦 Bank</button>
                </div>
                <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#21132d] to-[#100b18] p-4 shadow-xl shadow-black/20">
                  <p className="text-white font-bold mb-3">{depositMethod === 'mobile' ? '📱 Tuma pesa kwenda kwenye namba hii' : '🏦 Tuma pesa kwenda akaunti hii ya benki'}</p>
                  <div className="space-y-3 text-sm">
                    {depositMethod === 'mobile' ? (
                      <>
                        <div className="flex justify-between gap-3"><span className="text-gray-400">Mtandao wa kupokea</span><strong className="text-white text-right">{settings.payment_mobile_network || settings.payment_network || 'Admin hajaweka'}</strong></div>
                        <div className="flex items-center justify-between gap-3"><div><span className="block text-gray-400">Namba ya kutuma</span><strong className="text-pink-300 text-lg">{settings.payment_mobile_number || settings.payment_number || 'Admin hajaweka'}</strong></div><button type="button" onClick={() => void copyPaymentDetail(settings.payment_mobile_number || settings.payment_number || '', 'Namba')} disabled={!(settings.payment_mobile_number || settings.payment_number)} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-bold text-white disabled:opacity-40"><Copy className="h-3.5 w-3.5" /> Nakili</button></div>
                        <div className="flex justify-between gap-3"><span className="text-gray-400">Jina la mpokeaji</span><strong className="text-white text-right">{settings.payment_mobile_name || settings.payment_name || 'Admin hajaweka'}</strong></div>
                      </>
                    ) : (
                      <>
                        <div className="flex justify-between gap-3"><span className="text-gray-400">Benki ya kupokea</span><strong className="text-white text-right">{settings.payment_bank_name || 'NMB Bank'}</strong></div>
                        <div className="flex items-center justify-between gap-3"><div><span className="block text-gray-400">Namba ya akaunti</span><strong className="text-pink-300 text-lg">{settings.payment_bank_account || '22450004636'}</strong></div><button type="button" onClick={() => void copyPaymentDetail(settings.payment_bank_account || '22450004636', 'Namba ya akaunti')} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-bold text-white"><Copy className="h-3.5 w-3.5" /> Nakili</button></div>
                        <div className="flex justify-between gap-3"><span className="text-gray-400">Jina la akaunti</span><strong className="text-white text-right">{settings.payment_bank_account_name || 'IVANY LAURENTI RICHARD'}</strong></div>
                        {(settings.payment_bank_branch) && <div className="flex justify-between gap-3"><span className="text-gray-400">Tawi</span><strong className="text-white text-right">{settings.payment_bank_branch}</strong></div>}
                      </>
                    )}
                    {settings.payment_instructions && <p className="rounded-xl bg-white/5 p-3 text-gray-300 text-xs">{settings.payment_instructions}</p>}
                    <p className="text-amber-200 text-xs">Tuma kiasi unachotaka kuongeza kwenye akaunti yako, kisha hifadhi uthibitisho wa muamala.</p>
                  </div>
                </div>
                <div className="space-y-3">
                  <label className="block"><span className="text-gray-400 text-xs font-semibold">Jina lililotumika kufanya malipo</span><input value={depositSenderName} onChange={e => setDepositSenderName(e.target.value)} placeholder="Jina la mtumaji" className="mt-1 w-full rounded-xl border border-white/10 bg-[#090710] px-3.5 py-3 text-sm text-white outline-none transition placeholder:text-gray-600 focus:border-pink-400/60 focus:ring-2 focus:ring-pink-500/10" /></label>
                  <label className="block">
                    <span className="text-gray-400 text-xs font-semibold">{depositMethod === 'mobile' ? 'Chagua mtandao uliotumia kutuma pesa' : 'Chagua benki uliyotumia kutuma pesa'}</span>
                    <select value={depositSenderProvider} onChange={e => setDepositSenderProvider(e.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-[#090710] px-3.5 py-3 text-sm text-white outline-none transition placeholder:text-gray-600 focus:border-pink-400/60 focus:ring-2 focus:ring-pink-500/10">
                      <option value="">-- Chagua {depositMethod === 'mobile' ? 'mtandao' : 'benki'} --</option>
                      {(depositMethod === 'mobile'
                        ? String(settings.payment_mobile_networks || 'Vodacom M-Pesa,Tigo Pesa,Airtel Money,Halopesa').split(',')
                        : String(settings.payment_bank_options || 'NMB,CRDB, NBC,Absa,Stanbic,Equity,Exim,DTB').split(',')
                      ).map((item: string) => item.trim()).filter(Boolean).map((item: string) => <option key={item} value={item}>{item}</option>)}
                    </select>
                  </label>
                  <label className="block"><span className="text-gray-400 text-xs font-semibold">Transaction ID / Reference (hiari)</span><input value={depositSenderReference} onChange={e => setDepositSenderReference(e.target.value)} placeholder="Namba ya muamala" className="mt-1 w-full rounded-xl border border-white/10 bg-[#090710] px-3.5 py-3 text-sm text-white outline-none transition placeholder:text-gray-600 focus:border-pink-400/60 focus:ring-2 focus:ring-pink-500/10" /></label>
                </div>
                <div className="space-y-2">
                  <label className="text-gray-400 text-sm font-semibold block">Uthibitisho wa Muamala</label>
                  {screenshotPreview && (
                    <div className="relative overflow-hidden rounded-2xl border border-pink-400/30 bg-black/30 p-2">
                      <img src={screenshotPreview} alt="Picha ya uthibitisho wa muamala" className="mx-auto max-h-56 w-full rounded-xl object-contain" />
                      <button type="button" onClick={() => { setScreenshot(null); setScreenshotPreview(''); }} className="absolute top-2 right-2 rounded-full bg-black/75 px-3 py-1 text-xs font-bold text-white">Ondoa picha ✕</button>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => document.getElementById('ss-input')?.click()} className="rounded-2xl border border-pink-400/25 bg-pink-500/[0.08] p-4 text-sm font-extrabold text-pink-100 transition hover:border-pink-300/60 hover:bg-pink-500/15"><Upload className="mx-auto mb-1 h-5 w-5" />Pakia picha</button>
                    <button type="button" onClick={() => document.getElementById('ss-camera')?.click()} className="rounded-2xl border border-violet-400/25 bg-violet-500/[0.08] p-4 text-sm font-extrabold text-violet-100 transition hover:border-violet-300/60 hover:bg-violet-500/15">📷 Piga picha</button>
                  </div>
                  <input id="ss-input" type="file" accept="image/*" className="hidden" onChange={e => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (!f) return; if (!f.type.startsWith('image/')) return toast.error('Chagua faili la picha tu.'); setScreenshot(f); setScreenshotPreview(URL.createObjectURL(f)); }} />
                  <input id="ss-camera" type="file" accept="image/*" capture="environment" className="hidden" onChange={e => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (!f) return; if (!f.type.startsWith('image/')) return toast.error('Chagua faili la picha tu.'); setScreenshot(f); setScreenshotPreview(URL.createObjectURL(f)); }} />
                </div>
                {uploading && <UploadProgress progress={uploadPct} fileSize={screenshot?.size} fileName={screenshot?.name} />}
                <button onClick={handleDeposit} disabled={uploading || !screenshot || !amount || parseFloat(amount) <= 0 || !depositSenderProvider} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-pink-600 via-fuchsia-600 to-violet-600 px-5 py-4 text-sm font-black text-white shadow-lg shadow-pink-950/30 transition hover:brightness-110 active:scale-[.99] disabled:cursor-not-allowed disabled:opacity-45">
                  <Upload className="w-5 h-5" />{uploading ? `Inapakia ${Math.round(uploadPct)}%...` : 'Tayari Nimetuma Pesa • Thibitisha'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* ── HISTORY TAB ── */}
        {tab === 'history' && (
          <div className="px-4 py-2">
            <button onClick={() => setTab('main')} className="text-primary text-sm mb-4 flex items-center gap-1"><ArrowLeft className="w-4 h-4" /> Rudi</button>
            <div className="space-y-3">
              {transactions.length === 0 ? (
                <div className="text-center py-16 text-gray-500"><p className="text-4xl mb-3">💳</p><p>Hakuna historia ya malipo bado</p></div>
              ) : transactions.map(t => (
                <div key={t.id} className="content-box p-4">
                  <div className="flex justify-between items-start">
                    <div>
                      <p className="text-white font-semibold">{typeLabel(t.type)}</p>
                      <p className="text-gray-400 text-xs mt-0.5">{t.description || t.plan_name || ''}</p>
                      <p className="text-gray-500 text-xs">{new Date(t.created_at).toLocaleString('sw-TZ')}</p>
                    </div>
                    <div className="text-right">
                      <p className={`font-bold text-lg ${isIncome(t.type) ? 'text-green-400' : 'text-red-400'}`}>
                        {isIncome(t.type) ? '+' : '-'}TZS {t.amount.toLocaleString()}
                      </p>
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${t.status === 'approved' ? 'bg-green-500/20 text-green-400' : t.status === 'rejected' ? 'bg-red-500/20 text-red-400' : 'bg-yellow-500/20 text-yellow-400'}`}>
                        {t.status === 'approved' ? '✓' : t.status === 'rejected' ? '✗' : '⏳'}
                      </span>
                    </div>
                  </div>
                  {t.screenshot_url && <button onClick={() => window.open(t.screenshot_url, '_blank')} className="text-primary text-xs underline mt-2">Angalia Screenshot</button>}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── MAUZO TAB ── */}
        {tab === 'mauzo' && (
          <MauzaoTab userId={user?.id || ''} />
        )}

        {/* ── GIFT HISTORY TAB ── */}
        {tab === 'gifts' && (
          <GiftHistoryTab userId={user?.id || ''} />
        )}
        <div className="fixed bottom-0 left-0 right-0 max-w-md mx-auto px-4 py-3 flex gap-2" style={{ background: 'rgba(10,4,14,0.97)', borderTop: '1px solid rgba(255,20,147,0.2)', backdropFilter: 'blur(12px)' }}>
        {(['main', 'deposit', 'history', 'gifts', 'mauzo'] as const).map(t => (
            <button key={t} onClick={() => setTab(t)} className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition-all ${tab === t ? 'gradient-pink text-white' : 'bg-[#1a0a1a] text-gray-400'}`}>
              {t === 'main' ? '💰 Wallet' : t === 'deposit' ? '➕ Weka' : t === 'history' ? '📊 Historia' : t === 'gifts' ? '🎁 Zawadi' : '💳 Mauzo'}
            </button>
          ))}
        </div>
        <div className="h-20" />
      </div>

      {showGiftWithdrawModal && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-end justify-center" onClick={() => setShowGiftWithdrawModal(false)}>
          <div className="w-full max-w-md bg-[#0d0d0d] border border-[#3d0b3d] rounded-t-3xl p-6 max-h-[90vh] overflow-y-auto slide-up" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between mb-4"><h3 className="text-white font-bold text-lg flex items-center gap-2"><ArrowDownCircle className="w-5 h-5 text-orange-400" /> Toa Pesa za Zawadi</h3><button onClick={() => setShowGiftWithdrawModal(false)}><X className="w-5 h-5 text-gray-400" /></button></div>
            <div className="bg-orange-900/30 border border-orange-700/40 rounded-xl p-3 mb-4 text-center"><p className="text-gray-400 text-xs">Salio la Zawadi</p><p className="text-orange-300 font-black text-2xl">TZS {giftBalance.toLocaleString()}</p></div>
            {giftBalance <= 0 ? (
              <div className="text-center py-6">
                <p className="text-gray-400 text-sm mb-4">Salio la zawadi ni sifuri. Pokea zawadi kwanza au hamisha pesa za Live/kuu kwenye zawadi.</p>
                <button onClick={() => setShowGiftWithdrawModal(false)} className="btn-primary w-full">Sawa</button>
              </div>
            ) : (
              <GiftWithdrawForm giftBalance={giftBalance} profile={profile} onClose={() => setShowGiftWithdrawModal(false)} onSuccess={() => { setShowGiftWithdrawModal(false); fetchData(); if (refreshProfile) refreshProfile(); }} />
            )}
          </div>
        </div>
      )}
      {showWithdrawModal && <WithdrawalModal profile={profile} settings={settings} onClose={() => setShowWithdrawModal(false)} onSuccess={() => { setShowWithdrawModal(false); fetchData(); if (refreshProfile) refreshProfile(); }} />}
      {showTransferModal && <TransferModal profile={profile} onClose={() => setShowTransferModal(false)} onSuccess={() => { setShowTransferModal(false); fetchData(); if (refreshProfile) refreshProfile(); }} />}
      {showSendGiftModal && <SendGiftModal profile={profile} onClose={() => setShowSendGiftModal(false)} onSuccess={() => { setShowSendGiftModal(false); fetchData(); if (refreshProfile) refreshProfile(); }} />}
      {showLiveWithdrawModal && <LiveWithdrawModal profile={profile} liveBalance={liveBalance} settings={settings} onClose={() => setShowLiveWithdrawModal(false)} onSuccess={() => { setShowLiveWithdrawModal(false); fetchData(); if (refreshProfile) refreshProfile(); }} />}
      {showLiveTransferModal && <LiveTransferModal profile={profile} liveBalance={liveBalance} onClose={() => setShowLiveTransferModal(false)} onSuccess={() => { setShowLiveTransferModal(false); fetchData(); if (refreshProfile) refreshProfile(); }} />}
      {showLiveSendModal && <LiveSendModal profile={profile} liveBalance={liveBalance} onClose={() => setShowLiveSendModal(false)} onSuccess={() => { setShowLiveSendModal(false); fetchData(); if (refreshProfile) refreshProfile(); }} />}

      {/* Gift Card Redemption Modal */}
      {showGiftCardModal && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4" onClick={() => { setShowGiftCardModal(false); setRedeemResult(null); setGiftCardCode(''); }}>
          <div className="w-full max-w-sm bg-[#0d0d0d] border border-[#3d0b3d] rounded-2xl p-6 slide-up" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-white font-black text-xl flex items-center gap-2">🎁 Gift Card</h3>
              <button onClick={() => { setShowGiftCardModal(false); setRedeemResult(null); setGiftCardCode(''); }}>
                <X className="w-5 h-5 text-gray-400" />
              </button>
            </div>
            {redeemResult ? (
              <div className={`text-center py-6 ${redeemResult.success ? '' : ''}`}>
                <div className="text-5xl mb-4">{redeemResult.success ? '🎉' : '❌'}</div>
                <p className={`font-black text-lg mb-2 ${redeemResult.success ? 'text-green-400' : 'text-red-400'}`}>{redeemResult.success ? 'Imefanikiwa!' : 'Imeshindwa'}</p>
                <p className="text-gray-400 text-sm mb-5">{redeemResult.message}</p>
                <button onClick={() => { setRedeemResult(null); setGiftCardCode(''); }} className="btn-primary w-full">
                  {redeemResult.success ? 'Weka Code Nyingine' : 'Jaribu Tena'}
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-gray-400 text-sm text-center">Weka code ya gift card uliyopewa na Admin</p>
                <input
                  value={giftCardCode}
                  onChange={e => setGiftCardCode(e.target.value.toUpperCase())}
                  placeholder="Mfano: ABC12345"
                  className="input-field text-center text-2xl font-mono tracking-[0.3em] py-4"
                  autoCapitalize="characters"
                  autoFocus
                />
                <button
                  onClick={async () => {
                    if (!giftCardCode.trim() || !user || !profile) return;
                    setRedeemingCard(true);
                    try {
                      const { data: gc } = await supabase.from('gift_cards').select('*').eq('code', giftCardCode.trim().toUpperCase()).eq('is_active', true).maybeSingle();
                      if (!gc) { setRedeemResult({ success: false, message: 'Kodi hii si sahihi au imeshatumika!' }); setRedeemingCard(false); return; }
                      if (gc.expires_at && new Date(gc.expires_at) < new Date()) { setRedeemResult({ success: false, message: 'Zawadi hii imeisha muda wake!' }); setRedeemingCard(false); return; }
                      const { data: existingUse } = await supabase.from('gift_card_uses').select('id').eq('card_id', gc.id).eq('user_id', user.id).maybeSingle();
                      if (existingUse) { setRedeemResult({ success: false, message: 'Umeshachukua zawadi hii tayari!' }); setRedeemingCard(false); return; }
                      if ((gc.use_count || 0) >= (gc.max_uses || 1)) { setRedeemResult({ success: false, message: 'Zawadi hii imeshafikiwa kikomo chake!' }); setRedeemingCard(false); return; }
                      let successMsg = '';
                      if (gc.type === 'balance') {
                        await supabase.from('user_profiles').update({ gift_balance: ((profile as any).gift_balance || 0) + gc.amount }).eq('id', user.id);
                        await supabase.from('transactions').insert({ user_id: user.id, amount: gc.amount, type: 'gift_received', status: 'approved', description: `Gift Card: TZS ${gc.amount?.toLocaleString()}` });
                        successMsg = `TZS ${gc.amount?.toLocaleString()} imeongezwa kwenye Gift Wallet yako!`;
                      } else if (gc.type === 'vip') {
                        const expDate = new Date(); expDate.setDate(expDate.getDate() + (gc.duration_days || 30));
                        await supabase.from('user_profiles').update({ is_vip: true, vip_plan: `Gift VIP`, vip_expires_at: expDate.toISOString() }).eq('id', user.id);
                        successMsg = `VIP Member kwa siku ${gc.duration_days || 30} umewashwa!`;
                      } else if (gc.type === 'unlock_video') {
                        const count = gc.unlock_video_count || gc.unlock_count || 1;
                        try { localStorage.setItem(`gift_video_credits_${user.id}`, String((parseInt(localStorage.getItem(`gift_video_credits_${user.id}`) || '0')) + count)); } catch {}
                        successMsg = `Unaweza kufungua video ${count} bila malipo!`;
                      } else if (gc.type === 'unlock_malaya') {
                        const count = gc.unlock_malaya_count || gc.unlock_count || 1;
                        try { localStorage.setItem(`gift_malaya_credits_${user.id}`, String((parseInt(localStorage.getItem(`gift_malaya_credits_${user.id}`) || '0')) + count)); } catch {}
                        successMsg = `Unaweza kuona namba ${count} za malaya bila malipo!`;
                      } else if (gc.type === 'unlock_live') {
                        const count = gc.unlock_live_count || gc.unlock_count || 1;
                        try { localStorage.setItem(`gift_live_credits_${user.id}`, String((parseInt(localStorage.getItem(`gift_live_credits_${user.id}`) || '0')) + count)); } catch {}
                        successMsg = `Unaweza kuingia Live Room ${count} mara bila malipo!`;
                      } else if (gc.type === 'blue_tick') {
                        await supabase.from('user_profiles').update({ blue_tick: gc.blue_tick_type || 'blue' }).eq('id', user.id);
                        successMsg = `Blue Tick (${gc.blue_tick_type || 'blue'}) imewekwa!`;
                      } else if (gc.type === 'download') {
                        const count = gc.download_count || 1;
                        try { localStorage.setItem(`gift_download_credits_${user.id}`, String((parseInt(localStorage.getItem(`gift_download_credits_${user.id}`) || '0')) + count)); } catch {}
                        successMsg = `Unaweza kudownload vitu ${count} bila malipo!`;
                      } else if (gc.type === 'withdraw') {
                        const count = gc.withdraw_count || 1;
                        try { localStorage.setItem(`gift_withdraw_credits_${user.id}`, String((parseInt(localStorage.getItem(`gift_withdraw_credits_${user.id}`) || '0')) + count)); } catch {}
                        successMsg = `Unaweza kutoa pesa mara ${count}!`;
                      } else { successMsg = `Zawadi ya ${gc.type} imefanikiwa!`; }
                      await supabase.from('gift_card_uses').insert({ card_id: gc.id, user_id: user.id });
                      await supabase.from('gift_cards').update({ use_count: (gc.use_count || 0) + 1, used_by: user.id, used_at: new Date().toISOString() }).eq('id', gc.id);
                      if (refreshProfile) await refreshProfile();
                      setRedeemResult({ success: true, message: successMsg });
                    } catch { setRedeemResult({ success: false, message: 'Hitilafu ya mfumo. Jaribu tena.' }); }
                    finally { setRedeemingCard(false); }
                  }}
                  disabled={!giftCardCode.trim() || redeemingCard}
                  className="btn-primary w-full flex items-center justify-center gap-2 disabled:opacity-50">
                  {redeemingCard ? <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" /> : '🎁'}
                  {redeemingCard ? 'Inakagua...' : 'Thibitisha Gift Card'}
                </button>
                <p className="text-gray-600 text-xs text-center">Code inapatikana kutoka kwa Admin tu</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
