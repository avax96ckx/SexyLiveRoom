-- Safe fallback for OnSpace deployments where PostgREST has not exposed
-- create_manual_payment_request in its schema cache yet.
-- This does not change withdrawal tables, policies, or flows.

alter table public.transactions add column if not exists payment_provider text;
alter table public.transactions add column if not exists payment_reference text;
alter table public.transactions add column if not exists payment_method text;
alter table public.transactions add column if not exists sender_provider text;
alter table public.transactions add column if not exists sender_name text;
alter table public.transactions add column if not exists sender_account text;
alter table public.transactions add column if not exists sender_reference text;
alter table public.transactions add column if not exists proof_path text;
alter table public.transactions add column if not exists reviewed_by uuid references auth.users(id);
alter table public.transactions add column if not exists reviewed_at timestamptz;
alter table public.transactions add column if not exists admin_note text;

alter table public.transactions enable row level security;
alter table public.notifications enable row level security;

drop policy if exists "Users can submit their own manual payment requests" on public.transactions;
create policy "Users can submit their own manual payment requests"
on public.transactions
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and status = 'pending'
  and payment_provider = 'manual'
  and type in ('deposit','vip','business','blue_tick','admin_service')
  and amount > 0
  and amount <= 100000000
  and payment_method in ('mobile_money','bank')
  and nullif(trim(sender_provider),'') is not null
  and nullif(trim(sender_name),'') is not null
  and nullif(trim(sender_account),'') is not null
  and proof_path is null
);

drop policy if exists "Users can create their own payment pending notification" on public.notifications;
create policy "Users can create their own payment pending notification"
on public.notifications
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and type = 'payment_pending'
);

grant insert on public.transactions to authenticated;
grant insert on public.notifications to authenticated;

notify pgrst, 'reload schema';
