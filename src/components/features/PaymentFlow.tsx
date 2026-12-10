import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Building2, CheckCircle2, Copy, ImagePlus, Loader2, Smartphone, X, Camera, ShieldCheck, Clock3, AlertCircle, MessageCircle, Inbox } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { supabase, uploadPaymentProof } from '@/lib/supabase';
import { AppSettings } from '@/types';

type Props = { settings: AppSettings; type: string; amount?: number; planName?: string; onClose: () => void; onSuccess?: () => void };
type Method = 'mobile' | 'bank';
type Stage = 'amount' | 'method' | 'sender' | 'pay' | 'proof' | 'waiting' | 'approved' | 'rejected';
type BankRoute = 'mobile_to_bank' | 'bank_to_bank';

const networks = ['Vodacom M-Pesa', 'Tigo Pesa', 'Airtel Money', 'Halopesa'];
const banks = ['NMB', 'CRDB', 'NBC', 'Absa', 'Stanbic', 'Equity', 'Exim', 'DTB'];
const money = (n: number) => 'TZS ' + n.toLocaleString('en-US');

function transferSteps(route: BankRoute, sender: string, destination: string) {
  if (route === 'mobile_to_bank') {
    const guide: Record<string, string[]> = {
      'Vodacom M-Pesa': ['Piga *150*00# kwenye simu yako.', 'Chagua huduma za kifedha au kutuma kwenda benki.', 'Chagua benki lengwa: ' + destination + '.', 'Weka namba ya akaunti ya mpokeaji na kiasi.', 'Hakiki jina la mpokeaji kabla ya kuthibitisha.'],
      'Tigo Pesa': ['Piga *150*01#.', 'Chagua huduma za kifedha / benki.', 'Chagua ' + destination + ' kwenye orodha ya benki.', 'Weka akaunti na kiasi sahihi.', 'Hakiki jina la mpokeaji kisha thibitisha.'],
      'Airtel Money': ['Piga *150*60#.', 'Chagua huduma za benki / tuma kwenda benki.', 'Chagua ' + destination + '.', 'Weka akaunti na kiasi, kisha hakiki jina.'],
      'Halopesa': ['Piga *150*88#.', 'Chagua huduma za kifedha / benki.', 'Chagua ' + destination + ' kama ipo kwenye orodha.', 'Weka akaunti na kiasi, kisha hakiki kabla ya kuthibitisha.'],
    };
    return guide[sender] || ['Fungua menyu ya USSD ya mtandao wako.', 'Chagua huduma ya kutuma pesa kwenda benki.', 'Chagua ' + destination + ' na weka namba ya akaunti.', 'Weka kiasi, hakiki jina la mpokeaji na uthibitishe.'];
  }
  return ['Fungua App ya benki uliyotumia.', 'Chagua Transfers / Funds Transfer kwenda benki nyingine.', 'Chagua benki lengwa ' + destination + '.', 'Weka namba ya akaunti ya mpokeaji na kiasi.', 'Hakiki jina la mpokeaji kabla ya kuthibitisha.'];
}

