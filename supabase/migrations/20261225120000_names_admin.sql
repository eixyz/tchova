-- First and last name, app admins, suspension.
--
-- Admins are set only in the SQL editor, never from the app:
--   update public.profiles set role = 'admin' where username = '<name>';
-- Admins can fix a user's names and @username, remove a photo, suspend and
-- unsuspend, and delete a suspended account. They cannot touch other admins.

-- ---------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------

alter table public.profiles
  add column first_name   text check (first_name is null or char_length(first_name) between 1 and 30),
  add column last_name    text check (last_name is null or char_length(last_name) between 1 and 30),
  add column role         text not null default 'user' check (role in ('user', 'admin')),
  add column suspended_at timestamptz;

-- Existing people: first word → first name, the rest → last name.
update public.profiles
   set first_name = left(split_part(btrim(display_name), ' ', 1), 30),
       last_name  = left(nullif(btrim(substr(btrim(display_name), char_length(split_part(btrim(display_name), ' ', 1)) + 1)), ''), 30);

-- display_name stays the name shown everywhere; it follows the two parts.
create function public.profiles_names()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.first_name := nullif(btrim(new.first_name), '');
  new.last_name  := nullif(btrim(new.last_name), '');
  if new.first_name is not null then
    new.display_name := left(concat_ws(' ', new.first_name, new.last_name), 50);
  end if;
  return new;
end;
$$;

create trigger profiles_names
  before insert or update of first_name, last_name on public.profiles
  for each row execute function public.profiles_names();

-- People may change only these columns of their own row. role,
-- suspended_at, last_seen_at and created_at are out of reach.
revoke update on public.profiles from anon, authenticated;
grant update (username, first_name, last_name, avatar_path) on public.profiles to authenticated;

-- New accounts: first_name / last_name from the sign-up form.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  m      jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  wanted text  := lower(coalesce(m ->> 'username', ''));
  v_first text := left(nullif(btrim(m ->> 'first_name'), ''), 30);
  v_last  text := left(nullif(btrim(m ->> 'last_name'), ''), 30);
  shown  text  := coalesce(
    nullif(concat_ws(' ', v_first, v_last), ''),
    nullif(btrim(m ->> 'display_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'New user'
  );
begin
  if wanted !~ '^[a-z0-9_]{3,24}$'
     or exists (select 1 from public.profiles p where p.username = wanted) then
    wanted := 'user_' || substr(replace(new.id::text, '-', ''), 1, 10);
  end if;

  insert into public.profiles (id, username, display_name, first_name, last_name)
  values (new.id, wanted, left(shown, 50), v_first, v_last);
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Admin check and suspension
-- ---------------------------------------------------------------------

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.role = 'admin' from public.profiles p where p.id = auth.uid()), false);
$$;

-- Why someone was suspended: only admins can read it.
create table public.suspensions (
  user_id      uuid primary key references public.profiles (id) on delete cascade,
  reason       text check (reason is null or char_length(reason) <= 300),
  suspended_by uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now()
);

alter table public.suspensions enable row level security;

create policy "suspensions: admins read" on public.suspensions
  for select to authenticated using (public.is_admin());

-- A suspended person can still read and sign in, but cannot send messages,
-- start chats, add people or make invites.
create function public.block_suspended()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.profiles p where p.id = auth.uid() and p.suspended_at is not null) then
    raise exception 'account_suspended: this account is suspended' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger messages_block_suspended before insert on public.messages
  for each row execute function public.block_suspended();
create trigger conversations_block_suspended before insert on public.conversations
  for each row execute function public.block_suspended();
create trigger conversation_members_block_suspended before insert on public.conversation_members
  for each row execute function public.block_suspended();
create trigger invites_block_suspended before insert on public.invites
  for each row execute function public.block_suspended();

-- Admins may remove any photo or attachment file (for removing a photo and
-- for deleting accounts).
create policy "admins delete files" on storage.objects
  for delete to authenticated
  using (bucket_id in ('avatars', 'attachments') and public.is_admin());

-- ---------------------------------------------------------------------
-- Admin functions
-- ---------------------------------------------------------------------

create function public.require_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
end;
$$;

