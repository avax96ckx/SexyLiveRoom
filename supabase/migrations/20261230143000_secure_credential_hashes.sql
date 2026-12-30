-- Staged credential hardening for Sexy Live Room.
-- Adds bcrypt hashes and server-side verification while preserving legacy columns
-- temporarily so the current production frontend is not locked out.
-- Do NOT remove legacy plaintext columns until all frontend call sites use these RPCs.
begin;

create extension if not exists pgcrypto with schema extensions;

do $preflight$
declare missing_columns text;
begin
  select string_agg(required.table_name || '.' || required.column_name, ', ')
    into missing_columns
  from (values
    ('user_profiles', 'id'),
    ('user_profiles', 'app_passcode'),
    ('user_profiles', 'wallet_password'),
    ('user_profiles', 'is_admin')
  ) as required(table_name, column_name)
  where not exists (
    select 1 from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = required.table_name
      and c.column_name = required.column_name
  );
  if missing_columns is not null then
    raise exception 'Credential migration preflight failed; missing columns: %', missing_columns;
  end if;
end;
$preflight$;

alter table public.user_profiles
  add column if not exists app_passcode_hash text,
  add column if not exists wallet_password_hash text;

-- A user can set or replace their own App Lock PIN. NULL disables the PIN.
-- New credentials are stored only as bcrypt hashes; legacy plaintext values are
-- retained only for accounts not yet migrated through these RPCs.
create or replace function public.set_my_app_passcode(p_passcode text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_passcode is null then
    update public.user_profiles
      set app_passcode_hash = null, app_passcode = null
      where id = v_user_id;
    return jsonb_build_object('success', true, 'enabled', false);
  end if;
  if p_passcode !~ '^[0-9]{4,6}$' then
    raise exception 'App Lock PIN must contain 4 to 6 digits' using errcode = '22023';
  end if;
  update public.user_profiles
    set app_passcode_hash = crypt(p_passcode, gen_salt('bf', 12)),
        app_passcode = null
    where id = v_user_id;
  if not found then raise exception 'Profile not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('success', true, 'enabled', true);
end;
$$;

create or replace function public.verify_my_app_passcode(p_passcode text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare v_hash text; v_legacy text; v_user_id uuid := auth.uid();
begin
  if v_user_id is null or p_passcode is null or p_passcode !~ '^[0-9]{4,6}$' then
    return false;
  end if;
  select app_passcode_hash, app_passcode
    into v_hash, v_legacy
    from public.user_profiles where id = v_user_id;
  if v_hash is not null then
    return v_hash = crypt(p_passcode, v_hash);
  end if;
  -- Transitional fallback for accounts not yet migrated to a hash.
  return v_legacy is not null and v_legacy = p_passcode;
end;
$$;

create or replace function public.set_my_wallet_password(p_password text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_password is null or length(p_password) < 6 or length(p_password) > 128 then
    raise exception 'Wallet password must contain 6 to 128 characters' using errcode = '22023';
  end if;
  update public.user_profiles
    set wallet_password_hash = crypt(p_password, gen_salt('bf', 12)),
        wallet_password = null
    where id = v_user_id;
  if not found then raise exception 'Profile not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('success', true);
end;
$$;

create or replace function public.verify_my_wallet_password(p_password text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare v_hash text; v_legacy text; v_user_id uuid := auth.uid();
begin
  if v_user_id is null or p_password is null or length(p_password) > 128 then
    return false;
  end if;
  select wallet_password_hash, wallet_password
    into v_hash, v_legacy
    from public.user_profiles where id = v_user_id;
  if v_hash is not null then
    return v_hash = crypt(p_password, v_hash);
  end if;
  -- Transitional fallback for accounts not yet migrated to a hash.
  return v_legacy is not null and v_legacy = p_password;
end;
$$;

-- Existing Admins can reset another member's App Lock PIN. Authorization is
-- re-checked from the persisted profile, never trusted from client state.
create or replace function public.admin_set_member_app_passcode(
  p_user_id uuid,
  p_passcode text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare v_admin_id uuid := auth.uid();
begin
  if v_admin_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not exists (
    select 1 from public.user_profiles
    where id = v_admin_id and is_admin = true
  ) then
    raise exception 'Administrator permission required' using errcode = '42501';
  end if;
  if p_user_id is null or p_passcode is null or p_passcode !~ '^[0-9]{4,6} 'Invalid member or PIN' using errcode = '22023';
  end if;
  update public.user_profiles
    set app_passcode_hash = crypt(p_passcode, gen_salt('bf', 12)),
        app_passcode = null
    where id = p_user_id;
  if not found then raise exception 'Member profile not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('success', true);
end;
$$;

-- Status-only RPCs let the frontend detect whether credentials are enabled
-- without selecting or exposing legacy plaintext credential columns.
create or replace function public.get_my_app_passcode_status()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.user_profiles
    where id = auth.uid()
      and (app_passcode_hash is not null or app_passcode is not null)
  );
$$;

create or replace function public.get_my_wallet_password_status()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.user_profiles
    where id = auth.uid()
      and (wallet_password_hash is not null or wallet_password is not null)
  );
$$;

revoke all on function public.set_my_app_passcode(text) from public, anon;
revoke all on function public.verify_my_app_passcode(text) from public, anon;
revoke all on function public.set_my_wallet_password(text) from public, anon;
revoke all on function public.verify_my_wallet_password(text) from public, anon;
revoke all on function public.admin_set_member_app_passcode(uuid, text) from public, anon;
revoke all on function public.get_my_app_passcode_status() from public, anon;
revoke all on function public.get_my_wallet_password_status() from public, anon;

grant execute on function public.set_my_app_passcode(text) to authenticated;
grant execute on function public.verify_my_app_passcode(text) to authenticated;
grant execute on function public.set_my_wallet_password(text) to authenticated;
grant execute on function public.verify_my_wallet_password(text) to authenticated;
grant execute on function public.admin_set_member_app_passcode(uuid, text) to authenticated;
grant execute on function public.get_my_app_passcode_status() to authenticated;
grant execute on function public.get_my_wallet_password_status() to authenticated;

commit;
 then
    raise exception 'Invalid member or PIN' using errcode = '22023';
  end if;
  update public.user_profiles
    set app_passcode_hash = crypt(p_passcode, gen_salt('bf', 12)),
        app_passcode = null
    where id = p_user_id;
  if not found then raise exception 'Member profile not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('success', true);
end;
$$;

-- Status-only RPCs let the frontend detect whether credentials are enabled
-- without selecting or exposing legacy plaintext credential columns.
create or replace function public.get_my_app_passcode_status()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.user_profiles
    where id = auth.uid()
      and (app_passcode_hash is not null or app_passcode is not null)
  );
$$;

create or replace function public.get_my_wallet_password_status()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.user_profiles
    where id = auth.uid()
      and (wallet_password_hash is not null or wallet_password is not null)
  );
$$;

revoke all on function public.set_my_app_passcode(text) from public, anon;
revoke all on function public.verify_my_app_passcode(text) from public, anon;
revoke all on function public.set_my_wallet_password(text) from public, anon;
revoke all on function public.verify_my_wallet_password(text) from public, anon;
revoke all on function public.admin_set_member_app_passcode(uuid, text) from public, anon;
revoke all on function public.get_my_app_passcode_status() from public, anon;
revoke all on function public.get_my_wallet_password_status() from public, anon;

grant execute on function public.set_my_app_passcode(text) to authenticated;
grant execute on function public.verify_my_app_passcode(text) to authenticated;
grant execute on function public.set_my_wallet_password(text) to authenticated;
grant execute on function public.verify_my_wallet_password(text) to authenticated;
grant execute on function public.admin_set_member_app_passcode(uuid, text) to authenticated;
grant execute on function public.get_my_app_passcode_status() to authenticated;
grant execute on function public.get_my_wallet_password_status() to authenticated;

commit;
 then
    raise exception 'Invalid member or PIN' using errcode = '22023';
  end if;
  update public.user_profiles
    set app_passcode_hash = crypt(p_passcode, gen_salt('bf', 12)),
        app_passcode = null
    where id = p_user_id;
  if not found then raise exception 'Member profile not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('success', true);
end;
$$;

-- Status-only RPCs let the frontend detect whether credentials are enabled
-- without selecting or exposing legacy plaintext credential columns.
create or replace function public.get_my_app_passcode_status()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.user_profiles
    where id = auth.uid()
      and (app_passcode_hash is not null or app_passcode is not null)
  );
