-- Compatibility columns for older deposit-form clients.
-- The current manual deposit RPC continues to use the canonical columns:
-- payment_method, sender_provider, proof_path, and sender_reference.
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS sender_method TEXT,
  ADD COLUMN IF NOT EXISTS proof_url TEXT,
  ADD COLUMN IF NOT EXISTS reference_id TEXT;

-- Refresh PostgREST's schema cache so newly added columns are visible.
NOTIFY pgrst, 'reload schema';
