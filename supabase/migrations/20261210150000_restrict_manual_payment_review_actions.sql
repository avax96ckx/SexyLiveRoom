-- Only manual proof transactions can be rejected by Admin; provider payments await signed provider confirmation.
create or replace function public.reject_manual_payment(p_transaction_id uuid,p_admin_note text default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_admin uuid:=auth.uid(); v_tx public.transactions%rowtype;
begin
 if v_admin is null or not exists(select 1 from public.user_profiles where id=v_admin and is_admin=true) then raise exception 'Huna ruhusa ya kukataa malipo.'; end if;
 select * into v_tx from public.transactions where id=p_transaction_id for update;
 if not found then raise exception 'Muamala haujapatikana.'; end if;
 if v_tx.status<>'pending' then raise exception 'Muamala huu tayari umeshashughulikiwa.'; end if;
 if v_tx.payment_provider is distinct from 'manual' or v_tx.proof_path is null then
  raise exception 'Muamala huu hauko kwenye ukaguzi wa malipo ya mkono. Hali yake inadhibitiwa na mtoa huduma wa malipo.';
 end if;
 update public.transactions set status='rejected',reviewed_by=v_admin,reviewed_at=now(),admin_note=nullif(p_admin_note,'') where id=v_tx.id;
 insert into public.notifications(user_id,title,message,type,link)
 values(v_tx.user_id,'Malipo yamekataliwa',coalesce(nullif(p_admin_note,''),'Uthibitisho wa malipo haujakubaliwa. Wasiliana na Admin kwa msaada.'),'payment_rejected','/wallet');
 return jsonb_build_object('ok',true);
end; $$;
revoke all on function public.reject_manual_payment(uuid,text) from public,anon;
grant execute on function public.reject_manual_payment(uuid,text) to authenticated;
