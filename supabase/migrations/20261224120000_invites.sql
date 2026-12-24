-- Invite-only sign-up: Tchova is for friends. Every new account needs a code
-- from someone who is already in. The check runs in the database (a trigger
-- on auth.users), so it holds even for sign-ups that skip the app.
--
-- First code for the owner, once, in the SQL editor:
--   insert into public.invites (code, max_uses) values ('YOUR-CODE', 1);

create table public.invites (
  code        text primary key check (code ~ '^[A-Z0-9-]{6,32}$'),
  created_by  uuid references public.profiles (id) on delete cascade, -- null: made in the SQL editor
  max_uses    int not null default 5 check (max_uses between 1 and 50),
  uses        int not null default 0 check (uses >= 0),
  expires_at  timestamptz not null default now() + interval '30 days',
  created_at  timestamptz not null default now()
);

create index invites_created_by_idx on public.invites (created_by);

alter table public.invites enable row level security;

-- People see only their own codes. Creating and deleting go through the functions below.
create policy "read own invites" on public.invites
  for select to authenticated using (created_by = (select auth.uid()));

-- Used by the sign-up form to say whether a code works before submitting.
create function public.invite_valid(code text)
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select exists (
    select 1 from public.invites i
    where i.code = upper(btrim(invite_valid.code)) and i.uses < i.max_uses and i.expires_at > now()
  );
$$;

-- A new code for the caller: 5 uses, 30 days. At most 5 working codes per person.
create function public.create_invite()
returns public.invites
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  result public.invites;
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if (select count(*) from public.invites i
      where i.created_by = me and i.uses < i.max_uses and i.expires_at > now()) >= 5 then
    raise exception 'You already have 5 working invite codes' using errcode = 'P0001';
  end if;
  insert into public.invites (code, created_by)
  values (upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)), me)
  returning * into result;
  return result;
end;
$$;

create function public.delete_invite(code text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.invites i where i.code = delete_invite.code and i.created_by = auth.uid();
$$;

revoke execute on function public.invite_valid(text) from public;
revoke execute on function public.create_invite() from public, anon;
revoke execute on function public.delete_invite(text) from public, anon;
grant execute on function public.invite_valid(text) to anon, authenticated;
grant execute on function public.create_invite() to authenticated;
grant execute on function public.delete_invite(text) to authenticated;

-- Runs before every new auth user: uses up one invite, or refuses the sign-up.
-- The code is replaced by "invited_with" in the user's metadata.
create function public.require_invite()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  wanted text := upper(btrim(coalesce(new.raw_user_meta_data ->> 'invite_code', '')));
begin
  update public.invites
     set uses = uses + 1
   where code = wanted and uses < max_uses and expires_at > now();
  if not found then
    raise exception 'invite_required: a valid invite code is needed to sign up' using errcode = 'P0001';
  end if;
  new.raw_user_meta_data :=
    (coalesce(new.raw_user_meta_data, '{}'::jsonb) - 'invite_code') || jsonb_build_object('invited_with', wanted);
  return new;
end;
$$;

revoke execute on function public.require_invite() from public, anon, authenticated;

create trigger before_auth_user_created
  before insert on auth.users
  for each row execute function public.require_invite();
