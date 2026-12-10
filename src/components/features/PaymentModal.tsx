import { useEffect, useState } from 'react';
import { X, CheckCircle, Smartphone, Building2, Loader2, AlertCircle, Upload, RefreshCw } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase, uploadPaymentProof, uploadLegacyPaymentProof } from '@/lib/supabase';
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
  const bankName = settings.payment_bank_name || '';
  const bankAccount = settings.payment_bank_account || '';
  const bankAccountName = settings.payment_bank_account_name || '';
  const bankBranch = settings.payment_bank_branch || '';

  async function submitPayment() {
    if (!user) return toast.error('Ingia kwenye akaunti kwanza.');
    if (!proof) return toast.error('Pakia screenshot ya muamala.');
    if (paymentMethod === 'bank' && (!bankName || !bankAccount || !bankAccountName)) return toast.error('Taarifa za akaunti ya benki hazijakamilika. Wasiliana na Admin.');
    if (paymentMethod === 'mobile' && (!mobileNetwork || !mobileNumber || !mobileName)) return toast.error('Taarifa za Mobile Money hazijakamilika. Wasiliana na Admin.');
    if (!Number.isFinite(amount) || amount <= 0) return toast.error('Kiasi cha malipo si sahihi.');
    if (!/^image\/(jpeg|png|webp)$/i.test(proof.type)) return toast.error('Pakia picha ya screenshot ya muamala.');
    if (proof.size > 8 * 1024 * 1024) return toast.error('Picha isizidi 8MB.');

    setUploading(true);
    setUploadPct(0);
    try {
      const uploadedProof = await uploadPaymentProof(user.id, proof, pct => setUploadPct(pct));
      const proofPath = uploadedProof.path;
      let requestId: string | null = null;

      // Supported manual-payment types use the private proof bucket and the
      // database function that validates the amount, method and proof ownership.
      if (type !== 'admin_service') {
        try {
          if (uploadedProof.bucket !== 'payment-proofs') throw new Error('Private payment proof bucket is not configured on this backend.');
          const { data, error } = await supabase.rpc('create_manual_payment_request', {
            p_amount: amount,
            p_type: type,
            p_plan_name: planName,
            p_description: `${planName} - TZS ${amount.toLocaleString()} - ${paymentMethod === 'bank' ? 'Bank' : 'Mobile Money'}`,
            p_proof_path: proofPath,
            p_payment_method: paymentMethod === 'bank' ? 'bank' : 'mobile_money',
            p_sender_provider: paymentMethod === 'mobile' ? (senderProvider || mobileNetwork) : bankName,
            p_sender_name: senderName.trim() || null,
            p_sender_reference: senderReference.trim() || null,
          });
          if (error) {
            const missingRpc = /could not find the function|function .*create_manual_payment_request.* does not exist|schema cache/i.test(error.message || '');
            if (!missingRpc) throw error;
          } else {
            requestId = data as string;
          }
        } catch (manualError: any) {
          const legacyStorage = uploadedProof.bucket === 'transactions';
          const missingRpc = /could not find the function|function .*create_manual_payment_request.* does not exist|schema cache/i.test(manualError?.message || '');
          const missingBucket = /bucket not found|no such bucket|not found|not configured/i.test(manualError?.message || '');
          if (!legacyStorage && !missingRpc && !missingBucket) throw manualError;
        }
      }

      if (!requestId) {
        // Compatibility path for legacy OnSpace environments and service
        // purchases, while keeping the same Mobile Money / Bank interface.
        const legacyProof = uploadedProof.bucket === 'transactions'
          ? uploadedProof
          : await uploadLegacyPaymentProof(user.id, proof, pct => setUploadPct(pct));
        const screenshotUrl = legacyProof.publicUrl;
        const { data: tx, error: txError } = await supabase.from('transactions').insert({
          user_id: user.id,
          amount,
          type,
          status: 'pending',
          plan_name: planName,
          screenshot_url: screenshotUrl,
          payment_method: paymentMethod === 'bank' ? 'bank' : 'mobile_money',
          sender_provider: paymentMethod === 'mobile' ? (senderProvider || mobileNetwork) : bankName,
          sender_name: senderName.trim() || null,
          sender_reference: senderReference.trim() || null,
          description: `${planName} - TZS ${amount.toLocaleString()} - ${paymentMethod === 'bank' ? 'Bank' : 'Mobile Money'}`,
        }).select('id').single();
        if (txError) throw txError;
        requestId = tx.id;
        const { error: notificationError } = await supabase.from('notifications').insert({
          title: '💰 Ombi Jipya la Malipo',
          user_id: null,
          message: `${profile?.username || 'Mtumiaji'} ameomba kulipia ${planName} kwa TZS ${amount.toLocaleString()} kupitia ${paymentMethod === 'bank' ? 'Bank' : 'Mobile Money'}`,
          type: 'payment_request',
        });
        if (notificationError) console.warn('Payment notification was not sent:', notificationError.message);
      }
      setPaymentId(requestId!);
      setMessage('Ombi lako limetumwa. Admin atakagua screenshot na kuthibitisha malipo kabla salio au huduma haijafunguliwa.');
      setStep('waiting');
      setPollAttempt(v => v + 1);
      toast.success('Ombi la malipo limetumwa kwa Admin.');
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
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-sheet max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center mb-4">
          <div><h2 className="text-white font-bold text-lg">Malipo - {planName}</h2><p className="text-gray-400 text-xs">Uthibitisho wa malipo kwa Admin</p></div>
          <button onClick={onClose} aria-label="Funga"><X className="w-5 h-5 text-gray-400" /></button>
        </div>
        <div className="balance-card mb-4">
          <p className="text-white/70 text-sm">Kiasi cha kulipa</p>
          <p className="text-white font-black text-3xl">TZS {amount.toLocaleString()}</p>
        </div>

        {step === 'form' && <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setPaymentMethod('mobile')} className={`rounded-xl border p-3 text-sm font-bold ${paymentMethod === 'mobile' ? 'border-primary bg-primary/15 text-white' : 'border-white/10 bg-white/5 text-gray-400'}`}>📱 Mobile Money</button>
            <button type="button" onClick={() => setPaymentMethod('bank')} className={`rounded-xl border p-3 text-sm font-bold ${paymentMethod === 'bank' ? 'border-primary bg-primary/15 text-white' : 'border-white/10 bg-white/5 text-gray-400'}`}>🏦 Bank</button>
          </div>
          <div className="gradient-card rounded-xl p-4 space-y-2">
            <p className="text-primary font-bold">{paymentMethod === 'mobile' ? 'Tuma pesa kwa Mobile Money:' : 'Tuma pesa kwenye akaunti ya benki:'}</p>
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
              {(!bankName || !bankAccount || !bankAccountName) && <p className="text-amber-300 text-xs">Taarifa za benki hazijawekwa na Admin bado.</p>}
            </>}
            {settings.payment_instructions && <p className="text-gray-300 text-xs pt-2">{settings.payment_instructions}</p>}
          </div>
          <p className="text-gray-300 text-sm">Baada ya kutuma kiasi kilichoonyeshwa hapo juu, pakia screenshot ya muamala. Admin ataikagua na kuthibitisha malipo.</p>
          <div className="space-y-3">
            <label className="block"><span className="text-gray-300 text-xs font-semibold">Jina lililotumika kufanya malipo</span><input value={senderName} onChange={e => setSenderName(e.target.value)} placeholder="Jina la mtumaji" className="input-field mt-1" /></label>
            {paymentMethod === 'mobile' && <label className="block"><span className="text-gray-300 text-xs font-semibold">Mtandao uliotumia (kama tofauti)</span><input value={senderProvider} onChange={e => setSenderProvider(e.target.value)} placeholder={mobileNetwork || 'Mtandao'} className="input-field mt-1" /></label>}
            <label className="block"><span className="text-gray-300 text-xs font-semibold">Transaction ID / Reference (hiari)</span><input value={senderReference} onChange={e => setSenderReference(e.target.value)} placeholder="Namba ya muamala" className="input-field mt-1" /></label>
          </div>
          <label className="block">
            <span className="text-gray-300 text-sm font-semibold block mb-2">Screenshot ya Muamala</span>
            {preview ? <div className="relative rounded-xl overflow-hidden border border-primary/40 cursor-pointer" onClick={() => document.getElementById('manual-payment-proof')?.click()}>
              <img src={preview} alt="Uthibitisho wa malipo" className="w-full max-h-52 object-contain bg-black" />
              <p className="text-primary text-xs text-center py-2">Bonyeza kubadilisha picha</p>
            </div> : <div className="flex flex-col items-center justify-center border-2 border-dashed border-primary/30 rounded-xl p-8 cursor-pointer hover:border-primary transition-colors">
              <Upload className="w-10 h-10 text-primary mb-2" /><span className="text-gray-400 font-semibold">Bonyeza Kupakia Screenshot</span>
            </div>}
            <input id="manual-payment-proof" type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={e => {
              const file = e.target.files?.[0];
              if (!file) return;
              setProof(file);
              setPreview(URL.createObjectURL(file));
            }} />
          </label>
          {uploading && <div className="rounded-xl bg-white/5 p-3">
            <div className="flex justify-between text-xs mb-2"><span className="text-gray-300">Inapakia screenshot...</span><span className="text-primary font-bold">{Math.round(uploadPct)}%</span></div>
            <div className="h-2 rounded-full bg-black/40 overflow-hidden"><div className="h-full gradient-pink" style={{ width: `${uploadPct}%` }} /></div>
          </div>}
          <button onClick={submitPayment} disabled={uploading || !proof} className="btn-primary w-full disabled:opacity-50">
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
