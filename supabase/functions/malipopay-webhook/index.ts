import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

function readServiceKey(): string {
  const direct = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (direct) return direct;
  try {
    return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default || '';
  } catch {
    return '';
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) return null;
  const result = new Uint8Array(hex.length / 2);
  for (let i = 0; i < result.length; i++) result[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return result;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function verifySignature(rawBody: string, header: string | null, secret: string): Promise<boolean> {
  if (!header || !secret) return false;
  const suppliedHex = header.replace(/^sha256=/i, '').trim();
  const supplied = hexToBytes(suppliedHex);
  if (!supplied) return false;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const expected = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody)));
  return constantTimeEqual(expected, supplied);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return bytesToHex(new Uint8Array(digest));
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = readServiceKey();
  const webhookSecret = Deno.env.get('MALIPOPAY_WEBHOOK_SECRET') || '';
  if (!supabaseUrl || !serviceKey || !webhookSecret) {
    console.error('MALIPOPAY webhook is missing server configuration.');
    return json({ error: 'Webhook is not configured.' }, 503);
  }

  const rawBody = await req.text();
  const valid = await verifySignature(rawBody, req.headers.get('X-Malipopay-Signature'), webhookSecret);
  if (!valid) return json({ error: 'Invalid signature.' }, 401);

  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json({ error: 'Invalid JSON.' }, 400);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const eventKey = await sha256Hex(rawBody);
  const customerReference = String(payload.customerReference || '');
  const providerReference = String(payload.reference || '');
  const eventType = String(payload.event || '');

  const { error: eventInsertError } = await admin.from('payment_webhook_events').insert({
    provider: 'malipopay',
    event_key: eventKey,
    event_type: eventType,
    customer_reference: customerReference || null,
    provider_reference: providerReference || null,
    payload,
  });

  if (eventInsertError?.code === '23505') {
    return json({ ok: true, duplicate: true });
  }
  if (eventInsertError) {
    console.error('Could not persist MALIPOPAY webhook:', eventInsertError.message);
    return json({ error: 'Could not store webhook event.' }, 500);
  }

  const eventId = eventKey;
  try {
    if (payload.service !== 'Collection' || payload.type !== 'CHARGE') {
      await admin.from('payment_webhook_events').update({ processed_at: new Date().toISOString() }).eq('event_key', eventKey);
      return json({ ok: true, ignored: true });
    }

    if (eventType === 'payment.confirmed') {
      const status = String(payload.status || '').toUpperCase();
      const paidAmount = Number(payload.amount);
      if (!customerReference || !['SUCCESSFUL', 'PAID'].includes(status) || !Number.isSafeInteger(paidAmount)) {
        await admin.from('payment_webhook_events')
          .update({ processing_error: 'Confirmation did not contain a final full-payment status.' })
          .eq('event_key', eventKey);
        return json({ ok: true, ignored: true });
      }

      const { data, error } = await admin.rpc('complete_mobile_money_payment', {
        p_customer_reference: customerReference,
        p_provider_reference: providerReference,
        p_provider_transaction_id: String(payload.transactionId || ''),
        p_paid_amount: paidAmount,
        p_payment_phone: String(payload.customer?.phoneNumber || ''),
      });
      if (error) throw error;
      if (!data?.ok) {
        await admin.from('payment_webhook_events')
          .update({ processing_error: String(data?.reason || 'Payment was not completed.') })
          .eq('event_key', eventKey);
        return json({ ok: true, processed: false, reason: data?.reason || 'not_processed' });
      }

      await admin.from('payment_webhook_events')
        .update({ processed_at: new Date().toISOString(), processing_error: null })
        .eq('event_key', eventKey);
      return json({ ok: true, processed: true, alreadyProcessed: !!data.already_processed });
    }

    if (eventType === 'payment.failed') {
      const { data: tx } = await admin.from('transactions')
        .select('id,user_id,amount,plan_name')
        .eq('payment_reference', customerReference)
        .eq('status', 'pending')
        .maybeSingle();

      if (tx) {
        await admin.from('transactions').update({
          status: 'rejected',
          provider_reference: providerReference,
          provider_transaction_id: String(payload.transactionId || ''),
        }).eq('id', tx.id).eq('status', 'pending');

        await admin.from('notifications').insert({
          user_id: tx.user_id,
          title: '❌ Malipo Hayajakamilika',
          message: 'Ombi la malipo ya ' + (tx.plan_name || 'huduma') + ' halikukamilika. Unaweza kujaribu tena.',
          type: 'payment_rejected',
          link: '/services',
        });
      }

      await admin.from('payment_webhook_events')
        .update({ processed_at: new Date().toISOString() })
        .eq('event_key', eventKey);
      return json({ ok: true, processed: true });
    }

    await admin.from('payment_webhook_events')
      .update({ processed_at: new Date().toISOString() })
      .eq('event_key', eventKey);
    return json({ ok: true, ignored: true });
  } catch (error) {
    console.error('MALIPOPAY webhook processing failed:', error);
    await admin.from('payment_webhook_events')
      .update({ processing_error: String(error) })
      .eq('event_key', eventKey);
    return json({ error: 'Webhook processing failed.' }, 500);
  }
});
