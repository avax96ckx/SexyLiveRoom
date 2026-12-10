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
 if p_proof_path is null or split_part(p_proof_path,'/',1)<>v_user::text then raise exception 'Picha ya uthibitisho haipo au si yako.'; end if;
 if not exists(select 1 from storage.objects where bucket_id='payment-proofs' and name=p_proof_path) then raise exception 'Picha ya uthibitisho haijapakiwa.'; end if;
 insert into public.transactions(user_id,amount,type,status,plan_name,description,payment_provider,payment_reference,payment_method,sender_provider,sender_name,sender_reference,proof_path)
 values(v_user,p_amount,p_type,'pending',nullif(p_plan_name,''),coalesce(nullif(p_description,''),'Ombi la kuongeza salio'),'manual','MAN-'||replace(gen_random_uuid()::text,'-',''),p_payment_method,nullif(p_sender_provider,''),nullif(p_sender_name,''),nullif(p_sender_reference,''),p_proof_path)
 returning id into v_id;
 insert into public.notifications(user_id,title,message,type,link) values(v_user,'Ombi la malipo limepokelewa','Uthibitisho wako umetumwa kwa Admin. Salio au huduma itafunguliwa baada ya ukaguzi.','payment_pending','/wallet');
 return v_id;
end; $$;
revoke all on function public.create_manual_payment_request(numeric,text,text,text,text,text,text,text,text) from public,anon;
grant execute on function public.create_manual_payment_request(numeric,text,text,text,text,text,text,text,text) to authenticated;