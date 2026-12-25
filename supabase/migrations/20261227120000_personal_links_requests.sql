-- Easier ways in, still no strangers:
--  1. Personal invite link: every member has one permanent code (e.g. EMIL-7K2Q9A)
--     that friends can use any number of times (at most 10 sign-ups a day).
--     The owner can turn it off or replace it with a new code.
--  2. Requests: signing up without a code is allowed, but the account waits
--     ("pending") until an admin approves it. A pending account can't see
--     anyone, can't be found and can't start chats.
-- Old 5-use codes keep working.

-- ---------------------------------------------------------------------
-- Pending accounts
-- ---------------------------------------------------------------------

alter table public.profiles
  add column pending_since timestamptz,
  add column invited_by uuid references public.profiles (id) on delete set null;

create index profiles_pending_idx on public.profiles (pending_since) where pending_since is not null;

create function public.is_active(u uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.pending_since is null from public.profiles p where p.id = u), false);
$$;

-- Pending people see only themselves, and nobody else sees them (admins do,
-- through admin_join_requests()).
drop policy "profiles: signed-in users can read" on public.profiles;
create policy "profiles: active people read active people"
  on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or (pending_since is null and public.is_active((select auth.uid())))
  );

-- Same gate as for suspended accounts: no messages, chats, invites, reports or games.
create or replace function public.block_suspended()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.profiles p where p.id = auth.uid() and p.pending_since is not null) then
    raise exception 'account_pending: an admin has not approved this account yet' using errcode = '42501';
  end if;
  if exists (select 1 from public.profiles p where p.id = auth.uid() and p.suspended_at is not null) then
    raise exception 'account_suspended: this account is suspended' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Nobody can be added to a chat while they are pending.
create function public.block_pending_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.profiles p where p.id = new.user_id and p.pending_since is not null) then
    raise exception 'That person is not approved yet' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger conversation_members_block_pending before insert on public.conversation_members
  for each row execute function public.block_pending_member();

-- The shared "online" presence channel is for approved people only.
drop policy "realtime: receive own feed, presence and member channels" on realtime.messages;
create policy "realtime: receive own feed, presence and member channels"
  on realtime.messages for select to authenticated
  using (
    realtime.messages.extension in ('broadcast', 'presence')
    and (
      (select realtime.topic()) = 'user:' || (select auth.uid())::text
      or ((select realtime.topic()) = 'online' and public.is_active((select auth.uid())))
      or public.is_member(public.try_uuid(substring((select realtime.topic()) from '^conv:(.+)$')))
    )
  );

drop policy "realtime: send presence and typing" on realtime.messages;
create policy "realtime: send presence and typing"
  on realtime.messages for insert to authenticated
  with check (
    realtime.messages.extension in ('broadcast', 'presence')
    and (
      ((select realtime.topic()) = 'online' and public.is_active((select auth.uid())))
      or public.is_member(public.try_uuid(substring((select realtime.topic()) from '^conv:(.+)$')))
    )
  );

-- ---------------------------------------------------------------------
-- Personal invite links
-- ---------------------------------------------------------------------

create table public.invite_links (
  user_id     uuid primary key references public.profiles (id) on delete cascade,
  code        text not null unique check (code ~ '^[A-Z0-9-]{6,32}$'),
  enabled     boolean not null default true,
  uses        int not null default 0,
  created_at  timestamptz not null default now()
);

alter table public.invite_links enable row level security;
create policy "invite_links: read your own" on public.invite_links
  for select to authenticated using (user_id = (select auth.uid()));

