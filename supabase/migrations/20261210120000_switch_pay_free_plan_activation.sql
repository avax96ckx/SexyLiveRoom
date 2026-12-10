create or replace function public.activate_free_plan(p_plan_type text,p_plan_name text default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
 v_user uuid:=auth.uid();
 v_days integer;
 v_expiry timestamptz;
begin
 if v_user is null then raise exception 'Tafadhali ingia kwanza.'; end if;
 if not exists(select 1 from public.app_settings where key='feature_mode_services' and value in ('free','ads')) then
  raise exception 'Huduma hii haijawekwa kuwa bure na Admin.';
 end if;
 if exists(select 1 from public.user_profiles where id=v_user and (is_blocked=true or account_status in ('blocked','suspended'))) then
  raise exception 'Akaunti hii imezuiwa kutumia huduma.';
 end if;
 if p_plan_type='vip' then
  select duration_days into v_days from public.vip_plans where name=p_plan_name and is_active=true limit 1;
  if v_days is null then raise exception 'Mpango wa VIP haupatikani.'; end if;
  select vip_expires_at into v_expiry from public.user_profiles where id=v_user for update;
  if v_expiry is not null and v_expiry>now() then v_expiry:=v_expiry+make_interval(days=>v_days); else v_expiry:=now()+make_interval(days=>v_days); end if;
  update public.user_profiles set is_vip=true,vip_plan=p_plan_name,vip_expires_at=v_expiry,blue_tick=coalesce(blue_tick,'gold') where id=v_user;
 elsif p_plan_type='business' then
  update public.user_profiles set is_business=true,blue_tick=coalesce(blue_tick,'blue') where id=v_user;
 elsif p_plan_type='blue_tick' then
  update public.user_profiles set blue_tick='blue' where id=v_user;
 else
  raise exception 'Aina ya mpango haiwezi kuamilishwa bure.';
 end if;
 insert into public.transactions(user_id,amount,type,status,plan_name,description,payment_provider,payment_reference)
 values(v_user,0,p_plan_type,'approved',nullif(p_plan_name,''),'Huduma imewashwa bure kwa mpangilio wa Admin','admin_free','FREE-'||replace(gen_random_uuid()::text,'-',''));
 insert into public.notifications(user_id,title,message,type,link)
 values(v_user,'Huduma imefunguliwa bure','Admin amewasha huduma hii bila malipo. Furahia huduma ya Sexy Live Room.','service_unlocked','/services');
 return jsonb_build_object('ok',true,'plan_type',p_plan_type,'expires_at',v_expiry);
end; $$;
revoke all on function public.activate_free_plan(text,text) from public,anon;
grant execute on function public.activate_free_plan(text,text) to authenticated;