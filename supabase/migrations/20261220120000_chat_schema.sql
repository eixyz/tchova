-- =====================================================================
-- Chat app schema
--
--   profiles               one row per auth user (username, display name, avatar)
--   conversations          a DM (2 people, dm_key set) or a group (title set)
--   conversation_members   who is in a conversation, their role and read position
--   messages               text and/or one attachment, replies, edits, soft deletes
--
-- Clients may only: read what they are a member of, send messages, and edit
-- their own profile. Everything else (creating chats, membership, edits,
-- deletes, read receipts) goes through the security-definer functions below,
-- so the rules live in one place.
--
-- Live updates: triggers push events with realtime.send() to a private
-- channel per user ("user:<uuid>"). Typing indicators use "conv:<uuid>" and
-- online presence uses "online"; both are private channels guarded by the
-- policies on realtime.messages at the bottom of this file.
-- =====================================================================


-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------

-- Parse text as a uuid, returning null instead of raising on bad input.
create function public.try_uuid(t text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when t ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then t::uuid
  end;
$$;

-- Escape % and _ so user input is matched literally by LIKE / ILIKE.
create function public.like_escape(t text)
returns text
language sql
immutable
set search_path = ''
as $$
  select replace(replace(replace(t, '\', '\\'), '%', '\%'), '_', '\_');
$$;


-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------

create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  username      text not null unique check (username ~ '^[a-z0-9_]{3,24}$'),
  display_name  text not null check (char_length(btrim(display_name)) between 1 and 50),
  avatar_path   text,  -- object path in the public "avatars" bucket
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now()
);

create table public.conversations (
  id               uuid primary key default gen_random_uuid(),
  is_group         boolean not null default false,
  title            text check (title is null or char_length(btrim(title)) between 1 and 80),
  created_by       uuid references public.profiles (id) on delete set null,
  -- For DMs: "<smaller uuid>:<larger uuid>", so a pair can only have one DM.
  dm_key           text unique,
  created_at       timestamptz not null default now(),
  last_message_at  timestamptz,
  constraint conversations_kind check (
    (is_group and dm_key is null and title is not null)
    or (not is_group and dm_key is not null and title is null)
  )
);

create table public.conversation_members (
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  user_id          uuid not null references public.profiles (id) on delete cascade,
  role             text not null default 'member' check (role in ('admin', 'member')),
  joined_at        timestamptz not null default now(),
  last_read_at     timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create index conversation_members_user_idx on public.conversation_members (user_id);

create table public.messages (
  id               uuid primary key default gen_random_uuid(),
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  sender_id        uuid default auth.uid() references public.profiles (id) on delete set null,
  body             text check (body is null or (char_length(body) <= 4000 and btrim(body) <> '')),
  reply_to_id      uuid references public.messages (id) on delete set null,
  attachment_path  text,  -- object path in the private "attachments" bucket
  attachment_name  text check (attachment_name is null or char_length(attachment_name) <= 255),
  attachment_type  text check (attachment_type is null or char_length(attachment_type) <= 255),
  attachment_size  bigint check (attachment_size is null or attachment_size >= 0),
  created_at       timestamptz not null default now(),
  edited_at        timestamptz,
  deleted_at       timestamptz,
  constraint messages_has_content check (
    deleted_at is not null or body is not null or attachment_path is not null
  )
);

create index messages_conversation_created_idx
  on public.messages (conversation_id, created_at desc);
create index messages_reply_to_idx on public.messages (reply_to_id) where reply_to_id is not null;


-- ---------------------------------------------------------------------
-- Membership checks (security definer so RLS policies can call them
-- without recursing into conversation_members' own policy)
-- ---------------------------------------------------------------------

create function public.is_member(conv uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.conversation_members m
    where m.conversation_id = conv
      and m.user_id = (select auth.uid())
  );
$$;

create function public.is_group_admin(conv uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.conversation_members m
    join public.conversations c on c.id = m.conversation_id
    where m.conversation_id = conv
      and m.user_id = (select auth.uid())
      and m.role = 'admin'
      and c.is_group
  );
$$;


-- ---------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------

alter table public.profiles             enable row level security;
alter table public.conversations        enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages             enable row level security;

-- Signed-out visitors get nothing.
revoke all on table public.profiles, public.conversations,
  public.conversation_members, public.messages from anon;

-- profiles: everyone signed in can look people up; you edit only yourself.
create policy "profiles: signed-in users can read"
  on public.profiles for select to authenticated
  using (true);

create policy "profiles: users update their own profile"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

revoke update on table public.profiles from authenticated;
grant update (username, display_name, avatar_path) on table public.profiles to authenticated;

-- conversations / members: visible to members only. No write policies:
-- writes happen in the functions below.
create policy "conversations: members can read"
  on public.conversations for select to authenticated
  using (public.is_member(id));

create policy "conversation_members: members can see each other"
  on public.conversation_members for select to authenticated
  using (public.is_member(conversation_id));

-- messages: members read; members send as themselves. Edits and deletes
-- go through edit_message() / delete_message().
create policy "messages: members can read"
  on public.messages for select to authenticated
  using (public.is_member(conversation_id));

create policy "messages: members can send as themselves"
  on public.messages for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and public.is_member(conversation_id)
  );


-- ---------------------------------------------------------------------
-- New users get a profile
-- ---------------------------------------------------------------------

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  wanted text := lower(coalesce(new.raw_user_meta_data ->> 'username', ''));
  shown  text := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'New user'
  );
begin
  -- The app checks availability before sign-up; this is the fallback if two
  -- people race for a name or the metadata is missing.
  if wanted !~ '^[a-z0-9_]{3,24}$'
     or exists (select 1 from public.profiles p where p.username = wanted) then
    wanted := 'user_' || substr(replace(new.id::text, '-', ''), 1, 10);
  end if;

  insert into public.profiles (id, username, display_name)
  values (new.id, wanted, left(shown, 50));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- ---------------------------------------------------------------------
-- Message triggers
-- ---------------------------------------------------------------------

-- Server decides timestamps; replies and attachments must belong to the
-- same conversation.
create function public.messages_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_at := now();
  new.edited_at := null;
  new.deleted_at := null;

  if new.reply_to_id is not null and not exists (
    select 1 from public.messages r
    where r.id = new.reply_to_id and r.conversation_id = new.conversation_id
  ) then
    raise exception 'The message you are replying to is not in this conversation';
  end if;

  if new.attachment_path is not null
     and split_part(new.attachment_path, '/', 1) <> new.conversation_id::text then
    raise exception 'Attachments must be stored in the conversation''s folder';
  end if;

  return new;
end;
$$;

create trigger messages_before_insert
  before insert on public.messages
  for each row execute function public.messages_before_insert();

-- Bump the conversation, move the sender's read marker, and push the
-- message to every member's private channel.
create function public.messages_after_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  member_id uuid;
  event_name text := case when tg_op = 'INSERT' then 'message_new' else 'message_updated' end;
begin
  if tg_op = 'INSERT' then
    update public.conversations
      set last_message_at = new.created_at
      where id = new.conversation_id;

    update public.conversation_members
      set last_read_at = new.created_at
      where conversation_id = new.conversation_id
        and user_id = new.sender_id
        and last_read_at < new.created_at;
  end if;

  for member_id in
    select m.user_id from public.conversation_members m
    where m.conversation_id = new.conversation_id
  loop
    perform realtime.send(to_jsonb(new), event_name, 'user:' || member_id::text, true);
  end loop;

  return null;
end;
$$;

create trigger messages_after_write
  after insert or update on public.messages
  for each row execute function public.messages_after_write();


-- ---------------------------------------------------------------------
-- Membership / conversation triggers (tell clients to refresh)
-- ---------------------------------------------------------------------

-- Statement-level so adding 20 people to a group sends one event per
-- member, not 20.
create function public.members_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in
    select distinct m.conversation_id, m.user_id
    from public.conversation_members m
    where m.conversation_id in (select n.conversation_id from new_rows n)
  loop
    perform realtime.send(
      jsonb_build_object('conversation_id', r.conversation_id),
      'conversation_changed', 'user:' || r.user_id::text, true);
  end loop;
  return null;
end;
$$;

create trigger conversation_members_after_insert
  after insert on public.conversation_members
  referencing new table as new_rows
  for each statement execute function public.members_after_insert();

-- People who were removed are told too, so the chat disappears for them.
create function public.members_after_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in
    select o.conversation_id, o.user_id from old_rows o
    union
    select m.conversation_id, m.user_id
    from public.conversation_members m
    where m.conversation_id in (select o.conversation_id from old_rows o)
  loop
    perform realtime.send(
      jsonb_build_object('conversation_id', r.conversation_id),
      'conversation_changed', 'user:' || r.user_id::text, true);
  end loop;
  return null;
end;
$$;

create trigger conversation_members_after_delete
  after delete on public.conversation_members
  referencing old table as old_rows
  for each statement execute function public.members_after_delete();

-- Read receipts and role changes.
create function public.members_after_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  member_id uuid;
begin
  for member_id in
    select m.user_id from public.conversation_members m
    where m.conversation_id = new.conversation_id
  loop
    if new.last_read_at is distinct from old.last_read_at then
      perform realtime.send(
        jsonb_build_object(
          'conversation_id', new.conversation_id,
          'user_id', new.user_id,
          'last_read_at', new.last_read_at),
        'read', 'user:' || member_id::text, true);
    end if;
    if new.role is distinct from old.role then
      perform realtime.send(
        jsonb_build_object('conversation_id', new.conversation_id),
        'conversation_changed', 'user:' || member_id::text, true);
    end if;
  end loop;
  return null;
end;
$$;

create trigger conversation_members_after_update
  after update on public.conversation_members
  for each row execute function public.members_after_update();

create function public.conversations_after_rename()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  member_id uuid;
begin
  for member_id in
    select m.user_id from public.conversation_members m
    where m.conversation_id = new.id
  loop
    perform realtime.send(
      jsonb_build_object('conversation_id', new.id),
      'conversation_changed', 'user:' || member_id::text, true);
  end loop;
  return null;
end;
$$;

create trigger conversations_after_rename
  after update of title on public.conversations
  for each row execute function public.conversations_after_rename();


-- ---------------------------------------------------------------------
-- API functions (called with supabase.rpc)
-- ---------------------------------------------------------------------

create function public.username_available(name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select lower(name) ~ '^[a-z0-9_]{3,24}$'
     and not exists (select 1 from public.profiles p where p.username = lower(name));
$$;

create function public.search_profiles(q text)
returns setof public.profiles
language sql
stable
set search_path = ''
as $$
  select p.*
  from public.profiles p
  where p.id <> (select auth.uid())
    and btrim(q) <> ''
    and (
      p.username ilike '%' || public.like_escape(btrim(q)) || '%'
      or p.display_name ilike '%' || public.like_escape(btrim(q)) || '%'
    )
  order by (p.username = lower(btrim(q))) desc, p.username
  limit 20;
$$;

create function public.heartbeat()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.profiles set last_seen_at = now() where id = (select auth.uid());
$$;

create function public.get_or_create_dm(other_user uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me   uuid := auth.uid();
  key  text;
  conv uuid;
begin
  if me is null then
    raise exception 'Not signed in';
  end if;
  if other_user = me then
    raise exception 'You cannot start a chat with yourself';
  end if;
  if not exists (select 1 from public.profiles p where p.id = other_user) then
    raise exception 'User not found';
  end if;

  key := least(me::text, other_user::text) || ':' || greatest(me::text, other_user::text);

  select c.id into conv from public.conversations c where c.dm_key = key;
  if conv is not null then
    return conv;
  end if;

  insert into public.conversations (is_group, created_by, dm_key)
  values (false, me, key)
  on conflict (dm_key) do nothing
  returning id into conv;

  if conv is null then
    -- Someone created it at the same moment.
    select c.id into conv from public.conversations c where c.dm_key = key;
    return conv;
  end if;

  insert into public.conversation_members (conversation_id, user_id)
  values (conv, me), (conv, other_user);

  return conv;
end;
$$;

create function public.create_group(group_title text, member_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me   uuid := auth.uid();
  conv uuid;
begin
  if me is null then
    raise exception 'Not signed in';
  end if;
  group_title := btrim(coalesce(group_title, ''));
  if char_length(group_title) not between 1 and 80 then
    raise exception 'Group name must be 1 to 80 characters';
  end if;
  if coalesce(array_length(member_ids, 1), 0) > 255 then
    raise exception 'A group can have at most 256 members';
  end if;

  insert into public.conversations (is_group, title, created_by)
  values (true, group_title, me)
  returning id into conv;

  insert into public.conversation_members (conversation_id, user_id, role)
  select conv, me, 'admin'
  union all
  select conv, p.id, 'member'
  from public.profiles p
  where p.id = any (coalesce(member_ids, '{}')) and p.id <> me;

  return conv;
end;
$$;

create function public.add_group_members(conv uuid, member_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_group_admin(conv) then
    raise exception 'Only group admins can add people';
  end if;
  if (select count(*) from public.conversation_members m where m.conversation_id = conv)
     + coalesce(array_length(member_ids, 1), 0) > 256 then
    raise exception 'A group can have at most 256 members';
  end if;

  insert into public.conversation_members (conversation_id, user_id)
  select conv, p.id
  from public.profiles p
  where p.id = any (coalesce(member_ids, '{}'))
  on conflict do nothing;
end;
$$;

-- Remove someone (admins) or leave (anyone, target = yourself). Keeps at
-- least one admin; deletes the group when the last person leaves.
create function public.remove_group_member(conv uuid, target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if not exists (select 1 from public.conversations c where c.id = conv and c.is_group)
     or not public.is_member(conv) then
    raise exception 'Group not found';
  end if;
  if target <> me and not public.is_group_admin(conv) then
    raise exception 'Only group admins can remove people';
  end if;

  delete from public.conversation_members m
  where m.conversation_id = conv and m.user_id = target;

  if not exists (select 1 from public.conversation_members m where m.conversation_id = conv) then
    delete from public.conversations c where c.id = conv;
    return;
  end if;

  if not exists (
    select 1 from public.conversation_members m
    where m.conversation_id = conv and m.role = 'admin'
  ) then
    update public.conversation_members m
      set role = 'admin'
      where (m.conversation_id, m.user_id) = (
        select m2.conversation_id, m2.user_id
        from public.conversation_members m2
        where m2.conversation_id = conv
        order by m2.joined_at, m2.user_id
        limit 1
      );
  end if;
end;
$$;

create function public.set_member_role(conv uuid, target uuid, new_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_group_admin(conv) then
    raise exception 'Only group admins can change roles';
  end if;
  if new_role not in ('admin', 'member') then
    raise exception 'Unknown role';
  end if;
  if new_role = 'member' and not exists (
    select 1 from public.conversation_members m
    where m.conversation_id = conv and m.role = 'admin' and m.user_id <> target
  ) then
    raise exception 'A group needs at least one admin';
  end if;

  update public.conversation_members m
    set role = new_role
    where m.conversation_id = conv and m.user_id = target;
end;
$$;

create function public.rename_group(conv uuid, new_title text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_group_admin(conv) then
    raise exception 'Only group admins can rename the group';
  end if;
  new_title := btrim(coalesce(new_title, ''));
  if char_length(new_title) not between 1 and 80 then
    raise exception 'Group name must be 1 to 80 characters';
  end if;

  update public.conversations c set title = new_title where c.id = conv;
end;
$$;

-- Moves your read marker to now, but only if there is something newer to
-- read, so opening a chat does not send a receipt every time.
create function public.mark_read(conv uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.conversation_members m
    set last_read_at = now()
    where m.conversation_id = conv
      and m.user_id = (select auth.uid())
      and exists (
        select 1 from public.messages x
        where x.conversation_id = conv and x.created_at > m.last_read_at
      );
$$;

create function public.edit_message(message_id uuid, new_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  msg public.messages;
begin
  select * into msg from public.messages x where x.id = message_id for update;

  if msg.id is null
     or msg.sender_id is distinct from auth.uid()
     or not public.is_member(msg.conversation_id) then
    raise exception 'Message not found';
  end if;
  if msg.deleted_at is not null then
    raise exception 'This message was deleted';
  end if;

  if btrim(coalesce(new_body, '')) = '' then
    new_body := null;
  end if;
  if new_body is null and msg.attachment_path is null then
    raise exception 'A message cannot be empty';
  end if;
  if new_body is not distinct from msg.body then
    return;
  end if;

  update public.messages x
    set body = new_body, edited_at = now()
    where x.id = message_id;
end;
$$;

-- Soft delete: the bubble stays as "message deleted". Returns the removed
-- attachment's path so the client can delete the file from storage.
create function public.delete_message(message_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  msg public.messages;
begin
  select * into msg from public.messages x where x.id = message_id for update;

  if msg.id is null
     or msg.sender_id is distinct from auth.uid()
     or not public.is_member(msg.conversation_id) then
    raise exception 'Message not found';
  end if;
  if msg.deleted_at is not null then
    return null;
  end if;

  update public.messages x
    set deleted_at = now(),
        body = null,
        attachment_path = null,
        attachment_name = null,
        attachment_type = null,
        attachment_size = null
    where x.id = message_id;

  return msg.attachment_path;
end;
$$;

-- One row per conversation you are in: unread count (capped at 100) and
-- the latest message.
create function public.conversation_summaries()
returns table (conversation_id uuid, unread_count integer, last_message jsonb)
language sql
stable
set search_path = ''
as $$
  select
    m.conversation_id,
    (
      select count(*)::integer from (
        select 1 from public.messages x
        where x.conversation_id = m.conversation_id
          and x.created_at > m.last_read_at
          and x.sender_id is distinct from m.user_id
          and x.deleted_at is null
        limit 100
      ) unread
    ) as unread_count,
    (
      select to_jsonb(l) from public.messages l
      where l.conversation_id = m.conversation_id
      order by l.created_at desc
      limit 1
    ) as last_message
  from public.conversation_members m
  where m.user_id = (select auth.uid());
$$;


-- Functions are for signed-in users only, except the sign-up name check.
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
grant execute on function public.username_available(text) to anon;


-- ---------------------------------------------------------------------
-- Storage
-- ---------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars', 'avatars', true, 2 * 1024 * 1024,
    array['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
  ('attachments', 'attachments', false, 10 * 1024 * 1024, null)
on conflict (id) do nothing;

-- avatars/<user id>/<file>: public to view, only you write your folder.
create policy "avatars: signed-in users can list"
  on storage.objects for select to authenticated
  using (bucket_id = 'avatars');

create policy "avatars: upload to your own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "avatars: delete your own files"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- attachments/<conversation id>/<message id>/<file>: members only.
create policy "attachments: members can view"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'attachments'
    and public.is_member(public.try_uuid((storage.foldername(name))[1]))
  );

create policy "attachments: members can upload"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'attachments'
    and public.is_member(public.try_uuid((storage.foldername(name))[1]))
  );

create policy "attachments: uploader can delete"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'attachments'
    and owner_id = (select auth.uid())::text
  );


-- ---------------------------------------------------------------------
-- Realtime authorization (private channels)
-- ---------------------------------------------------------------------

-- Receive: your own "user:<id>" feed, the "online" presence channel, and
-- "conv:<id>" typing channels of conversations you are in.
create policy "realtime: receive own feed, presence and member channels"
  on realtime.messages for select to authenticated
  using (
    realtime.messages.extension in ('broadcast', 'presence')
    and (
      (select realtime.topic()) = 'user:' || (select auth.uid())::text
      or (select realtime.topic()) = 'online'
      or public.is_member(public.try_uuid(substring((select realtime.topic()) from '^conv:(.+)$')))
    )
  );

-- Send: presence on "online" and typing on your conversations. Only the
-- database writes to "user:<id>" feeds.
create policy "realtime: send presence and typing"
  on realtime.messages for insert to authenticated
  with check (
    realtime.messages.extension in ('broadcast', 'presence')
    and (
      (select realtime.topic()) = 'online'
      or public.is_member(public.try_uuid(substring((select realtime.topic()) from '^conv:(.+)$')))
    )
  );
