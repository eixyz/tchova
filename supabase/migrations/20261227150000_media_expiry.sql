-- Files sent in chats are kept on the server for 30 days. After that the
-- daily job below deletes them; the apps keep their own copy on the device
-- (Cache Storage), so photos you already received still open there.
--
-- Storage files can only be deleted through the Storage API, so the job
-- calls the Edge Function "expire-media", which asks expired_attachments()
-- what to delete and removes it with the service key.

create function public.expired_attachments(lim int default 100)
returns table (name text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.name
    from storage.objects o
   where o.bucket_id = 'attachments'
     and o.created_at < now() - interval '30 days'
   order by o.created_at
   limit least(greatest(lim, 1), 1000);
$$;

revoke execute on function public.expired_attachments(int) from public, anon, authenticated;
grant execute on function public.expired_attachments(int) to service_role;

create extension if not exists pg_cron with schema pg_catalog;

-- Every day at 03:15 UTC. (On a local stack the call simply fails.)
select cron.schedule(
  'expire-media',
  '15 3 * * *',
  $$ select net.http_post(
       url := 'https://oansxxagpshxyswrdces.supabase.co/functions/v1/expire-media',
       body := '{}'::jsonb,
       timeout_milliseconds := 60000
     ) $$
);
