-- Telegram-style account device/session management.
-- Only authenticated users can call the narrowly scoped RPCs; all operations are bound to auth.uid().
create table if not exists public.device_sessions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 device_id text not null, session_id uuid unique, device_fingerprint text,
 device_name text not null default 'Kifaa kisichotambulika',
 browser text not null default 'Browser', os text not null default 'Unknown',
 device_type text not null default 'unknown', user_agent text, ip_address inet,
 first_seen timestamptz not null default now(), last_seen timestamptz not null default now(),
 is_blocked boolean not null default false, blocked_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(user_id, device_id)
);
create index if not exists device_sessions_user_last_seen_idx on public.device_sessions(user_id,last_seen desc);
alter table public.device_sessions enable row level security;
drop policy if exists "Users can read their own devices" on public.device_sessions;
create policy "Users can read their own devices" on public.device_sessions for select to authenticated using ((select auth.uid())=user_id);
revoke all on public.device_sessions from anon,authenticated;
grant select on public.device_sessions to authenticated;

create or replace function public.register_my_device(p_device_id text,p_device_name text,p_browser text,p_os text,p_device_type text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_session_id uuid:=nullif(auth.jwt()->>'session_id','')::uuid; v_ua text; v_ip inet; v_fingerprint text;
begin
 if v_uid is null or v_session_id is null then return jsonb_build_object('allowed',false,'reason','no_session'); end if;
 if p_device_id is null or length(p_device_id)<12 or length(p_device_id)>120 then return jsonb_build_object('allowed',false,'reason','invalid_device'); end if;
 select s.user_agent,s.ip into v_ua,v_ip from auth.sessions s where s.id=v_session_id and s.user_id=v_uid;
 if not found then return jsonb_build_object('allowed',false,'reason','session_revoked'); end if;
 v_fingerprint:=case when coalesce(v_ua,'')='' then null else md5(v_ua) end;
 if exists(select 1 from public.device_sessions d where d.user_id=v_uid and d.is_blocked and
   (d.device_id=p_device_id or (d.device_id like 'legacy:%' and v_fingerprint is not null and d.device_fingerprint=v_fingerprint))) then
   delete from auth.sessions where id=v_session_id and user_id=v_uid;
   return jsonb_build_object('allowed',false,'reason','device_blocked');
 end if;
 insert into public.device_sessions(user_id,device_id,session_id,device_fingerprint,device_name,browser,os,device_type,user_agent,ip_address,last_seen,is_blocked,blocked_at,updated_at)
 values(v_uid,p_device_id,v_session_id,v_fingerprint,coalesce(nullif(p_device_name,''),'Kifaa kisichotambulika'),
 coalesce(nullif(p_browser,''),'Browser'),coalesce(nullif(p_os,''),'Unknown'),coalesce(nullif(p_device_type,''),'unknown'),v_ua,v_ip,now(),false,null,now())
 on conflict(user_id,device_id) do update set session_id=excluded.session_id,device_fingerprint=excluded.device_fingerprint,
 device_name=excluded.device_name,browser=excluded.browser,os=excluded.os,device_type=excluded.device_type,
 user_agent=excluded.user_agent,ip_address=excluded.ip_address,last_seen=now(),is_blocked=false,blocked_at=null,updated_at=now();
 return jsonb_build_object('allowed',true,'device_id',p_device_id,'session_id',v_session_id);
end; $$;

create or replace function public.list_my_devices()
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_current uuid:=nullif(auth.jwt()->>'session_id','')::uuid; v_result jsonb;
begin
 if v_uid is null then raise exception 'Not authenticated'; end if;
 update public.device_sessions d set last_seen=now(),updated_at=now() where d.user_id=v_uid and d.session_id=v_current and not d.is_blocked;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.last_seen desc),'[]'::jsonb) into v_result from (
  select coalesce(d.device_id,'legacy:'||s.id::text) device_id,s.id::text session_id,
   coalesce(d.device_name,'Kifaa kilichoingia awali') device_name,coalesce(d.browser,'Browser haijatambuliwa') browser,
   coalesce(d.os,'Mfumo haujatambuliwa') os,coalesce(d.device_type,'unknown') device_type,
   coalesce(d.ip_address::text,s.ip::text) ip_address,coalesce(d.first_seen,s.created_at) first_seen,
   greatest(coalesce(d.last_seen,s.updated_at),coalesce(s.refreshed_at::timestamptz,s.updated_at)) last_seen,
   (s.id=v_current) is_current,false is_blocked,s.user_agent
  from auth.sessions s left join public.device_sessions d on d.user_id=s.user_id and d.session_id=s.id
  where s.user_id=v_uid and coalesce(d.is_blocked,false)=false
  union all
  select d.device_id,null::text session_id,d.device_name,d.browser,d.os,d.device_type,d.ip_address::text,
   d.first_seen,d.last_seen,false is_current,true is_blocked,d.user_agent
  from public.device_sessions d where d.user_id=v_uid and d.is_blocked and d.session_id is null
 ) x;
 return v_result;
