-- Block and report (Google Play asks chat apps for both).
--
-- Blocking someone:
--   * neither of you can send messages in your direct chat,
--   * you get no notifications for their messages (also in groups; the app
--     hides their group messages for you),
--   * neither of you can start a game with the other.
-- Reports go to the app admins (admin page), with a copy of the reported
-- message's text so admins can judge it without being in the chat.

-- ---------------------------------------------------------------------
-- Blocks
-- ---------------------------------------------------------------------

create table public.blocks (
  blocker_id  uuid not null references public.profiles (id) on delete cascade,
  blocked_id  uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create index blocks_blocked_idx on public.blocks (blocked_id);

alter table public.blocks enable row level security;

-- You see only your own list. The blocked person is never told.
create policy "blocks: read own" on public.blocks
  for select to authenticated using (blocker_id = (select auth.uid()));

-- True if a and b have blocked each other in either direction.
create function public.blocked_between(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.blocks k
     where (k.blocker_id = a and k.blocked_id = b)
        or (k.blocker_id = b and k.blocked_id = a)
  );
$$;

create function public.block_user(target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if target = auth.uid() then raise exception 'You cannot block yourself'; end if;
  if not exists (select 1 from public.profiles p where p.id = target) then
    raise exception 'User not found';
  end if;
  insert into public.blocks (blocker_id, blocked_id) values (auth.uid(), target)
  on conflict do nothing;
end;
$$;

create function public.unblock_user(target uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.blocks where blocker_id = auth.uid() and blocked_id = target;
$$;

-- No sending in a direct chat where either side has blocked the other.
create function public.messages_block_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  other uuid;
begin
  select m.user_id into other
    from public.conversations c
    join public.conversation_members m on m.conversation_id = c.id
   where c.id = new.conversation_id and not c.is_group and m.user_id <> new.sender_id
   limit 1;
  if other is not null and public.blocked_between(new.sender_id, other) then
    raise exception 'blocked: you cannot send messages in this chat' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger messages_block_check before insert on public.messages
  for each row execute function public.messages_block_check();

-- Push: same as before, but skip people who blocked the sender.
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
begin
  select ds.decrypted_secret into push_url from vault.decrypted_secrets ds where ds.name = 'tchova_push_url';
  select ds.decrypted_secret into push_secret from vault.decrypted_secrets ds where ds.name = 'tchova_push_secret';
  if push_url is null or push_secret is null then
    return null;
  end if;

  select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
    into subs
    from public.conversation_members m
    join public.push_subscriptions s on s.user_id = m.user_id
   where m.conversation_id = new.conversation_id
     and m.user_id is distinct from new.sender_id
     and not exists (select 1 from public.blocks k where k.blocker_id = m.user_id and k.blocked_id = new.sender_id);

  select jsonb_agg(t.token)
    into tokens
    from public.conversation_members m
    join public.native_push_tokens t on t.user_id = m.user_id
   where m.conversation_id = new.conversation_id
     and m.user_id is distinct from new.sender_id
     and not exists (select 1 from public.blocks k where k.blocker_id = m.user_id and k.blocked_id = new.sender_id);

  if subs is null and tokens is null then
    return null;
  end if;

  select c.is_group, c.title into conv from public.conversations c where c.id = new.conversation_id;
  select p.display_name into sender from public.profiles p where p.id = new.sender_id;
  sender := coalesce(sender, 'Someone');
  title := case when conv.is_group then sender || ' · ' || conv.title else sender end;
  preview := case
    when new.body is not null then left(regexp_replace(new.body, '\s+', ' ', 'g'), 140)
    when new.attachment_type like 'image/%' then '📷 ' || coalesce(new.attachment_name, 'Photo')
    else '📎 ' || coalesce(new.attachment_name, 'File')
  end;

  perform net.http_post(
    url := push_url,
    body := jsonb_build_object(
      'subscriptions', coalesce(subs, '[]'::jsonb),
      'fcm_tokens', coalesce(tokens, '[]'::jsonb),
      'notification', jsonb_build_object(
        'title', title,
        'body', preview,
        'url', '/c/' || new.conversation_id,
        'tag', new.conversation_id::text
      )
    ),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || push_secret),
    timeout_milliseconds := 10000
  );
  return null;
end;
$$;

-- A push to chosen people (used for game turns). Not callable by clients.
create function public.push_to_users(user_ids uuid[], title text, body text, url text, tag text)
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
begin
  select ds.decrypted_secret into push_url from vault.decrypted_secrets ds where ds.name = 'tchova_push_url';
  select ds.decrypted_secret into push_secret from vault.decrypted_secrets ds where ds.name = 'tchova_push_secret';
  if push_url is null or push_secret is null or coalesce(cardinality(user_ids), 0) = 0 then
    return;
  end if;
  select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
    into subs from public.push_subscriptions s where s.user_id = any (user_ids);
  select jsonb_agg(t.token) into tokens from public.native_push_tokens t where t.user_id = any (user_ids);
  if subs is null and tokens is null then
    return;
  end if;
  perform net.http_post(
    url := push_url,
    body := jsonb_build_object(
      'subscriptions', coalesce(subs, '[]'::jsonb),
      'fcm_tokens', coalesce(tokens, '[]'::jsonb),
      'notification', jsonb_build_object('title', title, 'body', body, 'url', url, 'tag', tag)
    ),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || push_secret),
    timeout_milliseconds := 10000
  );
end;
$$;

-- ---------------------------------------------------------------------
-- Reports
-- ---------------------------------------------------------------------

create table public.reports (
  id               uuid primary key default gen_random_uuid(),
  reporter_id      uuid references public.profiles (id) on delete set null,
  reported_id      uuid references public.profiles (id) on delete cascade,
  message_id       uuid references public.messages (id) on delete set null,
  conversation_id  uuid references public.conversations (id) on delete set null,
  reason           text not null check (reason in ('spam', 'harassment', 'inappropriate', 'other')),
  details          text check (details is null or char_length(details) <= 1000),
  -- What the message said when it was reported (it may be edited or deleted later).
  message_body     text,
  attachment_name  text,
  created_at       timestamptz not null default now(),
  resolved_at      timestamptz,
  resolved_by      uuid references public.profiles (id) on delete set null,
  resolution       text check (resolution is null or char_length(resolution) <= 300)
);

create index reports_open_idx on public.reports (created_at desc) where resolved_at is null;
create index reports_reporter_idx on public.reports (reporter_id, created_at);

alter table public.reports enable row level security;
-- No client policies: people file reports through report_content() and
-- admins read them through admin_reports().

create trigger reports_block_suspended before insert on public.reports
  for each row execute function public.block_suspended();

-- Report a person, or one of their messages (then target is taken from it).
create function public.report_content(target uuid, msg uuid, report_reason text, report_details text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me     uuid := auth.uid();
  m_id   uuid;
  m_from uuid;
  m_conv uuid;
  m_body text;
  m_file text;
begin
  if me is null then raise exception 'Not signed in'; end if;
  if (select count(*) from public.reports r where r.reporter_id = me and r.created_at > now() - interval '1 day') >= 20 then
    raise exception 'You have sent many reports today. Please try again tomorrow.';
  end if;

  if msg is not null then
    select x.id, x.sender_id, x.conversation_id, x.body, x.attachment_name
      into m_id, m_from, m_conv, m_body, m_file
      from public.messages x where x.id = msg;
    if m_id is null or not public.is_member(m_conv) then
      raise exception 'Message not found';
    end if;
    target := m_from;
  end if;

  if target is null or not exists (select 1 from public.profiles p where p.id = target) then
    raise exception 'User not found';
  end if;
  if target = me then raise exception 'You cannot report yourself'; end if;

  insert into public.reports (reporter_id, reported_id, message_id, conversation_id, reason, details, message_body, attachment_name)
  values (me, target, m_id, m_conv, report_reason, nullif(btrim(report_details), ''), m_body, m_file);
end;
$$;

create function public.admin_reports(show_resolved boolean default false)
returns table (
  id uuid, created_at timestamptz, reason text, details text,
  message_body text, attachment_name text, message_id uuid, conversation_id uuid,
  reporter_id uuid, reporter_name text, reporter_username text,
  reported_id uuid, reported_name text, reported_username text, reported_suspended boolean,
  resolved_at timestamptz, resolution text, open_reports_on_user bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  return query
    select r.id, r.created_at, r.reason, r.details,
           r.message_body, r.attachment_name, r.message_id, r.conversation_id,
           r.reporter_id, a.display_name, a.username,
           r.reported_id, b.display_name, b.username, b.suspended_at is not null,
           r.resolved_at, r.resolution,
           (select count(*) from public.reports o where o.reported_id = r.reported_id and o.resolved_at is null)
      from public.reports r
      left join public.profiles a on a.id = r.reporter_id
      left join public.profiles b on b.id = r.reported_id
     where show_resolved or r.resolved_at is null
     order by r.created_at desc
     limit 200;
end;
$$;

create function public.admin_resolve_report(report uuid, note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  update public.reports
     set resolved_at = now(), resolved_by = auth.uid(), resolution = nullif(btrim(note), '')
   where id = report and resolved_at is null;
end;
$$;

-- ---------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------

revoke execute on function public.blocked_between(uuid, uuid) from public, anon;
revoke execute on function public.block_user(uuid) from public, anon;
revoke execute on function public.unblock_user(uuid) from public, anon;
revoke execute on function public.messages_block_check() from public, anon, authenticated;
revoke execute on function public.push_to_users(uuid[], text, text, text, text) from public, anon, authenticated;
revoke execute on function public.report_content(uuid, uuid, text, text) from public, anon;
revoke execute on function public.admin_reports(boolean) from public, anon;
revoke execute on function public.admin_resolve_report(uuid, text) from public, anon;

grant execute on function public.blocked_between(uuid, uuid) to authenticated;
grant execute on function public.block_user(uuid) to authenticated;
grant execute on function public.unblock_user(uuid) to authenticated;
grant execute on function public.report_content(uuid, uuid, text, text) to authenticated;
grant execute on function public.admin_reports(boolean) to authenticated;
grant execute on function public.admin_resolve_report(uuid, text) to authenticated;
