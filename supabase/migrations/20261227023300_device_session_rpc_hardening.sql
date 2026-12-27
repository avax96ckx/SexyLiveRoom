-- Keep auth.sessions access in a non-exposed schema. Public RPC endpoints are invoker wrappers.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

alter function public.register_my_device(text,text,text,text,text) set schema private;
alter function public.list_my_devices() set schema private;
alter function public.remove_my_device(text) set schema private;
alter function public.set_my_device_blocked(text,boolean) set schema private;
alter function public.check_my_device_session() set schema private;

grant execute on function private.register_my_device(text,text,text,text,text) to authenticated;
grant execute on function private.list_my_devices() to authenticated;
grant execute on function private.remove_my_device(text) to authenticated;
grant execute on function private.set_my_device_blocked(text,boolean) to authenticated;
grant execute on function private.check_my_device_session() to authenticated;

create or replace function public.register_my_device(p_device_id text,p_device_name text,p_browser text,p_os text,p_device_type text)
returns jsonb language sql security invoker set search_path='' as $$ select private.register_my_device(p_device_id,p_device_name,p_browser,p_os,p_device_type); $$;
create or replace function public.list_my_devices()
returns jsonb language sql security invoker set search_path='' as $$ select private.list_my_devices(); $$;
create or replace function public.remove_my_device(p_device_id text)
returns jsonb language sql security invoker set search_path='' as $$ select private.remove_my_device(p_device_id); $$;
create or replace function public.set_my_device_blocked(p_device_id text,p_blocked boolean)
returns jsonb language sql security invoker set search_path='' as $$ select private.set_my_device_blocked(p_device_id,p_blocked); $$;
create or replace function public.check_my_device_session()
returns boolean language sql security invoker set search_path='' as $$ select private.check_my_device_session(); $$;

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
