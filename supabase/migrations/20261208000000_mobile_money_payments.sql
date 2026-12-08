-- Mobile-money collections for SEXY LIVE ROOM (MALIPOPAY)
-- Apply only after the Supabase project is restored and the merchant account is approved.

alter table public.transactions
  add column if not exists payment_provider text,
  add column if not exists payment_reference text,
  add column if not exists provider_reference text,
  add column if not exists payment_phone text,
  add column if not exists provider_transaction_id text,
  add column if not exists paid_at timestamptz;

create unique index if not exists transactions_payment_reference_uidx
  on public.transactions (payment_reference)
  where payment_reference is not null;

create table if not exists public.payment_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_key text not null,
  event_type text,
  customer_reference text,
  provider_reference text,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  processing_error text,
  constraint payment_webhook_events_provider_event_key_uidx unique (provider, event_key)
);

alter table public.payment_webhook_events enable row level security;
revoke all on table public.payment_webhook_events from public, anon, authenticated;
grant select, insert, update on table public.payment_webhook_events to service_role;

create or replace function public.complete_mobile_money_payment(
  p_customer_reference text,
  p_provider_reference text,
  p_provider_transaction_id text,
  p_paid_amount numeric,
  p_payment_phone text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tx public.transactions%rowtype;
  v_days integer;
  v_expiry timestamptz;
begin
  select *
    into v_tx
    from public.transactions
   where payment_reference = p_customer_reference
   for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'transaction_not_found');
  end if;

  if v_tx.payment_provider is distinct from 'malipopay' then
    return jsonb_build_object('ok', false, 'reason', 'payment_provider_mismatch');
  end if;

  if v_tx.provider_reference is not null
     and v_tx.provider_reference <> p_provider_reference then
    return jsonb_build_object('ok', false, 'reason', 'provider_reference_mismatch');
  end if;

  if v_tx.status = 'approved' then
    return jsonb_build_object('ok', true, 'already_processed', true);
  end if;

  if v_tx.status <> 'pending' then
    return jsonb_build_object('ok', false, 'reason', 'transaction_not_pending');
  end if;

  if p_paid_amount is null or p_paid_amount <> v_tx.amount then
    return jsonb_build_object('ok', false, 'reason', 'amount_mismatch');
  end if;

  if v_tx.type = 'vip' then
    select duration_days
      into v_days
      from public.vip_plans
     where name = v_tx.plan_name
       and is_active = true
     limit 1;

    v_days := coalesce(v_days, 30);

    select vip_expires_at
      into v_expiry
      from public.user_profiles
     where id = v_tx.user_id
     for update;

    if not found then
      raise exception 'User profile not found for payment %', p_customer_reference;
    end if;

    if v_expiry is not null and v_expiry > now() then
      v_expiry := v_expiry + make_interval(days => v_days);
    else
      v_expiry := now() + make_interval(days => v_days);
    end if;

    update public.user_profiles
       set is_vip = true,
           vip_plan = v_tx.plan_name,
           vip_expires_at = v_expiry,
           blue_tick = coalesce(blue_tick, 'gold')
     where id = v_tx.user_id;

  elsif v_tx.type = 'business' then
    update public.user_profiles
       set is_business = true,
           blue_tick = coalesce(blue_tick, 'blue')
     where id = v_tx.user_id;

  elsif v_tx.type = 'blue_tick' then
    update public.user_profiles
       set blue_tick = 'blue'
     where id = v_tx.user_id;

  elsif v_tx.type = 'deposit' then
    update public.user_profiles
       set balance = coalesce(balance, 0) + v_tx.amount
     where id = v_tx.user_id;
  end if;

  update public.transactions
     set status = 'approved',
         payment_provider = 'malipopay',
         provider_reference = p_provider_reference,
         provider_transaction_id = p_provider_transaction_id,
         payment_phone = p_payment_phone,
         paid_at = now()
   where id = v_tx.id;

  insert into public.notifications (user_id, title, message, type, link)
  values (
    v_tx.user_id,
    '✅ Malipo Yamekamilika!',
    case
      when v_tx.type = 'deposit'
        then 'TZS ' || to_char(v_tx.amount, 'FM999,999,999,990') || ' yameongezwa kwenye salio lako.'
      else 'Malipo ya ' || coalesce(v_tx.plan_name, v_tx.type) || ' yamepokelewa. Huduma yako imefunguliwa.'
    end,
    'payment_approved',
    '/wallet'
  );

  return jsonb_build_object('ok', true, 'already_processed', false);
end;
$$;

revoke all on function public.complete_mobile_money_payment(text, text, text, numeric, text) from public, anon, authenticated;
grant execute on function public.complete_mobile_money_payment(text, text, text, numeric, text) to service_role;
