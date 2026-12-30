import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const { token, userId } = await req.json();
    if (!token || !userId) {
      return new Response(JSON.stringify({ error: 'Missing token or userId' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    // Only accept tokens that are still valid at the exact time of use.
    const now = new Date().toISOString();
    const { data: tokenRow, error: tokenErr } = await supabaseAdmin
      .from('device_auth_tokens')
      .select('id')
      .eq('user_id', userId)
      .eq('token', token)
      .eq('used', false)
      .gt('expires_at', now)
      .maybeSingle();

    if (tokenErr || !tokenRow) {
      console.error('QR token lookup failed:', tokenErr?.message || 'not found');
      return new Response(JSON.stringify({ error: 'QR Code imekwisha muda au si sahihi. Tengeneza mpya kwenye Vifaa Vyangu.' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    // Atomic claim: only one concurrent request can change unused -> used.
    const { data: claimedToken, error: claimErr } = await supabaseAdmin
      .from('device_auth_tokens')
      .update({ used: true })
      .eq('id', tokenRow.id)
      .eq('user_id', userId)
      .eq('used', false)
      .gt('expires_at', new Date().toISOString())
      .select('id')
      .maybeSingle();

    if (claimErr || !claimedToken) {
      console.error('QR token claim failed:', claimErr?.message || 'already used or expired');
      return new Response(JSON.stringify({ error: 'QR Code tayari imetumika au imekwisha muda. Tengeneza mpya.' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    // Get user profile to find their email
    const { data: prof, error: profErr } = await supabaseAdmin
      .from('user_profiles')
      .select('id, email, username')
      .eq('id', userId)
      .single();

    if (profErr || !prof?.email) {
      console.error('Profile lookup error:', profErr);
      return new Response(JSON.stringify({ error: 'Akaunti haijapatikana. Jaribu kuingia kawaida.' }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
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
    const hashedToken = linkData.properties?.hashed_token || '';
    const actionLink = linkData.properties?.action_link || '';

    console.log('Generated OTP for', userId, '- has email_otp:', !!emailOtp, 'has hashed_token:', !!hashedToken);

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
