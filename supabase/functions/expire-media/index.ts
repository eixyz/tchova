// Deletes files of deleted messages, statuses and accounts, chat files older
// than 30 days and status photos older than a day (migrations 20261227150000,
// 20261227170000 and 20261228120000). Called every hour by pg_cron. It takes no input and only removes what the
// database says has expired, so it runs without a JWT check: calling it
// early does no harm.
import { createClient } from 'npm:@supabase/supabase-js@2';

function serviceKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
  return keys.default ?? Object.values(keys)[0];
}

type FileRow = { bucket: string; name: string };

Deno.serve(async () => {
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey(), { auth: { persistSession: false } });
  let deleted = 0;
  const errors: string[] = [];
  // Files of deleted messages, statuses and accounts; chat files after 30
  // days; status photos after a day. A problem with one kind (or bucket)
  // does not stop the others, and whatever is left is tried again next hour.
  for (const [fn, bucket] of [['trashed_files', ''], ['expired_attachments', 'attachments'], ['expired_status_files', 'statuses']]) {
    for (let round = 0; round < 20; round++) {
      const { data, error } = await sb.rpc(fn, { lim: 100 });
      if (error) { errors.push(`${fn}: ${error.message}`); break; }
      const rows = (data as FileRow[]).map((r) => ({ bucket: bucket || r.bucket, name: r.name }));
      if (!rows.length) break;
      let removed = 0;
      for (const b of new Set(rows.map((r) => r.bucket))) {
        const { data: gone, error: e2 } = await sb.storage.from(b).remove(rows.filter((r) => r.bucket === b).map((r) => r.name));
        if (e2) errors.push(`${b}: ${e2.message}`);
        removed += gone?.length ?? 0;
      }
      deleted += removed;
      if (!removed) break; // nothing moved: don't ask for the same files again
    }
  }
  return Response.json(errors.length ? { errors, deleted } : { deleted }, { status: errors.length ? 500 : 200 });
});