end; $$;

create or replace function public.remove_my_device(p_device_id text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_session uuid; v_current uuid:=nullif(auth.jwt()->>'session_id','')::uuid; v_was_current boolean:=false;
begin
 if v_uid is null then raise exception 'Not authenticated'; end if;
 select d.session_id into v_session from public.device_sessions d where d.user_id=v_uid and d.device_id=p_device_id;
 if v_session is null and p_device_id like 'legacy:%' then v_session:=substring(p_device_id from 8)::uuid; end if;
 if v_session is not null then v_was_current:=v_session=v_current; delete from auth.sessions where id=v_session and user_id=v_uid; end if;
 delete from public.device_sessions where user_id=v_uid and device_id=p_device_id;
 return jsonb_build_object('removed',true,'was_current',v_was_current);
end; $$;

create or replace function public.set_my_device_blocked(p_device_id text,p_blocked boolean)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_session uuid; v_ua text; v_ip inet;
begin
 if v_uid is null then raise exception 'Not authenticated'; end if;
 select d.session_id into v_session from public.device_sessions d where d.user_id=v_uid and d.device_id=p_device_id;
 if v_session is null and p_device_id like 'legacy:%' then v_session:=substring(p_device_id from 8)::uuid; end if;
 if p_blocked then
  if v_session is not null then
   select s.user_agent,s.ip into v_ua,v_ip from auth.sessions s where s.id=v_session and s.user_id=v_uid;
   if not found then v_session:=null; end if;
  end if;
  if not exists(select 1 from public.device_sessions d where d.user_id=v_uid and d.device_id=p_device_id) then
   insert into public.device_sessions(user_id,device_id,session_id,device_fingerprint,device_name,browser,os,device_type,user_agent,ip_address,is_blocked,blocked_at,last_seen)
   values(v_uid,p_device_id,null,case when coalesce(v_ua,'')='' then null else md5(v_ua) end,
    'Kifaa kilichozuiwa','Browser haijatambuliwa','Unknown','unknown',v_ua,v_ip,true,now(),now());
  else
   update public.device_sessions d set session_id=null,is_blocked=true,blocked_at=now(),last_seen=now(),updated_at=now(),
    device_fingerprint=coalesce(case when coalesce(v_ua,'')='' then null else md5(v_ua) end,d.device_fingerprint),
    user_agent=coalesce(v_ua,d.user_agent),ip_address=coalesce(v_ip,d.ip_address)
   where d.user_id=v_uid and d.device_id=p_device_id;
  end if;
  if v_session is not null then delete from auth.sessions where id=v_session and user_id=v_uid; end if;
  return jsonb_build_object('blocked',true,'session_revoked',v_session is not null);
 else
  update public.device_sessions d set is_blocked=false,blocked_at=null,updated_at=now() where d.user_id=v_uid and d.device_id=p_device_id;
  return jsonb_build_object('blocked',false,'unblocked',found);
 end if;
end; $$;

create or replace function public.check_my_device_session()
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_session uuid:=nullif(auth.jwt()->>'session_id','')::uuid;
begin
 if v_uid is null or v_session is null then return false; end if;
 return exists(select 1 from auth.sessions s where s.id=v_session and s.user_id=v_uid
  and not exists(select 1 from public.device_sessions d where d.user_id=v_uid and d.session_id=v_session and d.is_blocked));
end; $$;

revoke all on function public.register_my_device(text,text,text,text,text) from public,anon;
revoke all on function public.list_my_devices() from public,anon;
revoke all on function public.remove_my_device(text) from public,anon;
revoke all on function public.set_my_device_blocked(text,boolean) from public,anon;
revoke all on function public.check_my_device_session() from public,anon;
grant execute on function public.register_my_device(text,text,text,text,text) to authenticated;
grant execute on function public.list_my_devices() to authenticated;
grant execute on function public.remove_my_device(text) to authenticated;
grant execute on function public.set_my_device_blocked(text,boolean) to authenticated;
grant execute on function public.check_my_device_session() to authenticated;
