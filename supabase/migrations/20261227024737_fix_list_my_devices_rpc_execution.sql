-- Restore the already-applied remote migration so local migration history matches Supabase.
-- The public RPC verifies authentication before calling the private implementation.
create or replace function public.list_my_devices()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  return private.list_my_devices();
end;
$function$;

revoke all on function public.list_my_devices() from public, anon;
grant execute on function public.list_my_devices() to authenticated, service_role;
