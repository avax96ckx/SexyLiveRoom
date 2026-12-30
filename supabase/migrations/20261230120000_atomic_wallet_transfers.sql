-- Atomic transfers between a member's own wallet balances.
-- This migration is intended for the OnSpace database only.
-- Validate the expected schema before creating anything, and apply atomically.
begin;

do $preflight$
declare
  missing_columns text;
begin
  select string_agg(required.table_name || '.' || required.column_name, ', ')
    into missing_columns
  from (values
    ('user_profiles', 'id'),
    ('user_profiles', 'live_balance'),
    ('user_profiles', 'balance'),
    ('user_profiles', 'gift_balance'),
    ('user_profiles', 'username'),
    ('transactions', 'user_id'),
    ('transactions', 'amount'),
    ('transactions', 'type'),
    ('transactions', 'status'),
    ('transactions', 'description'),
    ('notifications', 'user_id'),
    ('notifications', 'title'),
    ('notifications', 'message'),
    ('notifications', 'type'),
    ('notifications', 'link')
  ) as required(table_name, column_name)
  where not exists (
    select 1
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = required.table_name
      and c.column_name = required.column_name
  );

  if missing_columns is not null then
    raise exception 'OnSpace schema preflight failed; missing columns: %', missing_columns;
  end if;
end;
$preflight$;

