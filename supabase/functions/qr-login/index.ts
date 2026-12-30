import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Allow': 'POST, OPTIONS' },
    });
  }

  try {
    const body = await req.json().catch(() => null);
    const token = typeof body?.token === 'string' ? body.token : '';
    if (!/^[a-f0-9]{64}$/i.test(token)) {
      return new Response(JSON.stringify({ error: 'QR session token si sahihi.' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !serviceRoleKey) {
      console.error('QR login server configuration is incomplete');
      return new Response(JSON.stringify({ error: 'Huduma ya QR haipatikani kwa sasa.' }), {
        status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    // Consume the authenticated QR session atomically. The RPC returns null
    // for expired, pending, unknown, or already-consumed sessions.
    const { data: userId, error: consumeErr } = await supabaseAdmin.rpc('consume_qr_login_session', {
      p_session_token: token,
    });
    if (consumeErr || !userId) {
      console.error('QR session consume failed:', consumeErr?.message || 'not approved, expired, or already consumed');
      return new Response(JSON.stringify({ error: 'QR bado haijaidhinishwa, imeisha muda, au tayari imetumika. Scan QR mpya.' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    // Get user profile to find their email
    const { data: prof, error: profErr } = await supabaseAdmin
      .from('user_profiles')
      .select('id, email, is_blocked, account_status')
      .eq('id', userId)
      .single();

    if (profErr || !prof?.email) {
      console.error('Profile lookup error:', profErr);
      return new Response(JSON.stringify({ error: 'Akaunti haijapatikana. Jaribu kuingia kawaida.' }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    if (prof.is_blocked || prof.account_status === 'blocked') {
      return new Response(JSON.stringify({ error: 'Akaunti hii imezuiwa. Wasiliana na admin.' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const userEmail = prof.email;
    console.log('QR login accepted for userId:', userId);

    // Generate magic link - this returns email_otp which client can use with verifyOtp
    // NO redirect needed - verifyOtp creates session directly!
    const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email: userEmail,
    });

    if (linkErr || !linkData) {
      console.error('generateLink error:', linkErr);
      return new Response(JSON.stringify({ error: 'Imeshindwa kuunda token: ' + (linkErr?.message || 'Unknown') }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    // email_otp is the OTP token that can be used with verifyOtp({type:'email'})
    // hashed_token is for action_link redirect approach
    const emailOtp = linkData.properties?.email_otp || '';
    if (!emailOtp) {
      console.error('QR login magic-link response did not contain an email OTP');
      return new Response(JSON.stringify({ error: 'Imeshindwa kuunda uthibitisho wa QR.' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Return only the OTP required by the client. Do not expose the
    // alternative hashed token or action link in the browser response.
    return new Response(JSON.stringify({
      success: true,
      email: userEmail,
      email_otp: emailOtp,
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  } catch (err) {
    console.error('QR login unhandled error:', err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});
