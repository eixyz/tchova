// Checks personal invite links and requests to join against a LOCAL stack.
//
//   TEST_URL=http://127.0.0.1:54321 TEST_PUBLISHABLE=... TEST_SECRET=... node scripts/join-test.mjs
//
// Creates throwaway users; never point it at production.
import { createClient } from '@supabase/supabase-js';

const URL_ = process.env.TEST_URL;
const PUB = process.env.TEST_PUBLISHABLE;
const SECRET = process.env.TEST_SECRET;
if (!URL_ || !/^http:\/\/(127\.0\.0\.1|localhost)/.test(URL_)) throw new Error('Set TEST_URL to a local stack');

const admin = createClient(URL_, SECRET, { auth: { persistSession: false } });
const anon = createClient(URL_, PUB, { auth: { persistSession: false } });
let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => {
  if (cond) pass++; else { fail++; console.log(`✗ ${name} ${extra}`); }
};
const errs = async (p, re, name) => {
  const { error } = await p;
  ok(error && re.test(error.message), name, error ? `(${error.message})` : '(no error)');
};

const run = Math.random().toString(36).slice(2, 7).toLowerCase();
await admin.from('invites').upsert({ code: `JT-${run.toUpperCase()}`, max_uses: 50, uses: 0 });

/** Makes an account (code optional) and signs it in. */
async function user(key, code) {
  const email = `${key}-${run}@example.com`;
  const meta = { username: `${key}_${run}`, first_name: key, last_name: 'Test', display_name: `${key} Test` };
  if (code !== undefined) meta.invite_code = code;
  const { error } = await admin.auth.admin.createUser({ email, password: 'test-password', email_confirm: true, user_metadata: meta });
  if (error) return { error };
  const c = createClient(URL_, PUB, { auth: { persistSession: false } });
  const { data, error: e2 } = await c.auth.signInWithPassword({ email, password: 'test-password' });
  if (e2) throw e2;
  return { c, id: data.user.id };
}
const profile = async (id) => (await admin.from('profiles').select('*').eq('id', id).single()).data;

// Owner (old-style code) and an admin.
const own = await user('own', `JT-${run.toUpperCase()}`);
const adm = await user('adm', `JT-${run.toUpperCase()}`);
await admin.from('profiles').update({ role: 'admin' }).eq('id', adm.id);
ok((await profile(own.id)).pending_since === null, 'old code: account active');

// ------------------------------------------------------------ personal link
const { data: link, error: le } = await own.c.rpc('my_invite_link');
ok(!le && /^OWN[A-Z0-9]*-[A-Z0-9]{6}$/.test(link?.code ?? ''), 'personal link made', le?.message ?? link?.code);
const again = (await own.c.rpc('my_invite_link')).data;
ok(again?.code === link.code, 'same link on second ask');
ok((await anon.rpc('invite_valid', { code: link.code.toLowerCase() })).data === true, 'link code valid (any case)');
ok((await anon.rpc('invite_link_owner_name', { code: link.code })).data === 'own Test', 'link shows who invited');
ok((await anon.rpc('invite_valid', { code: 'OWN-ZZZZZZ' })).data === false, 'made-up code invalid');

const f1 = await user('fa', link.code);
const p1 = await profile(f1.id);
ok(!f1.error && p1.pending_since === null && p1.invited_by === own.id, 'joined with link: active, invited_by set', f1.error?.message);
ok((await own.c.from('invite_links').select('uses').single()).data?.uses === 1, 'link use counted');
ok(!(await f1.c.rpc('get_or_create_dm', { other_user: own.id })).error, 'link joiner can chat');

// Off, on, reset
await own.c.rpc('set_invite_link_enabled', { on_off: false });
ok((await anon.rpc('invite_valid', { code: link.code })).data === false, 'link off: invalid');
ok((await user('fb', link.code)).error, 'link off: sign-up refused');
await own.c.rpc('set_invite_link_enabled', { on_off: true });
const reset = (await own.c.rpc('reset_invite_link')).data;
ok(reset?.code && reset.code !== link.code, 'reset gives a new code');
ok((await anon.rpc('invite_valid', { code: link.code })).data === false, 'old code dead after reset');
ok((await anon.rpc('invite_valid', { code: reset.code })).data === true, 'new code works');

