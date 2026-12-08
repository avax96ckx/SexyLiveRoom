-- Core schema required by SEXY LIVE ROOM account, wallet and mobile-money payment flows.
-- Safe to run on an empty project; existing tables are preserved.

create extension if not exists pgcrypto;

create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique,
  avatar_url text,
  balance numeric(14,2) not null default 0,
  live_balance numeric(14,2) not null default 0,
  gift_balance numeric(14,2) not null default 0,
  is_vip boolean not null default false,
  vip_plan text,
  vip_expires_at timestamptz,
  blue_tick text,
  is_business boolean not null default false,
  is_admin boolean not null default false,
  auto_reply text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  amount numeric(14,2) not null check (amount >= 0),
  type text not null,
  status text not null default 'pending',
  plan_name text,
  description text,
  screenshot_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  title text not null,
  message text not null,
  type text,
  link text,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.vip_plans (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  price numeric(14,2) not null check (price >= 0),
  duration_days integer not null default 30 check (duration_days > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.app_settings (
  key text primary key,
  value text,
  updated_at timestamptz not null default now()
);

create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  type text not null default 'admin_service',
  price numeric(14,2) not null default 0 check (price >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (name, type)
);

create index if not exists transactions_user_created_idx
  on public.transactions (user_id, created_at desc);
create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);
create index if not exists transactions_status_idx
  on public.transactions (status);

alter table public.user_profiles enable row level security;
alter table public.transactions enable row level security;
alter table public.notifications enable row level security;
alter table public.vip_plans enable row level security;
alter table public.app_settings enable row level security;
alter table public.services enable row level security;

drop policy if exists "Users can read their own profile" on public.user_profiles;
create policy "Users can read their own profile"
  on public.user_profiles for select to authenticated
  using (id = auth.uid());

drop policy if exists "Users can read their own transactions" on public.transactions;
create policy "Users can read their own transactions"
  on public.transactions for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can read their own notifications" on public.notifications;
create policy "Users can read their own notifications"
  on public.notifications for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Authenticated users can read active VIP plans" on public.vip_plans;
create policy "Authenticated users can read active VIP plans"
  on public.vip_plans for select to authenticated
  using (is_active = true);

drop policy if exists "Authenticated users can read public app settings" on public.app_settings;
create policy "Authenticated users can read public app settings"
  on public.app_settings for select to authenticated
  using (key in ('business_price_monthly', 'blue_tick_price'));

drop policy if exists "Authenticated users can read active services" on public.services;
create policy "Authenticated users can read active services"
  on public.services for select to authenticated
  using (is_active = true);

grant select on public.user_profiles, public.transactions, public.notifications,
  public.vip_plans, public.app_settings, public.services to authenticated;
grant all on public.user_profiles, public.transactions, public.notifications,
  public.vip_plans, public.app_settings, public.services to service_role;

create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.user_profiles (id, username)
  values (
    new.id,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'username', ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'member_' || left(new.id::text, 8)
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute procedure public.handle_new_user_profile();
