import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Building2, CheckCircle2, Copy, ImagePlus, Loader2, Smartphone, X, Camera, ShieldCheck, Clock3 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { supabase, uploadPaymentProof } from '@/lib/supabase';
import { AppSettings } from '@/types';

type Props = { settings: AppSettings; onBack: () => void; onSubmitted: () => void };
type Method = 'mobile' | 'bank';
type BankRoute = 'mobile_to_bank' | 'bank_to_bank';

const networks = ['Vodacom M-Pesa', 'Tigo Pesa', 'Airtel Money', 'Halopesa'];
const banks = ['NMB', 'CRDB', 'NBC', 'Absa', 'Stanbic', 'Equity', 'Exim', 'DTB'];

function instructions(route: BankRoute, sender: string, destination: string) {
  if (route === 'mobile_to_bank') {
    const code: Record<string, string[]> = {
      'Vodacom M-Pesa': ['Piga *150*00# kwenye simu yako.', 'Chagua Huduma za Kifedha au Lipa kwa Benki.', `Chagua kwenda Benki, kisha ${destination}.`, 'Weka namba ya akaunti ya mpokeaji.', 'Weka kiasi sahihi na hakiki jina kabla ya kuthibitisha.'],
      'Tigo Pesa': ['Piga *150*01#.', 'Chagua huduma za kifedha / benki.', `Chagua ${destination} au huduma ya kutuma kwenda benki.`, 'Weka namba ya akaunti na kiasi.', 'Hakiki jina la mpokeaji kisha thibitisha.'],
      'Airtel Money': ['Piga *150*60#.', 'Chagua huduma za benki / tuma kwenda benki.', `Chagua ${destination}.`, 'Weka akaunti, kiasi na PIN yako baada ya kuhakiki taarifa.'],
      'Halopesa': ['Piga *150*88#.', 'Chagua huduma za kifedha / benki.', `Chagua ${destination} kama ipo kwenye orodha.`, 'Weka akaunti na kiasi, kisha hakiki kabla ya kuthibitisha.'],
    };
    return code[sender] || ['Fungua menyu ya USSD ya mtandao wako.', 'Chagua huduma ya kutuma pesa kwenda benki.', 'Chagua benki lengwa na weka namba ya akaunti.', 'Weka kiasi, hakiki jina la mpokeaji na uthibitishe.'];
  }
  return ['Fungua App au huduma ya benki uliyotumia.', 'Chagua Transfers / Funds Transfer kwenda benki nyingine.', 'Weka benki lengwa na namba ya akaunti ya mpokeaji.', 'Weka kiasi halisi cha TZS na maelezo ya muamala.', 'Hakiki jina la mpokeaji kabla ya kuthibitisha.'];
}

