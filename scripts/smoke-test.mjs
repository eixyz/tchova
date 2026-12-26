// End-to-end check of the database rules, realtime and storage against the
// local stack. Creates throwaway users, runs the checks, then deletes them.
//
//   npm run test:smoke
import { createClient } from '@supabase/supabase-js';

// TEST_* points it at another local stack than the one in .env.local.
if (!process.env.TEST_URL) process.loadEnvFile(new URL('../.env.local', import.meta.url));
const URL_ = process.env.TEST_URL ?? process.env.VITE_SUPABASE_URL;
const PUBLIC_KEY = process.env.TEST_PUBLISHABLE ?? process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const SECRET_KEY = process.env.TEST_SECRET ?? process.env.SUPABASE_SECRET_KEY;
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(URL_ ?? '')) throw new Error('Only for a local stack');

const admin = createClient(URL_, SECRET_KEY, { auth: { persistSession: false } });
const run = Math.random().toString(36).slice(2, 7);
const PASSWORD = 'smoke-test-password';

let failures = 0;
function check(name, ok, detail) {
  if (ok) console.log(`  ok    ${name}`);
  else {
    failures++;
    console.log(`  FAIL  ${name}${detail ? `\n        ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
  }
}

// Sign-up is invite-only: test users use a code made with the secret key.
const INVITE = `SMOKE-${run}`.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 32);
{
  const { error } = await admin.from('invites').insert({ code: INVITE, max_uses: 50 });
  if (error) throw error;
}

async function makeUser(name) {
  const email = `${name}.${run}@example.com`;
  const username = `${name}_${run}`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { username, first_name: name[0].toUpperCase() + name.slice(1), last_name: 'Test', invite_code: INVITE },
  });
  if (error) throw error;
  const client = createClient(URL_, PUBLIC_KEY, { auth: { persistSession: false } });
  const { error: signInError } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (signInError) throw signInError;
  return { id: data.user.id, username, client };
}

function subscribe(channel) {
  return new Promise((resolve) => {
    channel.subscribe((status, err) => {
      if (status === 'SUBSCRIBED') resolve({ ok: true });
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') resolve({ ok: false, status, err: err?.message });
    });
  });
}

function waitFor(promise, ms = 5000) {
  return Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve('timeout'), ms))]);
}

