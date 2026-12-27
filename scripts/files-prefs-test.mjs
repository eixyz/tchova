// File clean-up after deletions, limits under simultaneous requests,
// notification choices and muted chats, against a LOCAL stack.
//
//   TEST_URL=http://127.0.0.1:54321 TEST_DB=postgresql://... TEST_PUBLISHABLE=... TEST_SECRET=... node scripts/files-prefs-test.mjs
//
// Creates throwaway users; never point it at production.
import { createClient } from '@supabase/supabase-js';
import postgres from 'postgres';

const { TEST_URL: URL_, TEST_DB: DB, TEST_PUBLISHABLE: PUB, TEST_SECRET: SECRET } = process.env;
if (!URL_ || !/^http:\/\/(127\.0\.0\.1|localhost)/.test(URL_) || !/@127\.0\.0\.1:/.test(DB ?? '')) throw new Error('Set TEST_URL and TEST_DB to a local stack');
const sql = postgres(DB, { max: 3 });
const admin = createClient(URL_, SECRET, { auth: { persistSession: false } });
let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) pass++; else { fail++; console.log(`✗ ${name} ${extra}`); } };
const must = async (p) => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };

const run = Math.random().toString(36).slice(2, 7);
await admin.from('invites').upsert({ code: `FP-${run.toUpperCase()}`, max_uses: 50, uses: 0 });
const create = (key, code) => admin.auth.admin.createUser({
  email: `${key}-${run}@example.com`, password: 'test-password', email_confirm: true,
  user_metadata: { username: `${key}_${run}`, first_name: key, last_name: 'Test', invite_code: code },
});
async function user(key) {
  const { error } = await create(key, `FP-${run.toUpperCase()}`);
  if (error) throw error;
  const c = createClient(URL_, PUB, { auth: { persistSession: false } });
  const { user: u } = await must(c.auth.signInWithPassword({ email: `${key}-${run}@example.com`, password: 'test-password' }));
  return { c, id: u.id };
}
const [ann, ben, cat, boss] = await Promise.all(['ann', 'ben', 'cat', 'boss'].map(user));
await sql`update public.profiles set role = 'admin' where id = ${boss.id}`;
const dm = await must(ann.c.rpc('get_or_create_dm', { other_user: ben.id }));
const dm2 = await must(cat.c.rpc('get_or_create_dm', { other_user: ben.id }));

const file = () => new Blob(['hello'], { type: 'text/plain' });
const photo = () => new Blob(['x'], { type: 'image/webp' });
async function send(u, conv, name) {
  const id = crypto.randomUUID(), path = `${conv}/${id}/${name}`;
  await must(u.c.storage.from('attachments').upload(path, file()));
  await must(u.c.from('messages').insert({ id, conversation_id: conv, attachment_path: path, attachment_name: name, attachment_type: 'text/plain', attachment_size: 5 }));
  return { id, path };
}
const opens = async (u, path, bucket = 'attachments') => !!(await u.c.storage.from(bucket).createSignedUrl(path, 60)).data;
const trashed = async (path) => (await sql`select 1 from public.file_trash where name = ${path}`).length === 1;
const exists = async (path) => (await sql`select 1 from storage.objects where name = ${path}`).length === 1;

// ------------------------------------------------------------ deleted messages
const m1 = await send(ann, dm, 'one.txt'), keep = await send(ann, dm, 'keep.txt');
ok(await opens(ben, m1.path), 'a member can open a file');
await must(ann.c.rpc('delete_message', { message_id: m1.id }));
ok(await trashed(m1.path), 'deleting a message lists its file');
ok(!(await opens(ben, m1.path)), 'the others cannot open it any more');
ok(await opens(ben, keep.path), 'other files still open');
await must(ann.c.storage.from('attachments').remove([m1.path]));
ok(!(await exists(m1.path)), 'the sender’s app can still remove it straight away');