export default function PaymentFlow({ settings, type, amount: fixedAmount, planName = '', onClose, onSuccess }: Props) {
  const { user, refreshProfile } = useAuth();
  const [stage, setStage] = useState<Stage>(fixedAmount ? 'method' : 'amount');
  const [amountInput, setAmountInput] = useState(fixedAmount ? String(fixedAmount) : '');
  const amount = fixedAmount || Number(amountInput);
  const [method, setMethod] = useState<Method>('mobile');
  const [bankRoute, setBankRoute] = useState<BankRoute>('mobile_to_bank');
  const [senderProvider, setSenderProvider] = useState('');
  const [senderName, setSenderName] = useState('');
  const [senderAccount, setSenderAccount] = useState('');
  const [senderReference, setSenderReference] = useState('');
  const [proof, setProof] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [paymentId, setPaymentId] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [poll, setPoll] = useState(0);

  const mobileNetwork = settings.payment_mobile_network || settings.payment_network || '';
  const mobileNumber = settings.payment_mobile_number || settings.payment_number || '';
  const mobileName = settings.payment_mobile_name || settings.payment_name || '';
  const bankName = settings.payment_bank_name || 'NMB Bank';
  const bankAccount = settings.payment_bank_account || '22450004636';
  const bankAccountName = settings.payment_bank_account_name || 'IVANY LAURENTI RICHARD';
  const whatsappRaw = String(settings.whatsapp_support || '').replace(/[^0-9]/g, '');
  const whatsapp = whatsappRaw.startsWith('0') ? '255' + whatsappRaw.slice(1) : whatsappRaw;
  const receiverNumber = method === 'mobile' ? mobileNumber : bankAccount;
  const receiverName = method === 'mobile' ? mobileName : bankAccountName;
  const destinationName = method === 'mobile' ? mobileNetwork : bankName;
  const guide = useMemo(() => transferSteps(bankRoute, senderProvider, bankName), [bankRoute, senderProvider, bankName]);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  async function copy(value: string) {
    try { await navigator.clipboard.writeText(value); toast.success('Copied!'); }
    catch { toast.error('Imeshindikana kunakili.'); }
  }
  function chooseFile(file?: File) {
    if (!file) return;
    if (!file.type.startsWith('image/')) return toast.error('Chagua picha ya uthibitisho tu.');
    if (preview) URL.revokeObjectURL(preview);
    setProof(file); setPreview(URL.createObjectURL(file));
  }
  function continueAmount() {
    if (!Number.isFinite(amount) || amount < 100) return toast.error('Weka kiasi sahihi. Kiasi cha chini ni TZS 100.');
    setStage('method');
  }
  function continueSender() {
    if (!senderProvider) return toast.error('Chagua mtandao au benki uliyotumia.');
    if (!senderName.trim()) return toast.error('Jaza jina la mtumaji.');
    if (method === 'mobile' && !senderAccount.trim()) return toast.error('Jaza namba ya simu iliyotuma pesa.');
    if (method === 'bank' && !senderAccount.trim()) return toast.error('Jaza namba ya akaunti iliyotuma pesa.');
    if (method === 'mobile' && (!mobileNetwork || !mobileNumber || !mobileName)) return toast.error('Admin hajakamilisha taarifa za Mobile Money.');
    if (method === 'bank' && (!bankName || !bankAccount || !bankAccountName)) return toast.error('Admin hajakamilisha taarifa za benki.');
    setStage('pay');
  }
  async function submitRequest() {
    if (!user) return toast.error('Ingia kwenye akaunti kwanza.');
    if (!proof) return toast.error('Pakia screenshot ya muamala.');
    setUploading(true); setProgress(0);
    try {
      const uploaded = await uploadPaymentProof(user.id, proof, setProgress);
      if (uploaded.bucket !== 'payment-proofs') throw new Error('Hifadhi salama ya risiti haipatikani.');
      const description = (planName ? planName + ' • ' : '') + (type === 'deposit' ? 'Wallet deposit' : 'Service payment') + ' • ' + (method === 'bank' ? 'Bank' : 'Mobile Money') + ' • ' + senderProvider;
      const { data, error } = await supabase.rpc('create_manual_payment_request', {
        p_amount: amount, p_type: type, p_plan_name: planName, p_description: description,
        p_proof_path: uploaded.path, p_payment_method: method === 'bank' ? 'bank' : 'mobile_money',
        p_sender_provider: (bankRoute === 'mobile_to_bank' && method === 'bank' ? senderProvider + ' → ' + bankName : senderProvider),
        p_sender_name: senderName.trim() + ' | ' + senderAccount.trim(),
        p_sender_reference: senderReference.trim(),
      });
      if (error) throw error;
      if (!data) throw new Error('Ombi halikuhifadhiwa.');
      setPaymentId(String(data)); setStage('waiting'); setPoll(v => v + 1);\n      if (type === 'deposit') onSuccess?.();
      toast.success('Ombi limetumwa kwa Admin kwa ukaguzi.');
    } catch (e: any) { toast.error(e?.message || 'Imeshindikana kutuma ombi.'); }
    finally { setUploading(false); }
  }

  useEffect(() => {
    if (stage !== 'waiting' || !paymentId || !user?.id) return;
    let cancelled = false; let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      const { data, error } = await supabase.from('transactions').select('status,admin_note').eq('id', paymentId).eq('user_id', user.id).maybeSingle();
      if (cancelled) return;
      if (!error && data?.status === 'approved') { setStage('approved'); void refreshProfile(); onSuccess?.(); return; }
      if (!error && data?.status === 'rejected') { setRejectionReason(data.admin_note || ''); setStage('rejected'); return; }
      timer = setTimeout(check, 5000);
    };
    void check();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [stage, paymentId, user?.id, poll]);

  const shell = 'mx-auto w-full max-w-xl overflow-hidden rounded-[30px] border border-white/10 bg-[#0d0b16] text-white shadow-2xl shadow-black/50';
  const primary = 'flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-pink-600 via-fuchsia-600 to-violet-600 px-5 py-4 text-sm font-black text-white shadow-lg shadow-pink-950/30 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40';
  const input = 'mt-2 w-full rounded-xl border border-white/10 bg-[#090710] px-4 py-3.5 text-sm text-white outline-none placeholder:text-slate-600 focus:border-pink-400/70 focus:ring-2 focus:ring-pink-500/10';
  const contact = <div className="mt-5 grid grid-cols-2 gap-3">
    <a href={whatsapp ? 'https://wa.me/' + whatsapp : '#'} target="_blank" rel="noreferrer" onClick={e => { if (!whatsapp) { e.preventDefault(); toast.error('Admin hajaweka WhatsApp ya msaada.'); } }} className="flex items-center justify-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-400/10 px-3 py-3 text-xs font-bold text-emerald-200"><MessageCircle className="h-4 w-4" /> WhatsApp</a>
    <button onClick={async () => { const { data } = await supabase.from('user_profiles').select('id').eq('is_admin', true).limit(1).maybeSingle(); window.location.href = data?.id ? '/chat/' + data.id : '/chat'; }} className="flex items-center justify-center gap-2 rounded-xl border border-pink-400/25 bg-pink-400/10 px-3 py-3 text-xs font-bold text-pink-200"><Inbox className="h-4 w-4" /> Inbox ya Admin</button>
  </div>;

  return <div className="mx-auto max-w-2xl px-4 py-5 sm:py-8">
    <div className={shell}>
      <div className="relative overflow-hidden border-b border-white/10 bg-gradient-to-br from-[#381333] via-[#21112e] to-[#10101b] px-5 py-6 sm:px-7">
        <div className="absolute -right-12 -top-16 h-48 w-48 rounded-full bg-pink-500/20 blur-3xl" />
        <div className="relative flex items-start justify-between gap-3"><div><div className="mb-3 inline-flex items-center gap-2 rounded-full border border-pink-300/20 bg-pink-300/10 px-3 py-1 text-[10px] font-black uppercase tracking-[.2em] text-pink-200"><ShieldCheck className="h-3.5 w-3.5" /> Secure checkout</div><h1 className="text-2xl font-black tracking-tight">{type === 'deposit' ? 'Ongeza Salio' : 'Lipa Huduma'}</h1><p className="mt-1 text-xs leading-5 text-slate-300">{planName ? 'Huduma: ' + planName : 'Fuata hatua chache kukamilisha malipo yako.'}</p></div><button onClick={onClose} className="rounded-full border border-white/10 bg-white/5 p-2 text-slate-300"><X className="h-5 w-5" /></button></div>
        <div className="mt-5 flex items-center gap-1.5">{['Kiasi','Njia','Mtumaji','Lipa','Thibitisha'].map((label,i)=>{const idx=['amount','method','sender','pay','proof'].indexOf(stage);const active=stage==='waiting'||stage==='approved'||stage==='rejected'?i<5:i<=idx;return <div key={label} className="flex min-w-0 flex-1 flex-col gap-1"><div className={'h-1.5 rounded-full '+(active?'bg-pink-400':'bg-white/15')}/><span className={'truncate text-[9px] font-bold '+(active?'text-pink-200':'text-slate-500')}>{label}</span></div>;})}</div>
      </div>
      <div className="space-y-5 p-5 sm:p-7">
        {(stage === 'method' || stage === 'sender' || stage === 'pay' || stage === 'proof') && <div className="flex items-center justify-between rounded-2xl border border-pink-400/15 bg-pink-400/[.06] px-4 py-3"><span className="text-xs font-bold text-slate-300">Kiasi cha malipo</span><strong className="text-lg font-black text-pink-300">{money(amount)}</strong></div>}
        {stage === 'amount' && <><div><label className="text-sm font-bold text-slate-200">Weka kiasi unachotaka kuongeza</label><div className="mt-2 flex items-center rounded-2xl border border-pink-400/25 bg-white/[.04] px-4 focus-within:border-pink-400/70"><span className="font-black text-pink-300">TZS</span><input autoFocus type="number" min="100" step="100" inputMode="numeric" value={amountInput} onChange={e=>setAmountInput(e.target.value)} placeholder="Mfano 10,000" className="w-full bg-transparent px-4 py-4 text-2xl font-black text-white outline-none placeholder:text-slate-600"/></div></div><button onClick={continueAmount} className={primary}>Ongeza Salio <ArrowRight className="h-4 w-4"/></button></>}
        {stage === 'method' && <><h2 className="text-lg font-black">Chagua njia ya malipo</h2><div className="grid grid-cols-2 gap-3">
          <button onClick={()=>{setMethod('mobile');setSenderProvider('');setStage('sender');}} className="rounded-2xl border border-pink-400/30 bg-pink-400/[.07] p-5 text-left transition hover:bg-pink-400/15"><Smartphone className="mb-3 h-7 w-7 text-pink-300"/><b className="block text-sm">Mobile Money</b><span className="mt-1 block text-[11px] text-slate-400">M-Pesa, Tigo Pesa, Airtel...</span></button>
          <button onClick={()=>{setMethod('bank');setSenderProvider('');setStage('sender');}} className="rounded-2xl border border-violet-400/30 bg-violet-400/[.07] p-5 text-left transition hover:bg-violet-400/15"><Building2 className="mb-3 h-7 w-7 text-violet-300"/><b className="block text-sm">Bank Transfer</b><span className="mt-1 block text-[11px] text-slate-400">Mobile kwenda Bank / Bank kwenda Bank</span></button>
        </div><button onClick={()=>setStage('amount')} className="text-xs font-bold text-slate-400">← Badili kiasi</button></>}
        {stage === 'sender' && <><h2 className="text-lg font-black">Taarifa za mtumaji</h2>{method==='bank'&&<div className="grid grid-cols-2 gap-2"><button onClick={()=>{setBankRoute('mobile_to_bank');setSenderProvider('');}} className={'rounded-xl border p-3 text-xs font-bold '+(bankRoute==='mobile_to_bank'?'border-pink-400/50 bg-pink-400/10':'border-white/10 text-slate-400')}>Mobile Money → Bank</button><button onClick={()=>{setBankRoute('bank_to_bank');setSenderProvider('');}} className={'rounded-xl border p-3 text-xs font-bold '+(bankRoute==='bank_to_bank'?'border-pink-400/50 bg-pink-400/10':'border-white/10 text-slate-400')}>Bank → Bank</button></div>}
          <label className="block text-xs font-bold text-slate-300">{method==='mobile'?'Mtandao wa mtumaji':'Mtandao/benki ya mtumaji'}<select value={senderProvider} onChange={e=>setSenderProvider(e.target.value)} className={input}><option value="">-- Chagua --</option>{(method==='mobile'||bankRoute==='mobile_to_bank'?networks:banks).map(x=><option key={x} value={x}>{x}</option>)}</select></label>
          <label className="block text-xs font-bold text-slate-300">Jina la mtumaji / mmiliki wa akaunti<input value={senderName} onChange={e=>setSenderName(e.target.value)} placeholder="Jina kamili" className={input}/></label>
          <label className="block text-xs font-bold text-slate-300">{method==='mobile'?'Namba ya simu iliyotuma pesa':'Namba ya akaunti iliyotuma pesa'}<input value={senderAccount} onChange={e=>setSenderAccount(e.target.value)} placeholder={method==='mobile'?'07XXXXXXXX':'Namba ya akaunti'} className={input}/></label>
          <label className="block text-xs font-bold text-slate-300">Transaction ID / Reference (hiari)<input value={senderReference} onChange={e=>setSenderReference(e.target.value)} placeholder="Namba ya muamala" className={input}/></label>
          <button onClick={continueSender} className={primary}>Lipa sasa <ArrowRight className="h-4 w-4"/></button><button onClick={()=>setStage('method')} className="w-full text-xs font-bold text-slate-400">← Rudi kuchagua njia</button>
        </>}
        {stage === 'pay' && <><h2 className="text-lg font-black">Tuma {money(amount)} kisha thibitisha</h2><p className="text-xs leading-5 text-slate-400">Tumia taarifa hizi kutuma kiasi halisi. Hakiki jina la mpokeaji kabla ya kutuma pesa.</p>
          <div className="space-y-3 rounded-2xl border border-pink-400/20 bg-gradient-to-br from-pink-500/[.08] to-violet-500/[.06] p-4">
            <div className="flex items-center justify-between gap-3"><span className="text-xs text-slate-400">{method==='mobile'?'Mtandao wa kupokea':'Benki ya kupokea'}</span><b className="text-sm text-white">{destinationName}</b></div>
            <div className="flex items-center justify-between gap-3"><div className="min-w-0"><span className="block text-[11px] text-slate-400">{method==='mobile'?'Namba ya malipo':'Namba ya akaunti ya malipo'}</span><strong className="mt-1 block break-all text-2xl font-black tracking-wide text-pink-300">{receiverNumber}</strong></div><button onClick={()=>void copy(receiverNumber)} className="shrink-0 rounded-xl border border-pink-300/20 bg-pink-400/10 p-3 text-pink-200"><Copy className="h-4 w-4"/></button></div>
            <div className="flex items-start justify-between gap-3 border-t border-white/10 pt-3"><span className="text-xs text-slate-400">Jina la mpokeaji</span><b className="max-w-[65%] text-right text-sm text-white">{receiverName}</b></div>
            {method==='bank'&&bankRoute==='mobile_to_bank'&&<ol className="list-decimal space-y-1 border-t border-white/10 pt-3 pl-4 text-xs leading-5 text-slate-300">{guide.map((s,i)=><li key={i}>{s}</li>)}</ol>}
            {method==='bank'&&bankRoute==='bank_to_bank'&&<ol className="list-decimal space-y-1 border-t border-white/10 pt-3 pl-4 text-xs leading-5 text-slate-300">{guide.map((s,i)=><li key={i}>{s}</li>)}</ol>}
            {method==='mobile'&&<ol className="list-decimal space-y-1 border-t border-white/10 pt-3 pl-4 text-xs leading-5 text-slate-300"><li>Fungua menyu ya {destinationName} kwenye simu.</li><li>Chagua kutuma pesa kwa namba ya simu.</li><li>Weka namba ya pinki iliyoonyeshwa na kiasi {money(amount)}.</li><li>Hakiki jina la mpokeaji kisha thibitisha.</li></ol>}
          </div>
          <div className="rounded-xl border border-amber-300/15 bg-amber-300/[.06] p-3 text-xs leading-5 text-amber-100/80">Baada ya kutuma pesa, bonyeza “Nimelipa tayari” ili kutuma taarifa zako kwa Admin kwa ukaguzi. Usibonyeze kabla hujatuma pesa.</div>
          <button onClick={()=>setStage('proof')} className={primary}>Nimelipa tayari <ArrowRight className="h-4 w-4"/></button><button onClick={()=>setStage('sender')} className="w-full text-xs font-bold text-slate-400">← Rudi taarifa za mtumaji</button>
        </>}
        {stage === 'proof' && <><h2 className="text-lg font-black">Thibitisha malipo yako</h2><p className="text-xs leading-5 text-slate-400">Pakia screenshot ya muamala uliokamilika. Taarifa zitatumwa kwa Admin baada ya kuthibitisha.</p>
          {preview&&<div className="relative rounded-2xl border border-pink-400/20 bg-black/30 p-2"><img src={preview} alt="Payment proof" className="max-h-64 w-full rounded-xl object-contain"/><button onClick={()=>{if(preview)URL.revokeObjectURL(preview);setPreview('');setProof(null);}} className="absolute right-3 top-3 rounded-full bg-black/80 p-2"><X className="h-4 w-4"/></button></div>}
          <div className="grid grid-cols-2 gap-3"><label className="cursor-pointer rounded-2xl border border-pink-300/20 bg-pink-300/[.06] p-4 text-center text-xs font-bold text-pink-100"><ImagePlus className="mx-auto mb-2 h-6 w-6"/>Chagua Kutoka Gallery<input type="file" accept="image/*" className="hidden" onChange={e=>{chooseFile(e.currentTarget.files?.[0]);e.currentTarget.value='';}}/></label><label className="cursor-pointer rounded-2xl border border-violet-300/20 bg-violet-300/[.06] p-4 text-center text-xs font-bold text-violet-100"><Camera className="mx-auto mb-2 h-6 w-6"/>Piga Picha Sasa<input type="file" accept="image/*" capture="environment" className="hidden" onChange={e=>{chooseFile(e.currentTarget.files?.[0]);e.currentTarget.value='';}}/></label></div>
          {uploading&&<div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-pink-500 transition-all" style={{width:progress+'%'}}/></div>}
          <button disabled={!proof||uploading} onClick={()=>void submitRequest()} className={primary}>{uploading?<><Loader2 className="h-4 w-4 animate-spin"/>Inatuma {Math.round(progress)}%</>:'Thibitisha na Tuma kwa Admin'}</button><button onClick={()=>setStage('pay')} className="w-full text-xs font-bold text-slate-400">← Rudi kwenye maelekezo ya malipo</button>
        </>}
        {stage === 'waiting'&&<div className="py-8 text-center"><Clock3 className="mx-auto h-14 w-14 text-amber-300"/><h2 className="mt-4 text-xl font-black">Subiri uthibitisho wa Admin</h2><p className="mt-2 text-sm leading-6 text-slate-300">Ombi lako limepokelewa na limetumwa kwa Admin kwa ukaguzi. Salio au huduma itafunguliwa mara tu malipo yatakapothibitishwa.</p><p className="mt-3 text-[11px] text-slate-500">Namba ya ombi: {paymentId}</p><button onClick={()=>setPoll(v=>v+1)} className="mt-5 rounded-xl border border-white/10 px-4 py-2 text-xs font-bold text-slate-300">Angalia hali tena</button></div>}
        {stage === 'approved'&&<div className="py-8 text-center"><CheckCircle2 className="mx-auto h-16 w-16 text-emerald-300"/><h2 className="mt-4 text-xl font-black">Ombi limekubaliwa!</h2><p className="mt-2 text-sm leading-6 text-slate-300">{type==='deposit'?'Salio lako limeongezwa kwenye Wallet.':'Huduma uliyochagua imefunguliwa kikamilifu.'} Utaarifiwa kuhusu matokeo ya malipo.</p><button onClick={()=>{void refreshProfile();onSuccess?.();onClose();}} className={primary+' mt-6'}>Endelea</button></div>}
        {stage === 'rejected'&&<div className="py-8 text-center"><AlertCircle className="mx-auto h-16 w-16 text-rose-300"/><h2 className="mt-4 text-xl font-black">Ombi limekataliwa</h2><p className="mt-2 text-sm leading-6 text-slate-300">Tafadhali wasiliana na Admin kwa msaada zaidi.</p>{rejectionReason&&<p className="mt-3 rounded-xl bg-rose-400/[.08] p-3 text-xs text-rose-100">Sababu: {rejectionReason}</p>}{contact}<button onClick={onClose} className="mt-5 w-full text-xs font-bold text-slate-400">Funga</button></div>}
      </div>
    </div>
  </div>;
}