-- The target must exist and must not be an admin (admins are managed in SQL).
create function public.require_manageable(target uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r text;
begin
  perform public.require_admin();
  select p.role into r from public.profiles p where p.id = target;
  if r is null then
    raise exception 'User not found';
  end if;
  if r = 'admin' then
    raise exception 'Admins cannot change other admins';
  end if;
end;
$$;

create function public.admin_users(q text default null)
returns table (
  id uuid, username text, first_name text, last_name text, display_name text,
  avatar_path text, role text, suspended_at timestamptz, suspension_reason text,
  email text, created_at timestamptz, last_seen_at timestamptz, messages bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  pattern text := '%' || public.like_escape(coalesce(btrim(q), '')) || '%';
begin
  perform public.require_admin();
  return query
    select p.id, p.username, p.first_name, p.last_name, p.display_name,
           p.avatar_path, p.role, p.suspended_at, s.reason,
           u.email::text, p.created_at, p.last_seen_at,
           (select count(*) from public.messages m where m.sender_id = p.id and m.deleted_at is null)
      from public.profiles p
      join auth.users u on u.id = p.id
      left join public.suspensions s on s.user_id = p.id
     where coalesce(btrim(q), '') = ''
        or p.username ilike pattern or p.display_name ilike pattern or u.email ilike pattern
     order by p.created_at desc
     limit 200;
end;
$$;

create function public.admin_update_profile(target uuid, new_first_name text, new_last_name text, new_username text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_manageable(target);
  if nullif(btrim(new_first_name), '') is null then
    raise exception 'First name is required';
  end if;
  update public.profiles p
     set first_name = new_first_name,
         last_name  = new_last_name,
         username   = lower(btrim(new_username))
   where p.id = target;
end;
$$;

-- Clears the photo; returns its storage path so the app can delete the file.
create function public.admin_remove_avatar(target uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  old text;
begin
  perform public.require_manageable(target);
  select p.avatar_path into old from public.profiles p where p.id = target;
  update public.profiles p set avatar_path = null where p.id = target;
  return old;
end;
$$;

create function public.admin_set_suspended(target uuid, suspend boolean, reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_manageable(target);
  if suspend then
    update public.profiles p set suspended_at = coalesce(p.suspended_at, now()) where p.id = target;
    insert into public.suspensions (user_id, reason, suspended_by)
    values (target, nullif(btrim(reason), ''), auth.uid())
    on conflict (user_id) do update set reason = excluded.reason, suspended_by = excluded.suspended_by, created_at = now();
    -- Their codes stop working.
    delete from public.invites i where i.created_by = target;
  else
    update public.profiles p set suspended_at = null where p.id = target;
    delete from public.suspensions s where s.user_id = target;
  end if;
end;
$$;

-- Deletes a suspended account, like the person's own "Delete account".
-- Returns {avatar, attachments} storage paths so the app can remove the files.
create function public.admin_delete_user(target uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  perform public.require_manageable(target);
  if not exists (select 1 from public.profiles p where p.id = target and p.suspended_at is not null) then
    raise exception 'Suspend the account before deleting it';
  end if;

  select jsonb_build_object(
    'avatar', (select p.avatar_path from public.profiles p where p.id = target),
    'attachments', coalesce((select jsonb_agg(m.attachment_path) from public.messages m
                             where m.sender_id = target and m.attachment_path is not null), '[]'::jsonb)
  ) into result;

  update public.messages m
     set deleted_at = coalesce(m.deleted_at, now()),
         body = null, attachment_path = null, attachment_name = null,
         attachment_type = null, attachment_size = null
   where m.sender_id = target
     and (m.deleted_at is null or m.body is not null or m.attachment_path is not null);

  delete from auth.users u where u.id = target;
  return result;
end;
$$;

revoke execute on function
  public.block_suspended(), public.profiles_names(),
  public.require_admin(), public.require_manageable(uuid),
  public.admin_users(text), public.admin_update_profile(uuid, text, text, text),
  public.admin_remove_avatar(uuid), public.admin_set_suspended(uuid, boolean, text),
  public.admin_delete_user(uuid)
from public, anon;

grant execute on function
  public.admin_users(text), public.admin_update_profile(uuid, text, text, text),
  public.admin_remove_avatar(uuid), public.admin_set_suspended(uuid, boolean, text),
  public.admin_delete_user(uuid)
to authenticated;
