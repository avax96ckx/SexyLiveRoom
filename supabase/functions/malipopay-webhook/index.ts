Deno.serve(() => new Response(JSON.stringify({
  error: 'MALIPOPAY integration has been retired. Use the payin-webhook endpoint.',
}), { status: 410, headers: { 'Content-Type': 'application/json' } }));
