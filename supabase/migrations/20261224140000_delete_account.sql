-- Delete your own account. The app first removes your photo and the files
-- you sent (storage objects cannot be removed from SQL), then calls this.
-- Your messages stay as "This message was deleted" so chats keep their shape;
-- the text and attachments are gone. Profile, memberships, invites and push
-- subscriptions go with the auth user (on delete cascade).
create function public.delete_my_account()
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

  update public.messages m
     set deleted_at = coalesce(m.deleted_at, now()),
         body = null,
         attachment_path = null,
         attachment_name = null,
         attachment_type = null,
         attachment_size = null
   where m.sender_id = me
     and (m.deleted_at is null or m.body is not null or m.attachment_path is not null);

  delete from auth.users u where u.id = me;
end;
$$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
