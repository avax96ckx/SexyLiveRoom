-- Atomically charge the wallet for an active admin service.
create or replace function public.purchase_admin_service_with_wallet(p_service_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
 v_user uuid:=auth.uid(); v_service public.services%rowtype; v_balance numeric;
begin
 if v_user is null then raise exception 'Tafadhali ingia kwanza.'; end if;
 select * into v_service from public.services where id=p_service_id and is_active=true for update;
 if not found then raise exception 'Huduma haipatikani kwa sasa.'; end if;
 if v_service.price is null or v_service.price<0 then raise exception 'Bei ya huduma si sahihi.'; end if;
 select balance into v_balance from public.user_profiles where id=v_user for update;
 if not found then raise exception 'Akaunti yako haijakamilika.'; end if;
 if coalesce(v_balance,0)<v_service.price then raise exception 'Salio halitoshi. Ongeza pesa kwenye Wallet.'; end if;
 update public.user_profiles set balance=coalesce(balance,0)-v_service.price where id=v_user;
 insert into public.transactions(user_id,amount,type,status,plan_name,description,payment_provider)
 values(v_user,v_service.price,'admin_service','approved',v_service.name,'Huduma: '||v_service.name,'wallet');
 insert into public.notifications(user_id,title,message,type,link)
 values(v_user,'Huduma imelipiwa','Umefanikiwa kulipa TZS '||to_char(v_service.price,'FM999,999,999,990')||' kwa huduma: '||v_service.name,'payment_approved','/services');
 insert into public.notifications(user_id,title,message,type,link)
 select id,'Huduma imelipiwa',(select username from public.user_profiles where id=v_user)||' amelipa TZS '||to_char(v_service.price,'FM999,999,999,990')||' kwa huduma: '||v_service.name,'payment_request','/admin'
 from public.user_profiles where is_admin=true;
 return jsonb_build_object('ok',true,'service_name',v_service.name,'amount',v_service.price,'action_link',v_service.action_link);
end; $$;
revoke all on function public.purchase_admin_service_with_wallet(uuid) from public,anon;
grant execute on function public.purchase_admin_service_with_wallet(uuid) to authenticated;
