create table if not exists public.site_settings (
  id text primary key default 'global_config',
  active_home_theme text not null default 'classic_grid',
  theme_settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
insert into public.site_settings (id, active_home_theme, theme_settings)
values ('global_config', 'classic_grid', '{"accent_color":"#ec4899","show_live_badge":true}'::jsonb)
on conflict (id) do nothing;
alter table public.site_settings enable row level security;
drop policy if exists "Allow public read access to site_settings" on public.site_settings;
create policy "Allow public read access to site_settings" on public.site_settings for select to anon, authenticated using (true);
drop policy if exists "Allow authenticated users to update site_settings" on public.site_settings;
create policy "Allow authenticated users to update site_settings" on public.site_settings for update to authenticated
using (exists (select 1 from public.user_profiles up where up.id = (select auth.uid()) and up.is_admin is true))
with check (exists (select 1 from public.user_profiles up where up.id = (select auth.uid()) and up.is_admin is true));
drop policy if exists "Allow authenticated users to insert site_settings" on public.site_settings;
create policy "Allow authenticated users to insert site_settings" on public.site_settings for insert to authenticated
with check (exists (select 1 from public.user_profiles up where up.id = (select auth.uid()) and up.is_admin is true));
grant select on public.site_settings to anon, authenticated;
grant update, insert on public.site_settings to authenticated;
create or replace function public.update_site_settings_timestamp()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = pg_catalog.now(); return new; end;
$$;
drop trigger if exists trigger_update_site_settings_timestamp on public.site_settings;
create trigger trigger_update_site_settings_timestamp before update on public.site_settings
for each row execute function public.update_site_settings_timestamp();