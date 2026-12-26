-- Status (photos and short texts that disappear after 24 hours), a bio and
-- privacy choice on the profile, and notifications in the person's language.

-- ---------------------------------------------------------------------
-- Profile
-- ---------------------------------------------------------------------

alter table public.profiles
  add column bio            text check (bio is null or char_length(bio) <= 140),
  add column lang           text check (lang in ('en', 'pt')),
  add column hide_last_seen boolean not null default false;

grant update (bio, lang, hide_last_seen) on public.profiles to authenticated;

-- Hidden means the time is not stored at all, not just left out of the app.
create or replace function public.heartbeat()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.profiles set last_seen_at = now() where id = (select auth.uid()) and not hide_last_seen;
$$;

create function public.profiles_privacy()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.bio := nullif(btrim(new.bio), '');
  if new.hide_last_seen and not old.hide_last_seen then new.last_seen_at := new.created_at; end if;
  return new;
end;
$$;

create trigger profiles_privacy before update of bio, hide_last_seen on public.profiles
  for each row execute function public.profiles_privacy();

-- ---------------------------------------------------------------------
-- Notifications in Portuguese or English
-- ---------------------------------------------------------------------

create function public.push_lang(u uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.lang from public.profiles p where p.id = u), 'en');
$$;

-- Only for texts the app writes itself, never for what people type.
create function public.push_tr(t text, l text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  pairs text[] := array[
    'Your turn', 'É a tua vez', 'Let''s play', 'Vamos jogar', 'Tic-tac-toe', 'Jogo do galo',
    'Four in a row', 'Quatro em linha', 'Dots and boxes', 'Pontos e quadrados', 'Word guess', 'Adivinha a palavra',
    'Billiards', 'Bilhar', ': game ', ': jogo ', ' of best of ', ' à melhor de ',
    'New request to join', 'Novo pedido para entrar', ' wants to join', ' quer entrar', 'Someone', 'Alguém'];
begin
  if l <> 'pt' then return t; end if;
  for i in 1..cardinality(pairs) / 2 loop
    t := replace(t, pairs[2 * i - 1], pairs[2 * i]);
  end loop;
  return t;
end;
$$;

create or replace function public.messages_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  push_url    text;
  push_secret text;
  subs        jsonb;
  tokens      jsonb;
  conv        record;
  sender      text;
  title       text;
  preview     text;
  l           text;
begin
  select ds.decrypted_secret into push_url from vault.decrypted_secrets ds where ds.name = 'tchova_push_url';
  select ds.decrypted_secret into push_secret from vault.decrypted_secrets ds where ds.name = 'tchova_push_secret';
  if push_url is null or push_secret is null then
    return null;
  end if;

  select c.is_group, c.title into conv from public.conversations c where c.id = new.conversation_id;
  select p.display_name into sender from public.profiles p where p.id = new.sender_id;
  sender := coalesce(sender, 'Someone');
  title := case when conv.is_group then sender || ' · ' || conv.title else sender end;
  preview := case
    when new.game_id is not null then new.body
    when new.body is not null then left(regexp_replace(new.body, '\s+', ' ', 'g'), 140)
    when new.attachment_type like 'image/%' then '📷 ' || coalesce(new.attachment_name, 'Photo')
    else '📎 ' || coalesce(new.attachment_name, 'File')
  end;

  foreach l in array array['en', 'pt'] loop
    select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
      into subs
      from public.conversation_members m
      join public.push_subscriptions s on s.user_id = m.user_id
     where m.conversation_id = new.conversation_id
       and public.push_lang(m.user_id) = l
       and m.user_id is distinct from new.sender_id
       and not exists (select 1 from public.blocks k where k.blocker_id = m.user_id and k.blocked_id = new.sender_id);

    select jsonb_agg(t.token)
      into tokens
      from public.conversation_members m
      join public.native_push_tokens t on t.user_id = m.user_id
     where m.conversation_id = new.conversation_id
       and public.push_lang(m.user_id) = l
       and m.user_id is distinct from new.sender_id
       and not exists (select 1 from public.blocks k where k.blocker_id = m.user_id and k.blocked_id = new.sender_id);

    continue when subs is null and tokens is null;
    perform net.http_post(
      url := push_url,
      body := jsonb_build_object(
        'subscriptions', coalesce(subs, '[]'::jsonb),
        'fcm_tokens', coalesce(tokens, '[]'::jsonb),
        'notification', jsonb_build_object(
          'title', title,
          'body', case when new.game_id is not null or new.body is null then public.push_tr(preview, l) else preview end,
          'url', '/c/' || new.conversation_id,
          'tag', new.conversation_id::text
        )
      ),
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || push_secret),
      timeout_milliseconds := 10000
    );
  end loop;
  return null;