create or replace function public.transfer_live_wallet(
  p_amount numeric,
  p_destination text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile public.user_profiles%rowtype;
  v_main numeric(14,2);
  v_live numeric(14,2);
  v_gift numeric(14,2);
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 999999999999.99
     or p_amount <> round(p_amount, 2) then
    raise exception 'Invalid transfer amount' using errcode = '22023';
  end if;
  if p_destination is null or p_destination not in ('main', 'gift') then
    raise exception 'Invalid destination wallet' using errcode = '22023';
  end if;

  select * into v_profile
  from public.user_profiles
  where id = v_user_id
  for update;

  if not found then
    raise exception 'Wallet profile not found' using errcode = 'P0002';
  end if;
  if coalesce(v_profile.live_balance, 0) < p_amount then
    raise exception 'Insufficient Live wallet balance' using errcode = '22003';
  end if;

  v_live := coalesce(v_profile.live_balance, 0) - p_amount;
  v_main := coalesce(v_profile.balance, 0);
  v_gift := coalesce(v_profile.gift_balance, 0);

  if p_destination = 'main' then
    v_main := v_main + p_amount;
    update public.user_profiles
      set live_balance = v_live, balance = v_main
      where id = v_user_id;
  else
    v_gift := v_gift + p_amount;
    update public.user_profiles
      set live_balance = v_live, gift_balance = v_gift
      where id = v_user_id;
  end if;

  insert into public.transactions (user_id, amount, type, status, description)
  values (
    v_user_id,
    p_amount,
    'gift_transfer',
    'approved',
    case when p_destination = 'main'
      then 'Uhamisho: Live → Akaunti Kuu'
      else 'Uhamisho: Live → Zawadi'
    end
  );

  return jsonb_build_object(
    'live_balance', v_live,
    'balance', v_main,
    'gift_balance', v_gift,
    'destination', p_destination,
    'amount', p_amount
  );
end;
$$;

create or replace function public.transfer_gift_wallet_to_main(
  p_amount numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile public.user_profiles%rowtype;
  v_main numeric(14,2);
  v_gift numeric(14,2);
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 999999999999.99
     or p_amount <> round(p_amount, 2) then
    raise exception 'Invalid transfer amount' using errcode = '22023';
  end if;

  select * into v_profile
  from public.user_profiles
  where id = v_user_id
  for update;

  if not found then
    raise exception 'Wallet profile not found' using errcode = 'P0002';
  end if;
  if coalesce(v_profile.gift_balance, 0) < p_amount then
    raise exception 'Insufficient Gift wallet balance' using errcode = '22003';
  end if;

  v_gift := coalesce(v_profile.gift_balance, 0) - p_amount;
  v_main := coalesce(v_profile.balance, 0) + p_amount;

  update public.user_profiles
    set gift_balance = v_gift, balance = v_main
    where id = v_user_id;

  insert into public.transactions (user_id, amount, type, status, description)
  values (
    v_user_id,
    p_amount,
    'gift_transfer',
    'approved',
    'Uhamisho: Zawadi → Akaunti Kuu'
  );

  return jsonb_build_object(
    'gift_balance', v_gift,
    'balance', v_main,
    'amount', p_amount
  );
end;
$$;


-- Send Live balance to another member as Gift balance in one transaction.
create or replace function public.send_live_wallet_to_member(
  p_recipient_id uuid,
  p_amount numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sender_id uuid := auth.uid();
  v_sender public.user_profiles%rowtype;
  v_receiver public.user_profiles%rowtype;
  v_live numeric(14,2);
  v_receiver_gift numeric(14,2);
begin
  if v_sender_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_recipient_id is null or p_recipient_id = v_sender_id then
    raise exception 'Invalid recipient' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 999999999999.99
     or p_amount <> round(p_amount, 2) then
    raise exception 'Invalid transfer amount' using errcode = '22023';
  end if;

  -- Lock both wallets in a stable order to avoid concurrent double-spends/deadlocks.
  perform id
  from public.user_profiles
  where id in (v_sender_id, p_recipient_id)
  order by id
  for update;

  select * into v_sender from public.user_profiles where id = v_sender_id;
  if not found then
    raise exception 'Sender wallet not found' using errcode = 'P0002';
  end if;
  select * into v_receiver from public.user_profiles where id = p_recipient_id;
  if not found then
    raise exception 'Recipient wallet not found' using errcode = 'P0002';
  end if;

  if coalesce(v_sender.live_balance, 0) < p_amount then
    raise exception 'Insufficient Live wallet balance' using errcode = '22003';
  end if;

  v_live := coalesce(v_sender.live_balance, 0) - p_amount;
  v_receiver_gift := coalesce(v_receiver.gift_balance, 0) + p_amount;

  update public.user_profiles set live_balance = v_live where id = v_sender_id;
  update public.user_profiles set gift_balance = v_receiver_gift where id = p_recipient_id;

  insert into public.transactions (user_id, amount, type, status, description)
  values
    (v_sender_id, p_amount, 'gift_sent', 'approved',
      'Zawadi Live | Kwa: ' || coalesce(v_receiver.username, 'Mwanachama')),
    (p_recipient_id, p_amount, 'gift_received', 'approved',
      'Zawadi Live | Kutoka: ' || coalesce(v_sender.username, 'Mwanachama'));

  insert into public.notifications (user_id, title, message, type, link)
  values (
    p_recipient_id,
    '🔴 Umepata Pesa ya Live!',
    coalesce(v_sender.username, 'Mwanachama') || ' amekutumia TZS ' ||
      to_char(p_amount, 'FM999,999,999,990.00') || ' kutoka Live.',
    'gift',
    '/wallet?tab=gifts'
  );

  return jsonb_build_object(
    'sent_amount', p_amount,
    'live_balance', v_live,
    'recipient_gift_balance', v_receiver_gift
  );
end;
$$;

-- Send Gift balance (or Main balance if Gift is insufficient) to another member.
create or replace function public.send_gift_wallet_to_member(
  p_recipient_id uuid,
  p_amount numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sender_id uuid := auth.uid();
  v_sender public.user_profiles%rowtype;
  v_receiver public.user_profiles%rowtype;
  v_gift numeric(14,2);
  v_main numeric(14,2);
  v_receiver_gift numeric(14,2);
  v_source text;
begin
  if v_sender_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_recipient_id is null or p_recipient_id = v_sender_id then
    raise exception 'Invalid recipient' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 999999999999.99
     or p_amount <> round(p_amount, 2) then
    raise exception 'Invalid transfer amount' using errcode = '22023';
  end if;

  perform id
  from public.user_profiles
  where id in (v_sender_id, p_recipient_id)
  order by id
  for update;

  select * into v_sender from public.user_profiles where id = v_sender_id;
  if not found then
    raise exception 'Sender wallet not found' using errcode = 'P0002';
  end if;
  select * into v_receiver from public.user_profiles where id = p_recipient_id;
  if not found then
    raise exception 'Recipient wallet not found' using errcode = 'P0002';
  end if;

  v_gift := coalesce(v_sender.gift_balance, 0);
  v_main := coalesce(v_sender.balance, 0);
  if v_gift >= p_amount then
    v_gift := v_gift - p_amount;
    v_source := 'Gift';
    update public.user_profiles set gift_balance = v_gift where id = v_sender_id;
  elsif v_main >= p_amount then
    v_main := v_main - p_amount;
    v_source := 'Akaunti Kuu';
    update public.user_profiles set balance = v_main where id = v_sender_id;
  else
    raise exception 'Insufficient wallet balance' using errcode = '22003';
  end if;

  v_receiver_gift := coalesce(v_receiver.gift_balance, 0) + p_amount;
  update public.user_profiles set gift_balance = v_receiver_gift where id = p_recipient_id;

  insert into public.transactions (user_id, amount, type, status, description)
  values
    (v_sender_id, p_amount, 'gift_sent', 'approved',
      'Zawadi Wallet | Kwa: ' || coalesce(v_receiver.username, 'Mwanachama') || ' | Chanzo: ' || v_source),
    (p_recipient_id, p_amount, 'gift_received', 'approved',
      'Zawadi Wallet | Kutoka: ' || coalesce(v_sender.username, 'Mwanachama'));

  insert into public.notifications (user_id, title, message, type, link)
  values (
    p_recipient_id,
    '🎁 Umepata Zawadi!',
    coalesce(v_sender.username, 'Mwanachama') || ' amekutumia zawadi ya TZS ' ||
      to_char(p_amount, 'FM999,999,999,990.00') || ' kutoka Wallet.',
    'gift',
    '/wallet?tab=gifts'
  );

  return jsonb_build_object(
    'sent_amount', p_amount,
    'source_wallet', v_source,
    'main_balance', v_main,
    'gift_balance', v_gift,
    'recipient_gift_balance', v_receiver_gift
  );
end;
$$;

revoke all on function public.send_live_wallet_to_member(uuid, numeric) from public, anon;
revoke all on function public.send_gift_wallet_to_member(uuid, numeric) from public, anon;
grant execute on function public.send_live_wallet_to_member(uuid, numeric) to authenticated;
grant execute on function public.send_gift_wallet_to_member(uuid, numeric) to authenticated;

revoke all on function public.transfer_live_wallet(numeric, text) from public, anon;
revoke all on function public.transfer_gift_wallet_to_main(numeric) from public, anon;
grant execute on function public.transfer_live_wallet(numeric, text) to authenticated;
grant execute on function public.transfer_gift_wallet_to_main(numeric) to authenticated;

commit;