$$;

create or replace function public.get_my_wallet_password_status()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.user_profiles
    where id = auth.uid()
      and (wallet_password_hash is not null or wallet_password is not null)
  );
$$;

revoke all on function public.set_my_app_passcode(text) from public, anon;
revoke all on function public.verify_my_app_passcode(text) from public, anon;
revoke all on function public.set_my_wallet_password(text) from public, anon;
revoke all on function public.verify_my_wallet_password(text) from public, anon;
revoke all on function public.admin_set_member_app_passcode(uuid, text) from public, anon;
revoke all on function public.get_my_app_passcode_status() from public, anon;
revoke all on function public.get_my_wallet_password_status() from public, anon;

grant execute on function public.set_my_app_passcode(text) to authenticated;
grant execute on function public.verify_my_app_passcode(text) to authenticated;
grant execute on function public.set_my_wallet_password(text) to authenticated;
grant execute on function public.verify_my_wallet_password(text) to authenticated;
grant execute on function public.admin_set_member_app_passcode(uuid, text) to authenticated;
grant execute on function public.get_my_app_passcode_status() to authenticated;
grant execute on function public.get_my_wallet_password_status() to authenticated;

commit;
 then
    raise exception 'Invalid member or PIN' using errcode = '22023';
  end if;
  update public.user_profiles
    set app_passcode_hash = crypt(p_passcode, gen_salt('bf', 12)),
        app_passcode = null
    where id = p_user_id;
  if not found then raise exception 'Member profile not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('success', true);
end;
$$;

-- Status-only RPCs let the frontend detect whether credentials are enabled
-- without selecting or exposing legacy plaintext credential columns.
create or replace function public.get_my_app_passcode_status()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.user_profiles
    where id = auth.uid()
      and (app_passcode_hash is not null or app_passcode is not null)
  );
$$;

create or replace function public.get_my_wallet_password_status()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.user_profiles
    where id = auth.uid()
      and (wallet_password_hash is not null or wallet_password is not null)
  );
$$;

revoke all on function public.set_my_app_passcode(text) from public, anon;
revoke all on function public.verify_my_app_passcode(text) from public, anon;
revoke all on function public.set_my_wallet_password(text) from public, anon;
revoke all on function public.verify_my_wallet_password(text) from public, anon;
revoke all on function public.admin_set_member_app_passcode(uuid, text) from public, anon;
revoke all on function public.get_my_app_passcode_status() from public, anon;
revoke all on function public.get_my_wallet_password_status() from public, anon;

grant execute on function public.set_my_app_passcode(text) to authenticated;
grant execute on function public.verify_my_app_passcode(text) to authenticated;
grant execute on function public.set_my_wallet_password(text) to authenticated;
grant execute on function public.verify_my_wallet_password(text) to authenticated;
grant execute on function public.admin_set_member_app_passcode(uuid, text) to authenticated;
grant execute on function public.get_my_app_passcode_status() to authenticated;
grant execute on function public.get_my_wallet_password_status() to authenticated;

commit;