const steal = crypto.randomUUID();
const { error: stealErr } = await ben.c.from('messages').insert({ id: steal, conversation_id: dm, attachment_path: keep.path, attachment_name: 'k', attachment_type: 'text/plain', attachment_size: 5 });
if (!stealErr) await must(ben.c.rpc('delete_message', { message_id: steal }));
ok(!(await trashed(keep.path)) && await opens(ben, keep.path), 'a message pointing at someone else’s file cannot delete it');

// ------------------------------------------------------------ deleted accounts
async function fill(u, conv) {
  const m = await send(u, conv, 'mine.txt');
  const avatar = `${u.id}/1.webp`, old = `${u.id}/0.webp`, status = `${u.id}/s.webp`;
  await must(u.c.storage.from('avatars').upload(avatar, photo()));
  await must(u.c.storage.from('avatars').upload(old, photo()));
  await must(u.c.from('profiles').update({ avatar_path: avatar }).eq('id', u.id).select());
  await must(u.c.storage.from('statuses').upload(status, photo()));
  await must(u.c.from('statuses').insert({ photo_path: status }));
  return [m.path, avatar, old, status];
}
const annFiles = [...await fill(ann, dm), keep.path], catFiles = await fill(cat, dm2);
ok(await opens(ben, annFiles[3], 'statuses'), 'Ben can open Ann’s status photo'); // she has written to him
await must(ann.c.rpc('delete_my_account'));
ok((await Promise.all(annFiles.map(trashed))).every(Boolean), 'deleting my account lists chat files, photos and status photos');
ok(!(await opens(ben, annFiles[0])) && !(await opens(ben, keep.path)) && !(await opens(ben, annFiles[3], 'statuses')), 'and hides them at once');

const refused = await boss.c.rpc('admin_delete_user', { target: cat.id });
ok(/Suspend/.test(refused.error?.message ?? ''), 'admin must suspend first');
ok(await opens(ben, catFiles[0]) && !(await trashed(catFiles[0])), 'a refused deletion leaves the files alone');
await must(boss.c.rpc('admin_set_suspended', { target: cat.id, suspend: true, reason: 'test' }));
await must(boss.c.rpc('admin_delete_user', { target: cat.id }));
ok((await Promise.all(catFiles.map(trashed))).every(Boolean), 'admin deletion lists every file');
ok(!(await opens(ben, catFiles[0])), 'and hides them at once');

// ------------------------------------------------------------ the clean-up
ok(!!(await ben.c.rpc('trashed_files', { lim: 10 })).error, 'users cannot list files to delete');
ok(!!(await ben.c.from('file_trash').select('*')).error, 'users cannot read the list');
// The real function when the stack serves it, else the same calls.
const res = await fetch(`${URL_}/functions/v1/expire-media`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: PUB }, body: '{}' }).catch(() => null);
const viaFunction = !!res?.ok;
if (!viaFunction) {
  const rows = await must(admin.rpc('trashed_files', { lim: 1000 }));
  for (const b of new Set(rows.map((r) => r.bucket))) await must(admin.storage.from(b).remove(rows.filter((r) => r.bucket === b).map((r) => r.name)));
}
console.log(viaFunction ? `expire-media answered ${JSON.stringify(await res.json())}` : `expire-media not served here (${res?.status}); same calls made directly`);
ok(!(await Promise.all([...annFiles, ...catFiles].map(exists))).some(Boolean), 'all files are gone');
const [job] = await sql`select command from cron.job where jobname = 'empty-file-trash'`;
await sql.unsafe(job.command);
ok(!(await trashed(annFiles[0])), 'the list is emptied afterwards');

// ------------------------------------------------------------ limits, all at once
const st = await Promise.all(Array.from({ length: 40 }, (_, i) => ben.c.from('statuses').insert({ body: `s${i}` })));
ok(st.filter((r) => !r.error).length === 30, '40 statuses at once: 30 pass', String(st.filter((r) => !r.error).length));
const link = await must(ben.c.rpc('my_invite_link'));
const joined = await Promise.all(Array.from({ length: 14 }, (_, i) => create(`j${i}`, link.code)));
const [{ n }] = await sql`select count(*)::int n from public.invite_link_uses where owner = ${ben.id}`;
ok(joined.filter((r) => !r.error).length === 10 && n === 10, '14 people on one link at once: 10 pass', `${joined.filter((r) => !r.error).length}/${n}`);

