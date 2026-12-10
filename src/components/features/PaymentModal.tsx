import { useEffect, useState } from 'react';
import { X, CheckCircle, Smartphone, Building2, Loader2, AlertCircle, Upload, RefreshCw } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase, uploadPaymentProof } from '@/lib/supabase';
import { toast } from 'sonner';
import { AppSettings } from '@/types';

interface PaymentModalProps {
  onClose: () => void;
  amount: number;
  planName: string;
  type: string;
  settings: AppSettings;
  onSuccess?: () => void;
}

type Step = 'form' | 'waiting' | 'done' | 'failed';

export default function PaymentModal({ onClose, amount, planName, type, settings, onSuccess }: PaymentModalProps) {
  const { user, profile, refreshProfile } = useAuth();
  const [proof, setProof] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [step, setStep] = useState<Step>('form');
  const [paymentId, setPaymentId] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [message, setMessage] = useState('');
  const [pollAttempt, setPollAttempt] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<'mobile' | 'bank'>('mobile');
  const [senderName, setSenderName] = useState('');
  const [senderProvider, setSenderProvider] = useState('');
  const [senderReference, setSenderReference] = useState('');

  const mobileNetwork = settings.payment_mobile_network || settings.payment_network || '';
  const mobileNumber = settings.payment_mobile_number || settings.payment_number || '';
  const mobileName = settings.payment_mobile_name || settings.payment_name || '';
  const bankName = settings.payment_bank_name || 'NMB Bank';
  const bankAccount = settings.payment_bank_account || '22450004636';
  const bankAccountName = settings.payment_bank_account_name || 'IVANY LAURENTI RICHARD';
  const bankBranch = settings.payment_bank_branch || '';

  async function submitPayment() {
    if (!user) return toast.error('Ingia kwenye akaunti kwanza.');
    if (!proof) return toast.error('Pakia screenshot au piga picha ya muamala.');
    if (paymentMethod === 'bank' && !senderProvider) return toast.error('Chagua benki uliyotumia kutuma pesa.');
    if (paymentMethod === 'bank' && (!bankName || !bankAccount || !bankAccountName)) return toast.error('Taarifa za akaunti ya benki hazijakamilika.');
    if (paymentMethod === 'mobile' && (!mobileNetwork || !mobileNumber || !mobileName)) return toast.error('Taarifa za Mobile Money hazijakamilika. Wasiliana na Admin.');
    if (!Number.isFinite(amount) || amount <= 0) return toast.error('Kiasi cha malipo si sahihi.');
    if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(proof.type)) return toast.error('Pakia picha ya JPG, PNG, WEBP au HEIC.');
    if (proof.size > 8 * 1024 * 1024) return toast.error('Picha isizidi 8MB.');

    setUploading(true);
    setUploadPct(0);
    try {
      const uploaded = await uploadPaymentProof(user.id, proof, pct => setUploadPct(pct));
      if (uploaded.bucket !== 'payment-proofs') throw new Error('Hifadhi salama ya uthibitisho haipatikani. Tafadhali jaribu tena baadaye.');
      const provider = senderProvider || (paymentMethod === 'mobile' ? mobileNetwork : bankName);
      const description = `${planName} - TZS ${amount.toLocaleString()} - ${paymentMethod === 'bank' ? 'Bank' : 'Mobile Money'}: ${provider}`;
      const { data: transactionId, error: txError } = await supabase.rpc('create_manual_payment_request', {
        p_amount: amount,
        p_type: type,
        p_plan_name: planName,
        p_description: description,
        p_proof_path: uploaded.path,
        p_payment_method: paymentMethod === 'bank' ? 'bank' : 'mobile_money',
        p_sender_provider: provider,
        p_sender_name: senderName.trim(),
        p_sender_reference: senderReference.trim(),
      });
      if (txError) throw txError;
      if (!transactionId) throw new Error('Ombi la malipo halikupata namba ya utambulisho.');
      const tx = { id: String(transactionId) };

      const { error: notificationError } = await supabase.from('notifications').insert({
        title: '💰 Ombi Jipya la Malipo',
        user_id: null,
        message: `${profile?.username || 'Mtumiaji'} ameomba kulipia ${planName} kwa TZS ${amount.toLocaleString()} kupitia ${provider}. Ombi #${tx.id}`,
        type: 'payment_request',
      });
      if (notificationError) console.warn('Payment notification was not sent:', notificationError.message);

      setPaymentId(tx.id);
      setMessage('Ombi lako limetumwa. Admin atakagua picha ya muamala na kuthibitisha kabla huduma haijafunguliwa.');
      setStep('waiting');
      setPollAttempt(v => v + 1);
      toast.success('Uthibitisho umetumwa kwa Admin. Subiri ukaguzi.');
    } catch (error: any) {
      console.error('Manual payment submission failed:', error);
      toast.error(error?.message || 'Imeshindikana kutuma ombi la malipo.');
    } finally {
      setUploading(false);
    }
  }

  useEffect(() => {
    if (step !== 'waiting' || !paymentId || !user?.id) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const checkStatus = async () => {
      const { data, error } = await supabase.from('transactions')
        .select('status')
        .eq('id', paymentId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (cancelled) return;
      if (!error && data?.status === 'approved') {
        setStep('done');
        setMessage('Admin amethibitisha malipo yako. Salio au huduma yako imesasishwa.');
        return;
      }
      if (!error && data?.status === 'rejected') {
        setStep('failed');
        setMessage('Ombi limekataliwa. Wasiliana na Admin kwa maelezo zaidi.');
        return;
      }
      timer = setTimeout(checkStatus, 5000);
    };
    void checkStatus();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [step, paymentId, user?.id, pollAttempt]);

  function finish() {
    onSuccess?.();
    void refreshProfile();
    onClose();
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-[#05030a]/90 p-0 backdrop-blur-md sm:items-center sm:p-4" onClick={onClose}>
      <div className="relative max-h-[94vh] w-full max-w-lg overflow-y-auto rounded-t-[28px] border border-white/10 bg-[#100b18] p-5 shadow-2xl shadow-black/50 sm:rounded-[28px] sm:p-7" onClick={e => e.stopPropagation()}>
        <div className="mb-5 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3"><div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-pink-500/25 to-violet-500/25 text-xl">💳</div><div><p className="text-[10px] font-bold uppercase tracking-[.22em] text-pink-300">Secure checkout</p><h2 className="text-lg font-extrabold text-white">Malipo ya {planName}</h2><p className="mt-0.5 text-xs text-gray-400">Chagua njia, tuma pesa, kisha thibitisha.</p></div></div>
          <button onClick={onClose} aria-label="Funga" className="rounded-full border border-white/10 bg-white/5 p-2 text-gray-400 transition hover:bg-white/10 hover:text-white"><X className="h-5 w-5" /></button>
        </div>
        <div className="mb-5 overflow-hidden rounded-2xl border border-pink-400/20 bg-gradient-to-r from-[#4a1744] via-[#28133c] to-[#17132c] p-4"><div className="flex items-center justify-between"><p className="text-xs font-semibold text-white/65">JUMLA YA KULIPA</p><span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[10px] font-bold tracking-wide text-pink-100">TZS</span></div><p className="mt-1 text-3xl font-black tracking-tight text-white">{amount.toLocaleString()}</p><p className="mt-1 text-xs text-white/55">Huduma: {planName}</p></div>

        {step === 'form' && <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => { setPaymentMethod('mobile'); setSenderProvider(''); }} className={`rounded-2xl border p-4 text-sm font-extrabold transition-all ${paymentMethod === 'mobile' ? 'border-pink-400/70 bg-pink-500/15 text-white shadow-lg shadow-pink-950/30' : 'border-white/10 bg-white/[0.03] text-gray-400 hover:bg-white/[0.07]'}`}>📱 Mobile Money</button>
            <button type="button" onClick={() => { setPaymentMethod('bank'); setSenderProvider(''); }} className={`rounded-2xl border p-4 text-sm font-extrabold transition-all ${paymentMethod === 'bank' ? 'border-violet-400/70 bg-violet-500/15 text-white shadow-lg shadow-violet-950/30' : 'border-white/10 bg-white/[0.03] text-gray-400 hover:bg-white/[0.07]'}`}>🏦 Bank</button>
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-4 shadow-inner shadow-black/20"><div className="mb-3 flex items-center justify-between"><p className="text-sm font-extrabold text-white">{paymentMethod === 'mobile' ? 'Tuma kwa Mobile Money' : 'Tuma kwenda benki'}</p><span className="rounded-full bg-emerald-400/10 px-2 py-1 text-[10px] font-bold text-emerald-300">TAARIFA ZA MPOKEAJI</span></div><div className="space-y-2">
            
            {paymentMethod === 'mobile' ? <>
              {mobileNetwork && <div className="flex justify-between gap-3"><span className="text-gray-400">Mtandao</span><strong className="text-white">{mobileNetwork}</strong></div>}
              {mobileNumber && <div className="flex justify-between gap-3"><span className="text-gray-400">Namba</span><strong className="text-white">{mobileNumber}</strong></div>}
              {mobileName && <div className="flex justify-between gap-3"><span className="text-gray-400">Jina</span><strong className="text-white">{mobileName}</strong></div>}
              {(!mobileNetwork || !mobileNumber || !mobileName) && <p className="text-amber-300 text-xs">Taarifa za Mobile Money hazijawekwa na Admin bado.</p>}
            </> : <>
              {bankName && <div className="flex justify-between gap-3"><span className="text-gray-400">Benki</span><strong className="text-white">{bankName}</strong></div>}
              {bankAccount && <div className="flex justify-between gap-3"><span className="text-gray-400">Akaunti</span><strong className="text-white">{bankAccount}</strong></div>}
              {bankAccountName && <div className="flex justify-between gap-3"><span className="text-gray-400">Jina la Akaunti</span><strong className="text-white">{bankAccountName}</strong></div>}
              {bankBranch && <div className="flex justify-between gap-3"><span className="text-gray-400">Tawi</span><strong className="text-white">{bankBranch}</strong></div>}
              
            </>}
            {settings.payment_instructions && <p className="text-gray-300 text-xs pt-2">{settings.payment_instructions}</p>}
          </div></div>
          <div className="rounded-xl border border-amber-300/15 bg-amber-300/[0.06] p-3 text-xs leading-5 text-amber-100/80">Baada ya kutuma kiasi kilichoonyeshwa, pakia uthibitisho halisi wa muamala. Salio au huduma haitafunguliwa mpaka Admin athibitishe.</div>
          <div className="space-y-3">
            <label className="block"><span className="text-gray-300 text-xs font-semibold">Jina lililotumika kufanya malipo</span><input value={senderName} onChange={e => setSenderName(e.target.value)} placeholder="Jina la mtumaji" className="mt-1 w-full rounded-xl border border-white/10 bg-[#090710] px-3.5 py-3 text-sm text-white outline-none transition placeholder:text-gray-600 focus:border-pink-400/60 focus:ring-2 focus:ring-pink-500/10" /></label>
            <label className="block"><span className="text-gray-300 text-xs font-semibold">{paymentMethod === 'mobile' ? 'Chagua mtandao uliotumia' : 'Chagua benki uliyotumia'}</span>
              <select value={senderProvider} onChange={e => setSenderProvider(e.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-[#090710] px-3.5 py-3 text-sm text-white outline-none transition placeholder:text-gray-600 focus:border-pink-400/60 focus:ring-2 focus:ring-pink-500/10">
                <option value="">-- Chagua {paymentMethod === 'mobile' ? 'mtandao' : 'benki'} --</option>
                {(paymentMethod === 'mobile'
                  ? String(settings.payment_mobile_networks || 'Vodacom M-Pesa,Tigo Pesa,Airtel Money,Halopesa').split(',')
                  : String(settings.payment_bank_options || 'NMB,CRDB,NBC,Absa,Stanbic,Equity,Exim,DTB').split(',')
                ).map((item: string) => item.trim()).filter(Boolean).map((item: string) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <label className="block"><span className="text-gray-300 text-xs font-semibold">Transaction ID / Reference (hiari)</span><input value={senderReference} onChange={e => setSenderReference(e.target.value)} placeholder="Namba ya muamala" className="mt-1 w-full rounded-xl border border-white/10 bg-[#090710] px-3.5 py-3 text-sm text-white outline-none transition placeholder:text-gray-600 focus:border-pink-400/60 focus:ring-2 focus:ring-pink-500/10" /></label>
          </div>
          <div className="space-y-2">
            <span className="text-gray-300 text-sm font-semibold block">Uthibitisho wa Muamala</span>
            {preview && <div className="relative overflow-hidden rounded-2xl border border-pink-400/30 bg-black/30 p-2">
              <img src={preview} alt="Uthibitisho wa malipo" className="mx-auto max-h-56 w-full rounded-xl object-contain" />
              <button type="button" onClick={() => { setProof(null); setPreview(''); }} className="absolute top-2 right-2 rounded-full bg-black/75 px-3 py-1 text-xs font-bold text-white">Ondoa picha ✕</button>
            </div>}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => document.getElementById('manual-payment-proof')?.click()} className="rounded-2xl border border-pink-400/25 bg-pink-500/[0.08] p-4 text-sm font-extrabold text-pink-100 transition hover:border-pink-300/60 hover:bg-pink-500/15"><Upload className="mx-auto mb-1 h-5 w-5" />Pakia picha</button>
              <button type="button" onClick={() => document.getElementById('manual-payment-camera')?.click()} className="rounded-2xl border border-violet-400/25 bg-violet-500/[0.08] p-4 text-sm font-extrabold text-violet-100 transition hover:border-violet-300/60 hover:bg-violet-500/15">📷 Piga picha</button>
            </div>
            <input id="manual-payment-proof" type="file" accept="image/*" className="hidden" onChange={e => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (!f) return; if (!f.type.startsWith('image/')) return toast.error('Chagua faili la picha tu.'); setProof(f); setPreview(URL.createObjectURL(f)); }} />
            <input id="manual-payment-camera" type="file" accept="image/*" capture="environment" className="hidden" onChange={e => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (!f) return; if (!f.type.startsWith('image/')) return toast.error('Chagua faili la picha tu.'); setProof(f); setPreview(URL.createObjectURL(f)); }} />
          </div>
          {uploading && <div className="rounded-xl bg-white/5 p-3">
            <div className="flex justify-between text-xs mb-2"><span className="text-gray-300">Inapakia screenshot...</span><span className="text-primary font-bold">{Math.round(uploadPct)}%</span></div>
            <div className="h-2 rounded-full bg-black/40 overflow-hidden"><div className="h-full gradient-pink" style={{ width: `${uploadPct}%` }} /></div>
          </div>}
          <button onClick={submitPayment} disabled={uploading || !proof || !senderProvider} className="w-full rounded-2xl bg-gradient-to-r from-pink-600 via-fuchsia-600 to-violet-600 px-5 py-4 text-sm font-black text-white shadow-lg shadow-pink-950/30 transition hover:brightness-110 active:scale-[.99] disabled:cursor-not-allowed disabled:opacity-45">
            {uploading ? <span className="inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Inatuma...</span> : '✓ Tayari Nimetuma Pesa — Tuma Uthibitisho'}
          </button>
        </div>}

        {step === 'waiting' && <div className="text-center py-7 space-y-4">
          <Loader2 className="w-14 h-14 text-primary mx-auto animate-spin" />
          <h3 className="text-white font-bold text-lg">Inasubiri Ukaguzi wa Admin</h3>
          <p className="text-gray-300 text-sm">{message}</p>
          <p className="text-gray-500 text-xs">Namba ya ombi: {paymentId}</p>
          <button onClick={() => setPollAttempt(v => v + 1)} className="btn-outline w-full inline-flex items-center justify-center gap-2"><RefreshCw className="w-4 h-4" /> Angalia Tena</button>
        </div>}

        {step === 'done' && <div className="text-center py-7">
          <CheckCircle className="w-16 h-16 text-green-400 mx-auto mb-4" />
          <h3 className="text-white font-bold text-xl mb-2">Malipo Yamekubaliwa!</h3>
          <p className="text-gray-300 text-sm mb-6">{message}</p>
          <button onClick={finish} className="btn-primary w-full">Endelea</button>
        </div>}

        {step === 'failed' && <div className="text-center py-7">
          <AlertCircle className="w-16 h-16 text-red-400 mx-auto mb-4" />
          <h3 className="text-white font-bold text-xl mb-2">Ombi Limekataliwa</h3>
          <p className="text-gray-300 text-sm mb-6">{message}</p>
          <button onClick={() => { setStep('form'); setPaymentId(''); setProof(null); setPreview(''); }} className="btn-primary w-full">Wasilisha Tena</button>
        </div>}
      </div>
    </div>
  );
}
