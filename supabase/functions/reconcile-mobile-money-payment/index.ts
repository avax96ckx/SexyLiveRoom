import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

function readSecret(name: string): string {
  const direct = Deno.env.get(name);
  if (direct) return direct;
  const dictionaryName = name === 'SUPABASE_SERVICE_ROLE_KEY'
    ? 'SUPABASE_SECRET_KEYS'
    : name === 'SUPABASE_ANON_KEY'
      ? 'SUPABASE_PUBLISHABLE_KEYS'
      : '';
  if (!dictionaryName) return '';
  try {
    return JSON.parse(Deno.env.get(dictionaryName) || '{}').default || '';
  } catch {
    return '';
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const anonKey = readSecret('SUPABASE_ANON_KEY');
    const serviceRoleKey = readSecret('SUPABASE_SERVICE_ROLE_KEY');
    const apiToken = Deno.env.get('MALIPOPAY_API_KEY') || '';
    const authorization = req.headers.get('Authorization');

    if (!supabaseUrl || !anonKey || !serviceRoleKey || !apiToken) {
      return json({ error: 'Payment service is not configured yet.' }, 503);
    }
    if (!authorization) return json({ error: 'Sign in before checking a payment.' }, 401);

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) return json({ error: 'Your session is invalid.' }, 401);

    const body = await req.json();
    const paymentReference = String(body.paymentReference || '').trim();
    if (!/^SLR[A-Z0-9]{20,30}$/.test(paymentReference)) {
      return json({ error: 'Payment reference is invalid.' }, 400);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: tx, error: txError } = await admin.from('transactions')
      .select('id,user_id,amount,status,payment_reference,provider_reference,payment_phone,plan_name')
      .eq('payment_reference', paymentReference)
      .eq('user_id', authData.user.id)
      .maybeSingle();

    if (txError) throw txError;
    if (!tx) return json({ error: 'Payment not found.' }, 404);
    if (tx.status === 'approved') return json({ status: 'approved' });
    if (tx.status === 'rejected') return json({ status: 'rejected' });
    if (tx.status !== 'pending' || !tx.provider_reference) return json({ status: 'pending' });

    const response = await fetch(
      'https://core-prod.malipopay.co.tz/api/v1/payment/reference/' + encodeURIComponent(tx.provider_reference),
      {
        method: 'GET',
        headers: { 'apiToken': apiToken, 'Accept': 'application/json' },
        signal: AbortSignal.timeout(15000),
      },
    );
    const gateway = await response.json().catch(() => ({}));
    if (!response.ok || gateway?.success === false) {
      return json({ status: 'pending', message: 'Payment status is not available yet.' }, 202);
    }

    const payment = gateway?.data || gateway;
    const status = String(payment?.status || payment?.paymentStatus || '').toUpperCase();
    const paidAmount = Number(payment?.paidAmount ?? payment?.amount ?? 0);
    const providerReference = String(payment?.reference || tx.provider_reference);
    const transactionId = String(payment?.transactionId || '');

    if (['SUCCESSFUL', 'PAID'].includes(status) && Number.isSafeInteger(paidAmount) && paidAmount === Number(tx.amount)) {
      const { data, error } = await admin.rpc('complete_mobile_money_payment', {
        p_customer_reference: paymentReference,
        p_provider_reference: providerReference,
        p_provider_transaction_id: transactionId,
        p_paid_amount: paidAmount,
        p_payment_phone: String(payment?.customer?.phoneNumber || tx.payment_phone || ''),
      });
      if (error) throw error;
      return json({ status: data?.ok ? 'approved' : 'pending' });
    }

    if (['FAILED', 'REJECTED', 'CUSTOMER_REJECTED', 'CANCELLED', 'USER_REJECTED'].includes(status)) {
      const { error } = await admin.from('transactions').update({
        status: 'rejected',
        provider_reference: providerReference,
        provider_transaction_id: transactionId,
      }).eq('id', tx.id).eq('status', 'pending');
      if (error) throw error;
      await admin.from('notifications').insert({
        user_id: tx.user_id,
        title: '❌ Malipo Hayajakamilika',
        message: 'Ombi la malipo ya ' + (tx.plan_name || 'huduma') + ' halikukamilika. Unaweza kujaribu tena.',
        type: 'payment_rejected',
        link: '/services',
      });
      return json({ status: 'rejected' });
    }

    return json({ status: 'pending' });
  } catch (error) {
    console.error('reconcile-mobile-money-payment:', error);
    return json({ error: 'Could not verify payment status.' }, 500);
  }
});