// ------------------------------------------------------------ notifications
const dan = await user('dan');
const conv = await must(ben.c.rpc('get_or_create_dm', { other_user: dan.id }));
const grant = await dan.c.from('notification_prefs').upsert({ user_id: dan.id, messages: true });
ok(!grant.error, 'save my choices', grant.error?.message);
ok(!!(await ben.c.from('notification_prefs').upsert({ user_id: dan.id, messages: false })).error, 'not somebody else’s');
ok((await ben.c.from('notification_prefs').select('*')).data?.length === 0, 'and they stay private');
ok(!!(await boss.c.from('muted_chats').insert({ conversation_id: conv })).error, 'mute only chats you are in');

await sql`insert into public.native_push_tokens (token, user_id) values (${'tok-' + run + '-aaaaaaaaaaaaaaaaaaaaaaaa'}, ${dan.id})`;
/** What would be sent for one message, "your turn" and reaction; nothing is really sent. */
async function pushes(change = () => {}) {
  const out = [];
  await sql.begin(async (tx) => {
    for (const [k, v] of [['tchova_push_url', 'http://127.0.0.1:9/x'], ['tchova_push_secret', 'test']]) {
      if (!(await tx`select 1 from vault.decrypted_secrets where name = ${k}`).length) await tx`select vault.create_secret(${v}, ${k})`;
    }
    await change(tx);
    const seen = new Set((await tx`select id from net.http_request_queue`).map((r) => r.id));
    const take = async () => {
      const rows = (await tx`select id, convert_from(body, 'utf8') b from net.http_request_queue order by id`).filter((r) => !seen.has(r.id));
      rows.forEach((r) => seen.add(r.id));
      out.push(rows.map((r) => JSON.parse(r.b).notification).map((q) => `${q.title}|${q.body}`).join(';'));
    };
    await tx`insert into public.messages (conversation_id, sender_id, body) values (${conv}, ${ben.id}, 'segredo')`; await take();
    await tx`select public.push_to_users(array[${dan.id}::uuid], 'ben Test · Billiards', 'Your turn 🎮', ${'/c/' + conv}, 'game-1')`; await take();
    await tx`select public.push_to_users(array[${dan.id}::uuid], 'ben Test reacted ❤️', 'segredo', ${'/c/' + conv}, 'reaction-1')`; await take();
    await tx`select public.push_to_users(array[${dan.id}::uuid], 'New request to join', 'Zé wants to join', '/admin', 'join-request')`; await take();
    throw 'rollback';
  }).catch((e) => { if (e !== 'rollback') throw e; });
  return out;
}
const is = (got, want, name) => ok(JSON.stringify(got) === JSON.stringify(want), name, JSON.stringify(got));
const join = 'New request to join|Zé wants to join';
is(await pushes(), ['ben Test|segredo', 'ben Test · Billiards|Your turn 🎮', 'ben Test reacted ❤️|segredo', join], 'everything on by default');
is(await pushes((tx) => tx`update public.notification_prefs set messages = false where user_id = ${dan.id}`), ['', 'ben Test · Billiards|Your turn 🎮', 'ben Test reacted ❤️|segredo', join], 'messages off');
is(await pushes((tx) => tx`update public.notification_prefs set games = false, reactions = false where user_id = ${dan.id}`), ['ben Test|segredo', '', '', join], 'games and reactions off');
is(await pushes((tx) => tx`insert into public.muted_chats values (${dan.id}, ${conv})`), ['', '', '', join], 'muted chat is silent, other notices still come');
is(await pushes(async (tx) => { await tx`update public.notification_prefs set preview = false where user_id = ${dan.id}`; await tx`update public.profiles set lang = 'pt' where id = ${dan.id}`; }),
  ['ben Test|Nova mensagem', 'ben Test · Bilhar|É a tua vez 🎮', 'ben Test reacted ❤️|À tua mensagem', 'Novo pedido para entrar|Zé quer entrar'], 'text hidden, in Portuguese');

await sql.end();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
