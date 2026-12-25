-- Push for the Android app: Firebase Cloud Messaging (FCM) device tokens.
-- Web browsers keep using push_subscriptions (Web Push). The message trigger
-- now sends both kinds to the Worker, which delivers FCM once the
-- FCM_SERVICE_ACCOUNT secret is set there.

create table public.native_push_tokens (
  token       text primary key check (char_length(token) between 20 and 4096),
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  platform    text not null default 'android' check (platform in ('android', 'ios')),
  created_at  timestamptz not null default now()
);

create index native_push_tokens_user_idx on public.native_push_tokens (user_id);

alter table public.native_push_tokens enable row level security;

create policy "read own native tokens" on public.native_push_tokens
  for select to authenticated using (user_id = (select auth.uid()));
create policy "delete own native tokens" on public.native_push_tokens
  for delete to authenticated using (user_id = (select auth.uid()));

-- Saves this phone's token for the caller (a phone belongs to one account at a time).
create function public.save_native_push_token(token text, platform text default 'android')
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
  insert into public.native_push_tokens as t (token, user_id, platform)
  values (save_native_push_token.token, me, save_native_push_token.platform)
  on conflict on constraint native_push_tokens_pkey do update
    set user_id = excluded.user_id, platform = excluded.platform, created_at = now();
  delete from public.native_push_tokens t
   where t.user_id = me
     and t.token not in (select x.token from public.native_push_tokens x
                         where x.user_id = me order by x.created_at desc limit 10);
end;
$$;

-- Called by the Worker for tokens FCM reports as no longer registered.
create function public.native_push_gone(secret text, tokens text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  expected text;
begin
  select ds.decrypted_secret into expected from vault.decrypted_secrets ds where ds.name = 'tchova_push_secret';
  if expected is null or native_push_gone.secret is distinct from expected then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  delete from public.native_push_tokens t where t.token = any (native_push_gone.tokens);
end;
$$;

revoke execute on function public.save_native_push_token(text, text) from public, anon;
revoke execute on function public.native_push_gone(text, text[]) from public;
grant execute on function public.save_native_push_token(text, text) to authenticated;
grant execute on function public.native_push_gone(text, text[]) to anon, authenticated;

-- Same trigger as before, plus "fcm_tokens" in the body.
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
     and m.user_id is distinct from new.sender_id;

  select jsonb_agg(t.token)
    into tokens
    from public.conversation_members m
    join public.native_push_tokens t on t.user_id = m.user_id
   where m.conversation_id = new.conversation_id
     and m.user_id is distinct from new.sender_id;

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
