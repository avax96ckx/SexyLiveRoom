-- Repair the missing manual-payment RPC on OnSpace and provide a safe
-- RLS-protected client fallback if PostgREST temporarily has a stale schema cache.
-- This migration does not alter withdrawal tables or withdrawal workflows.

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

-- Remove stale overloads so PostgREST has one unambiguous nine-argument RPC.
drop function if exists public.create_manual_payment_request(numeric,text,text,text,text,text,text,text,text);
drop function if exists public.create_manual_payment_request(numeric,text,text,text,text,text,text,text,text,text);

create or replace function public.create_manual_payment_request(
  p_amount numeric,
  p_type text,
  p_plan_name text,
  p_description text,
  p_sender_account text,
  p_payment_method text,
  p_sender_provider text,
  p_sender_name text,
  p_sender_reference text
)
returns uuid
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
  v_username text;
begin
  if v_user is null then raise exception 'Tafadhali ingia kwanza.'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000000 then raise exception 'Kiasi cha malipo si sahihi.'; end if;
  if p_type not in ('deposit','vip','business','blue_tick','admin_service') then raise exception 'Aina ya malipo hairuhusiwi.'; end if;
  if p_type='vip' and not exists(select 1 from public.vip_plans where name=p_plan_name and is_active=true and price=p_amount) then raise exception 'Bei au kifurushi cha VIP si sahihi.'; end if;
  if p_type='business' and not exists(select 1 from public.app_settings where key='business_price_monthly' and value ~ '^[0-9]+([.][0-9]+)?$' and value::numeric=p_amount) then raise exception 'Bei ya akaunti ya Biashara si sahihi.'; end if;
  if p_type='blue_tick' and not exists(select 1 from public.app_settings where key='blue_tick_price' and value ~ '^[0-9]+([.][0-9]+)?$' and value::numeric=p_amount) then raise exception 'Bei ya Blue Tick si sahihi.'; end if;
  if p_type='admin_service' and not exists(select 1 from public.services where name=p_plan_name and is_active=true and price=p_amount) then raise exception 'Huduma haipo au bei yake si sahihi.'; end if;
  if p_payment_method not in ('mobile_money','bank') then raise exception 'Chagua njia sahihi ya malipo.'; end if;
  if nullif(trim(p_sender_provider),'') is null then raise exception 'Chagua mtandao au benki uliyotumia.'; end if;
  if nullif(trim(p_sender_name),'') is null then raise exception 'Jina la mtumaji linahitajika.'; end if;
  if nullif(trim(p_sender_account),'') is null then raise exception 'Namba ya simu au akaunti ya mtumaji inahitajika.'; end if;

  select username into v_username from public.user_profiles where id=v_user;
  insert into public.transactions(
    user_id,amount,type,status,plan_name,description,payment_provider,payment_reference,
    payment_method,sender_provider,sender_name,sender_account,sender_reference,proof_path
  ) values (
    v_user,p_amount,p_type,'pending',nullif(p_plan_name,''),coalesce(nullif(p_description,''),'Ombi la malipo'),
    'manual','MAN-'||replace(gen_random_uuid()::text,'-',''),p_payment_method,
    nullif(trim(p_sender_provider),''),nullif(trim(p_sender_name),''),nullif(trim(p_sender_account),''),
    nullif(trim(p_sender_reference),''),null
  ) returning id into v_id;

  insert into public.notifications(user_id,title,message,type,link)
  values(v_user,'Ombi la malipo limepokelewa','Ombi lako limetumwa kwa Admin. Tafadhali subiri uthibitisho.','payment_pending','/wallet');

  insert into public.notifications(user_id,title,message,type,link)
  select id,'Ombi jipya la malipo',coalesce(v_username,'Mtumiaji')||' ametuma ombi la TZS '||
    to_char(p_amount,'FM999,999,999,990')||' kupitia '||p_sender_provider||'. Ombi #'||v_id::text,
    'payment_request','/admin'
  from public.user_profiles where is_admin=true;
  return v_id;
end;
$$;

revoke all on function public.create_manual_payment_request(numeric,text,text,text,text,text,text,text,text) from public,anon;
grant execute on function public.create_manual_payment_request(numeric,text,text,text,text,text,text,text,text) to authenticated;

-- Fallback policy is restricted to a user's own pending manual-payment request.
-- It cannot create approved transactions or credit a wallet.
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
with check (user_id = (select auth.uid()) and type = 'payment_pending');

grant insert on public.transactions to authenticated;
grant insert on public.notifications to authenticated;

