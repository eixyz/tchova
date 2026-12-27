-- 1. Files that must go are written down in the same transaction that removes
--    the message, status or account, hidden from others at once, and deleted by
--    the hourly expire-media function until they are really gone.
-- 2. The "30 statuses" and "10 people a day per link" limits hold when several
--    requests arrive together.
-- 3. Notification choices and muted chats.

-- ---------------------------------------------------------------------
-- 1. Files to delete
-- ---------------------------------------------------------------------

create table public.file_trash (
  bucket      text not null,
  name        text not null,
  created_at  timestamptz not null default now(),
  primary key (bucket, name)
);
alter table public.file_trash enable row level security; -- no policies: only the functions below
revoke all on public.file_trash from public, anon, authenticated;

create function public.is_trashed(bucket text, name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.file_trash t where t.bucket = is_trashed.bucket and t.name = is_trashed.name);
$$;

-- The uploader (and an admin) can still see it, because the Storage API needs
-- that to delete it straight away.
create policy "trashed files are hidden" on storage.objects
  as restrictive for select to authenticated
  using (owner_id = (select auth.uid())::text or public.is_admin() or not public.is_trashed(bucket_id, name));

-- A message lost its file. Only the sender's own upload counts, so nobody can
-- point a message at someone else's file and delete that.
create function public.messages_trash_file()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.file_trash (bucket, name)
  select o.bucket_id, o.name from storage.objects o
   where o.bucket_id = 'attachments' and o.name = old.attachment_path
     and o.owner_id = old.sender_id::text
     and not exists (select 1 from public.messages m where m.attachment_path = o.name and m.id <> old.id)
  on conflict do nothing;
  return null;
end;
$$;
create index messages_attachment_idx on public.messages (attachment_path) where attachment_path is not null;
create trigger messages_trash_file_update after update of attachment_path on public.messages
  for each row when (old.attachment_path is not null and new.attachment_path is null)
  execute function public.messages_trash_file();
create trigger messages_trash_file_delete after delete on public.messages
  for each row when (old.attachment_path is not null)
  execute function public.messages_trash_file();

create function public.statuses_trash_file()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.file_trash (bucket, name)
  select o.bucket_id, o.name from storage.objects o
   where o.bucket_id = 'statuses' and o.name = old.photo_path
     and not exists (select 1 from public.statuses s where s.photo_path = o.name and s.id <> old.id)
  on conflict do nothing;
  return null;
end;
$$;
create trigger statuses_trash_file after delete on public.statuses
  for each row when (old.photo_path is not null)
  execute function public.statuses_trash_file();

-- Account deleted (by its owner or an admin): everything in their folders.
create function public.profiles_trash_files()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.file_trash (bucket, name)
  select o.bucket_id, o.name from storage.objects o
   where o.bucket_id in ('avatars', 'statuses') and split_part(o.name, '/', 1) = old.id::text
  on conflict do nothing;
  return null;
end;
$$;
create trigger profiles_trash_files after delete on public.profiles
  for each row execute function public.profiles_trash_files();

-- What the expire-media function still has to delete.
create function public.trashed_files(lim int default 100)
returns table (bucket text, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select t.bucket, t.name from public.file_trash t
    join storage.objects o on o.bucket_id = t.bucket and o.name = t.name
   order by t.created_at limit least(greatest(lim, 1), 1000);
$$;

-- Forget entries whose file is gone.
select cron.schedule('empty-file-trash', '50 * * * *', $$
  delete from public.file_trash t
   where not exists (select 1 from storage.objects o where o.bucket_id = t.bucket and o.name = t.name) $$);

-- ---------------------------------------------------------------------
-- 2. Limits
-- ---------------------------------------------------------------------

create or replace function public.statuses_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.photo_path is not null and split_part(new.photo_path, '/', 1) <> new.user_id::text then
    raise exception 'Invalid photo';
  end if;
  -- One at a time per person, so the count below is true.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('status:' || new.user_id::text, 0));
  if (select count(*) from public.statuses s where s.user_id = new.user_id and s.expires_at > now()) >= 30 then
    raise exception 'You can have up to 30 status updates a day';
  end if;
  return new;
