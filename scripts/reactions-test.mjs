// Checks reactions against a LOCAL stack.
//   TEST_URL=http://127.0.0.1:54321 TEST_PUBLISHABLE=... TEST_SECRET=... node scripts/reactions-test.mjs
import { createClient } from '@supabase/supabase-js';

const URL_ = process.env.TEST_URL, PUB = process.env.TEST_PUBLISHABLE, SECRET = process.env.TEST_SECRET;
if (!URL_ || !/^http:\/\/(127\.0\.0\.1|localhost)/.test(URL_)) throw new Error('Set TEST_URL to a local stack');
const admin = createClient(URL_, SECRET, { auth: { persistSession: false } });
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { if (c) pass++; else { fail++; console.log(`✗ ${n} ${x}`); } };
const errs = async (p, re, n) => { const { error } = await p; ok(error && re.test(error.message), n, error ? `(${error.message})` : '(no error)'); };
const run = Math.random().toString(36).slice(2, 7);
await admin.from('invites').upsert({ code: `RT-${run.toUpperCase()}`, max_uses: 50, uses: 0 });
async function user(k) {
  const email = `${k}-${run}@example.com`;
  const { error } = await admin.auth.admin.createUser({ email, password: 'test-password', email_confirm: true,
    user_metadata: { username: `${k}_${run}`, first_name: k, last_name: 'T', display_name: `${k} T`, invite_code: `RT-${run.toUpperCase()}` } });
  if (error) throw error;
  const c = createClient(URL_, PUB, { auth: { persistSession: false } });
  const { data } = await c.auth.signInWithPassword({ email, password: 'test-password' });
  return { c, id: data.user.id };
}
const [a, b, x] = await Promise.all(['ra', 'rb', 'rx'].map(user));
const dm = (await a.c.rpc('get_or_create_dm', { other_user: b.id })).data;
const { data: msg } = await a.c.from('messages').insert({ conversation_id: dm, body: 'hello' }).select('id').single();
const list = async (u) => (await u.c.from('message_reactions').select('user_id, emoji').eq('message_id', msg.id)).data ?? [];

ok(!(await b.c.rpc('react', { message: msg.id, emoji: '❤️' })).error, 'react');
ok((await list(a)).length === 1 && (await list(a))[0].emoji === '❤️', 'sender sees reaction');
ok(!(await b.c.rpc('react', { message: msg.id, emoji: '😂' })).error, 'change reaction');
ok((await list(b)).length === 1 && (await list(b))[0].emoji === '😂', 'one reaction per person');
ok(!(await a.c.rpc('react', { message: msg.id, emoji: '😂' })).error, 'own message reaction');
ok((await list(a)).length === 2, 'two people reacted');
await b.c.rpc('react', { message: msg.id, emoji: '😂' });
ok((await list(a)).length === 1, 'same emoji again removes it');
ok((await list(x)).length === 0, 'outsider cannot read reactions');
await errs(x.c.rpc('react', { message: msg.id, emoji: '👍' }), /not found/i, 'outsider cannot react');
await errs(b.c.rpc('react', { message: msg.id, emoji: 'x'.repeat(40) }), /reaction/i, 'long text refused');
const { error: insErr } = await b.c.from('message_reactions').insert({ message_id: msg.id, user_id: b.id, emoji: '👍' });
ok(!!insErr, 'no direct inserts');
await b.c.rpc('block_user', { target: a.id });
await errs(b.c.rpc('react', { message: msg.id, emoji: '👍' }), /blocked/i, 'blocked chat: no reactions');
await b.c.rpc('unblock_user', { target: a.id });
await a.c.rpc('delete_message', { message_id: msg.id });
ok((await admin.from('message_reactions').select('*').eq('message_id', msg.id)).data.length === 0, 'deleting the message clears reactions');
await errs(b.c.rpc('react', { message: msg.id, emoji: '👍' }), /deleted/i, 'no reactions on deleted messages');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
