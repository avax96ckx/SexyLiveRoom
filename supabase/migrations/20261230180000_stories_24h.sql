-- Stories: 24-hour media, viewers, replies, and admin moderation.
-- This migration is prepared for the production OnSpace database but is NOT
-- executed automatically by GitHub/Vercel. Apply only to the verified backend.

create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  media_url text not null,
  media_type text not null check (media_type in ('image', 'video')),
  caption text,
  status text not null default 'active' check (status in ('active', 'hidden', 'removed')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  constraint stories_expiry_window check (expires_at > created_at and expires_at <= created_at + interval '24 hours 5 minutes')
);

create table if not exists public.story_views (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories(id) on delete cascade,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  unique (story_id, viewer_id)
);

create table if not exists public.story_replies (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  message text not null check (char_length(trim(message)) between 1 and 1000),
  created_at timestamptz not null default now()
);

create index if not exists stories_active_expiry_idx
  on public.stories (expires_at desc, created_at desc) where status = 'active';
create index if not exists stories_user_created_idx
  on public.stories (user_id, created_at desc);
create index if not exists story_views_story_idx
  on public.story_views (story_id, viewed_at desc);
create index if not exists story_replies_story_idx
  on public.story_replies (story_id, created_at desc);

alter table public.stories enable row level security;
alter table public.story_views enable row level security;
alter table public.story_replies enable row level security;

drop policy if exists "Stories visible while active" on public.stories;
create policy "Stories visible while active"
  on public.stories for select to authenticated
  using (
    (status = 'active' and expires_at > now())
    or user_id = (select auth.uid())
    or exists (
      select 1 from public.user_profiles p
      where p.id = (select auth.uid()) and p.is_admin = true
    )
  );

drop policy if exists "Users create own stories" on public.stories;
create policy "Users create own stories"
  on public.stories for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'active'
    and expires_at > now()
    and expires_at <= now() + interval '24 hours 5 minutes');

drop policy if exists "Owners and admins moderate stories" on public.stories;
create policy "Owners and admins moderate stories"
  on public.stories for update to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.user_profiles p where p.id = (select auth.uid()) and p.is_admin = true)
  )
  with check (
    user_id = (select auth.uid())
    or exists (select 1 from public.user_profiles p where p.id = (select auth.uid()) and p.is_admin = true)
  );

drop policy if exists "Owners and admins delete stories" on public.stories;
create policy "Owners and admins delete stories"
  on public.stories for delete to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.user_profiles p where p.id = (select auth.uid()) and p.is_admin = true)
  );

drop policy if exists "Viewers read story view counts" on public.story_views;
create policy "Viewers read story view counts"
  on public.story_views for select to authenticated
  using (
    exists (
      select 1 from public.stories s
      where s.id = story_id
        and ((s.status = 'active' and s.expires_at > now())
          or s.user_id = (select auth.uid())
          or exists (select 1 from public.user_profiles p where p.id = (select auth.uid()) and p.is_admin = true))
    )
  );

drop policy if exists "Users record their own story views" on public.story_views;
create policy "Users record their own story views"
  on public.story_views for insert to authenticated
  with check (
    viewer_id = (select auth.uid())
    and exists (
      select 1 from public.stories s
      where s.id = story_id and s.status = 'active'
        and s.expires_at > now() and s.user_id <> (select auth.uid())
    )
  );

drop policy if exists "Story owners and participants read replies" on public.story_replies;
create policy "Story owners and participants read replies"
  on public.story_replies for select to authenticated
  using (
    sender_id = (select auth.uid())
    or exists (select 1 from public.stories s where s.id = story_id and s.user_id = (select auth.uid()))
    or exists (select 1 from public.user_profiles p where p.id = (select auth.uid()) and p.is_admin = true)
  );

drop policy if exists "Users reply to active stories" on public.story_replies;
create policy "Users reply to active stories"
  on public.story_replies for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and exists (select 1 from public.stories s where s.id = story_id and s.status = 'active' and s.expires_at > now())
  );

drop policy if exists "Senders delete own story replies" on public.story_replies;
create policy "Senders delete own story replies"
  on public.story_replies for delete to authenticated
  using (
    sender_id = (select auth.uid())
    or exists (select 1 from public.stories s where s.id = story_id and s.user_id = (select auth.uid()))
    or exists (select 1 from public.user_profiles p where p.id = (select auth.uid()) and p.is_admin = true)
  );

grant select, insert, update, delete on public.stories to authenticated;
grant select, insert on public.story_views to authenticated;
grant select, insert, delete on public.story_replies to authenticated;
grant all on public.stories, public.story_views, public.story_replies to service_role;

-- Public media delivery; uploads/deletes are restricted to each user's folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('stories', 'stories', true, 104857600, array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime'])
on conflict (id) do nothing;

drop policy if exists "Story media is publicly readable" on storage.objects;
create policy "Story media is publicly readable"
  on storage.objects for select to public
  using (bucket_id = 'stories');

drop policy if exists "Users upload own story media" on storage.objects;
create policy "Users upload own story media"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'stories' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Users update own story media" on storage.objects;
create policy "Users update own story media"
  on storage.objects for update to authenticated
  using (bucket_id = 'stories' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'stories' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Users delete own story media" on storage.objects;
create policy "Users delete own story media"
  on storage.objects for delete to authenticated
  using (bucket_id = 'stories' and (storage.foldername(name))[1] = (select auth.uid())::text);