end;
$$;

create or replace function public.require_invite()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  wanted text := upper(btrim(coalesce(new.raw_user_meta_data ->> 'invite_code', '')));
  owner uuid;
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb) - 'invite_code' - 'invited_with' - 'invited_by' - 'join_request';
begin
  if wanted = '' then
    new.raw_user_meta_data := meta || jsonb_build_object('join_request', true);
    return new;
  end if;

  update public.invites
     set uses = uses + 1
   where code = wanted and uses < max_uses and expires_at > now()
  returning created_by into owner;
  if found then
    new.raw_user_meta_data := meta || jsonb_build_object('invited_with', wanted)
      || case when owner is null then '{}'::jsonb else jsonb_build_object('invited_by', owner) end;
    return new;
  end if;

  -- Sign-ups with the same link wait for each other, so link_owner() counts them all.
  perform 1 from public.invite_links l where l.code = wanted for update;
  owner := public.link_owner(wanted);
  if owner is not null then
    insert into public.invite_link_uses (owner) values (owner);
    update public.invite_links l set uses = l.uses + 1 where l.user_id = owner;
    new.raw_user_meta_data := meta || jsonb_build_object('invited_with', wanted, 'invited_by', owner);
    return new;
  end if;

  raise exception 'invite_required: that invite code does not work' using errcode = 'P0001';
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Notification choices and muted chats (only you can see yours)
-- ---------------------------------------------------------------------

create table public.notification_prefs (
  user_id    uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  messages   boolean not null default true,
  reactions  boolean not null default true,
  games      boolean not null default true,
  preview    boolean not null default true  -- show what the message says
);
alter table public.notification_prefs enable row level security;
revoke all on public.notification_prefs from public, anon, authenticated;
grant select, insert, update on public.notification_prefs to authenticated;
create policy "notification_prefs: your own" on public.notification_prefs
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table public.muted_chats (
  user_id          uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  primary key (user_id, conversation_id)
);
create index muted_chats_conversation_idx on public.muted_chats (conversation_id);
alter table public.muted_chats enable row level security;
revoke all on public.muted_chats from public, anon, authenticated;
grant select, insert, delete on public.muted_chats to authenticated;
create policy "muted_chats: see your own" on public.muted_chats
  for select to authenticated using (user_id = (select auth.uid()));
create policy "muted_chats: mute your chats" on public.muted_chats
  for insert to authenticated with check (user_id = (select auth.uid()) and public.is_member(conversation_id));
create policy "muted_chats: unmute" on public.muted_chats
  for delete to authenticated using (user_id = (select auth.uid()));