export default function ManualDepositExperience({ settings, onBack, onSubmitted }: Props) {
  const { user } = useAuth();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<Method>('mobile');
  const [bankRoute, setBankRoute] = useState<BankRoute>('mobile_to_bank');
  const [sender, setSender] = useState('');
  const [senderName, setSenderName] = useState('');
  const [reference, setReference] = useState('');
  const [proof, setProof] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [progress, setProgress] = useState(0);

  const mobileNetwork = settings.payment_mobile_network || settings.payment_network || '';
  const mobileNumber = settings.payment_mobile_number || settings.payment_number || '';
  const mobileName = settings.payment_mobile_name || settings.payment_name || '';
  const bankName = settings.payment_bank_name || 'NMB Bank';
  const bankAccount = settings.payment_bank_account || '22450004636';
  const bankAccountName = settings.payment_bank_account_name || 'IVANY LAURENTI RICHARD';
  const bankInstructions = useMemo(() => instructions(bankRoute, sender, bankName), [bankRoute, sender, bankName]);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  async function copy(value: string) {
    if (!value) return;
    try { await navigator.clipboard.writeText(value); toast.success('Copied!'); }
    catch { toast.error('Imeshindikana kunakili.'); }
  }

  function chooseFile(file?: File) {
    if (!file) return;
    if (!file.type.startsWith('image/')) return toast.error('Chagua picha ya uthibitisho tu.');
    if (preview) URL.revokeObjectURL(preview);
    setProof(file);
    setPreview(URL.createObjectURL(file));
  }

  async function submit() {
    const value = Number(amount);
    if (!user) return toast.error('Ingia kwenye akaunti kwanza.');
    if (!Number.isFinite(value) || value < 100) return toast.error('Kiasi cha chini ni TZS 100.');
    if (!proof) return toast.error('Chagua screenshot ya muamala.');
    if (!sender) return toast.error('Chagua mtandao au benki uliyotumia.');
    if (method === 'mobile' && (!mobileNetwork || !mobileNumber || !mobileName)) return toast.error('Admin hajakamilisha taarifa za Mobile Money.');
    if (method === 'bank' && (!bankName || !bankAccount || !bankAccountName)) return toast.error('Admin hajakamilisha taarifa za benki.');
    setSubmitting(true); setProgress(0);
    try {
      const uploaded = await uploadPaymentProof(user.id, proof, setProgress);
      if (uploaded.bucket !== 'payment-proofs') throw new Error('Hifadhi salama ya risiti haipatikani.');
      const senderMethod = method === 'mobile' ? sender : (bankRoute === 'mobile_to_bank' ? sender + ' → Bank' : sender + ' → Bank');
      const desc = method === 'mobile'
        ? 'Manual wallet deposit • Mobile Money • ' + sender
        : 'Manual wallet deposit • ' + (bankRoute === 'mobile_to_bank' ? 'Mobile Money to Bank' : 'Bank to Bank') + ' • ' + sender;
      const { data, error } = await supabase.rpc('create_manual_payment_request', {
        p_amount: value, p_type: 'deposit', p_plan_name: '', p_description: desc,
        p_proof_path: uploaded.path, p_payment_method: method === 'bank' ? 'bank' : 'mobile_money',
        p_sender_provider: senderMethod, p_sender_name: senderName.trim(), p_sender_reference: reference.trim(),
      });
      if (error) throw error;
      if (!data) throw new Error('Ombi halikuhifadhiwa.');
      setSubmitted(true); setModalOpen(false);
      toast.success('Ombi limetumwa. Subiri ukaguzi wa Admin.');
      onSubmitted();
    } catch (e: any) {
      toast.error(e?.message || 'Imeshindikana kutuma uthibitisho.');
    } finally { setSubmitting(false); }
  }

  if (submitted) return <div className="mx-auto max-w-xl px-4 py-10">
    <div className="rounded-[2rem] border border-emerald-300/20 bg-[#111a1b]/90 p-8 text-center shadow-2xl shadow-black/30">
      <div className="mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-3xl bg-emerald-400/10"><CheckCircle2 className="h-11 w-11 text-emerald-300" /></div>
      <p className="text-xs font-bold uppercase tracking-[.25em] text-emerald-300">Deposit received</p>
      <h2 className="mt-2 text-2xl font-black text-white">Ombi limetumwa!</h2>
      <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-slate-300">Subiri ukaguzi kutoka kwa Admin. Salio litaongezwa baada ya uthibitisho wa malipo.</p>
      <div className="mt-6 rounded-2xl border border-white/10 bg-white/[.04] p-4 text-left"><div className="flex items-center gap-2 text-amber-200"><Clock3 className="h-4 w-4" /><span className="text-sm font-bold">Pending Admin Review</span></div><p className="mt-2 text-xs text-slate-400">Muamala umehifadhiwa kwenye historia yako ya Wallet.</p></div>
      <button onClick={onBack} className="mt-6 w-full rounded-2xl bg-gradient-to-r from-fuchsia-600 to-violet-600 px-5 py-4 text-sm font-black text-white">Rudi Wallet</button>
    </div>
  </div>;

  return <div className="mx-auto max-w-2xl px-4 pb-10 pt-4 text-white">
    <button onClick={onBack} className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[.04] px-4 py-2 text-xs font-bold text-slate-300"><ArrowLeft className="h-4 w-4" /> Rudi Wallet</button>
    <div className="overflow-hidden rounded-[2rem] border border-white/10 bg-[#10101b]/95 shadow-2xl shadow-black/40">
      <div className="relative bg-gradient-to-br from-[#32134b] via-[#201538] to-[#111827] p-6 sm:p-8">
        <div className="absolute -right-12 -top-16 h-48 w-48 rounded-full bg-fuchsia-500/20 blur-3xl" />
        <div className="relative"><div className="mb-3 inline-flex items-center gap-2 rounded-full border border-fuchsia-300/20 bg-fuchsia-300/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[.2em] text-fuchsia-200"><ShieldCheck className="h-3.5 w-3.5" /> Secure manual deposit</div>
        <h1 className="text-3xl font-black tracking-tight">Ongeza Salio</h1><p className="mt-2 max-w-md text-sm leading-6 text-slate-300">Weka kiasi kwanza, chagua njia ya malipo, kisha tuma risiti kwa ukaguzi.</p></div>
      </div>
      <div className="space-y-6 p-5 sm:p-8">
        <section><label className="mb-2 block text-sm font-bold text-slate-200">1. Kiasi unachotaka kuweka</label><div className="flex items-center rounded-2xl border border-fuchsia-300/20 bg-white/[.04] px-4 focus-within:border-fuchsia-300/60"><span className="text-sm font-black text-fuchsia-200">TZS</span><input value={amount} onChange={e => setAmount(e.target.value)} type="number" min="100" step="100" inputMode="numeric" placeholder="Mfano 10,000" className="w-full bg-transparent px-4 py-4 text-2xl font-black outline-none placeholder:text-slate-600" /></div></section>
        <section><label className="mb-3 block text-sm font-bold text-slate-200">2. Chagua njia ya malipo</label><div className="grid grid-cols-2 gap-3">
          <button onClick={() => { setMethod('mobile'); setSender(''); }} className={`rounded-2xl border p-4 text-left transition ${method === 'mobile' ? 'border-fuchsia-300/60 bg-fuchsia-400/10' : 'border-white/10 bg-white/[.025]'}`}><Smartphone className="mb-3 h-6 w-6 text-fuchsia-300" /><span className="block text-sm font-black">Mobile Money</span><span className="mt-1 block text-[11px] text-slate-400">M-Pesa, Tigo, Airtel...</span></button>
          <button onClick={() => { setMethod('bank'); setSender(''); }} className={`rounded-2xl border p-4 text-left transition ${method === 'bank' ? 'border-violet-300/60 bg-violet-400/10' : 'border-white/10 bg-white/[.025]'}`}><Building2 className="mb-3 h-6 w-6 text-violet-300" /><span className="block text-sm font-black">Bank Transfer</span><span className="mt-1 block text-[11px] text-slate-400">Mobile kwenda Bank / Bank kwenda Bank</span></button>
        </div></section>
        <section className="rounded-2xl border border-white/10 bg-white/[.035] p-5">
          <p className="mb-4 text-xs font-black uppercase tracking-[.18em] text-slate-400">3. Taarifa za mpokeaji</p>
          {method === 'mobile' ? <div className="space-y-3">
            <div className="flex items-center justify-between gap-3"><div><p className="text-[11px] text-slate-400">Mtandao</p><p className="mt-1 font-bold">{mobileNetwork || 'Admin hajaweka'}</p></div></div>
            <div className="flex items-center justify-between gap-3"><div><p className="text-[11px] text-slate-400">Namba ya simu</p><p className="mt-1 text-xl font-black text-fuchsia-200">{mobileNumber || 'Admin hajaweka'}</p></div><button onClick={() => void copy(mobileNumber)} disabled={!mobileNumber} className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[.06] px-3 py-2 text-xs font-bold disabled:opacity-40"><Copy className="h-4 w-4" /> Copy Number</button></div>
            <div><p className="text-[11px] text-slate-400">Jina la akaunti</p><p className="mt-1 font-bold">{mobileName || 'Admin hajaweka'}</p></div>
            <ol className="mt-4 list-decimal space-y-2 border-t border-white/10 pt-4 pl-5 text-xs leading-5 text-slate-300"><li>Fungua huduma ya {mobileNetwork || 'Mobile Money'} kwenye simu yako.</li><li>Chagua kutuma pesa kwenda namba ya simu.</li><li>Weka <b>TZS {Number(amount || 0).toLocaleString()}</b> na hakiki jina la mpokeaji.</li><li>Thibitisha muamala, kisha hifadhi SMS/risiti.</li></ol>\n            <label className="mt-4 block text-xs font-semibold text-slate-300">Mtandao uliotumia kutuma pesa<select value={sender} onChange={e=>setSender(e.target.value)} className="mt-2 w-full rounded-xl border border-white/10 bg-[#0b0b14] px-4 py-3 text-sm text-white outline-none"><option value="">-- Chagua mtandao --</option>{networks.map(x=><option key={x} value={x}>{x}</option>)}</select></label>
          </div> : <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2"><button onClick={() => { setBankRoute('mobile_to_bank'); setSender(''); }} className={`rounded-xl border px-3 py-3 text-xs font-bold ${bankRoute === 'mobile_to_bank' ? 'border-violet-300/60 bg-violet-400/10 text-white' : 'border-white/10 text-slate-400'}`}>Mobile Money → Bank</button><button onClick={() => { setBankRoute('bank_to_bank'); setSender(''); }} className={`rounded-xl border px-3 py-3 text-xs font-bold ${bankRoute === 'bank_to_bank' ? 'border-violet-300/60 bg-violet-400/10 text-white' : 'border-white/10 text-slate-400'}`}>Bank → Bank</button></div>
            <label className="block text-xs font-semibold text-slate-300">Unatumia njia gani kutuma?</label>
            <select value={sender} onChange={e => setSender(e.target.value)} className="w-full rounded-xl border border-white/10 bg-[#0b0b14] px-4 py-3 text-sm text-white outline-none"><option value="">-- Chagua mtandao au benki --</option>{(bankRoute === 'mobile_to_bank' ? networks : banks).map(x => <option key={x} value={x}>{x}</option>)}</select>
            <div className="space-y-3 rounded-xl bg-black/20 p-4"><div><p className="text-[11px] text-slate-400">Benki</p><p className="font-bold">{bankName}</p></div><div className="flex items-center justify-between gap-3"><div><p className="text-[11px] text-slate-400">Namba ya akaunti</p><p className="text-xl font-black text-violet-200">{bankAccount}</p></div><button onClick={() => void copy(bankAccount)} className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-xs font-bold"><Copy className="h-4 w-4" /> Copy</button></div><div><p className="text-[11px] text-slate-400">Jina la akaunti</p><p className="font-bold">{bankAccountName}</p></div></div>
            <div className="rounded-xl border border-violet-300/15 bg-violet-300/[.05] p-4"><p className="mb-2 text-xs font-black text-violet-200">Hatua za kutuma kupitia {sender || 'njia uliyochagua'}</p><ol className="list-decimal space-y-2 pl-4 text-xs leading-5 text-slate-300">{bankInstructions.map((line,i)=><li key={i}>{line}</li>)}</ol><p className="mt-3 text-[10px] text-slate-500">Menyu za USSD zinaweza kubadilika kulingana na huduma yako. Hakiki taarifa kwenye simu kabla ya kuthibitisha.</p></div>
          </div>}
          <p className="mt-4 rounded-xl bg-amber-300/[.06] p-3 text-xs leading-5 text-amber-100/80">Tuma kiasi halisi kilichoonyeshwa. Usitume pesa kabla ya kuhakiki jina na namba/akaunti ya mpokeaji.</p>
        </section>
        <section><p className="mb-3 text-sm font-bold text-slate-200">4. Taarifa za mtumaji (hiari)</p><div className="grid gap-3 sm:grid-cols-2"><input value={senderName} onChange={e=>setSenderName(e.target.value)} placeholder="Jina la mtumaji" className="rounded-xl border border-white/10 bg-white/[.04] px-4 py-3 text-sm outline-none focus:border-fuchsia-300/50" /><input value={reference} onChange={e=>setReference(e.target.value)} placeholder="Transaction ID / Reference" className="rounded-xl border border-white/10 bg-white/[.04] px-4 py-3 text-sm outline-none focus:border-fuchsia-300/50" /></div></section>
        <button onClick={() => { if (!Number(amount) || Number(amount)<100) return toast.error('Weka kiasi sahihi kwanza.'); if (!sender) return toast.error('Chagua njia uliyotumia.'); setModalOpen(true); }} className="w-full rounded-2xl bg-gradient-to-r from-fuchsia-600 via-purple-600 to-violet-600 px-5 py-4 text-sm font-black shadow-xl shadow-fuchsia-950/30 transition hover:brightness-110">Tayari Nimetuma Pesa <span className="ml-1">→</span></button>
      </div>
    </div>
    {modalOpen && <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/85 p-0 backdrop-blur-md sm:items-center sm:p-4" onClick={() => !submitting && setModalOpen(false)}><div onClick={e=>e.stopPropagation()} className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-[2rem] border border-white/10 bg-[#11111d] p-5 shadow-2xl sm:rounded-[2rem] sm:p-7">
      <div className="mb-5 flex items-center justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-fuchsia-300">Payment verification</p><h2 className="mt-1 text-xl font-black">Thibitisha Malipo</h2></div><button disabled={submitting} onClick={()=>setModalOpen(false)} className="rounded-full bg-white/5 p-2"><X className="h-5 w-5" /></button></div>
      <p className="mb-4 text-sm text-slate-400">Pakia screenshot ya muamala au piga picha ya risiti yako.</p>
      {preview && <div className="relative mb-4 rounded-2xl border border-white/10 bg-black/30 p-2"><img src={preview} alt="Payment proof preview" className="max-h-64 w-full rounded-xl object-contain" /><button onClick={()=>{if(preview)URL.revokeObjectURL(preview);setPreview('');setProof(null);}} className="absolute right-3 top-3 rounded-full bg-black/80 p-2"><X className="h-4 w-4" /></button></div>}
      <div className="grid grid-cols-2 gap-3"><label className="cursor-pointer rounded-2xl border border-fuchsia-300/20 bg-fuchsia-300/[.06] p-4 text-center text-xs font-bold text-fuchsia-100"><ImagePlus className="mx-auto mb-2 h-6 w-6" />Chagua Kutoka Gallery<input type="file" accept="image/*" className="hidden" onChange={e=>{chooseFile(e.currentTarget.files?.[0]);e.currentTarget.value='';}} /></label><label className="cursor-pointer rounded-2xl border border-violet-300/20 bg-violet-300/[.06] p-4 text-center text-xs font-bold text-violet-100"><Camera className="mx-auto mb-2 h-6 w-6" />Piga Picha Sasa<input type="file" accept="image/*" capture="environment" className="hidden" onChange={e=>{chooseFile(e.currentTarget.files?.[0]);e.currentTarget.value='';}} /></label></div>
      {proof && <p className="mt-3 truncate text-xs text-slate-400">{proof.name} • {(proof.size/1024/1024).toFixed(2)} MB</p>}
      {submitting && <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-fuchsia-500 to-violet-500 transition-all" style={{width:progress+'%'}} /></div>}
      <button disabled={submitting || !proof} onClick={()=>void submit()} className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-fuchsia-600 to-violet-600 px-5 py-4 text-sm font-black disabled:opacity-40">{submitting ? <><Loader2 className="h-4 w-4 animate-spin" /> Inatuma {Math.round(progress)}%</> : 'Thibitisha Malipo'}</button>
    </div></div>}
  </div>;
}
