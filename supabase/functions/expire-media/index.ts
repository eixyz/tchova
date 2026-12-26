// Deletes chat files older than 30 days (see migration 20261227150000).
// Called daily by pg_cron. It takes no input and only removes what the
// database says has expired, so it runs without a JWT check: calling it
// early does no harm.
import { createClient } from 'npm:@supabase/supabase-js@2';

function serviceKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
  return keys.default ?? Object.values(keys)[0];
}

Deno.serve(async () => {
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey(), { auth: { persistSession: false } });
  let deleted = 0;
  for (let round = 0; round < 20; round++) {
    const { data, error } = await sb.rpc('expired_attachments', { lim: 100 });
    if (error) return Response.json({ error: error.message, deleted }, { status: 500 });
    const names = (data as { name: string }[]).map((r) => r.name);
    if (!names.length) break;
    const { error: e2 } = await sb.storage.from('attachments').remove(names);
    if (e2) return Response.json({ error: e2.message, deleted }, { status: 500 });
    deleted += names.length;
  }
  return Response.json({ deleted });
});