end;
$$;

create or replace function public.push_to_users(user_ids uuid[], title text, body text, url text, tag text)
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
  l           text;
begin
  select ds.decrypted_secret into push_url from vault.decrypted_secrets ds where ds.name = 'tchova_push_url';
  select ds.decrypted_secret into push_secret from vault.decrypted_secrets ds where ds.name = 'tchova_push_secret';
  if push_url is null or push_secret is null or coalesce(cardinality(user_ids), 0) = 0 then
    return;
  end if;
  foreach l in array array['en', 'pt'] loop
    select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
      into subs from public.push_subscriptions s where s.user_id = any (user_ids) and public.push_lang(s.user_id) = l;
    select jsonb_agg(t.token) into tokens from public.native_push_tokens t where t.user_id = any (user_ids) and public.push_lang(t.user_id) = l;
    continue when subs is null and tokens is null;
    perform net.http_post(
      url := push_url,
      body := jsonb_build_object(
        'subscriptions', coalesce(subs, '[]'::jsonb),
        'fcm_tokens', coalesce(tokens, '[]'::jsonb),
        'notification', jsonb_build_object('title', public.push_tr(title, l), 'body', public.push_tr(body, l), 'url', url, 'tag', tag)
      ),
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || push_secret),
      timeout_milliseconds := 10000
    );
  end loop;
end;
$$;

-- ---------------------------------------------------------------------
-- Status
-- ---------------------------------------------------------------------

create table public.statuses (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body        text check (body is null or (btrim(body) <> '' and char_length(body) <= 500)),
  bg          int not null default 0 check (bg between 0 and 9),
  photo_path  text,  -- object path in the private "statuses" bucket
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '24 hours',
  check (body is not null or photo_path is not null)
);
create index statuses_user_idx on public.statuses (user_id, created_at);
create index statuses_expires_idx on public.statuses (expires_at);

create table public.status_views (
  status_id   uuid not null references public.statuses (id) on delete cascade,
  viewer_id   uuid not null references public.profiles (id) on delete cascade,
  emoji       text check (emoji is null or char_length(emoji) <= 16),
  created_at  timestamptz not null default now(),
  primary key (status_id, viewer_id)
);