// Wrong code is an error (so people can fix a typo), not a silent request.
ok(/invite|Database error/i.test((await user('fc', 'NOPE-123456')).error?.message ?? ''), 'wrong code refused');

// Others can't read someone else's link or use the functions as anon.
ok(((await f1.c.from('invite_links').select('*')).data ?? []).length === 0, 'cannot read others\' links');
await errs(anon.rpc('my_invite_link'), /permission|denied/i, 'anon cannot make links');

// 10 a day
for (let i = 0; i < 9; i++) await user(`m${i}`, reset.code);
ok((await anon.rpc('invite_valid', { code: reset.code })).data === false, '10 sign-ups a day: link pauses');
ok((await user('m10', reset.code)).error, '11th sign-up the same day refused');

// --------------------------------------------------------------- requests
const pen = await user('pen'); // no code
const pp = await profile(pen.id);
ok(!pen.error && pp.pending_since !== null, 'no code: account pending', pen.error?.message);
const seen = (await pen.c.from('profiles').select('id')).data ?? [];
ok(seen.length === 1 && seen[0].id === pen.id, 'pending sees only themselves');
ok(((await pen.c.rpc('search_profiles', { q: 'own' })).data ?? []).length === 0, 'pending cannot search people');
ok(!((await own.c.from('profiles').select('id')).data ?? []).some((p) => p.id === pen.id), 'others cannot see pending');
await errs(pen.c.rpc('get_or_create_dm', { other_user: own.id }), /pending|approved|permission/i, 'pending cannot start a chat');
await errs(own.c.rpc('get_or_create_dm', { other_user: pen.id }), /approved|not found|permission|exist/i, 'nobody can chat with pending');
await errs(pen.c.rpc('create_invite'), /pending|approved|permission/i, 'pending cannot make codes');
await errs(pen.c.rpc('my_invite_link'), /invite people|permission/i, 'pending has no link');

await errs(own.c.rpc('admin_join_requests'), /admin|permission/i, 'non-admin cannot list requests');
const reqs = (await adm.c.rpc('admin_join_requests')).data ?? [];
ok(reqs.some((r) => r.id === pen.id && r.email_confirmed === true), 'admin sees the request');
await errs(own.c.rpc('admin_review_request', { target: pen.id, approve: true }), /admin|permission/i, 'non-admin cannot approve');
ok(!(await adm.c.rpc('admin_review_request', { target: pen.id, approve: true })).error, 'admin approves');
ok((await profile(pen.id)).pending_since === null, 'approved account active');
ok(!(await pen.c.rpc('get_or_create_dm', { other_user: own.id })).error, 'approved can chat');
await errs(adm.c.rpc('admin_review_request', { target: pen.id, approve: true }), /already/i, 'second review refused');

const pen2 = await user('pentwo');
ok(!(await adm.c.rpc('admin_review_request', { target: pen2.id, approve: false })).error, 'admin declines');
ok((await admin.from('profiles').select('id').eq('id', pen2.id)).data?.length === 0, 'declined account deleted');

// A pending person can enter a code later and get in.
{
  const late = await user('late');
  ok((await profile(late.id)).pending_since !== null, 'late: pending first');
  await errs(late.c.rpc('redeem_invite', { code: 'NOPE-123456' }), /invite/, 'late: wrong code refused');
  ok(!(await late.c.rpc('redeem_invite', { code: `JT-${run.toUpperCase()}` })).error, 'late: code accepted');
  ok((await profile(late.id)).pending_since === null, 'late: now active');
}

// Public sign-up without a code works (it becomes a request).
{
  const { error } = await anon.auth.signUp({ email: `pub-${run}@example.com`, password: 'test-password',
    options: { data: { username: `pub_${run}`, first_name: 'Pub', last_name: 'Test', display_name: 'Pub Test' } } });
  ok(!error, 'public sign-up without code accepted', error?.message);
  const { data } = await admin.from('profiles').select('pending_since').eq('username', `pub_${run}`).single();
  ok(data?.pending_since !== null, 'public sign-up without code is pending');
}

// Suspending turns the link off.
const sus = await user('sus', `JT-${run.toUpperCase()}`);
const sl = (await sus.c.rpc('my_invite_link')).data;
await adm.c.rpc('admin_set_suspended', { target: sus.id, suspend: true, reason: 'test' });
ok((await anon.rpc('invite_valid', { code: sl.code })).data === false, 'suspended owner: link dead');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