-- Who joined with which link, for the 10-a-day limit.
create table public.invite_link_uses (
  id         bigint generated always as identity primary key,
  owner      uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index invite_link_uses_owner_idx on public.invite_link_uses (owner, created_at);
alter table public.invite_link_uses enable row level security; -- no policies: functions only

create function public.new_link_code(u uuid)
returns text
language sql
volatile
security definer
set search_path = ''
as $$
  select upper(left(regexp_replace(coalesce((select p.username from public.profiles p where p.id = u), 'T'), '[^a-z0-9]', '', 'g'), 12))
         || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
$$;

-- Your link (made the first time you ask).
create function public.my_invite_link()
returns public.invite_links
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  result public.invite_links;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  select * into result from public.invite_links l where l.user_id = me;
  if found then return result; end if;
  if not public.is_active(me) or exists (select 1 from public.profiles p where p.id = me and p.suspended_at is not null) then
    raise exception 'Your account can''t invite people right now' using errcode = '42501';
  end if;
  insert into public.invite_links (user_id, code) values (me, public.new_link_code(me))
  returning * into result;
  return result;
end;
$$;

-- A new code: the old link stops working.
create function public.reset_invite_link()
returns public.invite_links
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  result public.invite_links;
begin
  perform public.my_invite_link();
  update public.invite_links l set code = public.new_link_code(me), enabled = true
   where l.user_id = me returning * into result;
  return result;
end;
$$;

create function public.set_invite_link_enabled(on_off boolean)
returns public.invite_links
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  result public.invite_links;
begin
  perform public.my_invite_link();
  update public.invite_links l set enabled = on_off where l.user_id = me returning * into result;
  return result;
end;
$$;

-- The owner of a working personal link, or null.
create function public.link_owner(code text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.user_id
    from public.invite_links l
    join public.profiles p on p.id = l.user_id
   where l.code = upper(btrim(link_owner.code)) and l.enabled
     and p.pending_since is null and p.suspended_at is null
     and (select count(*) from public.invite_link_uses u
           where u.owner = l.user_id and u.created_at > now() - interval '1 day') < 10;
$$;

-- The sign-up form asks this: does the code work? (old codes or personal links)
create or replace function public.invite_valid(code text)
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select exists (
    select 1 from public.invites i
    where i.code = upper(btrim(invite_valid.code)) and i.uses < i.max_uses and i.expires_at > now()
  ) or public.link_owner(code) is not null;
$$;

-- Shown on the sign-up page for a personal link: "Emil invited you".
create function public.invite_link_owner_name(code text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.display_name from public.profiles p where p.id = public.link_owner(code);
$$;

-- ---------------------------------------------------------------------
-- Sign-up: a code lets you straight in; no code means a request.
-- ---------------------------------------------------------------------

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

-- Runs after on_auth_user_created made the profile (triggers fire in name order).
create function public.after_new_user_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  admins uuid[];
begin
  if coalesce((new.raw_user_meta_data ->> 'join_request')::boolean, false) then
    update public.profiles p set pending_since = now() where p.id = new.id;
    select array_agg(p.id) into admins from public.profiles p where p.role = 'admin' and p.suspended_at is null;
    if admins is not null then
      perform public.push_to_users(admins, 'New request to join',
        coalesce((select p.display_name from public.profiles p where p.id = new.id), 'Someone') || ' wants to join',
        '/admin', 'join-request');
    end if;
  elsif new.raw_user_meta_data ? 'invited_by' then
    update public.profiles p set invited_by = (new.raw_user_meta_data ->> 'invited_by')::uuid
     where p.id = new.id and exists (select 1 from public.profiles o where o.id = (new.raw_user_meta_data ->> 'invited_by')::uuid);
  end if;
  return new;
end;
$$;

create trigger zz_after_auth_user_status
  after insert on auth.users
  for each row execute function public.after_new_user_status();

-- ---------------------------------------------------------------------
-- Admin: requests to join
-- ---------------------------------------------------------------------

create function public.admin_join_requests()
returns table (id uuid, username text, display_name text, email text, email_confirmed boolean, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  return query
    select p.id, p.username, p.display_name, u.email::text, u.email_confirmed_at is not null, p.created_at
      from public.profiles p join auth.users u on u.id = p.id
     where p.pending_since is not null
     order by p.pending_since;
end;
$$;

-- Approve: the account works from now on. Decline: the account is deleted.
create function public.admin_review_request(target uuid, approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  if not exists (select 1 from public.profiles p where p.id = target and p.pending_since is not null) then
    raise exception 'That request was already handled';
  end if;
  if approve then
    update public.profiles p set pending_since = null where p.id = target;
  else
    delete from auth.users u where u.id = target;
  end if;
end;
$$;

-- A pending person who later gets a code can use it to get in right away.
create function public.redeem_invite(code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  wanted text := upper(btrim(coalesce(code, '')));
  owner uuid;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles p where p.id = me and p.pending_since is not null) then
    return; -- already in
  end if;
  update public.invites i set uses = i.uses + 1
   where i.code = wanted and i.uses < i.max_uses and i.expires_at > now()
  returning i.created_by into owner;
  if not found then
    owner := public.link_owner(wanted);
    if owner is null then
      raise exception 'invite_required: that invite code does not work' using errcode = 'P0001';
    end if;
    insert into public.invite_link_uses (owner) values (owner);
    update public.invite_links l set uses = l.uses + 1 where l.user_id = owner;
  end if;
  update public.profiles p set pending_since = null, invited_by = owner where p.id = me;
end;
$$;

-- Suspending someone also turns their personal link off.
create function public.suspend_disables_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.suspended_at is not null and old.suspended_at is null then
    update public.invite_links l set enabled = false where l.user_id = new.id;
  end if;
  return new;
end;
$$;

create trigger profiles_suspend_disables_link after update of suspended_at on public.profiles
  for each row execute function public.suspend_disables_link();

-- ---------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------

revoke execute on function
  public.is_active(uuid), public.block_pending_member(), public.new_link_code(uuid),
  public.my_invite_link(), public.reset_invite_link(), public.set_invite_link_enabled(boolean),
  public.link_owner(text), public.invite_link_owner_name(text), public.after_new_user_status(),
  public.admin_join_requests(), public.admin_review_request(uuid, boolean), public.suspend_disables_link(),
  public.redeem_invite(text)
from public, anon, authenticated;

grant execute on function public.is_active(uuid) to authenticated;
grant execute on function
  public.my_invite_link(), public.reset_invite_link(), public.set_invite_link_enabled(boolean),
  public.admin_join_requests(), public.admin_review_request(uuid, boolean), public.redeem_invite(text)
to authenticated;
grant execute on function public.invite_link_owner_name(text) to anon, authenticated;
