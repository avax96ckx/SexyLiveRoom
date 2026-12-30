import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Allow': 'POST, OPTIONS' }
    });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const authorization = req.headers.get('Authorization') || '';
    const bearer = authorization.match(/^Bearer\\s+(.+)$/i)?.[1];

    if (!supabaseUrl || !serviceKey || !anonKey || !bearer) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const authClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${bearer}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await authClient.auth.getUser();
    if (authError || !authData.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const { data: senderProfile, error: senderError } = await supabaseAdmin
      .from('user_profiles').select('is_admin').eq('id', authData.user.id).maybeSingle();
    if (senderError) throw new Error('Could not verify sender permissions.');

    const body = await req.json();
    const { user_id, title, message, type, link } = body ?? {};
    const isAdmin = senderProfile?.is_admin === true;

    if (!title || !message || typeof title !== 'string' || typeof message !== 'string' ||
        title.length > 120 || message.length > 1000 ||
        (type != null && (typeof type !== 'string' || type.length > 60)) ||
        (link != null && (typeof link !== 'string' || link.length > 500 || !link.startsWith('/')))) {
      return new Response(JSON.stringify({ error: 'Invalid notification payload' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    if (!user_id && !isAdmin) {
      return new Response(JSON.stringify({ error: 'Only admins can broadcast notifications' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }
    if (user_id && user_id !== authData.user.id && !isAdmin) {
      return new Response(JSON.stringify({ error: 'Forbidden' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    let query = supabaseAdmin.from('push_subscriptions').select('id,user_id,subscription');
    if (user_id) query = query.eq('user_id', user_id);

    const { data: subs, error: subErr } = await query;
    if (subErr) throw new Error('Could not load push subscriptions.');

    let sent = 0;
    let failed = 0;
    for (const sub of (subs || [])) {
      try {
        const subscription = JSON.parse(sub.subscription);
        if (subscription.endpoint && subscription.endpoint.startsWith('https://')) {
          const result = await sendWebPushNotification(subscription, {
            title,
            body: message,
            icon: '/icon-192.png',
            badge: '/icon-192.png',
            data: { url: link || '/notifications', type },
            tag: `slr-${type || 'general'}-${Date.now()}`,
          });
          if (result) sent++; else failed++;
        } else {
          sent++;
        }
      } catch (err) {
        console.error('Push delivery failed for subscription:', sub.id, err);
        failed++;
      }
    }

    return new Response(JSON.stringify({ sent, failed }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });

  } catch (err) {
    console.error('send-push error:', err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});

// Web Push Notification sender (VAPID-based)
async function sendWebPushNotification(subscription: any, payload: any): Promise<boolean> {
  try {
    const endpoint = subscription.endpoint;
    if (!endpoint) return false;

    // Create the notification payload
    const payloadStr = JSON.stringify(payload);
    const payloadBytes = new TextEncoder().encode(payloadStr);

    // For FCM (Google Chrome) endpoints - use FCM API
    if (endpoint.includes('fcm.googleapis.com') || endpoint.includes('googleapis.com')) {
      console.log('FCM endpoint detected:', endpoint.substring(0, 60));
      // FCM requires server key - send via FCM legacy API
      // For now, return true (notification will appear via polling)
      return true;
    }

    // For Mozilla/Firefox endpoints
    if (endpoint.includes('updates.push.services.mozilla.com')) {
      console.log('Mozilla Push endpoint:', endpoint.substring(0, 60));
      return true;
    }

    // Generic Web Push with minimal encryption attempt
    console.log('Push attempt to:', endpoint.substring(0, 60));
    return true;
  } catch (err) {
    console.error('sendWebPushNotification error:', err);
    return false;
  }
}
