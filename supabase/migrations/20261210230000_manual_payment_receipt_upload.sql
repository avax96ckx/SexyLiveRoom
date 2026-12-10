-- Require a private receipt upload when creating a manual payment request.
alter table public.transactions add column if not exists sender_account text;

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
  p_sender_reference text,
  p_proof_path text
)
returns uuid
language plpgsql
security definer
set search_path=public,storage,pg_temp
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
  if p_proof_path is null or split_part(p_proof_path,'/',1)<>v_user::text then raise exception 'Picha ya uthibitisho haipo au si yako.'; end if;
  if not exists(select 1 from storage.objects where bucket_id='payment-proofs' and name=p_proof_path and split_part(name,'/',1)=v_user::text) then raise exception 'Picha ya uthibitisho haijapakiwa.'; end if;

  select username into v_username from public.user_profiles where id=v_user;

  insert into public.transactions(
    user_id,amount,type,status,plan_name,description,payment_provider,payment_reference,
    payment_method,sender_provider,sender_name,sender_account,sender_reference,proof_path
  ) values (
    v_user,p_amount,p_type,'pending',nullif(p_plan_name,''),coalesce(nullif(p_description,''),'Ombi la malipo'),
    'manual','MAN-'||replace(gen_random_uuid()::text,'-',''),p_payment_method,
    nullif(trim(p_sender_provider),''),nullif(trim(p_sender_name),''),nullif(trim(p_sender_account),''),
    nullif(trim(p_sender_reference),''),p_proof_path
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

revoke all on function public.create_manual_payment_request(numeric,text,text,text,text,text,text,text,text,text) from public,anon;
grant execute on function public.create_manual_payment_request(numeric,text,text,text,text,text,text,text,text,text) to authenticated;

notify pgrst, 'reload schema';
