import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const SANDBOX_BASE_URL = 'https://api.sandbox.payin.co.tz/api/v1';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});
function readSecret(name: string): string {
  const direct = Deno.env.get(name);
  if (direct) return direct;
  const dictionaryName = name === 'SUPABASE_SERVICE_ROLE_KEY' ? 'SUPABASE_SECRET_KEYS'
    : name === 'SUPABASE_ANON_KEY' ? 'SUPABASE_PUBLISHABLE_KEYS' : '';
  if (!dictionaryName) return '';
  try { return JSON.parse(Deno.env.get(dictionaryName) || '{}').default || ''; } catch { return ''; }
}
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const anonKey = readSecret('SUPABASE_ANON_KEY');
    const serviceRoleKey = readSecret('SUPABASE_SERVICE_ROLE_KEY');
    const apiKey = Deno.env.get('PAYIN_API_KEY') || '';
    const apiSecret = Deno.env.get('PAYIN_API_SECRET') || '';
    const baseUrl = (Deno.env.get('PAYIN_BASE_URL') || SANDBOX_BASE_URL).replace(/\/+$/, '');
    const authorization = req.headers.get('Authorization');
    if (!supabaseUrl || !anonKey || !serviceRoleKey || !apiKey || !apiSecret) return json({ error: 'PayIn Sandbox haijaunganishwa kikamilifu.' }, 503);
    if (!authorization) return json({ error: 'Ingia kwanza.' }, 401);
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) return json({ error: 'Session yako si sahihi.' }, 401);
    const body = await req.json();
    const paymentReference = String(body.paymentReference || '').trim();
    if (!/^SLR[A-Z0-9]{20,30}$/.test(paymentReference)) return json({ error: 'Payment reference si sahihi.' }, 400);
    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: tx, error: txError } = await admin.from('transactions')
      .select('id,user_id,amount,status,payment_reference,provider_reference,payment_phone,plan_name,payment_provider')
      .eq('payment_reference', paymentReference).eq('user_id', authData.user.id).maybeSingle();
    if (txError) throw txError;
    if (!tx || tx.payment_provider !== 'payin') return json({ error: 'Muamala haujapatikana.' }, 404);
    if (tx.status === 'approved') return json({ status: 'approved' });
    if (tx.status === 'rejected') return json({ status: 'rejected' });
    if (tx.status !== 'pending' || !tx.provider_reference) return json({ status: 'pending' });

    const response = await fetch(baseUrl + '/status/' + encodeURIComponent(tx.provider_reference), {
      method: 'GET', headers: { 'X-API-Key': apiKey, 'X-API-Secret': apiSecret, 'Accept': 'application/json' },
      signal: AbortSignal.timeout(15000),
    });
    const gateway = await response.json().catch(() => ({}));
    if (!response.ok) return json({ status: 'pending', message: 'Hali ya malipo bado haipatikani.' }, 202);
    const payment = gateway?.data || gateway;
    const status = String(payment?.status || '').toLowerCase();
    const paidAmount = Number(payment?.gross_amount ?? payment?.amount ?? 0);
    const providerReference = String(payment?.request_ref || tx.provider_reference);
    const transactionId = String(payment?.receipt_number || payment?.operator_ref || '');
    if (status === 'completed' && String(payment?.currency || 'TZS').toUpperCase() === 'TZS'
      && Number.isSafeInteger(paidAmount) && paidAmount === Number(tx.amount)) {
      const { data, error } = await admin.rpc('complete_mobile_money_payment', {
        p_customer_reference: paymentReference, p_provider_reference: providerReference,
        p_provider_transaction_id: transactionId, p_paid_amount: paidAmount,
        p_payment_phone: String(payment?.phone || tx.payment_phone || ''),
      });
      if (error) throw error;
      return json({ status: data?.ok ? 'approved' : 'pending' });
    }
    if (['failed', 'rejected', 'cancelled', 'expired'].includes(status)) {
      const { error } = await admin.from('transactions').update({
        status: 'rejected', provider_reference: providerReference, provider_transaction_id: transactionId,
      }).eq('id', tx.id).eq('status', 'pending');
      if (error) throw error;
      await admin.from('notifications').insert({
        user_id: tx.user_id, title: '❌ Malipo Hayajakamilika',
        message: 'Ombi la malipo ya ' + (tx.plan_name || 'huduma') + ' halikukamilika. Unaweza kujaribu tena.',
        type: 'payment_rejected', link: '/services',
      });
      return json({ status: 'rejected' });
    }
    return json({ status: 'pending' });
  } catch (error) {
    console.error('reconcile-mobile-money-payment:', error);
    return json({ error: 'Imeshindikana kuthibitisha malipo.' }, 500);
  }
});