-- The current checkout collects sender details (not receipt uploads), so
-- approval must validate the manual transaction metadata rather than require
-- a payment-proofs storage object. The transaction is locked to prevent
-- duplicate approvals and all balance/service changes remain transactional.
create or replace function public.approve_manual_payment(
  p_transaction_id uuid,
  p_admin_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path=public,storage,pg_temp
as $$
declare
  v_admin uuid := auth.uid();
  v_tx public.transactions%rowtype;
  v_days integer;
  v_expiry timestamptz;
  v_expected_price numeric;
begin
  if v_admin is null or not exists (
    select 1 from public.user_profiles where id=v_admin and is_admin=true
  ) then
    raise exception 'Huna ruhusa ya kuthibitisha malipo.';
  end if;

  select * into v_tx
  from public.transactions
  where id=p_transaction_id
  for update;

  if not found then raise exception 'Muamala haujapatikana.'; end if;
  if v_tx.status='approved' then
    return jsonb_build_object('ok',true,'already_processed',true);
  end if;
  if v_tx.status<>'pending' then
    raise exception 'Muamala huu haupo kwenye foleni ya ukaguzi.';
  end if;
  if v_tx.payment_provider is distinct from 'manual' then
    raise exception 'Muamala huu si ombi la malipo ya mkono.';
  end if;
  if v_tx.payment_method not in ('mobile_money','bank')
     or nullif(trim(v_tx.sender_provider),'') is null
     or nullif(trim(v_tx.sender_name),'') is null
     or nullif(trim(v_tx.sender_account),'') is null then
    raise exception 'Taarifa za mtumaji hazijakamilika. Kataa ombi hili au muombe mtumiaji alitume tena.';
  end if;
  if v_tx.amount is null or v_tx.amount<=0 then
    raise exception 'Kiasi cha malipo si sahihi.';
  end if;

  if v_tx.type='deposit' then
    update public.user_profiles
    set balance=coalesce(balance,0)+v_tx.amount
    where id=v_tx.user_id;
  elsif v_tx.type='vip' then
    select price,duration_days into v_expected_price,v_days
    from public.vip_plans where name=v_tx.plan_name and is_active=true limit 1;
    if not found or v_expected_price is distinct from v_tx.amount then
      raise exception 'Kifurushi cha VIP au bei yake imebadilika. Kagua ombi kabla ya kuidhinisha.';
    end if;
    select vip_expires_at into v_expiry
    from public.user_profiles where id=v_tx.user_id for update;
    if not found then raise exception 'Akaunti ya mtumiaji haijapatikana.'; end if;
    if v_expiry is not null and v_expiry>now() then
      v_expiry:=v_expiry+make_interval(days=>v_days);
    else
      v_expiry:=now()+make_interval(days=>v_days);
    end if;
    update public.user_profiles
    set is_vip=true,vip_plan=v_tx.plan_name,vip_expires_at=v_expiry,
        blue_tick=coalesce(blue_tick,'gold')
    where id=v_tx.user_id;
  elsif v_tx.type='business' then
    select value::numeric into v_expected_price
    from public.app_settings
    where key='business_price_monthly' and value ~ '^[0-9]+([.][0-9]+)?$';
    if not found or v_expected_price is distinct from v_tx.amount then
      raise exception 'Bei ya Business Account imebadilika. Kagua ombi kabla ya kuidhinisha.';
    end if;
    update public.user_profiles
    set is_business=true,blue_tick=coalesce(blue_tick,'blue')
    where id=v_tx.user_id;
  elsif v_tx.type='blue_tick' then
    select value::numeric into v_expected_price
    from public.app_settings
    where key='blue_tick_price' and value ~ '^[0-9]+([.][0-9]+)?$';
    if not found or v_expected_price is distinct from v_tx.amount then
      raise exception 'Bei ya Blue Tick imebadilika. Kagua ombi kabla ya kuidhinisha.';
    end if;
    update public.user_profiles set blue_tick='blue' where id=v_tx.user_id;
  elsif v_tx.type='admin_service' then
    select price into v_expected_price
    from public.services where name=v_tx.plan_name and is_active=true limit 1;
    if not found or v_expected_price is distinct from v_tx.amount then
      raise exception 'Huduma haipo au bei yake imebadilika. Kagua ombi kabla ya kuidhinisha.';
    end if;
  else
    raise exception 'Aina hii ya malipo haiwezi kuidhinishwa na mfumo huu.';
  end if;

  update public.transactions
  set status='approved',reviewed_by=v_admin,reviewed_at=now(),
      admin_note=nullif(p_admin_note,'')
  where id=v_tx.id;

  insert into public.notifications(user_id,title,message,type,link)
  values(
    v_tx.user_id,
    'Malipo yamekubaliwa',
    case when v_tx.type='deposit'
      then 'TZS '||to_char(v_tx.amount,'FM999,999,999,990')||' yameongezwa kwenye salio lako.'
      else 'Malipo yamethibitishwa na huduma yako imefunguliwa.'
    end,
    'payment_approved',
    '/wallet'
  );

  return jsonb_build_object('ok',true,'already_processed',false);
end;
$$;

revoke all on function public.approve_manual_payment(uuid,text) from public,anon,authenticated;
grant execute on function public.approve_manual_payment(uuid,text) to authenticated;

notify pgrst, 'reload schema';
