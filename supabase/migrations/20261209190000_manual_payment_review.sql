-- Manual bank/mobile-money payment proof workflow.
alter table public.transactions
  add column if not exists payment_method text,
  add column if not exists sender_provider text,
  add column if not exists sender_name text,
  add column if not exists sender_reference text,
  add column if not exists proof_path text,
  add column if not exists reviewed_by uuid references auth.users(id),
  add column if not exists reviewed_at timestamptz,
  add column if not exists admin_note text;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('payment-proofs','payment-proofs',false,8388608,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false,file_size_limit=8388608,allowed_mime_types=array['image/jpeg','image/png','image/webp'];

drop policy if exists "payment proof owner upload" on storage.objects;
create policy "payment proof owner upload" on storage.objects for insert to authenticated
with check (bucket_id='payment-proofs' and split_part(name,'/',1)=(select auth.uid())::text);
drop policy if exists "payment proof owner or admin read" on storage.objects;
create policy "payment proof owner or admin read" on storage.objects for select to authenticated
using (bucket_id='payment-proofs' and (
  split_part(name,'/',1)=(select auth.uid())::text
  or exists(select 1 from public.user_profiles p where p.id=(select auth.uid()) and p.is_admin=true)
));

drop policy if exists "Admins can read all transactions" on public.transactions;
create policy "Admins can read all transactions" on public.transactions for select to authenticated
using (exists(select 1 from public.user_profiles p where p.id=(select auth.uid()) and p.is_admin=true));

drop policy if exists "Admins can manage app settings" on public.app_settings;
create policy "Admins can manage app settings" on public.app_settings for all to authenticated
using (exists(select 1 from public.user_profiles p where p.id=(select auth.uid()) and p.is_admin=true))
with check (exists(select 1 from public.user_profiles p where p.id=(select auth.uid()) and p.is_admin=true));

drop policy if exists "Authenticated users can read payment instructions" on public.app_settings;
create policy "Authenticated users can read payment instructions" on public.app_settings for select to authenticated
using (key=any(array['payment_network','payment_number','payment_name','payment_mobile_network','payment_mobile_number','payment_mobile_name','payment_bank_name','payment_bank_account','payment_bank_account_name','payment_bank_branch','payment_instructions']));

create or replace function public.create_manual_payment_request(
 p_amount numeric,p_type text,p_plan_name text,p_description text,p_proof_path text,
 p_payment_method text,p_sender_provider text,p_sender_name text,p_sender_reference text
) returns uuid language plpgsql security definer set search_path=public,storage,pg_temp as $$
declare v_user uuid:=auth.uid(); v_id uuid;
begin
 if v_user is null then raise exception 'Tafadhali ingia kwanza.'; end if;
 if p_amount is null or p_amount<=0 or p_amount>100000000 then raise exception 'Kiasi cha malipo si sahihi.'; end if;
 if p_type not in ('deposit','vip','business','blue_tick') then raise exception 'Aina ya malipo hairuhusiwi.'; end if;
 if p_type='vip' and not exists(select 1 from public.vip_plans where name=p_plan_name and is_active=true and price=p_amount) then raise exception 'Bei au kifurushi cha VIP si sahihi.'; end if;
 if p_type='business' and not exists(select 1 from public.app_settings where key='business_price_monthly' and value ~ '^[0-9]+([.][0-9]+)?$' and value::numeric=p_amount) then raise exception 'Bei ya Business Account si sahihi.'; end if;
 if p_type='blue_tick' and not exists(select 1 from public.app_settings where key='blue_tick_price' and value ~ '^[0-9]+([.][0-9]+)?$' and value::numeric=p_amount) then raise exception 'Bei ya Blue Tick si sahihi.'; end if;
 if p_payment_method not in ('mobile_money','bank') then raise exception 'Chagua njia sahihi ya malipo.'; end if;
 if p_proof_path is null or split_part(p_proof_path,'/',1)<>v_user::text then raise exception 'Picha ya uthibitisho haipo au si yako.'; end if;
 if not exists(select 1 from storage.objects where bucket_id='payment-proofs' and name=p_proof_path) then raise exception 'Picha ya uthibitisho haijapakiwa.'; end if;
 insert into public.transactions(user_id,amount,type,status,plan_name,description,payment_provider,payment_reference,payment_method,sender_provider,sender_name,sender_reference,proof_path)
 values(v_user,p_amount,p_type,'pending',nullif(p_plan_name,''),coalesce(nullif(p_description,''),'Ombi la kuongeza salio'),'manual','MAN-'||replace(gen_random_uuid()::text,'-',''),p_payment_method,nullif(p_sender_provider,''),nullif(p_sender_name,''),nullif(p_sender_reference,''),p_proof_path)
 returning id into v_id;
 insert into public.notifications(user_id,title,message,type,link) values(v_user,'Ombi la malipo limepokelewa','Uthibitisho wako umetumwa kwa Admin. Salio litaongezwa baada ya ukaguzi.','payment_pending','/wallet');
 return v_id;
end; $$;
revoke all on function public.create_manual_payment_request(numeric,text,text,text,text,text,text,text,text) from public,anon;
grant execute on function public.create_manual_payment_request(numeric,text,text,text,text,text,text,text,text) to authenticated;

create or replace function public.approve_manual_payment(p_transaction_id uuid,p_admin_note text default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_admin uuid:=auth.uid(); v_tx public.transactions%rowtype; v_days integer; v_expiry timestamptz;
begin
 if v_admin is null or not exists(select 1 from public.user_profiles where id=v_admin and is_admin=true) then raise exception 'Huna ruhusa ya kuthibitisha malipo.'; end if;
 select * into v_tx from public.transactions where id=p_transaction_id for update;
 if not found then raise exception 'Muamala haujapatikana.'; end if;
 if v_tx.status='approved' then return jsonb_build_object('ok',true,'already_processed',true); end if;
 if v_tx.status<>'pending' then raise exception 'Muamala huu haupo kwenye foleni ya ukaguzi.'; end if;
 if v_tx.type='deposit' then
  update public.user_profiles set balance=coalesce(balance,0)+v_tx.amount where id=v_tx.user_id;
 elsif v_tx.type='vip' then
  select duration_days into v_days from public.vip_plans where name=v_tx.plan_name and is_active=true limit 1;
  select vip_expires_at into v_expiry from public.user_profiles where id=v_tx.user_id for update;
  v_days:=coalesce(v_days,30);
  if v_expiry is not null and v_expiry>now() then v_expiry:=v_expiry+make_interval(days=>v_days); else v_expiry:=now()+make_interval(days=>v_days); end if;
  update public.user_profiles set is_vip=true,vip_plan=v_tx.plan_name,vip_expires_at=v_expiry,blue_tick=coalesce(blue_tick,'gold') where id=v_tx.user_id;
 elsif v_tx.type='business' then
  update public.user_profiles set is_business=true,blue_tick=coalesce(blue_tick,'blue') where id=v_tx.user_id;
 elsif v_tx.type='blue_tick' then
  update public.user_profiles set blue_tick='blue' where id=v_tx.user_id;
 else raise exception 'Aina hii ya huduma haiwezi kufunguliwa na mfumo huu.'; end if;
 update public.transactions set status='approved',reviewed_by=v_admin,reviewed_at=now(),admin_note=nullif(p_admin_note,'') where id=v_tx.id;
 insert into public.notifications(user_id,title,message,type,link)
 values(v_tx.user_id,'Malipo yamekubaliwa',case when v_tx.type='deposit' then 'TZS '||to_char(v_tx.amount,'FM999,999,999,990')||' yameongezwa kwenye salio lako.' else 'Malipo yamethibitishwa na huduma yako imefunguliwa.' end,'payment_approved','/wallet');
 return jsonb_build_object('ok',true,'already_processed',false);
end; $$;
revoke all on function public.approve_manual_payment(uuid,text) from public,anon,authenticated;
grant execute on function public.approve_manual_payment(uuid,text) to authenticated;

create or replace function public.reject_manual_payment(p_transaction_id uuid,p_admin_note text default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_admin uuid:=auth.uid(); v_tx public.transactions%rowtype;
begin
 if v_admin is null or not exists(select 1 from public.user_profiles where id=v_admin and is_admin=true) then raise exception 'Huna ruhusa ya kukataa malipo.'; end if;
 select * into v_tx from public.transactions where id=p_transaction_id for update;
 if not found then raise exception 'Muamala haujapatikana.'; end if;
 if v_tx.status<>'pending' then raise exception 'Muamala huu tayari umeshashughulikiwa.'; end if;
 update public.transactions set status='rejected',reviewed_by=v_admin,reviewed_at=now(),admin_note=nullif(p_admin_note,'') where id=v_tx.id;
 insert into public.notifications(user_id,title,message,type,link)
 values(v_tx.user_id,'Malipo yamekataliwa',coalesce(nullif(p_admin_note,''),'Uthibitisho wa malipo haujakubaliwa. Wasiliana na Admin kwa msaada.'),'payment_rejected','/wallet');
 return jsonb_build_object('ok',true);
end; $$;
revoke all on function public.reject_manual_payment(uuid,text) from public,anon;
grant execute on function public.reject_manual_payment(uuid,text) to authenticated;
