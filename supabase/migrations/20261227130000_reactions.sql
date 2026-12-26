-- Reactions: one emoji per person per message (tap the same one again to remove it).
-- Changes go to every member's "user:<id>" feed as "reaction_changed" with the
-- message's full reaction list, and the sender gets a notification.

create table public.message_reactions (
  message_id  uuid not null references public.messages (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  emoji       text not null check (char_length(emoji) between 1 and 16),
  created_at  timestamptz not null default now(),
  primary key (message_id, user_id)
);
create index message_reactions_user_idx on public.message_reactions (user_id);

alter table public.message_reactions enable row level security;

-- Members of the chat see its reactions. Writing goes through react().
create policy "reactions: members read" on public.message_reactions
  for select to authenticated
  using (exists (
    select 1 from public.messages m
    where m.id = message_reactions.message_id and public.is_member(m.conversation_id)
  ));

create trigger message_reactions_block_suspended before insert on public.message_reactions
  for each row execute function public.block_suspended();

-- Set, change or remove (null, or the same emoji again) your reaction.
create function public.react(message uuid, emoji text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  m_conv uuid;
  m_sender uuid;
  m_deleted timestamptz;
  is_dm boolean;
  current text;
  wanted text := nullif(btrim(coalesce(emoji, '')), '');
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  select m.conversation_id, m.sender_id, m.deleted_at, not c.is_group
    into m_conv, m_sender, m_deleted, is_dm
    from public.messages m join public.conversations c on c.id = m.conversation_id
   where m.id = message;
  if m_conv is null or not public.is_member(m_conv) then
    raise exception 'Message not found' using errcode = '42501';
  end if;
  if m_deleted is not null then
    raise exception 'That message was deleted';
  end if;
  if wanted is not null and char_length(wanted) > 16 then
    raise exception 'That is not a reaction';
  end if;
  if is_dm and m_sender is not null and public.blocked_between(me, m_sender) then
    raise exception 'blocked: you cannot react in this chat' using errcode = '42501';
  end if;

  select r.emoji into current from public.message_reactions r where r.message_id = message and r.user_id = me;
  if wanted is null or wanted = current then
    delete from public.message_reactions r where r.message_id = message and r.user_id = me;
  else
    insert into public.message_reactions (message_id, user_id, emoji) values (message, me, wanted)
    on conflict (message_id, user_id) do update set emoji = excluded.emoji, created_at = now();
  end if;
end;
$$;

-- Tell every member, and notify the sender about new reactions from others.
create function public.reactions_after_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  msg uuid := coalesce(new.message_id, old.message_id);
  m_conv uuid;
  m_sender uuid;
  m_body text;
  list jsonb;
  member_id uuid;
  who text;
begin
  select m.conversation_id, m.sender_id, m.body into m_conv, m_sender, m_body
    from public.messages m where m.id = msg;
  if m_conv is null then return null; end if; -- message itself is being deleted

  select coalesce(jsonb_agg(jsonb_build_object('user_id', r.user_id, 'emoji', r.emoji) order by r.created_at), '[]'::jsonb)
    into list from public.message_reactions r where r.message_id = msg;

  for member_id in select cm.user_id from public.conversation_members cm where cm.conversation_id = m_conv loop
    perform realtime.send(jsonb_build_object('message_id', msg, 'conversation_id', m_conv, 'reactions', list),
                          'reaction_changed', 'user:' || member_id::text, true);
  end loop;

  if tg_op in ('INSERT', 'UPDATE') and m_sender is not null and m_sender <> new.user_id
     and not public.blocked_between(m_sender, new.user_id)
     and exists (select 1 from public.conversation_members cm where cm.conversation_id = m_conv and cm.user_id = m_sender) then
    select p.display_name into who from public.profiles p where p.id = new.user_id;
    perform public.push_to_users(array[m_sender],
      coalesce(who, 'Someone') || ' reacted ' || new.emoji,
      coalesce(left(m_body, 80), 'to your message'),
      '/c/' || m_conv::text, 'reaction-' || msg::text);
  end if;
  return null;
end;
$$;

create trigger message_reactions_after_write
  after insert or update or delete on public.message_reactions
  for each row execute function public.reactions_after_write();

-- Deleting a message clears its reactions.
create function public.clear_reactions_on_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    delete from public.message_reactions r where r.message_id = new.id;
  end if;
  return null;
end;
$$;

create trigger messages_clear_reactions after update of deleted_at on public.messages
  for each row execute function public.clear_reactions_on_delete();

revoke execute on function public.react(uuid, text), public.reactions_after_write(), public.clear_reactions_on_delete()
  from public, anon, authenticated;
grant execute on function public.react(uuid, text) to authenticated;
