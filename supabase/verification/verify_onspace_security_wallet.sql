-- READ-ONLY post-migration verification for the OnSpace production database.
-- Run only after both migrations have been applied to the confirmed OnSpace DB:
--   psql "$ONSPACE_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/verification/verify_onspace_security_wallet.sql
-- This script does not alter tables, balances, credentials, or permissions.

do $verify$
declare
  v_signature text;
  v_proc regprocedure;
  v_is_definer boolean;
  v_anon_exec boolean;
  v_public_exec boolean;
  v_auth_exec boolean;
  v_expected text[] := array[
    'public.transfer_live_wallet(numeric,text)',
    'public.transfer_gift_wallet_to_main(numeric)',
    'public.send_live_wallet_to_member(uuid,numeric)',
    'public.send_gift_wallet_to_member(uuid,numeric)',
    'public.set_my_app_passcode(text)',
    'public.verify_my_app_passcode(text)',
    'public.set_my_wallet_password(text)',
    'public.verify_my_wallet_password(text)',
    'public.admin_set_member_app_passcode(uuid,text)',
    'public.get_my_app_passcode_status()',
    'public.get_my_wallet_password_status()'
  ];
begin
  if not exists (
    select 1
    from pg_extension e
    join pg_namespace n on n.oid = e.extnamespace
    where e.extname = 'pgcrypto' and n.nspname in ('extensions', 'public')
  ) then
    raise exception 'Verification failed: pgcrypto is not installed in schema extensions';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'user_profiles'
      and column_name = 'app_passcode_hash'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'user_profiles'
      and column_name = 'wallet_password_hash'
  ) then
    raise exception 'Verification failed: credential hash columns are missing';
  end if;

  foreach v_signature in array v_expected loop
    v_proc := to_regprocedure(v_signature);
    if v_proc is null then
      raise exception 'Verification failed: missing function %', v_signature;
    end if;

    select p.prosecdef,
      has_function_privilege('authenticated', p.oid, 'EXECUTE'),
      has_function_privilege('anon', p.oid, 'EXECUTE'),
      exists (
        select 1
        from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        where a.grantee = 0 and a.privilege_type = 'EXECUTE'
      )
    into v_is_definer, v_auth_exec, v_anon_exec, v_public_exec
    from pg_proc p
    where p.oid = v_proc;

    if not v_is_definer then
      raise exception 'Verification failed: % is not SECURITY DEFINER', v_signature;
    end if;
    if not v_auth_exec then
      raise exception 'Verification failed: authenticated cannot execute %', v_signature;
    end if;
    if v_anon_exec or v_public_exec then
      raise exception 'Verification failed: anonymous/public EXECUTE remains on %', v_signature;
    end if;
  end loop;

  raise notice 'PASS: pgcrypto extension (public or extensions schema) and credential hash columns exist.';
  raise notice 'PASS: all 11 wallet/credential RPCs exist, are SECURITY DEFINER, and are executable only by authenticated users.';
  raise notice 'PASS: read-only verification completed; no application data was changed.';
end;
$verify$;
