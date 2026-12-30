import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const { userId, password } = await req.json();

    if (!userId || !password) {
      return new Response(JSON.stringify({ error: 'Missing userId or password' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    if (password.length < 6) {
      return new Response(JSON.stringify({ error: 'Password lazima iwe herufi 6 au zaidi' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        }
      }
    );

    // Fail closed: password reset must only be callable by an authenticated,
    // persisted administrator. Never continue when token/profile verification fails.
    const authHeader = req.headers.get('Authorization') || '';
    const tokenMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!tokenMatch?.[1]) {
      return new Response(JSON.stringify({ error: 'Unathibitishwa. Ingia kama Admin.' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const { data: callerData, error: callerAuthError } = await supabaseAdmin.auth.getUser(tokenMatch[1]);
    if (callerAuthError || !callerData?.user) {
      return new Response(JSON.stringify({ error: 'Session si halali. Ingia tena.' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const { data: callerProfile, error: callerProfileError } = await supabaseAdmin
      .from('user_profiles')
      .select('is_admin')
      .eq('id', callerData.user.id)
      .maybeSingle();

    if (callerProfileError || callerProfile?.is_admin !== true) {
      return new Response(JSON.stringify({ error: 'Huna ruhusa ya kubadilisha password.' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    // The caller has already been verified as an authenticated persisted admin.
    // Use the supported Auth Admin API directly; avoid an undocumented SECURITY DEFINER RPC.
    console.log('Updating password for userId:', userId);

    const { data, error } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      password,
      email_confirm: true,
    });

    if (error) {
      console.error('Admin password update failed:', error.message, error.status);
      return new Response(JSON.stringify({ error: 'Imeshindwa kubadilisha password: ' + error.message }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    console.log('Password updated successfully via Auth Admin API:', data?.user?.id);

    return new Response(JSON.stringify({
      success: true,
      message: 'Password imebadilishwa kwa mafanikio'
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  } catch (err: any) {
    console.error('admin-reset-password error:', err?.message || err);
    return new Response(JSON.stringify({ error: String(err?.message || err) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});
