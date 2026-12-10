-- Payment flow hardening: private proof storage, gallery formats and public payment choices.
update storage.buckets
set public = false, file_size_limit = 8388608,
    allowed_mime_types = array['image/jpeg','image/png','image/webp','image/heic','image/heif']
where id = 'payment-proofs';

drop policy if exists "Authenticated users can read payment instructions" on public.app_settings;
create policy "Authenticated users can read payment instructions"
on public.app_settings for select to authenticated
using (key = any(array[
  'payment_network','payment_number','payment_name',
  'payment_mobile_network','payment_mobile_number','payment_mobile_name',
  'payment_mobile_networks','payment_bank_options',
  'payment_bank_name','payment_bank_account','payment_bank_account_name',
  'payment_bank_branch','payment_instructions'
]));

create or replace function public.approve_manual_payment(p_transaction_id uuid,p_admin_note text default null)
returns jsonb language plpgsql security definer set search_path=public,storage,pg_temp as $$
declare
 v_admin uuid:=auth.uid(); v_tx public.transactions%rowtype;
 v_days integer; v_expiry timestamptz; v_expected_price numeric;
begin
 if v_admin is null or not exists(select 1 from public.user_profiles where id=v_admin and is_admin=true) then
  raise exception 'Huna ruhusa ya kuthibitisha malipo.';
 end if;
 select * into v_tx from public.transactions where id=p_transaction_id for update;
 if not found then raise exception 'Muamala haujapatikana.'; end if;
 if v_tx.status='approved' then return jsonb_build_object('ok',true,'already_processed',true); end if;
 if v_tx.status<>'pending' then raise exception 'Muamala huu haupo kwenye foleni ya ukaguzi.'; end if;
 if v_tx.payment_provider is distinct from 'manual' or v_tx.proof_path is null then
  raise exception 'Uthibitisho wa malipo haujahifadhiwa kwenye mfumo salama.';
 end if;
 if not exists(select 1 from storage.objects where bucket_id='payment-proofs' and name=v_tx.proof_path and split_part(name,'/',1)=v_tx.user_id::text) then
  raise exception 'Picha ya uthibitisho haipo au haimilikiwi na mtumiaji huyu.';
 end if;
 if v_tx.amount is null or v_tx.amount<=0 then raise exception 'Kiasi cha malipo si sahihi.'; end if;
 if v_tx.type='deposit' then
  update public.user_profiles set balance=coalesce(balance,0)+v_tx.amount where id=v_tx.user_id;
 elsif v_tx.type='vip' then
  select price,duration_days into v_expected_price,v_days from public.vip_plans where name=v_tx.plan_name and is_active=true limit 1;
  if not found or v_expected_price is distinct from v_tx.amount then raise exception 'Kifurushi cha VIP au bei yake imebadilika. Kagua ombi kabla ya kuidhinisha.'; end if;
  select vip_expires_at into v_expiry from public.user_profiles where id=v_tx.user_id for update;
  if not found then raise exception 'Akaunti ya mtumiaji haijapatikana.'; end if;
  if v_expiry is not null and v_expiry>now() then v_expiry:=v_expiry+make_interval(days=>v_days); else v_expiry:=now()+make_interval(days=>v_days); end if;
  update public.user_profiles set is_vip=true,vip_plan=v_tx.plan_name,vip_expires_at=v_expiry,blue_tick=coalesce(blue_tick,'gold') where id=v_tx.user_id;
 elsif v_tx.type='business' then
  select value::numeric into v_expected_price from public.app_settings where key='business_price_monthly' and value ~ '^[0-9]+([.][0-9]+)?$';
  if not found or v_expected_price is distinct from v_tx.amount then raise exception 'Bei ya Business Account imebadilika. Kagua ombi kabla ya kuidhinisha.'; end if;
  update public.user_profiles set is_business=true,blue_tick=coalesce(blue_tick,'blue') where id=v_tx.user_id;
 elsif v_tx.type='blue_tick' then
  select value::numeric into v_expected_price from public.app_settings where key='blue_tick_price' and value ~ '^[0-9]+([.][0-9]+)?$';
  if not found or v_expected_price is distinct from v_tx.amount then raise exception 'Bei ya Blue Tick imebadilika. Kagua ombi kabla ya kuidhinisha.'; end if;
  update public.user_profiles set blue_tick='blue' where id=v_tx.user_id;
 else raise exception 'Aina hii ya malipo haiwezi kuidhinishwa na mfumo huu.'; end if;
 update public.transactions set status='approved',reviewed_by=v_admin,reviewed_at=now(),admin_note=nullif(p_admin_note,'') where id=v_tx.id;
 insert into public.notifications(user_id,title,message,type,link)
 values(v_tx.user_id,'Malipo yamekubaliwa',
 case when v_tx.type='deposit' then 'TZS '||to_char(v_tx.amount,'FM999,999,999,990')||' yameongezwa kwenye salio lako.' else 'Malipo yamethibitishwa na huduma yako imefunguliwa.' end,
 'payment_approved','/wallet');
 return jsonb_build_object('ok',true,'already_processed',false);
end; $$;
revoke all on function public.approve_manual_payment(uuid,text) from public,anon,authenticated;
grant execute on function public.approve_manual_payment(uuid,text) to authenticated;
