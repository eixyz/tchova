// Creates three demo accounts with a DM and a group, so the app has
// something to show. Safe to run again: existing demo users are reused and
// chats are only seeded once.
//
//   npm run db:seed
//
// Sign in with ana@example.com / bruno@example.com / carla@example.com,
// password: demo-password
import { createClient } from '@supabase/supabase-js';

process.loadEnvFile(new URL('../.env.local', import.meta.url));
const URL_ = process.env.VITE_SUPABASE_URL;
const PUBLIC_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const admin = createClient(URL_, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const PASSWORD = 'demo-password';

const people = [
  { key: 'ana', name: 'Ana Silva' },
  { key: 'bruno', name: 'Bruno Costa' },
  { key: 'carla', name: 'Carla Mendes' },
];

// Sign-up is invite-only; the demo accounts share one code made with the secret key.
const SEED_INVITE = 'DEMO-SEED';
const { error: inviteError } = await admin.from('invites').upsert({ code: SEED_INVITE, max_uses: 50, uses: 0 });
if (inviteError) throw inviteError;

async function user({ key, name }) {
  const email = `${key}@example.com`;
  const { error } = await admin.auth.admin.createUser({
    email, password: PASSWORD, email_confirm: true,
    user_metadata: { username: key, first_name: name.split(' ')[0], last_name: name.split(' ').slice(1).join(' '), invite_code: SEED_INVITE },
  });
  if (error && !/already been registered|already exists/i.test(error.message)) throw error;
  const client = createClient(URL_, PUBLIC_KEY, { auth: { persistSession: false } });
  const { data, error: signInError } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (signInError) throw signInError;
  return { id: data.user.id, client };
}

async function say(who, conversation_id, body, extra = {}) {
  const { data, error } = await who.client.from('messages').insert({ conversation_id, body, ...extra }).select('id').single();
  if (error) throw error;
  await new Promise((r) => setTimeout(r, 40)); // distinct timestamps
  return data.id;
}

const [ana, bruno, carla] = await Promise.all(people.map(user));

const { data: dm } = await ana.client.rpc('get_or_create_dm', { other_user: bruno.id });
const { count } = await ana.client.from('messages').select('id', { count: 'exact', head: true }).eq('conversation_id', dm);

if (count === 0) {
  await say(ana, dm, 'Olá Bruno! Are you free on Saturday? 😊');
  const q = await say(bruno, dm, 'Hi Ana! Yes, after 10. What do you have in mind?');
  await say(ana, dm, 'Football at the beach, then lunch 🌊⚽', { reply_to_id: q });
  await say(bruno, dm, 'Count me in!');

  const { data: group } = await ana.client.rpc('create_group', {
    group_title: 'Saturday crew', member_ids: [bruno.id, carla.id],
  });
  await say(ana, group, 'Welcome everyone! Saturday at 10, Costa do Sol.');
  await say(carla, group, 'Perfect, I will bring drinks 🥤');
  await say(bruno, group, 'And I have the ball.');
  await ana.client.rpc('mark_read', { conv: group });
  console.log('Seeded a DM (Ana ↔ Bruno) and a group (Saturday crew).');
} else {
  console.log('Demo chats already exist; nothing to do.');
}

console.log(`Demo accounts: ana@example.com, bruno@example.com, carla@example.com (password: ${PASSWORD})`);
process.exit(0);
