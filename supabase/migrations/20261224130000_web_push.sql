-- Web Push: notifications on phones and computers even when Tchova is closed.
--
-- Each browser that turns notifications on stores a push subscription here.
-- When a message arrives, a trigger posts the other members' subscriptions
-- and a short preview to the Cloudflare Worker (/api/push), which encrypts
-- and delivers them (the Worker holds the VAPID private key).
--
-- The trigger does nothing until both Vault secrets exist. In the SQL editor:
--   select vault.create_secret('https://tchova.eloviada.com/api/push', 'tchova_push_url');
--   select vault.create_secret('<same value as the Worker secret PUSH_SECRET>', 'tchova_push_secret');

create extension if not exists pg_net with schema extensions;

create table public.push_subscriptions (
  endpoint    text primary key check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  p256dh      text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth        text not null check (auth ~ '^[A-Za-z0-9_-]{16,32}$'),
  created_at  timestamptz not null default now()
);

create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

create policy "read own push subscriptions" on public.push_subscriptions
  for select to authenticated using (user_id = (select auth.uid()));
create policy "delete own push subscriptions" on public.push_subscriptions
  for delete to authenticated using (user_id = (select auth.uid()));

-- Saves this browser's subscription for the caller. A browser belongs to one
-- account at a time: signing in as someone else on it moves it over.
create function public.save_push_subscription(endpoint text, p256dh text, auth text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  insert into public.push_subscriptions as s (endpoint, user_id, p256dh, auth)
  values (save_push_subscription.endpoint, me, save_push_subscription.p256dh, save_push_subscription.auth)
  on conflict on constraint push_subscriptions_pkey do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
  -- Keep the 10 newest devices per person.
  delete from public.push_subscriptions s
   where s.user_id = me
     and s.endpoint not in (select x.endpoint from public.push_subscriptions x
                            where x.user_id = me order by x.created_at desc limit 10);
end;
$$;

-- Called by the Worker for subscriptions the push service says are gone
-- (browser data cleared, app uninstalled). Needs the shared secret.
create function public.push_gone(secret text, endpoints text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  expected text;
begin
  select ds.decrypted_secret into expected from vault.decrypted_secrets ds where ds.name = 'tchova_push_secret';
  if expected is null or push_gone.secret is distinct from expected then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  delete from public.push_subscriptions s where s.endpoint = any (push_gone.endpoints);
end;
$$;

revoke execute on function public.save_push_subscription(text, text, text) from public, anon;
revoke execute on function public.push_gone(text, text[]) from public;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;
grant execute on function public.push_gone(text, text[]) to anon, authenticated;

create function public.messages_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  push_url    text;
  push_secret text;
  subs        jsonb;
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
     and m.user_id is distinct from new.sender_id;
  if subs is null then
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
      'subscriptions', subs,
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

revoke execute on function public.messages_push() from public, anon, authenticated;

create trigger messages_push
  after insert on public.messages
  for each row
  when (new.deleted_at is null)
  execute function public.messages_push();
