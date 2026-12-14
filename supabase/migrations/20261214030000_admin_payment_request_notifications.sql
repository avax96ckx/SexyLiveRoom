-- Ensure every new manual payment request creates a notification for the real Admin account.
-- This is a database trigger so it does not depend on client-side INSERT permissions or Realtime.
create or replace function public.notify_admin_on_payment_request()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_username text;
begin
  -- Only the checkout's pending payment requests should notify Admin.
  if new.status <> 'pending'
     or new.type = 'withdrawal'
     or coalesce(new.description, '') not like 'PAYMENT_META:%'
     or new.user_id is distinct from auth.uid() then
    return new;
  end if;

  select p.username into v_username
  from public.user_profiles p
  where p.id = new.user_id;

  insert into public.notifications (user_id, title, message, type, link)
  select distinct p.id,
         '💰 Ombi Jipya la Malipo',
         'Ombi jipya la TZS ' || to_char(coalesce(new.amount, 0), 'FM999,999,999,990') ||
         ' kutoka kwa ' || coalesce(v_username, 'mtumiaji') ||
         ' (Ref: ' || new.id::text || ') linahitaji uhakiki.',
         'payment_request',
         '/admin'
  from public.user_profiles p
  left join auth.users au on au.id = p.id
  where p.is_admin = true
     or regexp_replace(coalesce(p.phone, au.phone, ''), '\D', '', 'g') in ('255655299602', '0655299602', '655299602')
     or lower(coalesce(p.email, au.email, '')) = 'railaty68@gmail.com'
     or lower(coalesce(p.google_email, '')) = 'railaty68@gmail.com';

  return new;
end;
$$;

revoke all on function public.notify_admin_on_payment_request() from public, anon, authenticated;

drop trigger if exists trg_notify_admin_on_payment_request on public.transactions;
create trigger trg_notify_admin_on_payment_request
after insert on public.transactions
for each row
execute function public.notify_admin_on_payment_request();
