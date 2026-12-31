-- Events & Challenges for SexyLiveRoom
create table if not exists public.community_activities (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 2 and 120),
  description text,
  kind text not null check (kind in ('challenge','event')),
  category text,
  reward text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'draft' check (status in ('draft','published','completed','cancelled')),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint community_activities_valid_dates check (ends_at > starts_at)
);
create index if not exists community_activities_public_idx on public.community_activities(status, starts_at);
create table if not exists public.community_activity_participants (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.community_activities(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  unique(activity_id, user_id)
);
create index if not exists community_activity_participants_user_idx on public.community_activity_participants(user_id);
alter table public.community_activities enable row level security;
alter table public.community_activity_participants enable row level security;
drop policy if exists "Published activities readable" on public.community_activities;
create policy "Published activities readable" on public.community_activities for select to authenticated using (
  status = 'published' or created_by = auth.uid() or exists(select 1 from public.user_profiles p where p.id = auth.uid() and p.is_admin = true)
);
drop policy if exists "Admins manage activities" on public.community_activities;
create policy "Admins manage activities" on public.community_activities for all to authenticated using (
  exists(select 1 from public.user_profiles p where p.id = auth.uid() and p.is_admin = true)
) with check (
  exists(select 1 from public.user_profiles p where p.id = auth.uid() and p.is_admin = true)
);
drop policy if exists "Participants readable by self or activity owner" on public.community_activity_participants;
create policy "Participants readable by self or activity owner" on public.community_activity_participants for select to authenticated using (
  user_id = auth.uid() or exists(select 1 from public.community_activities a where a.id = activity_id and a.created_by = auth.uid()) or exists(select 1 from public.user_profiles p where p.id = auth.uid() and p.is_admin = true)
);
drop policy if exists "Users join published activities" on public.community_activity_participants;
create policy "Users join published activities" on public.community_activity_participants for insert to authenticated with check (
  user_id = auth.uid() and exists(select 1 from public.community_activities a where a.id = activity_id and a.status = 'published' and a.ends_at > now())
);
drop policy if exists "Users leave own activities" on public.community_activity_participants;
create policy "Users leave own activities" on public.community_activity_participants for delete to authenticated using (user_id = auth.uid());

-- Expose aggregate participation totals without exposing individual participant identities.
create or replace view public.community_activity_counts as
select activity_id, count(*)::integer as participant_count
from public.community_activity_participants
group by activity_id;
grant select on public.community_activity_counts to authenticated;
