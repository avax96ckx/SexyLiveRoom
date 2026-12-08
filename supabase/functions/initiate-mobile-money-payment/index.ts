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
    const parsed = JSON.parse(Deno.env.get(dictionaryName) || '{}');
    return parsed.default || '';
  } catch {
    return '';
  }
}

function normalizeTzPhone(value: string): string | null {
  const digits = value.replace(/\D/g, '');
  if (/^0[67]\d{8}$/.test(digits)) return '255' + digits.slice(1);
  if (/^255[67]\d{8}$/.test(digits)) return digits;
  return null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const anonKey = readSecret('SUPABASE_ANON_KEY');
    const serviceRoleKey = readSecret('SUPABASE_SERVICE_ROLE_KEY');
    const apiToken = Deno.env.get('MALIPOPAY_API_KEY') || '';

    if (!supabaseUrl || !anonKey || !serviceRoleKey || !apiToken) {
      return json({ error: 'Payment service is not configured yet.' }, 503);
    }

    const authorization = req.headers.get('Authorization');
    if (!authorization) return json({ error: 'Sign in before paying.' }, 401);

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) return json({ error: 'Your session is invalid. Sign in again.' }, 401);

    const body = await req.json();
    const phone = normalizeTzPhone(String(body.phone || ''));
    const type = String(body.type || '');
    const planName = String(body.planName || '').trim().slice(0, 120);

    if (!phone) return json({ error: 'Weka namba sahihi ya Tanzania, mfano 07XXXXXXXX.' }, 400);
    if (!planName || !['vip', 'business', 'blue_tick', 'admin_service', 'deposit'].includes(type)) {
      return json({ error: 'Huduma uliyochagua si sahihi.' }, 400);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    let amount = 0;
    let canonicalPlanName = planName;

    if (type === 'vip') {
      const { data: plan, error } = await admin
        .from('vip_plans')
        .select('name, price')
        .eq('name', planName)
        .eq('is_active', true)
        .maybeSingle();
      if (error) throw error;
      if (!plan) return json({ error: 'Mpango huu wa VIP haupatikani tena.' }, 404);
      amount = Number(plan.price);
      canonicalPlanName = plan.name;
    } else if (type === 'business' || type === 'blue_tick') {
      const settingKey = type === 'business' ? 'business_price_monthly' : 'blue_tick_price';
      const { data: setting, error } = await admin
        .from('app_settings')
        .select('value')
        .eq('key', settingKey)
        .maybeSingle();
      if (error) throw error;
      amount = Number(setting?.value || (type === 'business' ? '10000' : '1000'));
    } else if (type === 'deposit') {
      amount = Number(body.amount);
      if (!Number.isSafeInteger(amount) || amount < 1000 || amount > 5000000) {
        return json({ error: 'Weka kiasi kizima kati ya TZS 1,000 na TZS 5,000,000.' }, 400);
      }
      canonicalPlanName = 'Weka Salio la Akaunti';
    } else {
      const { data: service, error } = await admin
        .from('services')
        .select('name, price')
        .eq('name', planName)
        .eq('type', 'admin_service')
        .eq('is_active', true)
        .maybeSingle();
      if (error) throw error;
      if (!service) return json({ error: 'Huduma hii haipatikani tena.' }, 404);
      amount = Number(service.price);
      canonicalPlanName = service.name;
    }

    if (!Number.isSafeInteger(amount) || amount < 100) {
      return json({ error: 'Kiasi cha malipo hakijawekwa vizuri. Wasiliana na admin.' }, 400);
    }

    const customerReference = 'SLR' + crypto.randomUUID().replace(/-/g, '').slice(0, 24).toUpperCase();
    const description = ('SEXY LIVE ROOM - ' + canonicalPlanName).slice(0, 180);

    const { error: insertError } = await admin.from('transactions').insert({
      user_id: authData.user.id,
      amount,
      type,
      status: 'pending',
      plan_name: canonicalPlanName,
      description,
      payment_provider: 'malipopay',
      payment_reference: customerReference,
      payment_phone: phone,
    });
    if (insertError) throw insertError;

    let gatewayResponse: Response;
    try {
      gatewayResponse = await fetch('https://core-prod.malipopay.co.tz/api/v2/payment/collection', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apiToken': apiToken,
        },
        body: JSON.stringify({
          reference: customerReference,
          description,
          amount,
          service: 'mobile',
          account: phone,
          amountType: 'FULL',
          push: true,
        }),
        signal: AbortSignal.timeout(25000),
      });
    } catch {
      // A timeout does not prove the provider rejected the request. Keep the same
      // reference pending so a late webhook can still fulfil it; never ask the
      // customer to create a second charge while the first result is uncertain.
      return json({
        ok: true,
        paymentReference: customerReference,
        status: 'pending',
        message: 'Ombi linaweza kuwa limepokelewa. Subiri uthibitisho; usianzishe malipo mengine kwa sasa.',
      }, 202);
    }

    const gatewayData = await gatewayResponse.json().catch(() => ({}));
    if (gatewayResponse.status >= 500) {
      // A provider 5xx is an uncertain outcome, not proof that no charge was started.
      return json({
        ok: true,
        paymentReference: customerReference,
        status: 'pending',
        message: 'Tunathibitisha ombi lako. Usirudie malipo kwa sasa.',
      }, 202);
    }
    if (!gatewayResponse.ok || gatewayData?.success === false) {
      await admin.from('transactions')
        .update({ status: 'rejected' })
        .eq('payment_reference', customerReference)
        .eq('status', 'pending');
      return json({
        error: gatewayData?.message || 'Mtoa huduma ameshindwa kuanzisha ombi la malipo. Jaribu tena.',
      }, 502);
    }

    const providerReference = String(gatewayData?.data?.reference || gatewayData?.reference || '');
    if (!providerReference) {
      // Keep the order pending: the gateway may have accepted it even if its response shape changed.
      return json({
        ok: true,
        paymentReference: customerReference,
        status: 'pending',
        message: 'Ombi limepokelewa. Tunathibitisha hali yake.',
      }, 202);
    }

    const { error: updateError } = await admin.from('transactions')
      .update({ provider_reference: providerReference })
      .eq('payment_reference', customerReference);
    if (updateError) {
      // The provider has accepted the collection. Do not tell the payer to retry:
      // the signed webhook can still match the local customerReference.
      console.error('Could not save provider reference; awaiting webhook:', updateError.message);
      return json({
        ok: true,
        paymentReference: customerReference,
        status: 'pending',
        message: 'Ombi limepokelewa. Tunangoja uthibitisho; usirudie malipo kwa sasa.',
      }, 202);
    }

    return json({
      ok: true,
      paymentReference: customerReference,
      providerReference,
      status: gatewayData?.data?.status || 'PROCESSING',
      amount,
      planName: canonicalPlanName,
    }, 200);
  } catch (error) {
    console.error('initiate-mobile-money-payment:', error);
    return json({ error: 'Imeshindikana kuanzisha malipo. Tafadhali jaribu tena.' }, 500);
  }
});
