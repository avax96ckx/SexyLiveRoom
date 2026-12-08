import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json' },
});
function readServiceKey(): string {
  const direct = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (direct) return direct;
  try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default || ''; } catch { return ''; }
}
function hexToBytes(hex: string): Uint8Array | null {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
async function verifySignature(rawBody: string, timestamp: string | null, signature: string | null, secret: string): Promise<boolean> {
  if (!timestamp || !signature || !secret || !/^\d+$/.test(timestamp)) return false;
  const seconds = Number(timestamp);
  if (!Number.isSafeInteger(seconds) || Math.abs(Date.now() / 1000 - seconds) > 600) return false;
  const supplied = hexToBytes(signature.replace(/^sha256=/i, '').trim());
  if (!supplied) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const expected = new Uint8Array(await crypto.subtle.sign('HMAC', key,
    new TextEncoder().encode(timestamp + '.' + rawBody)));
  return constantTimeEqual(expected, supplied);
}
async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = readServiceKey();
  const webhookSecret = Deno.env.get('PAYIN_WEBHOOK_SECRET') || '';
  if (!supabaseUrl || !serviceKey || !webhookSecret) {
    console.error('PayIn webhook is missing server configuration.');
    return json({ error: 'Webhook is not configured.' }, 503);
  }
  const rawBody = await req.text();
  const valid = await verifySignature(rawBody, req.headers.get('X-Payin-Timestamp'),
    req.headers.get('X-Payin-Signature'), webhookSecret);
  if (!valid) return json({ error: 'Invalid signature.' }, 401);
  let payload: any;
  try { payload = JSON.parse(rawBody); } catch { return json({ error: 'Invalid JSON.' }, 400); }

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const eventType = String(payload.event || '');
  const customerReference = String(payload.external_ref || payload.reference || '');
  const providerReference = String(payload.request_ref || '');
  const eventKey = await sha256Hex(providerReference + ':' + eventType + ':' + customerReference);
  const { error: insertError } = await admin.from('payment_webhook_events').insert({
    provider: 'payin', event_key: eventKey, event_type: eventType,
    customer_reference: customerReference || null, provider_reference: providerReference || null, payload,
  });
  if (insertError?.code === '23505') return json({ ok: true, duplicate: true });
  if (insertError) {
    console.error('Could not persist PayIn webhook:', insertError.message);
    return json({ error: 'Could not store webhook event.' }, 500);
  }

  try {
    if (!customerReference || !providerReference) {
      await admin.from('payment_webhook_events').update({ processing_error: 'Missing payment references.' }).eq('event_key', eventKey);
      return json({ ok: true, processed: false, reason: 'missing_reference' });
    }
    if (eventType === 'payin.completed') {
      const paidAmount = Number(payload.gross_amount ?? payload.amount);
      const currency = String(payload.currency || 'TZS').toUpperCase();
      if (payload.status && String(payload.status).toLowerCase() !== 'completed') {
        await admin.from('payment_webhook_events').update({ processing_error: 'Event status was not completed.' }).eq('event_key', eventKey);
        return json({ ok: true, processed: false, reason: 'status_not_completed' });
      }
      if (currency !== 'TZS' || !Number.isSafeInteger(paidAmount)) {
        await admin.from('payment_webhook_events').update({ processing_error: 'Invalid amount or currency.' }).eq('event_key', eventKey);
        return json({ ok: true, processed: false, reason: 'invalid_amount_or_currency' });
      }
      const { data, error } = await admin.rpc('complete_mobile_money_payment', {
        p_customer_reference: customerReference, p_provider_reference: providerReference,
        p_provider_transaction_id: String(payload.receipt_number || payload.operator_ref || ''),
        p_paid_amount: paidAmount, p_payment_phone: String(payload.phone || ''),
      });
      if (error) throw error;
      if (!data?.ok) {
        await admin.from('payment_webhook_events').update({ processing_error: String(data?.reason || 'Payment not completed.') }).eq('event_key', eventKey);
        return json({ ok: true, processed: false, reason: data?.reason || 'not_processed' });
      }
      await admin.from('payment_webhook_events').update({ processed_at: new Date().toISOString(), processing_error: null }).eq('event_key', eventKey);
      return json({ ok: true, processed: true, alreadyProcessed: !!data.already_processed });
    }
    if (eventType === 'payin.failed') {
      const { data: tx } = await admin.from('transactions').select('id,user_id,plan_name')
        .eq('payment_reference', customerReference).eq('payment_provider', 'payin').eq('status', 'pending').maybeSingle();
      if (tx) {
        await admin.from('transactions').update({
          status: 'rejected', provider_reference: providerReference,
          provider_transaction_id: String(payload.receipt_number || payload.operator_ref || ''),
        }).eq('id', tx.id).eq('status', 'pending');
        await admin.from('notifications').insert({
          user_id: tx.user_id, title: '❌ Malipo Hayajakamilika',
          message: 'Ombi la malipo ya ' + (tx.plan_name || 'huduma') + ' halikukamilika. Unaweza kujaribu tena.',
          type: 'payment_rejected', link: '/services',
        });
      }
      await admin.from('payment_webhook_events').update({ processed_at: new Date().toISOString() }).eq('event_key', eventKey);
      return json({ ok: true, processed: true });
    }
    await admin.from('payment_webhook_events').update({ processed_at: new Date().toISOString() }).eq('event_key', eventKey);
    return json({ ok: true, ignored: true });
  } catch (error) {
    console.error('PayIn webhook processing failed:', error);
    await admin.from('payment_webhook_events').update({ processing_error: String(error) }).eq('event_key', eventKey);
    return json({ error: 'Webhook processing failed.' }, 500);
  }
});
