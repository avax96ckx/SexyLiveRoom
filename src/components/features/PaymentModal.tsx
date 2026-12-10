import { useEffect, useState } from 'react';
import { X, CheckCircle, Smartphone, Loader2, AlertCircle, RefreshCw } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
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

type PaymentStep = 'info' | 'waiting' | 'done' | 'failed';

export default function PaymentModal({ onClose, amount, planName, type, onSuccess }: PaymentModalProps) {
  const { user, refreshProfile } = useAuth();
  const [phone, setPhone] = useState('');
  const [provider, setProvider] = useState<'payin' | 'stakaba'>('payin');
  const [network, setNetwork] = useState('Mpesa');
  const [step, setStep] = useState<PaymentStep>('info');
  const [paymentReference, setPaymentReference] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [pollAttempt, setPollAttempt] = useState(0);

  async function startPayment() {
    if (!user) {
      toast.error('Ingia kwenye akaunti kwanza.');
      return;
    }
    const digits = phone.replace(/\D/g, '');
    if (!/^0[67]\d{8}$/.test(digits) && !/^255[67]\d{8}$/.test(digits)) {
      toast.error('Weka namba sahihi ya Tanzania, mfano 07XXXXXXXX.');
      return;
    }

    setSubmitting(true);
    try {
      const functionName = provider === 'stakaba' ? 'initiate-stakaba-payment' : 'initiate-mobile-money-payment';
      const paymentBody = {
        phone: digits, type, planName,
        ...(type === 'deposit' ? { amount } : {}),
        ...(provider === 'stakaba' ? { network } : {}),
      };
      const { data, error } = await supabase.functions.invoke(functionName, { body: paymentBody });
      if (error) throw error;
      if (!data?.paymentReference) throw new Error(data?.error || 'Ombi la malipo halijaanzishwa.');
      setPaymentReference(data.paymentReference);
      setMessage('Ombi limetumwa kwenye simu yako. Fungua ujumbe wa USSD na uthibitishe kwa PIN yako ya mtandao wa simu.');
      setStep('waiting');
      setPollAttempt((value) => value + 1);
      toast.success('Ombi la malipo limetumwa kwenye simu yako.');
    } catch (error: any) {
      console.error('Start mobile-money payment failed:', error);
      let detail = error?.message || 'Imeshindikana kuanzisha malipo.';
      // Supabase FunctionsHttpError hides the Edge Function JSON body in context.
      // Read it so users see the real cause instead of the generic non-2xx message.
      try {
        const response = error?.context;
        if (response && typeof response.clone === 'function') {
          const payload = await response.clone().json();
          detail = payload?.error || payload?.message || detail;
        }
      } catch {
        // Keep the original error if the response body is not JSON.
      }
      toast.error(detail);
      setMessage(detail);
    } finally {
      setSubmitting(false);
    }
  }

  useEffect(() => {
    if (step !== 'waiting' || !paymentReference || !user?.id) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;

    const checkStatus = async () => {
      attempts += 1;
      if (provider === 'payin' && attempts % 4 === 0) {
        // Provider status checks are deliberately spaced 12 seconds apart.
        await supabase.functions.invoke('reconcile-mobile-money-payment', {
          body: { paymentReference },
        }).catch(() => undefined);
      }

      const { data, error } = await supabase.from('transactions')
        .select('status')
        .eq('payment_reference', paymentReference)
        .eq('user_id', user.id)
        .maybeSingle();

      if (cancelled) return;
      if (!error && data?.status === 'approved') {
        setStep('done');
        setMessage('Malipo yamethibitishwa. Huduma yako imefunguliwa moja kwa moja!');
        return;
      }
      if (!error && data?.status === 'rejected') {
        setStep('failed');
        setMessage('Malipo hayajakamilika. Hakuna huduma iliyofunguliwa. Unaweza kujaribu tena.');
        return;
      }

      if (attempts < 100) {
        timer = setTimeout(checkStatus, 3000);
      } else {
        setMessage('Bado tunasubiri uthibitisho. Usitume ombi jipya kwa muamala huohuo; bonyeza Angalia tena baada ya muda mfupi.');
      }
    };

    checkStatus();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [step, paymentReference, user?.id, pollAttempt, provider]);

  function retryStatus() {
    setMessage('Tunaangalia tena hali ya malipo yako...');
    setPollAttempt((value) => value + 1);
  }

  function closeAfterSuccess() {
    onSuccess?.();
    void refreshProfile();
    onClose();
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-sheet max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-white font-bold text-lg">Malipo - {planName}</h2>
          <button onClick={onClose} aria-label="Funga"><X className="w-5 h-5 text-gray-400" /></button>
        </div>

        <div className="balance-card mb-4">
          <p className="text-white/70 text-sm">Kiasi cha kulipa</p>
          <p className="text-white font-black text-3xl">TZS {amount.toLocaleString()}</p>
        </div>

        {step === 'info' && (
          <div className="space-y-4">
            <div className="gradient-card rounded-xl p-4">
              <p className="text-primary font-semibold mb-2">Lipa kwa simu yako</p>
              <p className="text-gray-300 text-sm">Weka namba ya simu yenye salio. Utapokea ombi la malipo kwenye simu yako, kisha utaingiza PIN yako kwenye menyu rasmi ya mtandao wako.</p>
              <p className="text-gray-500 text-xs mt-2">SEXY LIVE ROOM haitakuomba wala kuhifadhi PIN yako.</p>
            </div>
            <label className="block">
              <span className="text-gray-300 text-sm font-semibold block mb-2">Mtoa huduma wa malipo</span>
              <select value={provider} onChange={(event) => setProvider(event.target.value as 'payin' | 'stakaba')} className="input-field">
                <option value="payin">PayIn</option>
                <option value="stakaba">Stakaba (Sandbox)</option>
              </select>
            </label>
            {provider === 'stakaba' && (
              <label className="block">
                <span className="text-gray-300 text-sm font-semibold block mb-2">Mtandao wa simu</span>
                <select value={network} onChange={(event) => setNetwork(event.target.value)} className="input-field">
                  <option value="Mpesa">Vodacom M-Pesa</option>
                  <option value="AirtelMoney">Airtel Money</option>
                  <option value="TigoPesa">Mixx by Yas (Tigo)</option>
                  <option value="HaloPesa">HaloPesa</option>
                </select>
                <span className="text-amber-300 text-xs mt-1 block">Unatumia Sandbox kwa majaribio; usitumie malipo halisi.</span>
              </label>
            )}
            <label className="block">
              <span className="text-gray-300 text-sm font-semibold block mb-2">Namba ya simu</span>
              <div className="relative">
                <Smartphone className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-primary" />
                <input
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  placeholder="07XXXXXXXX"
                  className="input-field pl-11"
                  maxLength={13}
                />
              </div>
            </label>
            <button onClick={startPayment} disabled={submitting || !phone.trim()} className="btn-primary w-full disabled:opacity-50">
              {submitting ? <span className="inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Inatuma ombi...</span> : 'Tuma Ombi la Malipo'}
            </button>
          </div>
        )}

        {step === 'waiting' && (
          <div className="text-center py-6 space-y-4">
            <Loader2 className="w-14 h-14 text-primary mx-auto animate-spin" />
            <h3 className="text-white font-bold text-lg">Subiri Uthibitishe Simuni</h3>
            <p className="text-gray-300 text-sm">{message}</p>
            <p className="text-gray-500 text-xs">Namba: {phone} • Rejea: {paymentReference}</p>
            {pollAttempt > 0 && <button onClick={retryStatus} className="btn-outline w-full inline-flex items-center justify-center gap-2"><RefreshCw className="w-4 h-4" /> Angalia Tena</button>}
          </div>
        )}

        {step === 'done' && (
          <div className="text-center py-7">
            <CheckCircle className="w-16 h-16 text-green-400 mx-auto mb-4" />
            <h3 className="text-white font-bold text-xl mb-2">Malipo Yamefanikiwa!</h3>
            <p className="text-gray-300 text-sm mb-6">{message}</p>
            <button onClick={closeAfterSuccess} className="btn-primary w-full">Endelea</button>
          </div>
        )}

        {step === 'failed' && (
          <div className="text-center py-7">
            <AlertCircle className="w-16 h-16 text-red-400 mx-auto mb-4" />
            <h3 className="text-white font-bold text-xl mb-2">Malipo Hayajakamilika</h3>
            <p className="text-gray-300 text-sm mb-6">{message}</p>
            <button onClick={() => setStep('info')} className="btn-primary w-full">Jaribu Tena</button>
          </div>
        )}
      </div>
    </div>
  );
}
