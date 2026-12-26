// Checks the 30-day file expiry against a LOCAL stack.
//
//   TEST_URL=http://127.0.0.1:54321 TEST_DB=postgresql://... TEST_PUBLISHABLE=... TEST_SECRET=... node scripts/media-test.mjs
//
// Creates throwaway users and backdates a file; never point it at production.
import { createClient } from '@supabase/supabase-js';
import postgres from 'postgres';

const { TEST_URL: URL_, TEST_DB: DB, TEST_PUBLISHABLE: PUB, TEST_SECRET: SECRET } = process.env;
if (!URL_ || !/^http:\/\/(127\.0\.0\.1|localhost)/.test(URL_) || !/@127\.0\.0\.1:/.test(DB ?? '')) throw new Error('Set TEST_URL and TEST_DB to a local stack');

const sql = postgres(DB, { max: 1 });
const admin = createClient(URL_, SECRET, { auth: { persistSession: false } });
let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) pass++; else { fail++; console.log(`✗ ${name} ${extra}`); } };

const run = Math.random().toString(36).slice(2, 7).toUpperCase();
await admin.from('invites').upsert({ code: `MD-${run}`, max_uses: 50, uses: 0 });
async function user(key) {
  const email = `${key}-${run.toLowerCase()}@example.com`;
  const { error } = await admin.auth.admin.createUser({ email, password: 'test-password', email_confirm: true,
    user_metadata: { username: `${key}_${run.toLowerCase()}`, first_name: key, last_name: 'Test', invite_code: `MD-${run}` } });
  if (error) throw error;
  const c = createClient(URL_, PUB, { auth: { persistSession: false } });
  const { data } = await c.auth.signInWithPassword({ email, password: 'test-password' });
  return { c, id: data.user.id };
}
const [a, b] = await Promise.all(['ann', 'ben'].map(user));
const dm = (await a.c.rpc('get_or_create_dm', { other_user: b.id })).data;
const up = async (name) => {
  const path = `${dm}/${crypto.randomUUID()}/${name}`;
  const { error } = await a.c.storage.from('attachments').upload(path, new Blob(['hello'], { type: 'text/plain' }));
  ok(!error, `upload ${name}`, error?.message);
  return path;
};
const oldPath = await up('old.txt'), newPath = await up('new.txt');
await sql`update storage.objects set created_at = now() - interval '31 days' where bucket_id = 'attachments' and name = ${oldPath}`;

const anonC = createClient(URL_, PUB, { auth: { persistSession: false } });
ok(!!(await anonC.rpc('expired_attachments', { lim: 10 })).error, 'anon cannot list expired files');
ok(!!(await a.c.rpc('expired_attachments', { lim: 10 })).error, 'users cannot list expired files');
const { data: list, error } = await admin.rpc('expired_attachments', { lim: 1000 });
ok(!error && list.some((r) => r.name === oldPath) && !list.some((r) => r.name === newPath), 'only the old file is expired', error?.message);

const [job] = await sql`select schedule, command from cron.job where jobname = 'expire-media'`;
ok(job?.schedule === '15 * * * *' && job.command.includes('/functions/v1/expire-media'), 'hourly cron job scheduled');

// What the Edge Function does:
const names = list.map((r) => r.name);
const { error: rmErr } = await admin.storage.from('attachments').remove(names);
ok(!rmErr, 'service key removes expired files', rmErr?.message);
const { data: s1 } = await b.c.storage.from('attachments').createSignedUrl(oldPath, 60);
const { data: s2 } = await b.c.storage.from('attachments').createSignedUrl(newPath, 60);
ok(!s1 && !!s2, 'old file gone, new file still there');
ok((await admin.rpc('expired_attachments', { lim: 10 })).data.length === 0, 'nothing left to expire');

await sql.end();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