-- Who of these people wants this kind ('messages', 'reactions', 'games', or
-- null for always) from this chat (null: not about a chat).
create function public.push_wanted(user_ids uuid[], kind text, conv uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select array_agg(u) from unnest(user_ids) u
    left join public.notification_prefs n on n.user_id = u
   where coalesce(case kind when 'messages' then n.messages when 'reactions' then n.reactions when 'games' then n.games end, true)
     and not exists (select 1 from public.muted_chats x where x.user_id = u and x.conversation_id = conv);
$$;

-- Sends one notification to all devices of these people, in their language;
-- "hidden" replaces the text for people who turned previews off.
create function public.push_deliver(user_ids uuid[], title text, body text, hidden text, translate boolean, url text, tag text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  push_url    text;
  push_secret text;
  subs        jsonb;
  tokens      jsonb;
  who         uuid[];
  l           text;
  show        boolean;
  txt         text;
begin
  if coalesce(cardinality(user_ids), 0) = 0 then return; end if;
  select ds.decrypted_secret into push_url from vault.decrypted_secrets ds where ds.name = 'tchova_push_url';
  select ds.decrypted_secret into push_secret from vault.decrypted_secrets ds where ds.name = 'tchova_push_secret';
  if push_url is null or push_secret is null then return; end if;

  foreach l in array array['en', 'pt'] loop
    foreach show in array array[true, false] loop
      select array_agg(u) into who from unnest(user_ids) u
        left join public.notification_prefs n on n.user_id = u
       where public.push_lang(u) = l and coalesce(n.preview, true) = show;
      continue when who is null;
      select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
        into subs from public.push_subscriptions s where s.user_id = any (who);
      select jsonb_agg(t.token) into tokens from public.native_push_tokens t where t.user_id = any (who);
      continue when subs is null and tokens is null;
      txt := case when show or hidden is null then case when translate then public.push_tr(body, l) else body end
                  when l = 'pt' then case hidden when 'New message' then 'Nova mensagem' when 'To your message' then 'À tua mensagem' else hidden end
                  else hidden end;
      perform net.http_post(
        url := push_url,
        body := jsonb_build_object(
          'subscriptions', coalesce(subs, '[]'::jsonb),
          'fcm_tokens', coalesce(tokens, '[]'::jsonb),
          'notification', jsonb_build_object('title', title, 'body', txt, 'url', url, 'tag', tag)
        ),
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || push_secret),
        timeout_milliseconds := 10000
      );
    end loop;
  end loop;
end;
$$;

create or replace function public.messages_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  conv    record;
  sender  text;
  preview text;
  who     uuid[];
begin
  select c.is_group, c.title into conv from public.conversations c where c.id = new.conversation_id;
  select p.display_name into sender from public.profiles p where p.id = new.sender_id;
  sender := coalesce(sender, 'Someone');
  preview := case
    when new.game_id is not null then new.body
    when new.body is not null then left(regexp_replace(new.body, '\s+', ' ', 'g'), 140)
    when new.attachment_type like 'image/%' then '📷 ' || coalesce(new.attachment_name, 'Photo')
    else '📎 ' || coalesce(new.attachment_name, 'File')
  end;
  select array_agg(m.user_id) into who
    from public.conversation_members m
   where m.conversation_id = new.conversation_id
     and m.user_id is distinct from new.sender_id
     and not exists (select 1 from public.blocks k where k.blocker_id = m.user_id and k.blocked_id = new.sender_id);

  perform public.push_deliver(
    public.push_wanted(who, case when new.game_id is null then 'messages' else 'games' end, new.conversation_id),
    case when conv.is_group then sender || ' · ' || conv.title else sender end,
    preview, case when new.game_id is null then 'New message' end,
    new.game_id is not null or new.body is null,
    '/c/' || new.conversation_id, new.conversation_id::text);
  return null;
end;
$$;

-- "Your turn", reactions and requests to join. The tag says which.
create or replace function public.push_to_users(user_ids uuid[], title text, body text, url text, tag text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  kind text := case when tag like 'game-%' then 'games' when tag like 'reaction-%' then 'reactions' end;
  who  uuid[] := public.push_wanted(user_ids, kind, case when url like '/c/%' then public.try_uuid(substr(url, 4)) end);
  l    text;
begin
  foreach l in array array['en', 'pt'] loop
    perform public.push_deliver(
      (select array_agg(u) from unnest(who) u where public.push_lang(u) = l),
      public.push_tr(title, l), body, case when kind = 'reactions' then 'To your message' end, true, url, tag);
  end loop;
end;
$$;

revoke execute on function
  public.is_trashed(text, text), public.messages_trash_file(), public.statuses_trash_file(), public.profiles_trash_files(),
  public.trashed_files(int), public.push_wanted(uuid[], text, uuid),
  public.push_deliver(uuid[], text, text, text, boolean, text, text)
from public, anon, authenticated;
grant execute on function public.is_trashed(text, text) to authenticated;
grant execute on function public.trashed_files(int) to service_role;