-- Who sees owner's status: people in a group with them, and people they have
-- written to in a direct chat. (Opening a chat with someone is not enough to
-- see theirs.) Never across a block.
create function public.status_audience(owner uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select distinct o.user_id
    from public.conversation_members mine
    join public.conversations c on c.id = mine.conversation_id
    join public.conversation_members o on o.conversation_id = c.id and o.user_id <> owner
   where mine.user_id = owner
     and (c.is_group or exists (
       select 1 from public.messages m where m.conversation_id = c.id and m.sender_id = owner))
     and not public.blocked_between(owner, o.user_id);
$$;

create function public.can_see_status(owner uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select owner = auth.uid()
      or (public.is_active(auth.uid()) and auth.uid() in (select public.status_audience(owner)));
$$;

alter table public.statuses enable row level security;
alter table public.status_views enable row level security;
revoke all on public.statuses, public.status_views from anon, authenticated;
grant select, delete on public.statuses to authenticated;
grant insert (id, body, bg, photo_path) on public.statuses to authenticated;
grant select on public.status_views to authenticated;

create policy "statuses: own and people you talk to" on public.statuses
  for select to authenticated
  using (expires_at > now() and public.can_see_status(user_id));
create policy "statuses: post as yourself" on public.statuses
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "statuses: delete your own" on public.statuses
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "status_views: your own, and on your statuses" on public.status_views
  for select to authenticated
  using (viewer_id = (select auth.uid())
         or exists (select 1 from public.statuses s where s.id = status_id and s.user_id = (select auth.uid())));

create function public.statuses_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.photo_path is not null and split_part(new.photo_path, '/', 1) <> new.user_id::text then
    raise exception 'Invalid photo';
  end if;
  if (select count(*) from public.statuses s where s.user_id = new.user_id and s.expires_at > now()) >= 30 then
    raise exception 'You can have up to 30 status updates a day';
  end if;
  return new;
end;
$$;
create trigger statuses_before_insert before insert on public.statuses
  for each row execute function public.statuses_before_insert();
create trigger statuses_block_suspended before insert on public.statuses
  for each row execute function public.block_suspended();

-- Tell the audience to look again.
create function public.statuses_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner uuid := case when tg_op = 'DELETE' then old.user_id else new.user_id end;
  who uuid;
begin
  if tg_op = 'DELETE' and old.expires_at <= now() then return null; end if;
  for who in select owner union select public.status_audience(owner) loop
    perform realtime.send(jsonb_build_object('user_id', owner), 'status_changed', 'user:' || who::text, true);
  end loop;
  return null;
end;
$$;
create trigger statuses_changed after insert or delete on public.statuses
  for each row execute function public.statuses_changed();

-- Mark a status as seen, optionally with an emoji.
create function public.view_status(status uuid, reaction text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  owner uuid;
begin
  select s.user_id into owner from public.statuses s where s.id = status and s.expires_at > now();
  if owner is null or not public.can_see_status(owner) then raise exception 'This status is gone'; end if;
  if owner = me then return; end if;
  insert into public.status_views (status_id, viewer_id, emoji) values (status, me, reaction)
  on conflict (status_id, viewer_id) do update set emoji = coalesce(excluded.emoji, public.status_views.emoji);
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('statuses', 'statuses', false, 5 * 1024 * 1024, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

create policy "statuses: see the photo of a status you can see" on storage.objects
  for select to authenticated
  using (bucket_id = 'statuses' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or exists (select 1 from public.statuses s where s.photo_path = name)));
create policy "statuses: upload to your own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'statuses' and (storage.foldername(name))[1] = (select auth.uid())::text
              and public.is_active((select auth.uid())));
create policy "statuses: delete your own files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'statuses' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Clean-up: rows here, files by the expire-media function (now every hour).
create function public.expired_status_files(lim int default 100)
returns table (name text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.name from storage.objects o
   where o.bucket_id = 'statuses' and o.created_at < now() - interval '25 hours'
   order by o.created_at limit least(greatest(lim, 1), 1000);
$$;

select cron.schedule('expire-statuses', '20 * * * *', $$ delete from public.statuses where expires_at < now() $$);
select cron.schedule(
  'expire-media',
  '15 * * * *',
  $$ select net.http_post(
       url := 'https://oansxxagpshxyswrdces.supabase.co/functions/v1/expire-media',
       body := '{}'::jsonb,
       timeout_milliseconds := 60000
     ) $$
);

revoke execute on function
  public.profiles_privacy(), public.push_lang(uuid), public.push_tr(text, text), public.status_audience(uuid),
  public.can_see_status(uuid), public.statuses_before_insert(), public.statuses_changed(),
  public.view_status(uuid, text), public.expired_status_files(int)
from public, anon, authenticated;
grant execute on function public.can_see_status(uuid), public.view_status(uuid, text) to authenticated;
grant execute on function public.expired_status_files(int) to service_role;
