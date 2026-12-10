import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Building2, Camera, CheckCircle2, Copy, ImageIcon, Smartphone, X, ShieldCheck, Clock3, AlertCircle, MessageCircle, Inbox, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { supabase, uploadPaymentProof } from '@/lib/supabase';
import { AppSettings } from '@/types';

type Props = { settings: AppSettings; type: string; amount?: number; planName?: string; onClose: () => void; onSuccess?: () => void };
type Method = 'mobile' | 'bank';
type Stage = 'amount' | 'method' | 'sender' | 'pay' | 'waiting' | 'approved' | 'rejected';

const defaultNetworks = ['Vodacom M-Pesa', 'Tigo Pesa / Mixx by Yas', 'Airtel Money', 'Halopesa'];
const defaultBanks = ['CRDB', 'NMB', 'NBC', 'Absa', 'Stanbic', 'Equity', 'Exim', 'DTB'];
const money = (n: number) => 'TZS ' + n.toLocaleString('en-US');
const optionsFrom = (value: unknown, fallback: string[]) => {
  const items = String(value || '').split(',').map(v => v.trim()).filter(Boolean);
  return items.length ? items : fallback;
};

export default function PaymentFlow({ settings, type, amount: fixedAmount, planName = '', onClose, onSuccess }: Props) {
  const { user, refreshProfile } = useAuth();
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<Stage>(fixedAmount ? 'method' : 'amount');
  const [amountInput, setAmountInput] = useState(fixedAmount ? String(fixedAmount) : '');
  const amount = fixedAmount || Number(amountInput);
  const [method, setMethod] = useState<Method>('mobile');
  const [senderProvider, setSenderProvider] = useState('');
  const [senderName, setSenderName] = useState('');
  const [senderAccount, setSenderAccount] = useState('');
  const [senderReference, setSenderReference] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreview, setProofPreview] = useState('');
  const [paymentId, setPaymentId] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [pollError, setPollError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [poll, setPoll] = useState(0);

  useEffect(() => () => {
    if (proofPreview) URL.revokeObjectURL(proofPreview);
  }, [proofPreview]);

  const mobileNetwork = String(settings.payment_mobile_network || settings.payment_network || '');
  const mobileNumber = String(settings.payment_mobile_number || settings.payment_number || '');
  const mobileName = String(settings.payment_mobile_name || settings.payment_name || '');
  const bankName = String(settings.payment_bank_name || '');
  const bankAccount = String(settings.payment_bank_account || '');
  const bankAccountName = String(settings.payment_bank_account_name || '');
  const bankBranch = String(settings.payment_bank_branch || '');
  const networks = useMemo(() => optionsFrom(settings.payment_mobile_networks, defaultNetworks), [settings.payment_mobile_networks]);
  const banks = useMemo(() => optionsFrom(settings.payment_bank_options, defaultBanks), [settings.payment_bank_options]);
  const whatsappRaw = String(settings.whatsapp_support || '').replace(/[^0-9]/g, '');
  const whatsapp = whatsappRaw.startsWith('0') ? '255' + whatsappRaw.slice(1) : whatsappRaw;
  const receiverNumber = method === 'mobile' ? mobileNumber : bankAccount;
  const receiverName = method === 'mobile' ? mobileName : bankAccountName;
  const receiverLabel = method === 'mobile' ? mobileNetwork : bankName;

  async function copy(value: string) {
    if (!value) return;
    try { await navigator.clipboard.writeText(value); toast.success('Namba imenakiliwa.'); }
    catch { toast.error('Imeshindikana kunakili namba.'); }
  }

  function continueAmount() {
    if (!Number.isFinite(amount) || amount < 100) return toast.error('Weka kiasi sahihi. Kiasi cha chini ni TZS 100.');
    setStage('method');
  }

  function continueSender() {
    if (!senderProvider) return toast.error('Chagua mtandao au benki uliyotumia.');
    if (!senderName.trim()) return toast.error('Jaza jina kamili la mtumaji.');
    if (!senderAccount.trim()) return toast.error(method === 'mobile' ? 'Jaza namba ya simu ya mtumaji.' : 'Jaza namba ya akaunti ya mtumaji.');
    if (method === 'mobile' && (!mobileNetwork || !mobileNumber || !mobileName)) return toast.error('Admin hajakamilisha taarifa za kupokea Mobile Money. Tafadhali wasiliana na Admin.');
    if (method === 'bank' && (!bankName || !bankAccount || !bankAccountName)) return toast.error('Admin hajakamilisha taarifa za akaunti ya benki. Tafadhali wasiliana na Admin.');
    setStage('pay');
  }

  function selectProof(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type)) {
      toast.error('Chagua picha ya JPG, PNG, WEBP au HEIC.');
      event.currentTarget.value = '';
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast.error('Picha ya uthibitisho isizidi 8MB.');
      event.currentTarget.value = '';
      return;
    }
    setProofFile(file);
    setProofPreview(URL.createObjectURL(file));
  }

  function removeProof() {
    setProofFile(null);
    setProofPreview('');
    if (galleryInputRef.current) galleryInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  }

  async function submitRequest() {
    if (!user) return toast.error('Ingia kwenye akaunti kwanza.');
    if (!Number.isFinite(amount) || amount < 100) return toast.error('Weka kiasi sahihi. Kiasi cha chini ni TZS 100.');
    if (!receiverNumber || !receiverName || !receiverLabel) return toast.error('Taarifa za kupokea malipo hazijakamilika. Wasiliana na Admin.');
    if (!proofFile) return toast.error('Pakia picha ya risiti ya malipo kwanza.');
    setSubmitting(true);
    try {
      const proof = await uploadPaymentProof(user.id, proofFile);
      const description = (planName ? planName + ' • ' : '') +
        (type === 'deposit' ? 'Kuongeza salio' : 'Malipo ya huduma') +
        ' • ' + (method === 'bank' ? 'Bank Transfer' : 'Mobile Money') +
        ' • ' + senderProvider +
        (senderReference.trim() ? ' • Transaction ID: ' + senderReference.trim() : '');
      const { data, error } = await supabase.rpc('create_manual_payment_request', {
        p_amount: amount,
        p_type: type,
        p_plan_name: planName,
        p_description: description,
        p_sender_account: senderAccount.trim(),
        p_payment_method: method === 'bank' ? 'bank' : 'mobile_money',
        p_sender_provider: senderProvider,
        p_sender_name: senderName.trim(),
        p_sender_reference: senderReference.trim(),
        p_proof_path: proof.path
      });
      if (error) throw error;
      if (!data) throw new Error('Ombi halikuhifadhiwa. Jaribu tena.');
      setPaymentId(String(data));
      setStage('waiting');
      setPoll(v => v + 1);
      toast.success('Ombi lako limetumwa kwa Admin.');
    } catch (e: any) {
      toast.error(e?.message || 'Imeshindikana kutuma ombi.');
    } finally {
      setSubmitting(false);
    }
  }

  useEffect(() => {
    if (stage !== 'waiting' || !paymentId || !user?.id) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      try {
        const { data, error } = await supabase.from('transactions').select('status,admin_note').eq('id', paymentId).eq('user_id', user.id).maybeSingle();
        if (cancelled) return;
        if (error) {
          setPollError('Imeshindikana kuangalia hali ya ombi kwa sasa. Mfumo utajaribu tena.');
        } else if (data?.status === 'approved') {
          setPollError('');
          setStage('approved');
          try { await refreshProfile?.(); } catch (refreshError) { console.error('[PaymentFlow] Profile refresh failed after approval:', refreshError); }
          onSuccessRef.current?.();
          return;
        } else if (data?.status === 'rejected') {
          setPollError('');
          setRejectionReason(data.admin_note || '');
          setStage('rejected');
          return;
        } else {
          setPollError('');
        }
      } catch (error) {
        if (cancelled) return;
        console.error('[PaymentFlow] Payment status check failed:', error);
        setPollError('Muunganisho umesumbua wakati wa kuangalia hali ya ombi. Mfumo utajaribu tena.');
      }
      if (!cancelled) timer = setTimeout(check, 5000);
    };
    void check();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [stage, paymentId, user?.id, poll, refreshProfile]);

  const shell = 'mx-auto min-h-[calc(100dvh-2rem)] w-full max-w-2xl overflow-hidden rounded-none border border-white/10 bg-[#0d0b16] text-white shadow-2xl shadow-black/50 sm:rounded-[28px]';
  const primary = 'flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-pink-600 via-fuchsia-600 to-violet-600 px-5 py-4 text-sm font-black text-white shadow-lg shadow-pink-950/30 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40';
  const input = 'mt-2 w-full rounded-xl border border-white/10 bg-[#090710] px-4 py-3.5 text-sm text-white outline-none placeholder:text-slate-600 focus:border-pink-400/70 focus:ring-2 focus:ring-pink-500/10';
  const contact = <div className="mt-5 grid grid-cols-2 gap-3">
    <a href={whatsapp ? 'https://wa.me/' + whatsapp + '?text=' + encodeURIComponent('Habari Admin, nahitaji msaada kuhusu muamala wangu uliokataliwa.') : '#'} target="_blank" rel="noreferrer" onClick={e => { if (!whatsapp) { e.preventDefault(); toast.error('Admin hajaweka WhatsApp ya msaada.'); } }} className="flex items-center justify-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-400/10 px-3 py-3 text-xs font-bold text-emerald-200"><MessageCircle className="h-4 w-4" /> Wasiliana WhatsApp</a>
    <button onClick={async () => { const { data } = await supabase.from('user_profiles').select('id').eq('is_admin', true).limit(1).maybeSingle(); window.location.href = data?.id ? '/chat/' + data.id : '/chat'; }} className="flex items-center justify-center gap-2 rounded-xl border border-pink-400/25 bg-pink-400/10 px-3 py-3 text-xs font-bold text-pink-200"><Inbox className="h-4 w-4" /> Tuma Ujumbe</button>
  </div>;

  const labels = ['Kiasi', 'Njia', 'Mtumaji', 'Maelekezo'];
  const activeIndex = stage === 'amount' ? 0 : stage === 'method' ? 1 : stage === 'sender' ? 2 : 3;

  return <div className="mx-auto w-full max-w-2xl px-0 py-0 sm:px-4 sm:py-4">
    <div className={shell}>
      <div className="relative overflow-hidden border-b border-white/10 bg-gradient-to-br from-[#381333] via-[#21112e] to-[#10101b] px-5 py-6 sm:px-7">
        <div className="absolute -right-12 -top-16 h-48 w-48 rounded-full bg-pink-500/20 blur-3xl" />
        <div className="relative flex items-start justify-between gap-3">
          <div><div className="mb-3 inline-flex items-center gap-2 rounded-full border border-pink-300/20 bg-pink-300/10 px-3 py-1 text-[10px] font-black uppercase tracking-[.2em] text-pink-200"><ShieldCheck className="h-3.5 w-3.5" /> Secure checkout</div><h1 className="text-2xl font-black tracking-tight">{type === 'deposit' ? 'Ongeza Salio' : 'Lipa Huduma'}</h1><p className="mt-1 text-xs leading-5 text-slate-300">{planName ? 'Huduma: ' + planName : 'Fuata hatua nne kukamilisha malipo yako.'}</p></div>
          <button onClick={onClose} className="rounded-full border border-white/10 bg-white/5 p-2 text-slate-300"><X className="h-5 w-5" /></button>
        </div>
        <div className="mt-5">
          <div className="mb-2 flex items-center justify-between text-[11px] font-bold">
            <span className="text-pink-200">Hatua {activeIndex + 1} kati ya {labels.length}</span>
            <span className="text-slate-300">{labels[activeIndex]}</span>
          </div>
          <ol aria-label="Hatua za malipo" className="flex items-start gap-1.5">
            {labels.map((label, i) => <li key={label} aria-current={i === activeIndex ? 'step' : undefined} className="flex min-w-0 flex-1 flex-col gap-1">
              <div className={'h-1.5 rounded-full ' + (i <= activeIndex ? 'bg-pink-400' : 'bg-white/15')} />
              <span className={'truncate text-[10px] font-bold ' + (i <= activeIndex ? 'text-pink-200' : 'text-slate-500')}>{label}</span>
            </li>)}
          </ol>
        </div>
      </div>
      <div className="space-y-5 p-5 sm:p-7">
        {stage !== 'amount' && stage !== 'waiting' && stage !== 'approved' && stage !== 'rejected' && <div className="flex items-center justify-between rounded-2xl border border-pink-400/15 bg-pink-400/[.06] px-4 py-3"><span className="text-xs font-bold text-slate-300">Kiasi cha malipo</span><strong className="whitespace-nowrap text-lg font-black text-pink-300">{money(amount)}</strong></div>}
        {stage === 'amount' && <><div><label className="text-sm font-bold text-slate-200">{type === 'deposit' ? 'Weka kiasi unachotaka kuongeza' : 'Kiasi cha kulipia huduma'}</label><div className="mt-2 flex items-center rounded-2xl border border-pink-400/25 bg-white/[.04] px-4 focus-within:border-pink-400/70"><span className="whitespace-nowrap font-black text-pink-300">TZS</span><input autoFocus type="number" min="100" step="100" inputMode="numeric" value={amountInput} onChange={e => setAmountInput(e.target.value)} placeholder="Mfano 10,000" className="w-full bg-transparent px-4 py-4 text-2xl font-black text-pink-300 outline-none placeholder:text-slate-600" /></div></div><button onClick={continueAmount} className={primary}>Ongeza Salio Sasa <ArrowRight className="h-4 w-4" /></button></>}
        {stage === 'method' && <><h2 className="text-lg font-black">Chagua njia ya malipo</h2><div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button onClick={() => { setMethod('mobile'); setSenderProvider(''); setStage('sender'); }} className="rounded-2xl border border-pink-400/30 bg-pink-400/[.07] p-5 text-left transition hover:bg-pink-400/15"><Smartphone className="mb-3 h-7 w-7 text-pink-300" /><b className="block text-sm">Mobile Money</b><span className="mt-1 block text-[11px] text-slate-400">M-Pesa, Mixx by Yas, Airtel Money, Halopesa</span></button>
          <button onClick={() => { setMethod('bank'); setSenderProvider(''); setStage('sender'); }} className="rounded-2xl border border-violet-400/30 bg-violet-400/[.07] p-5 text-left transition hover:bg-violet-400/15"><Building2 className="mb-3 h-7 w-7 text-violet-300" /><b className="block text-sm">Bank Transfer</b><span className="mt-1 block text-[11px] text-slate-400">CRDB, NMB, NBC na benki nyingine</span></button>
        </div><button onClick={() => setStage('amount')} className="text-xs font-bold text-slate-400">← Badili kiasi</button></>}
        {stage === 'sender' && <><h2 className="text-lg font-black">Taarifa za mtumaji</h2>
          <label className="block text-xs font-bold text-slate-300">{method === 'mobile' ? 'Mtandao wa simu uliotumia' : 'Benki uliyotumia'}<select value={senderProvider} onChange={e => setSenderProvider(e.target.value)} className={input}><option value="">-- Chagua --</option>{(method === 'mobile' ? networks : banks).map(x => <option key={x} value={x}>{x}</option>)}</select></label>
          <label className="block text-xs font-bold text-slate-300">{method === 'mobile' ? 'Jina kamili la mtumaji' : 'Jina la akaunti ya mtumaji'}<input value={senderName} onChange={e => setSenderName(e.target.value)} placeholder="Jina kamili" className={input} /></label>
          <label className="block text-xs font-bold text-slate-300">{method === 'mobile' ? 'Namba ya simu ya mtumaji' : 'Namba ya akaunti ya mtumaji'}<input value={senderAccount} onChange={e => setSenderAccount(e.target.value)} placeholder={method === 'mobile' ? '07XXXXXXXX' : 'Namba ya akaunti'} className={input} /></label>
          <label className="block text-xs font-bold text-slate-300">Transaction ID (hiari)<input value={senderReference} onChange={e => setSenderReference(e.target.value)} placeholder="Namba ya muamala ikiwa unayo" className={input} /></label>
          <button onClick={continueSender} className={primary}>Lipa Sasa <ArrowRight className="h-4 w-4" /></button><button onClick={() => setStage('method')} className="w-full text-xs font-bold text-slate-400">← Rudi kuchagua njia</button>
        </>}
        {stage === 'pay' && <><h2 className="text-lg font-black">Maelekezo ya kutuma pesa</h2><p className="text-xs leading-5 text-slate-400">Tafadhali tuma kiasi kilichoonyeshwa kwenda kwenye taarifa hizi.</p>
          <input ref={galleryInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" className="hidden" onChange={selectProof} />
          <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={selectProof} />
          <div className="space-y-3 rounded-2xl border border-pink-400/20 bg-gradient-to-br from-pink-500/[.08] to-violet-500/[.06] p-4">
            <div className="flex items-center justify-between gap-3"><span className="text-xs text-slate-400">{method === 'mobile' ? 'Mtandao wa kupokea' : 'Benki ya kupokea'}</span><b className="text-sm text-white">{receiverLabel}</b></div>
            <div className="flex items-center justify-between gap-3"><div className="min-w-0"><span className="block text-[11px] text-slate-400">{method === 'mobile' ? 'Namba ya malipo' : 'Namba ya akaunti ya kupokea'}</span><strong className="mt-1 block whitespace-nowrap text-xl font-black tracking-wide text-pink-300 sm:text-2xl">{receiverNumber}</strong></div><button onClick={() => void copy(receiverNumber)} className="shrink-0 rounded-xl border border-pink-300/20 bg-pink-400/10 px-3 py-2 text-xs font-black text-pink-200"><Copy className="inline h-4 w-4" /> Copy</button></div>
            <div className="flex items-start justify-between gap-3 border-t border-white/10 pt-3"><span className="text-xs text-slate-400">Jina la mpokeaji</span><b className="max-w-[65%] text-right text-sm text-white">{receiverName}</b></div>
            {method === 'bank' && bankBranch && <div className="flex justify-between gap-3 text-xs"><span className="text-slate-400">Tawi</span><b className="text-white">{bankBranch}</b></div>}
            <div className="rounded-xl bg-black/20 p-3 text-sm leading-6 text-slate-200">Tafadhali tuma kiasi cha <strong className="whitespace-nowrap text-pink-300">{money(amount)}</strong> kwenda kwenye {method === 'mobile' ? 'namba' : 'akaunti'} hii, kisha bonyeza kitufe hapa chini.</div>
            {settings.payment_instructions && <p className="text-xs leading-5 text-slate-300">{settings.payment_instructions}</p>}
          </div>
          <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[.03] p-4">
            <div><h3 className="text-sm font-bold text-white">Risiti ya malipo <span className="text-rose-300">*</span></h3><p className="mt-1 text-xs leading-5 text-slate-400">Pakia picha ya uthibitisho kutoka gallery au piga picha ya risiti. JPG, PNG, WEBP au HEIC; hadi 8MB.</p></div>
            <div className="grid grid-cols-2 gap-3">
              <button type="button" onClick={() => galleryInputRef.current?.click()} className="flex items-center justify-center gap-2 rounded-xl border border-pink-300/20 bg-pink-400/10 px-3 py-3 text-xs font-bold text-pink-100"><ImageIcon className="h-4 w-4" /> Chagua picha</button>
              <button type="button" onClick={() => cameraInputRef.current?.click()} className="flex items-center justify-center gap-2 rounded-xl border border-violet-300/20 bg-violet-400/10 px-3 py-3 text-xs font-bold text-violet-100"><Camera className="h-4 w-4" /> Piga picha</button>
            </div>
            {proofPreview && <div className="relative overflow-hidden rounded-xl border border-white/10 bg-black/30">
              <img src={proofPreview} alt="Muonekano wa risiti ya malipo" className="max-h-64 w-full object-contain" />
              <button type="button" onClick={removeProof} aria-label="Ondoa risiti" className="absolute right-2 top-2 rounded-full bg-black/70 p-2 text-white"><X className="h-4 w-4" /></button>
            </div>}
          </div>
          <button disabled={submitting || !proofFile} onClick={() => void submitRequest()} className={primary}>{submitting ? <><Loader2 className="h-4 w-4 animate-spin" /> Inatuma ombi...</> : 'Nimelipa Tayari'}</button><button onClick={() => setStage('sender')} className="w-full text-xs font-bold text-slate-400">← Rudi taarifa za mtumaji</button>
        </>}
        {stage === 'waiting' && <div className="py-8 text-center"><Clock3 className="mx-auto h-14 w-14 animate-pulse text-amber-300" /><h2 className="mt-4 text-xl font-black">Ombi lako limetumwa!</h2><p className="mt-2 text-sm leading-6 text-slate-300">Tafadhali subiri uthibitisho kutoka kwa Admin. Salio au huduma itawezeshwa baada ya Admin kukagua taarifa zako.</p><p className="mt-3 text-[11px] text-slate-500">Namba ya ombi: {paymentId}</p>{pollError && <p role="status" className="mt-3 rounded-xl border border-amber-400/20 bg-amber-400/[.06] p-3 text-xs leading-5 text-amber-200">{pollError}</p>}<button onClick={() => { setPollError(''); setPoll(v => v + 1); }} className="mt-5 rounded-xl border border-white/10 px-4 py-2 text-xs font-bold text-slate-300">Angalia hali tena</button></div>}
        {stage === 'approved' && <div className="py-8 text-center"><CheckCircle2 className="mx-auto h-16 w-16 text-emerald-300" /><h2 className="mt-4 text-xl font-black">Hongera! Malipo yamekubaliwa</h2><p className="mt-2 text-sm leading-6 text-slate-300">{type === 'deposit' ? 'Salio lako limeongezwa kikamilifu.' : 'Huduma uliyochagua imefunguliwa kikamilifu.'}</p><button onClick={() => { void refreshProfile?.(); onSuccess?.(); onClose(); }} className={primary + ' mt-6'}>Endelea</button></div>}
        {stage === 'rejected' && <div className="py-8 text-center"><AlertCircle className="mx-auto h-16 w-16 text-rose-300" /><h2 className="mt-4 text-xl font-black">Ombi limekataliwa</h2><p className="mt-2 text-sm leading-6 text-slate-300">Samahani, ombi lako la malipo limekataliwa. Tafadhali wasiliana na Admin kwa msaada zaidi.</p>{rejectionReason && <p className="mt-3 rounded-xl bg-rose-400/[.08] p-3 text-xs text-rose-100">Sababu: {rejectionReason}</p>}{contact}<button onClick={onClose} className="mt-5 w-full text-xs font-bold text-slate-400">Funga</button></div>}
      </div>
    </div>
  </div>;
}
