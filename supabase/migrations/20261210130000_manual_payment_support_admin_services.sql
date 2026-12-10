-- Allow paid admin services to use the secure manual-payment review workflow.
create or replace function public.create_manual_payment_request(
 p_amount numeric,p_type text,p_plan_name text,p_description text,p_proof_path text,
 p_payment_method text,p_sender_provider text,p_sender_name text,p_sender_reference text
) returns uuid language plpgsql security definer set search_path=public,storage,pg_temp as $$
declare v_user uuid:=auth.uid(); v_id uuid;
begin
 if v_user is null then raise exception 'Tafadhali ingia kwanza.'; end if;
 if p_amount is null or p_amount<=0 or p_amount>100000000 then raise exception 'Kiasi cha malipo si sahihi.'; end if;
 if p_type not in ('deposit','vip','business','blue_tick','admin_service') then raise exception 'Aina ya malipo hairuhusiwi.'; end if;
 if p_type='vip' and not exists(select 1 from public.vip_plans where name=p_plan_name and is_active=true and price=p_amount) then raise exception 'Bei au kifurushi cha VIP si sahihi.'; end if;
 if p_type='business' and not exists(select 1 from public.app_settings where key='business_price_monthly' and value ~ '^[0-9]+([.][0-9]+)?$' and value::numeric=p_amount) then raise exception 'Bei ya Business Account si sahihi.'; end if;
 if p_type='blue_tick' and not exists(select 1 from public.app_settings where key='blue_tick_price' and value ~ '^[0-9]+([.][0-9]+)?$' and value::numeric=p_amount) then raise exception 'Bei ya Blue Tick si sahihi.'; end if;
 if p_type='admin_service' and not exists(select 1 from public.services where name=p_plan_name and is_active=true and price=p_amount) then raise exception 'Huduma haipo au bei yake si sahihi.'; end if;
 if p_payment_method not in ('mobile_money','bank') then raise exception 'Chagua njia sahihi ya malipo.'; end if;
 if nullif(trim(p_sender_provider),'') is null then raise exception 'Chagua mtandao au benki uliyotumia.'; end if;
 if p_proof_path is null or split_part(p_proof_path,'/',1)<>v_user::text then raise exception 'Picha ya uthibitisho haipo au si yako.'; end if;
 if not exists(select 1 from storage.objects where bucket_id='payment-proofs' and name=p_proof_path) then raise exception 'Picha ya uthibitisho haijapakiwa.'; end if;
 insert into public.transactions(user_id,amount,type,status,plan_name,description,payment_provider,payment_reference,payment_method,sender_provider,sender_name,sender_reference,proof_path)
 values(v_user,p_amount,p_type,'pending',nullif(p_plan_name,''),coalesce(nullif(p_description,''),'Ombi la malipo'),'manual','MAN-'||replace(gen_random_uuid()::text,'-',''),p_payment_method,nullif(trim(p_sender_provider),''),nullif(trim(p_sender_name),''),nullif(trim(p_sender_reference),''),p_proof_path)
 returning id into v_id;
 insert into public.notifications(user_id,title,message,type,link)
 values(v_user,'Ombi la malipo limepokelewa','Uthibitisho wako umetumwa kwa Admin. Salio au huduma itasasishwa baada ya ukaguzi.','payment_pending','/wallet');
 return v_id;
end; $$;
revoke all on function public.create_manual_payment_request(numeric,text,text,text,text,text,text,text,text) from public,anon;
grant execute on function public.create_manual_payment_request(numeric,text,text,text,text,text,text,text,text) to authenticated;

create or replace function public.approve_manual_payment(p_transaction_id uuid,p_admin_note text default null)
returns jsonb language plpgsql security definer set search_path=public,storage,pg_temp as $$
declare
 v_admin uuid:=auth.uid(); v_tx public.transactions%rowtype;
 v_days integer; v_expiry timestamptz; v_expected_price numeric;
begin
 if v_admin is null or not exists(select 1 from public.user_profiles where id=v_admin and is_admin=true) then raise exception 'Huna ruhusa ya kuthibitisha malipo.'; end if;
 select * into v_tx from public.transactions where id=p_transaction_id for update;
 if not found then raise exception 'Muamala haujapatikana.'; end if;
 if v_tx.status='approved' then return jsonb_build_object('ok',true,'already_processed',true); end if;
 if v_tx.status<>'pending' then raise exception 'Muamala huu haupo kwenye foleni ya ukaguzi.'; end if;
 if v_tx.payment_provider is distinct from 'manual' or v_tx.proof_path is null then raise exception 'Uthibitisho wa malipo haujahifadhiwa kwenye mfumo salama.'; end if;
 if not exists(select 1 from storage.objects where bucket_id='payment-proofs' and name=v_tx.proof_path and split_part(name,'/',1)=v_tx.user_id::text) then raise exception 'Picha ya uthibitisho haipo au haimilikiwi na mtumiaji huyu.'; end if;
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
 elsif v_tx.type='admin_service' then
  select price into v_expected_price from public.services where name=v_tx.plan_name and is_active=true limit 1;
  if not found or v_expected_price is distinct from v_tx.amount then raise exception 'Huduma haipo au bei yake imebadilika. Kagua ombi kabla ya kuidhinisha.'; end if;
 else raise exception 'Aina hii ya malipo haiwezi kuidhinishwa na mfumo huu.'; end if;
 update public.transactions set status='approved',reviewed_by=v_admin,reviewed_at=now(),admin_note=nullif(p_admin_note,'') where id=v_tx.id;
 insert into public.notifications(user_id,title,message,type,link)
 values(v_tx.user_id,'Malipo yamekubaliwa',case when v_tx.type='deposit' then 'TZS '||to_char(v_tx.amount,'FM999,999,999,990')||' yameongezwa kwenye salio lako.' else 'Malipo yamethibitishwa na huduma yako imefunguliwa.' end,'payment_approved','/wallet');
 return jsonb_build_object('ok',true,'already_processed',false);
end; $$;
revoke all on function public.approve_manual_payment(uuid,text) from public,anon,authenticated;
grant execute on function public.approve_manual_payment(uuid,text) to authenticated;
