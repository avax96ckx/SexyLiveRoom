-- WhatsApp-Web-style QR login sessions.
-- The raw session_token is returned only once to the desktop browser; only its SHA-256 hash is stored.
create extension if not exists pgcrypto;

create table if not exists public.qr_login_sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  user_id uuid references auth.users(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'authenticated', 'expired')),
  expires_at timestamptz not null default (now() + interval '2 minutes'),
  created_at timestamptz not null default now(),
  authenticated_at timestamptz,
  consumed_at timestamptz
);

create index if not exists qr_login_sessions_expiry_idx
  on public.qr_login_sessions (expires_at);
create index if not exists qr_login_sessions_user_idx
  on public.qr_login_sessions (user_id, created_at desc);

alter table public.qr_login_sessions enable row level security;
revoke all on public.qr_login_sessions from anon, authenticated;
grant all on public.qr_login_sessions to service_role;

-- Desktop: create a fresh random session. No login is required to create a pending QR.
create or replace function public.create_qr_login_session()
returns table(session_token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_token text;
  v_expires timestamptz;
begin
  v_token := encode(gen_random_bytes(32), 'hex');
  v_expires := now() + interval '2 minutes';

  insert into public.qr_login_sessions(token_hash, expires_at)
  values (encode(digest(v_token, 'sha256'), 'hex'), v_expires);

  return query select v_token, v_expires;
end;
$$;

-- Phone: only an already-authenticated Supabase user can approve a pending QR.
-- The conditional UPDATE makes approval single-use and race-safe.
create or replace function public.approve_qr_login_session(p_session_token text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_user_id uuid := auth.uid();
  v_rows integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_session_token is null or p_session_token !~ '^[a-f0-9]{64}$' then
    return false;
  end if;

  update public.qr_login_sessions
     set user_id = v_user_id,
         status = 'authenticated',
         authenticated_at = now()
   where token_hash = encode(digest(p_session_token, 'sha256'), 'hex')
     and status = 'pending'
     and consumed_at is null
     and expires_at > now();

  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

-- Desktop: poll with the secret token printed in its QR.
create or replace function public.get_qr_login_session(p_session_token text)
returns table(status text, expires_at timestamptz)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hash text;
begin
  if p_session_token is null or p_session_token !~ '^[a-f0-9]{64}$' then
    return;
  end if;
  v_hash := encode(digest(p_session_token, 'sha256'), 'hex');

  update public.qr_login_sessions
     set status = 'expired'
   where token_hash = v_hash
     and status = 'pending'
     and expires_at <= now();

  return query
    select q.status, q.expires_at
      from public.qr_login_sessions q
     where q.token_hash = v_hash
     limit 1;
end;
$$;

-- Edge Function only: atomically consume an approved session once before issuing a login OTP.
create or replace function public.consume_qr_login_session(p_session_token text)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_user_id uuid;
begin
  if p_session_token is null or p_session_token !~ '^[a-f0-9]{64}$' then
    return null;
  end if;

  update public.qr_login_sessions
     set consumed_at = now()
   where token_hash = encode(digest(p_session_token, 'sha256'), 'hex')
     and status = 'authenticated'
     and consumed_at is null
     and expires_at > now()
  returning user_id into v_user_id;

  return v_user_id;
end;
$$;

revoke all on function public.create_qr_login_session() from public;
revoke all on function public.approve_qr_login_session(text) from public;
revoke all on function public.get_qr_login_session(text) from public;
revoke all on function public.consume_qr_login_session(text) from public;

grant execute on function public.create_qr_login_session() to anon, authenticated;
grant execute on function public.approve_qr_login_session(text) to authenticated;
grant execute on function public.get_qr_login_session(text) to anon, authenticated;
grant execute on function public.consume_qr_login_session(text) to service_role;

-- Refresh PostgREST's function cache after this migration is executed.
notify pgrst, 'reload schema';
