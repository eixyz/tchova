# Tchova

A real-time chat app: React + Vite + Tailwind on the front, Supabase (Postgres,
Auth, Realtime, Storage) behind it. Runs fully locally, with no Docker and no
cloud project, until you decide to deploy.

## Run it

```bash
npm install
npm run db:start     # local Supabase (native runtime, no Docker)
npm run db:seed      # optional: demo accounts and chats
npm run dev          # http://localhost:5173
```

Demo accounts after seeding: `ana@example.com`, `bruno@example.com`,
`carla@example.com`, password `demo-password`. Open two browsers (or a private
window) to chat as two people.

`supabase status` prints the local URLs, including Studio (database UI) and
Mailpit (where sign-up and password-reset emails land locally).

| Script | What it does |
| --- | --- |
| `npm run dev` | Start the app |
| `npm run build` | Typecheck and build for production |
| `npm run db:start` / `db:stop` | Start / stop local Supabase (data is kept) |
| `npm run db:reset` | Wipe the local database and re-apply migrations |
| `npm run db:seed` | Create demo users and chats |
| `npm run test:join` | personal invite links, requests to join and approval (local stack) |
| `npm run test:smoke` | ~100 checks of the database rules, realtime, storage, invites, admin and push |
| `npm run test:games` | ~85 checks of games, scores, blocking and reports (set `TEST_URL`, `TEST_PUBLISHABLE`, `TEST_SECRET` to a local stack) |

## Features

- Friends-only sign-up: everyone has a personal invite link (`/join/CODE`,
  10 sign-ups a day, can be turned off or replaced) and can also make one-off
  codes (5 uses, 30 days). Signing up without a code is allowed but the
  account stays pending (sees nobody, can't chat) until an admin approves it
  on the Admin page; a pending person can also enter a code later
- Sign up with name, @username (checked live) and email; sign in; reset password
- Direct messages and groups (create, rename, add/remove people, admins, leave)
- Real-time messages, typing indicator, online status, "last seen"
- Read receipts (✓ sent, ✓✓ read), unread badges, a "New messages" divider
- Replies, edits (also with ↑ in an empty box), deletes ("This message was deleted")
- Image and file attachments (paste, drag and drop or 📎; up to 10 MB)
- Message history loads as you scroll up; failed sends can be retried
- Profile photo, name and username; light / dark / system theme
- Push notifications on phones and computers, even with the app closed
  (Web Push via the Worker; iPhone needs the app on the Home Screen)
- Installable as an app (manifest + service worker)
- Delete account; privacy page at `/privacy`
- Works on phones: the list and the chat take turns on small screens

## How it is built

```
supabase/migrations/   the whole backend: tables, security rules, functions
src/chat/ChatProvider  conversation list, live feed, presence, unread counts
src/chat/useMessages   one chat's messages: paging, sending, edits, deletes
src/chat/useTyping     typing indicator
src/components/        UI (ChatView, Sidebar, MessageBubble, Composer, …)
scripts/               smoke test, games test and demo seed
src/games/             in-chat games, scoreboard, computer opponents
```

Security lives in the database. Clients can only read conversations they are
members of, send messages as themselves, and edit their own profile.
Sign-up: a `before insert` trigger on `auth.users` uses up a code or link
(a wrong code refuses the account); with no code the account is created as
pending, and RLS hides everyone from it until an admin approves. Everything else (starting chats, membership, edits, deletes, read receipts)
goes through `security definer` functions that check the rules. Attachments
sit in a private bucket that only members of that conversation can read.

Live updates use private Realtime channels. The database pushes message and
read events to each member's `user:<id>` channel. Typing goes over
`conv:<id>` and presence over `online`. Policies on `realtime.messages`
decide who may join each channel.

## Name and colors

The name is `APP_NAME` in `src/lib/config.ts` (plus `<title>` in
`index.html`). The brand color is the `--color-brand-*` scale in
`src/index.css`.

## Local stack notes

`supabase/config.jsonc` sets `"experimental": { "stack": { "enabled": true } }`, which uses
Supabase's native runtime instead of Docker. Supabase marks it experimental.
To go back to Docker: install Docker, remove that line, run
`supabase stack destroy`, then `supabase start`.

## Going live (tchova.eloviada.com)

Hosting: Supabase (database, login, files, realtime) and a Cloudflare Worker
(`worker/`) that serves the app and sends push notifications. Push secrets
live in `~/tchova-keys/worker-secrets.txt`, outside the repo.

1. **GitHub**: create the private repo `eixyz/tchova`, then
   `git remote add origin git@github.com:eixyz/tchova.git && git push -u origin main`.
2. **Supabase**: create the project (region close to Mozambique, e.g.
   Frankfurt or South Africa if offered). Then locally:
   `npx supabase link --project-ref <ref>` and `npx supabase db push`
   (applies all migrations).
3. **Supabase → Authentication**:
   - URL configuration: Site URL `https://tchova.eloviada.com`, redirect URLs
     `https://tchova.eloviada.com/**`.
   - Email provider: confirm email **on**, minimum password length 8.
   - SMTP (Resend): host `smtp.resend.com`, port 465, user `resend`, password a
     Resend API key, sender `Tchova <noreply@eloviada.com>`.
   - Email templates: paste `supabase/templates/confirmation.html` (Confirm
     signup), `recovery.html` (Reset password) and `email_change.html`
     (Change email), with the subjects from `supabase/config.jsonc`.
4. **Supabase → SQL editor**:
   ```sql
   select vault.create_secret('https://tchova.eloviada.com/api/push', 'tchova_push_url');
   select vault.create_secret('<PUSH_SECRET from worker-secrets.txt>', 'tchova_push_secret');
   insert into public.invites (code, max_uses) values ('<YOUR-FIRST-CODE>', 1);
   ```
5. **Build settings**: put the project URL and publishable key in
   `.env.production`, and the same two values in `vars` in `wrangler.jsonc`
   (all public). Commit and push.
6. **Cloudflare → Workers → Create → Import a repository** `eixyz/tchova`:
   build command `npm run build`, deploy command `npx wrangler deploy`. Then
   Settings → Variables and Secrets: add `VAPID_PUBLIC_KEY`,
   `VAPID_PRIVATE_KEY` and `PUSH_SECRET` as type **Secret**. The custom domain
   `tchova.eloviada.com` comes from `wrangler.jsonc`.
7. Open the site, sign up with your code, make invites in Settings and send
   the links to friends.

Notes: users added by hand in the Supabase dashboard without
`{"invite_code": "..."}` in their metadata start as pending requests.
Free Supabase projects pause after a week without any activity; a chat in use
keeps it awake.

Local push testing: `.dev.vars` holds a local-only key pair;
`npx wrangler dev --port 8787` runs the Worker (build first).
