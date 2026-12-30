// Retired security-sensitive proxy.
// Repository-wide search found no active frontend caller. The in-app browser
// opens external URLs directly, so this endpoint is intentionally disabled
// rather than exposing an unauthenticated server-side fetch/SSRF primitive.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

Deno.serve((req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  return new Response(
    JSON.stringify({
      error: 'This proxy endpoint has been retired. Open the destination directly in your browser.',
      code: 'PROXY_RETIRED',
    }),
    {
      status: 410,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    },
  );
});