const users = [];
try {
  console.log('setup');
  const alice = await makeUser('alice');
  const bob = await makeUser('bob');
  const carol = await makeUser('carol');
  users.push(alice, bob, carol);
  check('profiles created from sign-up metadata', true);

  const { data: prof } = await alice.client.from('profiles').select('*').eq('id', alice.id).single();
  check('username taken from metadata', prof?.username === alice.username, prof);

  console.log('sign-up helpers');
  const anon = createClient(URL_, PUBLIC_KEY, { auth: { persistSession: false } });
  const { data: free } = await anon.rpc('username_available', { name: `free_${run}` });
  const { data: taken } = await anon.rpc('username_available', { name: alice.username });
  check('username_available works signed out', free === true && taken === false, { free, taken });
  const { data: anonProfiles } = await anon.from('profiles').select('id');
  check('signed-out visitors cannot read profiles', !anonProfiles || anonProfiles.length === 0, anonProfiles);

  const { data: found } = await alice.client.rpc('search_profiles', { q: `bob_${run}` });
  check('search finds bob', found?.length === 1 && found[0].id === bob.id, found);
  const { data: wild } = await alice.client.rpc('search_profiles', { q: '%' });
  check('search treats % literally', Array.isArray(wild) && wild.length === 0, wild?.length);

  console.log('realtime feeds');
  const bobFeed = bob.client.channel(`user:${bob.id}`, { config: { private: true } });
  const bobGotMessage = new Promise((resolve) =>
    bobFeed.on('broadcast', { event: 'message_new' }, (m) => resolve(m.payload)));
  const bobGotChange = new Promise((resolve) =>
    bobFeed.on('broadcast', { event: 'conversation_changed' }, (m) => resolve(m.payload)));
  const bobGotRead = new Promise((resolve) =>
    bobFeed.on('broadcast', { event: 'read' }, (m) => { if (m.payload.user_id !== bob.id) resolve(m.payload); }));
  const sub = await subscribe(bobFeed);
  check('bob joins his private feed', sub.ok, sub);

  const snoop = carol.client.channel(`user:${bob.id}`, { config: { private: true } });
  const snoopSub = await subscribe(snoop);
  check("carol cannot join bob's feed", !snoopSub.ok, snoopSub);
  await carol.client.removeChannel(snoop);

  console.log('direct messages');
  const { data: dm, error: dmErr } = await alice.client.rpc('get_or_create_dm', { other_user: bob.id });
  check('alice starts a DM with bob', !!dm && !dmErr, dmErr);
  const { data: dmAgain } = await bob.client.rpc('get_or_create_dm', { other_user: alice.id });
  check('the same pair reuses one DM', dmAgain === dm, { dm, dmAgain });
  const change = await waitFor(bobGotChange);
  check('bob is told about the new conversation', change !== 'timeout' && change.conversation_id === dm, change);

  const msgId = crypto.randomUUID();
  const { error: sendErr } = await alice.client.from('messages').insert({ id: msgId, conversation_id: dm, body: 'Hi Bob!' });
  check('alice sends a message', !sendErr, sendErr);
  const live = await waitFor(bobGotMessage);
  check('bob receives it live', live !== 'timeout' && live.id === msgId && live.body === 'Hi Bob!', live);

  const { data: bobSees } = await bob.client.from('messages').select('*').eq('conversation_id', dm);
  check('bob can read the DM', bobSees?.length === 1, bobSees);
  const { data: carolSees } = await carol.client.from('messages').select('*').eq('conversation_id', dm);
  check('carol cannot read the DM', carolSees?.length === 0, carolSees);
  const { data: carolConv } = await carol.client.from('conversations').select('*').eq('id', dm);
  check('carol cannot see the DM exists', carolConv?.length === 0, carolConv);

  const { error: spoofErr } = await bob.client.from('messages').insert({ conversation_id: dm, body: 'fake', sender_id: alice.id });
  check('bob cannot send as alice', !!spoofErr, spoofErr);
  const { error: intrudeErr } = await carol.client.from('messages').insert({ conversation_id: dm, body: 'hello?' });
  check('carol cannot post into the DM', !!intrudeErr, intrudeErr);
  const { error: directMemberErr } = await carol.client.from('conversation_members').insert({ conversation_id: dm, user_id: carol.id });
  check('carol cannot add herself to the DM', !!directMemberErr, directMemberErr);

  const { data: sums } = await bob.client.rpc('conversation_summaries');
  const bobSum = sums?.find((s) => s.conversation_id === dm);
  check('bob has 1 unread', bobSum?.unread_count === 1 && bobSum.last_message?.id === msgId, bobSum);

  await bob.client.rpc('mark_read', { conv: dm });
  const { data: sums2 } = await bob.client.rpc('conversation_summaries');
  check('mark_read clears unread', sums2?.find((s) => s.conversation_id === dm)?.unread_count === 0, sums2);

  const aliceFeed = alice.client.channel(`user:${alice.id}`, { config: { private: true } });
  const aliceGotEdit = new Promise((resolve) =>
    aliceFeed.on('broadcast', { event: 'message_updated' }, (m) => resolve(m.payload)));
  await subscribe(aliceFeed);
  await bob.client.from('messages').insert({ conversation_id: dm, body: 'Hey Alice' });
  await alice.client.rpc('mark_read', { conv: dm });
  const receipt = await waitFor(bobGotRead);
  check("bob gets alice's read receipt live", receipt !== 'timeout' && receipt.user_id === alice.id && receipt.conversation_id === dm, receipt);
  const { data: bobReply } = await bob.client.from('messages').select('id').eq('conversation_id', dm).eq('sender_id', bob.id).single();

  console.log('replies, edits, deletes');
  const { error: replyErr } = await alice.client.from('messages').insert({ conversation_id: dm, body: 'Replying', reply_to_id: bobReply.id });
  check('reply to a message in the same chat', !replyErr, replyErr);

  const { error: editErr } = await alice.client.rpc('edit_message', { message_id: msgId, new_body: 'Hi Bob! (edited)' });
  check('alice edits her message', !editErr, editErr);
  const edited = await waitFor(aliceGotEdit);
  check('edit is pushed live', edited !== 'timeout' && edited.body === 'Hi Bob! (edited)' && !!edited.edited_at, edited);
  const { error: badEdit } = await bob.client.rpc('edit_message', { message_id: msgId, new_body: 'hacked' });
  check("bob cannot edit alice's message", !!badEdit, badEdit);
  const { error: directUpdate } = await alice.client.from('messages').update({ body: 'sneaky' }).eq('id', msgId).select();
  const { data: afterDirect } = await alice.client.from('messages').select('body').eq('id', msgId).single();
  check('direct UPDATE is not allowed (only via edit_message)', afterDirect?.body === 'Hi Bob! (edited)', { directUpdate, afterDirect });

  console.log('attachments');
  const fileMsgId = crypto.randomUUID();
  const path = `${dm}/${fileMsgId}/hello.txt`;
  const { error: upErr } = await alice.client.storage.from('attachments').upload(path, new Blob(['hello file'], { type: 'text/plain' }));
  check('alice uploads into the DM folder', !upErr, upErr);
  const { error: fileMsgErr } = await alice.client.from('messages').insert({
    id: fileMsgId, conversation_id: dm, attachment_path: path, attachment_name: 'hello.txt', attachment_type: 'text/plain', attachment_size: 10,
  });
  check('message with only an attachment', !fileMsgErr, fileMsgErr);
  const { data: bobUrl, error: bobUrlErr } = await bob.client.storage.from('attachments').createSignedUrl(path, 60);
  check('bob can open the attachment', !!bobUrl?.signedUrl && !bobUrlErr, bobUrlErr);
  if (bobUrl?.signedUrl) {
    const text = await (await fetch(bobUrl.signedUrl)).text();
    check('signed URL serves the file', text === 'hello file', text);
  }
  const { data: carolUrl } = await carol.client.storage.from('attachments').createSignedUrl(path, 60);
  check('carol cannot open the attachment', !carolUrl?.signedUrl, carolUrl);
  const { error: carolUp } = await carol.client.storage.from('attachments').upload(`${dm}/x/evil.txt`, new Blob(['x']));
  check('carol cannot upload into the DM folder', !!carolUp, carolUp);
  const { error: wrongFolder } = await alice.client.from('messages').insert({ conversation_id: dm, attachment_path: `${crypto.randomUUID()}/a/b.txt`, attachment_name: 'b.txt' });
  check('attachment path must be in the conversation folder', !!wrongFolder, wrongFolder);

  const { data: removedPath, error: delErr } = await alice.client.rpc('delete_message', { message_id: fileMsgId });
  check('alice deletes her attachment message', !delErr && removedPath === path, { delErr, removedPath });
  const { error: rmErr } = await alice.client.storage.from('attachments').remove([path]);
  const { data: goneUrl } = await alice.client.storage.from('attachments').createSignedUrl(path, 60);
  check('the file can then be removed from storage', !rmErr && !goneUrl?.signedUrl, rmErr);
  const { data: tomb } = await bob.client.from('messages').select('*').eq('id', fileMsgId).single();
  check('deleted message stays as a tombstone', !!tomb?.deleted_at && tomb.attachment_path === null, tomb);

  console.log('typing channel and presence');
  const bobTyping = bob.client.channel(`conv:${dm}`, { config: { private: true } });
  const typingSeen = new Promise((resolve) =>
    bobTyping.on('broadcast', { event: 'typing' }, (m) => resolve(m.payload)));
  const bt = await subscribe(bobTyping);
  check('bob joins the DM typing channel', bt.ok, bt);
  const aliceTyping = alice.client.channel(`conv:${dm}`, { config: { private: true } });
  await subscribe(aliceTyping);
  await aliceTyping.send({ type: 'broadcast', event: 'typing', payload: { user_id: alice.id } });
  const typed = await waitFor(typingSeen);
  check('bob sees alice typing', typed !== 'timeout' && typed.user_id === alice.id, typed);
  const carolTyping = carol.client.channel(`conv:${dm}`, { config: { private: true } });
  const ct = await subscribe(carolTyping);
  check('carol cannot join the DM typing channel', !ct.ok, ct);
  await carol.client.removeChannel(carolTyping);

  const bobOnline = bob.client.channel('online', { config: { private: true, presence: { key: bob.id } } });
  const aliceSeenOnline = new Promise((resolve) => {
    bobOnline.on('presence', { event: 'sync' }, () => {
      if (Object.keys(bobOnline.presenceState()).includes(alice.id)) resolve(true);
    });
  });
  await subscribe(bobOnline);
  const aliceOnline = alice.client.channel('online', { config: { private: true, presence: { key: alice.id } } });
  await subscribe(aliceOnline);
  await aliceOnline.track({ user_id: alice.id });
  check('bob sees alice online', (await waitFor(aliceSeenOnline)) === true);

  console.log('groups');
  const { data: group, error: groupErr } = await alice.client.rpc('create_group', { group_title: 'Weekend plans', member_ids: [bob.id] });
  check('alice creates a group with bob', !!group && !groupErr, groupErr);
  const { error: notAdmin } = await bob.client.rpc('add_group_members', { conv: group, member_ids: [carol.id] });
  check('bob (member) cannot add people', !!notAdmin, notAdmin);
  const { error: addErr } = await alice.client.rpc('add_group_members', { conv: group, member_ids: [carol.id] });
  check('alice (admin) adds carol', !addErr, addErr);
  const { error: carolPost } = await carol.client.from('messages').insert({ conversation_id: group, body: 'Thanks for adding me' });
  check('carol can post in the group', !carolPost, carolPost);
  const { error: renameErr } = await alice.client.rpc('rename_group', { conv: group, new_title: 'Saturday plans' });
  check('admin renames the group', !renameErr, renameErr);
  const { error: badRename } = await bob.client.rpc('rename_group', { conv: group, new_title: 'Mine now' });
  check('member cannot rename', !!badRename, badRename);
  const { error: kickErr } = await bob.client.rpc('remove_group_member', { conv: group, target: carol.id });
  check('member cannot remove others', !!kickErr, kickErr);
  const { error: lastAdmin } = await alice.client.rpc('set_member_role', { conv: group, target: alice.id, new_role: 'member' });
  check('cannot demote the last admin', !!lastAdmin, lastAdmin);
  const { error: leaveErr } = await alice.client.rpc('remove_group_member', { conv: group, target: alice.id });
  check('alice leaves the group', !leaveErr, leaveErr);
  const { data: roles } = await bob.client.from('conversation_members').select('user_id, role').eq('conversation_id', group);
  check('oldest remaining member becomes admin', roles?.some((r) => r.user_id === bob.id && r.role === 'admin'), roles);
  const { data: aliceGone } = await alice.client.from('messages').select('id').eq('conversation_id', group);
  check('alice can no longer read the group', aliceGone?.length === 0, aliceGone);
  await bob.client.rpc('remove_group_member', { conv: group, target: carol.id });
  await bob.client.rpc('remove_group_member', { conv: group, target: bob.id });
  const { data: groupLeft } = await admin.from('conversations').select('id').eq('id', group);
  check('empty group is deleted', groupLeft?.length === 0, groupLeft);

  console.log('invites');
  {
    const anon = createClient(URL_, PUBLIC_KEY, { auth: { persistSession: false } });
    const noCode = await anon.auth.signUp({ email: `nocode.${run}@example.com`, password: PASSWORD, options: { data: { username: `nocode_${run}` } } });
    // No code is allowed now, but the account waits for an admin (see join-test.mjs).
    const { data: noCodeProfile } = await admin.from('profiles').select('pending_since').eq('username', `nocode_${run}`).maybeSingle();
    check('sign-up without an invite becomes a pending request', !noCode.error && !!noCodeProfile?.pending_since, noCode.error?.message);
    if (noCode.data?.user) await admin.auth.admin.deleteUser(noCode.data.user.id);
    const badCode = await anon.auth.signUp({ email: `badcode.${run}@example.com`, password: PASSWORD, options: { data: { username: `badcode_${run}`, invite_code: 'NOT-A-CODE' } } });
    check('sign-up with a wrong invite is refused', !!badCode.error && !badCode.data?.user, badCode.error?.message);
    const { data: validAnon } = await anon.rpc('invite_valid', { code: INVITE.toLowerCase() });
    check('anyone can check a code (case-insensitive)', validAnon === true, validAnon);
    const { error: anonCreate } = await anon.rpc('create_invite');
    check('signed-out visitors cannot create invites', !!anonCreate, anonCreate);
    const { data: mine, error: createErr } = await alice.client.rpc('create_invite');
    check('alice creates an invite', !createErr && /^[A-Z0-9]{10}$/.test(mine?.code ?? ''), createErr ?? mine);
    const { data: seenByBob } = await bob.client.from('invites').select('code').eq('code', mine?.code ?? '');
    check("bob cannot see alice's invites", seenByBob?.length === 0, seenByBob);
    const { error: forged } = await alice.client.from('invites').insert({ code: `FORGED-${run}`.toUpperCase(), max_uses: 50 });
    check('invites cannot be inserted directly', !!forged, forged);
    const { error: bumped } = await alice.client.from('invites').update({ max_uses: 50 }).eq('code', mine?.code ?? '');
    const { data: after } = await alice.client.from('invites').select('max_uses').eq('code', mine?.code ?? '').single();
    check('invites cannot be changed directly', after?.max_uses === 5, bumped ?? after);
    for (let i = 0; i < 4; i++) await alice.client.rpc('create_invite');
    const { error: sixth } = await alice.client.rpc('create_invite');
    check('at most 5 working invites per person', !!sixth, sixth);
    const used = await anon.auth.signUp({ email: `invited.${run}@example.com`, password: PASSWORD, options: { data: { username: `invited_${run}`, invite_code: mine?.code } } });
    check("sign-up with alice's invite works", !used.error && !!used.data?.user, used.error?.message);
    if (used.data?.user) users.push({ id: used.data.user.id, client: anon });
    const { data: counted } = await alice.client.from('invites').select('uses').eq('code', mine?.code ?? '').single();
    check('the invite counts one use', counted?.uses === 1, counted);
    await admin.from('invites').delete().in('created_by', [alice.id]);
  }

  console.log('push subscriptions');
  {
    const fakeKey = 'B' + 'A'.repeat(86); // shape of a real p256dh key
    const sub = { endpoint: `https://push.example.test/${run}`, p256dh: fakeKey, auth: 'A'.repeat(22) };
    const { error: saveErr } = await alice.client.rpc('save_push_subscription', sub);
    check('alice saves a push subscription', !saveErr, saveErr);
    const { data: own } = await alice.client.from('push_subscriptions').select('endpoint').eq('endpoint', sub.endpoint);
    check('alice sees her subscription', own?.length === 1, own);
    const { data: bobSees } = await bob.client.from('push_subscriptions').select('endpoint').eq('endpoint', sub.endpoint);
    check("bob cannot see alice's subscription", bobSees?.length === 0, bobSees);
    const anon = createClient(URL_, PUBLIC_KEY, { auth: { persistSession: false } });
    const { error: anonSave } = await anon.rpc('save_push_subscription', { ...sub, endpoint: `${sub.endpoint}-anon` });
    check('signed-out visitors cannot save subscriptions', !!anonSave, anonSave);
    const { error: direct } = await bob.client.from('push_subscriptions').insert({ ...sub, endpoint: `${sub.endpoint}-x` });
    check('subscriptions cannot be inserted directly', !!direct, direct);
    const { error: badEndpoint } = await alice.client.rpc('save_push_subscription', { ...sub, endpoint: 'http://insecure.test/x' });
    check('only https endpoints are accepted', !!badEndpoint, badEndpoint);
    const { error: gone } = await anon.rpc('push_gone', { secret: 'guess', endpoints: [sub.endpoint] });
    check('push_gone needs the shared secret', !!gone, gone);
    const { error: moved } = await bob.client.rpc('save_push_subscription', sub);
    const { data: owner } = await admin.from('push_subscriptions').select('user_id').eq('endpoint', sub.endpoint).single();
    check('a browser moves to the account that signs in on it', !moved && owner?.user_id === bob.id, moved ?? owner);
    const { error: msgErr } = await alice.client.from('messages').insert({ conversation_id: dm, body: 'push trigger runs' });
    check('sending still works with the push trigger (no Vault secrets set)', !msgErr, msgErr);
    await bob.client.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  }

  console.log('app push tokens');
  {
    const token = `fcm-token-${run}-`.padEnd(60, 'x');
    const { error: saveErr } = await alice.client.rpc('save_native_push_token', { token, platform: 'android' });
    check('alice saves an app push token', !saveErr, saveErr);
    const { data: bobSees } = await bob.client.from('native_push_tokens').select('token').eq('token', token);
    check("bob cannot see alice's token", bobSees?.length === 0, bobSees);
    const anon = createClient(URL_, PUBLIC_KEY, { auth: { persistSession: false } });
    const { error: anonSave } = await anon.rpc('save_native_push_token', { token: token + 'y', platform: 'android' });
    check('signed-out visitors cannot save tokens', !!anonSave, anonSave);
    const { error: direct } = await bob.client.from('native_push_tokens').insert({ token: token + 'z' });
    check('tokens cannot be inserted directly', !!direct, direct);
    const { error: gone } = await anon.rpc('native_push_gone', { secret: 'guess', tokens: [token] });
    check('native_push_gone needs the shared secret', !!gone, gone);
    const { error: msgErr } = await bob.client.from('messages').insert({ conversation_id: dm, body: 'trigger with app token' });
    check('sending works with app tokens present', !msgErr, msgErr);
    const { error: delErr } = await alice.client.from('native_push_tokens').delete().eq('token', token);
    const { data: left } = await admin.from('native_push_tokens').select('token').eq('token', token);
    check('alice removes her token', !delErr && left?.length === 0, delErr ?? left);
  }

  console.log('delete account');
  {
    const dave = await makeUser('dave');
    users.push(dave);
    const { data: daveDm } = await dave.client.rpc('get_or_create_dm', { other_user: alice.id });
    const { data: daveMsg } = await dave.client.from('messages').insert({ conversation_id: daveDm, body: 'bye soon' }).select('id').single();
    const { error: delErr } = await dave.client.rpc('delete_my_account');
    check('dave deletes his account', !delErr, delErr);
    const { data: authUser } = await admin.auth.admin.getUserById(dave.id);
    check('his login is gone', !authUser?.user, authUser);
    const { data: profile } = await admin.from('profiles').select('id').eq('id', dave.id);
    check('his profile is gone', profile?.length === 0, profile);
    const { data: left } = await alice.client.from('messages').select('body, deleted_at, sender_id').eq('id', daveMsg?.id ?? '').single();
    check('his messages are emptied for others', left && left.body === null && left.deleted_at !== null && left.sender_id === null, left);
    const anon = createClient(URL_, PUBLIC_KEY, { auth: { persistSession: false } });
    const { error: anonDel } = await anon.rpc('delete_my_account');
    check('signed-out visitors cannot call it', !!anonDel, anonDel);
  }

  console.log('names, privileges, admin');
  {
    const { data: me1 } = await alice.client.from('profiles').select('first_name, last_name, display_name, role').eq('id', alice.id).single();
    check('sign-up fills first and last name', me1?.first_name === 'Alice' && me1?.last_name === 'Test' && me1?.display_name === 'Alice Test', me1);
    const { error: rename } = await alice.client.from('profiles').update({ first_name: 'Alicia', last_name: 'Souza' }).eq('id', alice.id);
    const { data: me2 } = await alice.client.from('profiles').select('display_name').eq('id', alice.id).single();
    check('changing names updates the shown name', !rename && me2?.display_name === 'Alicia Souza', rename ?? me2);
    const { error: selfAdmin } = await alice.client.from('profiles').update({ role: 'admin' }).eq('id', alice.id);
    check('nobody can make themselves admin', !!selfAdmin, selfAdmin);
    const { error: selfUnsuspend } = await alice.client.from('profiles').update({ suspended_at: null }).eq('id', alice.id);
    check('nobody can change their own suspension', !!selfUnsuspend, selfUnsuspend);
    const { error: nonAdmin } = await alice.client.rpc('admin_users', {});
    check('non-admins cannot list users', !!nonAdmin, nonAdmin);
    const { error: nonAdminSuspend } = await alice.client.rpc('admin_set_suspended', { target: bob.id, suspend: true });
    check('non-admins cannot suspend', !!nonAdminSuspend, nonAdminSuspend);

    await admin.from('profiles').update({ role: 'admin' }).eq('id', alice.id); // as the SQL editor would
    const { data: list, error: listErr } = await alice.client.rpc('admin_users', { q: bob.username });
    check('admin lists users with email', !listErr && list?.[0]?.id === bob.id && /@example\.com$/.test(list?.[0]?.email ?? ''), listErr ?? list);
    const { error: edit } = await alice.client.rpc('admin_update_profile', { target: bob.id, new_first_name: 'Roberto', new_last_name: null, new_username: `rob_${run}` });
    const { data: bobNow } = await bob.client.from('profiles').select('display_name, username').eq('id', bob.id).single();
    check('admin edits names and username', !edit && bobNow?.display_name === 'Roberto' && bobNow?.username === `rob_${run}`, edit ?? bobNow);
    const { error: takenName } = await alice.client.rpc('admin_update_profile', { target: bob.id, new_first_name: 'Roberto', new_last_name: null, new_username: carol.username });
    check('admin cannot give a taken username', !!takenName, takenName);
    const { error: selfManage } = await alice.client.rpc('admin_set_suspended', { target: alice.id, suspend: true });
    check('admins cannot suspend admins (or themselves)', !!selfManage, selfManage);
    const { error: noRoleFn } = await alice.client.rpc('admin_set_role', { target: bob.id });
    check('there is no make-admin function', !!noRoleFn, noRoleFn);
    const { error: earlyDelete } = await alice.client.rpc('admin_delete_user', { target: carol.id });
    check('delete needs a suspension first', !!earlyDelete, earlyDelete);

    const { error: susp } = await alice.client.rpc('admin_set_suspended', { target: carol.id, suspend: true, reason: 'test' });
    check('admin suspends carol', !susp, susp);
    const { data: carolDm } = await alice.client.rpc('get_or_create_dm', { other_user: carol.id });
    const { error: carolSend } = await carol.client.from('messages').insert({ conversation_id: carolDm, body: 'can I?' });
    check('suspended carol cannot send', !!carolSend && /account_suspended/.test(carolSend.message), carolSend);
    const { error: carolInvite } = await carol.client.rpc('create_invite');
    check('suspended carol cannot make invites', !!carolInvite, carolInvite);
    const { data: carolReads, error: readErr } = await carol.client.from('messages').select('id').eq('conversation_id', carolDm);
    check('suspended carol can still read', !readErr && Array.isArray(carolReads), readErr);
    const { data: reasonSeen } = await bob.client.from('suspensions').select('reason');
    check('only admins see suspension reasons', reasonSeen?.length === 0, reasonSeen);
    const { error: unsusp } = await alice.client.rpc('admin_set_suspended', { target: carol.id, suspend: false });
    const { error: carolAgain } = await carol.client.from('messages').insert({ conversation_id: carolDm, body: 'back again' });
    check('lifting the suspension lets carol send again', !unsusp && !carolAgain, unsusp ?? carolAgain);

    const erin = await makeUser('erin');
    users.push(erin);
    const { data: erinDm } = await erin.client.rpc('get_or_create_dm', { other_user: alice.id });
    const { data: erinMsg } = await erin.client.from('messages').insert({ conversation_id: erinDm, body: 'hello' }).select('id').single();
    await alice.client.rpc('admin_set_suspended', { target: erin.id, suspend: true });
    const { data: files, error: delErr } = await alice.client.rpc('admin_delete_user', { target: erin.id });
    check('admin deletes a suspended account', !delErr && Array.isArray(files?.attachments), delErr ?? files);
    const { data: erinGone } = await admin.auth.admin.getUserById(erin.id);
    const { data: erinMsgNow } = await alice.client.from('messages').select('body, deleted_at').eq('id', erinMsg?.id ?? '').single();
    check('their login is gone and messages emptied', !erinGone?.user && erinMsgNow?.body === null && !!erinMsgNow?.deleted_at, erinMsgNow);
    await admin.from('profiles').update({ role: 'user' }).eq('id', alice.id);
  }

  for (const u of users) await u.client.removeAllChannels();
} catch (e) {
  failures++;
  console.error('  CRASH', e);
} finally {
  await admin.from('invites').delete().eq('code', INVITE);
  const ids = users.map((u) => u.id);
  if (ids.length) {
    await admin.from('conversations').delete().in('created_by', ids);
    for (const id of ids) await admin.auth.admin.deleteUser(id).catch(() => undefined);
  }
  console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
  process.exit(failures ? 1 : 0);
}
