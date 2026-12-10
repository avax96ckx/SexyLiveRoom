import { useEffect, useMemo, useRef, useState } from 'react';
import { X, CheckCircle, Smartphone, Building2, Loader2, AlertCircle, Upload, Copy, RefreshCw } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';
import { AppSettings } from '@/types';

interface PaymentModalProps {
  onClose: () => void; amount: number; planName: string; type: string;
  settings: AppSettings; onSuccess?: () => void;
}
type Step = 'choose' | 'details' | 'waiting' | 'done' | 'failed';
type Method = 'mobile_money' | 'bank';
const MOBILE_NETWORKS = ['Vodacom M-Pesa', 'Airtel Money', 'Mixx by Yas', 'HaloPesa'];
const BANKS = ['NMB Bank', 'CRDB Bank', 'NBC Bank', 'Absa Bank', 'Stanbic Bank', 'Equity Bank', 'Exim Bank', 'DTB Bank', 'Other'];

export default function PaymentModal({ onClose, amount, planName, type, settings, onSuccess }: PaymentModalProps) {
  const { user, refreshProfile } = useAuth();
  const [method, setMethod] = useState<Method | null>(null);
  const [senderProvider, setSenderProvider] = useState('');
  const [senderName, setSenderName] = useState('');
  const [senderReference, setSenderReference] = useState('');
  const [proof, setProof] = useState<File | null>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>('choose');
  const [paymentId, setPaymentId] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [pollAttempt, setPollAttempt] = useState(0);

  const mobileNetwork = settings.payment_mobile_network || settings.payment_network || '';
  const mobileNumber = settings.payment_mobile_number || settings.payment_number || '';
  const mobileName = settings.payment_mobile_name || settings.payment_name || '';
  const bankName = settings.payment_bank_name || 'NMB Bank';
  const bankAccount = settings.payment_bank_account || '22450004636';
  const bankAccountName = settings.payment_bank_account_name || 'IVANY LAURENTI RICHARD';
  const bankBranch = settings.payment_bank_branch || '';
  const instructions = settings.payment_instructions || '';
  const receiverReady = method === 'mobile_money'
    ? Boolean(mobileNetwork.trim() && mobileNumber.trim() && mobileName.trim())
    : Boolean(bankName.trim() && bankAccount.trim() && bankAccountName.trim());
  const formattedAmount = useMemo(() => Number(amount || 0).toLocaleString(), [amount]);

  async function copyValue(value: string) {
    try { await navigator.clipboard.writeText(value); toast.success('Imenakiliwa.'); }
    catch { toast.error('Imeshindikana kunakili.'); }
  }

  async function submitProof() {
    if (!user) return toast.error('Ingia kwenye akaunti kwanza.');
    if (!method || !senderProvider) return toast.error('Chagua njia uliyotumia kutuma pesa.');
    if (!proof) return toast.error('Pakia picha ya uthibitisho wa muamala.');
    if (!receiverReady) return toast.error('Admin bado hajaweka taarifa zote za njia hii ya malipo.');
    if (!/^image\/(jpeg|png|webp)$/.test(proof.type)) return toast.error('Tumia picha ya JPG, PNG au WEBP.');
    if (proof.size > 8 * 1024 * 1024) return toast.error('Picha isizidi 8MB.');
    setSubmitting(true);
    try {
      const ext = proof.type === 'image/png' ? 'png' : proof.type === 'image/webp' ? 'webp' : 'jpg';
      const path = `${user.id}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
      const paymentDescription = `Malipo ya ${method === 'mobile_money' ? 'Mobile Money' : 'Bank'} • ${senderProvider}`;
      let proofUploaded = false;
      let storageUnavailable = false;
      const { error: uploadError } = await supabase.storage.from('payment-proofs').upload(path, proof, { contentType: proof.type, upsert: false });
      if (uploadError) {
        const uploadMessage = (uploadError.message || '').toLowerCase();
        storageUnavailable = uploadMessage.includes('bucket not found') || uploadMessage.includes('not found') || uploadMessage.includes('does not exist');
        if (!storageUnavailable) throw uploadError;
      } else {
        proofUploaded = true;
      }

      let requestId: string | null = null;
      let legacyMode = storageUnavailable;
      if (proofUploaded) {
        const { data, error } = await supabase.rpc('create_manual_payment_request', {
          p_amount: amount, p_type: type, p_plan_name: planName,
          p_description: paymentDescription,
          p_proof_path: path, p_payment_method: method, p_sender_provider: senderProvider,
          p_sender_name: senderName.trim(), p_sender_reference: senderReference.trim(),
        });
        if (!error) requestId = String(data);
        else {
          const missingRpc = error.code === 'PGRST202' || error.code === '42883' || /function .* not found|could not find the function/i.test(error.message || '');
          if (!missingRpc) throw error;
          legacyMode = true;
        }
      }

      // Older OnSpace installations do not yet have the private proof bucket or
      // manual-payment RPC. In that case save a reference-based request using
      // the legacy transactions columns; never upload a financial receipt to
      // the public "content" bucket.
      if (!requestId && legacyMode) {
        if (!senderReference.trim()) {
          throw new Error('Backend ya sasa bado haina sehemu salama ya kuhifadhi risiti. Weka Transaction ID/Namba ya muamala ili ombi litumwe kwa Admin bila kupakia risiti kwenye eneo la umma.');
        }
        const details = [
          paymentDescription,
          senderName.trim() ? `Jina la mtumaji: ${senderName.trim()}` : '',
          `Transaction ID: ${senderReference.trim()}`,
          'Uthibitisho wa picha haukuhifadhiwa: backend ya sasa haina payment-proofs bucket.',
        ].filter(Boolean).join(' | ');
        const { data: legacyTx, error: legacyError } = await supabase.from('transactions').insert({
          user_id: user.id, amount, type, status: 'pending',
          plan_name: planName, description: details, screenshot_url: null,
        }).select('id').single();
        if (legacyError) throw legacyError;
        requestId = String(legacyTx.id);
      }

      if (!requestId) throw new Error('Ombi la malipo halikupata namba ya muamala.');
      setPaymentId(requestId);
      setMessage(legacyMode
        ? 'Ombi lako limetumwa kwa Admin kwa kutumia Transaction ID. Admin atakagua taarifa za muamala kabla ya kuthibitisha; picha haijahifadhiwa kwa sababu backend ya sasa haina hifadhi binafsi ya risiti.'
        : 'Uthibitisho wako umepokelewa. Subiri Admin akague muamala. Salio au huduma haitafunguliwa mpaka malipo yakubaliwe.');
      setStep('waiting'); setPollAttempt(v => v + 1);
      toast.success('Ombi la malipo limetumwa kwa Admin.');
    } catch (error: any) {
      console.error('Manual payment submission failed:', error);
      toast.error(error?.message || 'Imeshindikana kutuma uthibitisho. Jaribu tena.');
    } finally { setSubmitting(false); }
  }

  useEffect(() => {
    if (step !== 'waiting' || !paymentId || !user?.id) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      const { data, error } = await supabase.from('transactions').select('status,admin_note')
        .eq('id', paymentId).eq('user_id', user.id).maybeSingle();
      if (cancelled) return;
      if (!error && data?.status === 'approved') {
        setStep('done'); setMessage('Malipo yamethibitishwa na Admin. Salio au huduma yako imesasishwa!'); return;
      }
      if (!error && data?.status === 'rejected') {
        setStep('failed'); setMessage(data.admin_note || 'Uthibitisho haujakubaliwa. Wasiliana na Admin.'); return;
      }
      timer = setTimeout(check, 5000);
    };
    void check();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [step, paymentId, user?.id, pollAttempt]);

  function finish() { onSuccess?.(); void refreshProfile(); onClose(); }

  if (settings.payments_enabled === 'false') {
    return (
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal-sheet p-6 text-center" onClick={e => e.stopPropagation()}>
          <div className="text-4xl mb-3">⏸️</div>
          <h2 className="text-white font-bold text-lg mb-2">Malipo yamesitishwa</h2>
          <p className="text-gray-400 text-sm mb-4">Admin amesitisha kupokea malipo mapya kwa sasa. Tafadhali jaribu tena baadaye.</p>
          <button onClick={onClose} className="btn-primary w-full">Sawa</button>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-sheet max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center mb-4">
          <div><h2 className="text-white font-bold text-lg">Ongeza Salio</h2><p className="text-gray-400 text-xs">{planName}</p></div>
          <button onClick={onClose} aria-label="Funga"><X className="w-5 h-5 text-gray-400" /></button>
        </div>
        <div className="balance-card mb-4"><p className="text-white/70 text-sm">Kiasi cha kulipa</p><p className="text-white font-black text-3xl">TZS {formattedAmount}</p></div>

        {step === 'choose' && <div className="space-y-4">
          <p className="text-gray-300 text-sm">Chagua njia ya kulipia. Baada ya kutuma pesa, pakia picha ya muamala ili Admin athibitishe.</p>
          <button onClick={() => { setMethod('mobile_money'); setSenderProvider(mobileNetwork || MOBILE_NETWORKS[0]); setStep('details'); }} className="w-full text-left p-4 rounded-2xl border border-primary/40 bg-primary/10 flex items-center gap-3">
            <span className="w-12 h-12 rounded-xl bg-primary/20 flex items-center justify-center"><Smartphone className="w-6 h-6 text-primary" /></span>
            <span className="flex-1"><strong className="block text-white">Mobile Money</strong><small className="text-gray-400">M-Pesa, Airtel Money, Mixx by Yas, HaloPesa</small></span><b className="text-primary">›</b>
          </button>
          <button onClick={() => { setMethod('bank'); setSenderProvider('NMB Bank'); setStep('details'); }} className="w-full text-left p-4 rounded-2xl border border-white/15 bg-white/5 flex items-center gap-3">
            <span className="w-12 h-12 rounded-xl bg-white/10 flex items-center justify-center"><Building2 className="w-6 h-6 text-white" /></span>
            <span className="flex-1"><strong className="block text-white">Bank</strong><small className="text-gray-400">NMB, CRDB, NBC na benki nyingine</small></span><b className="text-primary">›</b>
          </button>
          <p className="text-gray-500 text-xs text-center">Usitume pesa kabla hujaona maelekezo sahihi.</p>
        </div>}

        {step === 'details' && <div className="space-y-4">
          <button onClick={() => setStep('choose')} className="text-primary text-sm">← Badilisha njia ya malipo</button>
          {!receiverReady && <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200 text-sm">Admin bado hajaweka taarifa zote za njia hii. Wasiliana naye kabla ya kutuma pesa.</div>}
          {method === 'mobile_money' ? <>
            <label className="block"><span className="text-gray-300 text-sm block mb-2">Mtandao unaotumia kutuma</span>
              <select value={senderProvider} onChange={e => setSenderProvider(e.target.value)} className="input-field">{MOBILE_NETWORKS.map(n => <option key={n}>{n}</option>)}</select>
            </label>
            <div className="rounded-2xl border border-primary/30 bg-primary/10 p-4 space-y-3">
              <p className="text-primary font-bold text-sm">Tuma pesa kwenda:</p>
              <div><small className="text-gray-400">Mtandao wa kupokea</small><p className="text-white font-bold">{mobileNetwork || 'Haijawekwa'}</p></div>
              <div className="flex justify-between items-center gap-2"><div><small className="text-gray-400">Namba ya malipo</small><p className="text-white text-xl font-black">{mobileNumber || 'Haijawekwa'}</p></div>{mobileNumber && <button onClick={() => void copyValue(mobileNumber)} className="p-2 rounded-lg bg-white/10"><Copy className="w-4 h-4 text-white" /></button>}</div>
              <div className="flex justify-between items-center gap-2"><div><small className="text-gray-400">Jina la mpokeaji</small><p className="text-white font-bold">{mobileName || 'Haijawekwa'}</p></div>{mobileName && <button onClick={() => void copyValue(mobileName)} className="p-2 rounded-lg bg-white/10"><Copy className="w-4 h-4 text-white" /></button>}</div>
              <p className="text-white font-bold">Kiasi: TZS {formattedAmount}</p>
            </div>
          </> : <>
            <label className="block"><span className="text-gray-300 text-sm block mb-2">Benki unayotumia kutuma</span>
              <select value={senderProvider} onChange={e => setSenderProvider(e.target.value)} className="input-field">{BANKS.map(b => <option key={b}>{b}</option>)}</select>
            </label>
            <div className="rounded-2xl border border-primary/30 bg-primary/10 p-4 space-y-3">
              <p className="text-primary font-bold text-sm">Tuma kwenda akaunti hii:</p>
              <div><small className="text-gray-400">Benki</small><p className="text-white font-bold text-lg">{bankName}</p></div>
              <div className="flex justify-between items-center gap-2"><div><small className="text-gray-400">Namba ya akaunti</small><p className="text-white text-xl font-black">{bankAccount}</p></div><button onClick={() => void copyValue(bankAccount)} className="p-2 rounded-lg bg-white/10"><Copy className="w-4 h-4 text-white" /></button></div>
              <div className="flex justify-between items-center gap-2"><div><small className="text-gray-400">Jina la akaunti</small><p className="text-white font-bold">{bankAccountName}</p></div><button onClick={() => void copyValue(bankAccountName)} className="p-2 rounded-lg bg-white/10"><Copy className="w-4 h-4 text-white" /></button></div>
              {bankBranch && <div><small className="text-gray-400">Tawi</small><p className="text-white">{bankBranch}</p></div>}
              <p className="text-white font-bold">Kiasi: TZS {formattedAmount}</p>
            </div>
          </>}
          {instructions && <p className="text-gray-300 text-xs bg-white/5 rounded-xl p-3">{instructions}</p>}
          <div className="space-y-3">
            <p className="text-white font-semibold text-sm">Baada ya kutuma pesa, tuma uthibitisho:</p>
            <input value={senderName} onChange={e => setSenderName(e.target.value)} placeholder="Jina lililoonekana kwenye muamala (hiari)" className="input-field" />
            <input value={senderReference} onChange={e => setSenderReference(e.target.value)} placeholder="Namba ya muamala / Transaction ID (hiari)" className="input-field" />
            <div className="space-y-3">
              <p className="text-white text-sm font-semibold">Chagua namna ya kuweka screenshot / risiti</p>
              <input ref={galleryInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={e => setProof(e.target.files?.[0] || null)} />
              <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => setProof(e.target.files?.[0] || null)} />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button type="button" onClick={() => galleryInputRef.current?.click()} className="rounded-xl border border-primary/40 bg-primary/10 p-4 flex items-center gap-3 text-left hover:bg-primary/20 transition-colors">
                  <span className="w-11 h-11 rounded-xl bg-primary/20 flex items-center justify-center"><Upload className="w-5 h-5 text-primary" /></span>
                  <span><strong className="block text-white text-sm">Chagua kutoka Gallery</strong><small className="text-gray-400">Screenshot au picha iliyopo kwenye simu</small></span>
                </button>
                <button type="button" onClick={() => cameraInputRef.current?.click()} className="rounded-xl border border-white/15 bg-white/5 p-4 flex items-center gap-3 text-left hover:bg-white/10 transition-colors">
                  <span className="w-11 h-11 rounded-xl bg-white/10 flex items-center justify-center"><Smartphone className="w-5 h-5 text-white" /></span>
                  <span><strong className="block text-white text-sm">Piga picha kwa Camera</strong><small className="text-gray-400">Piga picha mpya ya risiti</small></span>
                </button>
              </div>
              {proof && <div className="rounded-xl border border-green-500/30 bg-green-500/10 p-3 flex items-center justify-between gap-3">
                <span className="text-green-200 text-sm truncate">Imechaguliwa: {proof.name}</span>
                <button type="button" onClick={() => { setProof(null); if (galleryInputRef.current) galleryInputRef.current.value = ''; if (cameraInputRef.current) cameraInputRef.current.value = ''; }} className="text-red-300 text-xs shrink-0">Ondoa</button>
              </div>}
              <span className="text-gray-500 text-xs block text-center">JPG, PNG au WEBP • hadi 8MB</span>
            </div>
            <button onClick={submitProof} disabled={submitting || !proof || !receiverReady} className="btn-primary w-full disabled:opacity-50">
              {submitting ? <span className="inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Inatuma...</span> : '✓ Tayari Nimetuma Pesa — Thibitisha'}
            </button>
          </div>
        </div>}

        {step === 'waiting' && <div className="text-center py-7 space-y-4">
          <Loader2 className="w-14 h-14 text-primary mx-auto animate-spin" /><h3 className="text-white font-bold text-lg">Inasubiri Ukaguzi wa Admin</h3>
          <p className="text-gray-300 text-sm">{message}</p><p className="text-gray-500 text-xs">Namba ya ombi: {paymentId}</p>
          <p className="text-amber-300 text-xs">Usitume pesa mara ya pili kwa ombi hili.</p>
          <button onClick={() => setPollAttempt(v => v + 1)} className="btn-outline w-full inline-flex items-center justify-center gap-2"><RefreshCw className="w-4 h-4" /> Angalia Tena</button>
        </div>}
        {step === 'done' && <div className="text-center py-7"><CheckCircle className="w-16 h-16 text-green-400 mx-auto mb-4" /><h3 className="text-white font-bold text-xl mb-2">Malipo Yamekubaliwa!</h3><p className="text-gray-300 text-sm mb-6">{message}</p><button onClick={finish} className="btn-primary w-full">Endelea</button></div>}
        {step === 'failed' && <div className="text-center py-7"><AlertCircle className="w-16 h-16 text-red-400 mx-auto mb-4" /><h3 className="text-white font-bold text-xl mb-2">Ombi Limekataliwa</h3><p className="text-gray-300 text-sm mb-6">{message}</p><button onClick={() => { setStep('details'); setProof(null); setPaymentId(''); }} className="btn-primary w-full">Wasilisha Tena</button></div>}
      </div>
    </div>
  );
}
