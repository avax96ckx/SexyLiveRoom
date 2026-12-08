-- Keep the service catalogue compatible with the existing admin and public service screens.
alter table public.vip_plans
  add column if not exists display_order integer not null default 0;

alter table public.services
  add column if not exists description text,
  add column if not exists action_link text,
  add column if not exists show_in_tiksexy boolean not null default false,
  add column if not exists image_url text,
  add column if not exists video_url text,
  add column if not exists thumbnail_url text,
  add column if not exists display_order integer not null default 0,
  add column if not exists is_pinned boolean not null default false,
  add column if not exists pinned_at timestamptz;