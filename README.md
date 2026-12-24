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
| `npm run test:smoke` | 50+ checks of the database rules, realtime and storage |

## Features

- Invite-only sign-up: each person can make up to 5 codes (5 uses, 30 days),
  shared as a link (`/login?invite=CODE`); the database refuses sign-ups
  without a valid code
- Sign up with name, @username (checked live) and email; sign in; reset password
- Direct messages and groups (create, rename, add/remove people, admins, leave)
- Real-time messages, typing indicator, online status, "last seen"
- Read receipts (✓ sent, ✓✓ read), unread badges, a "New messages" divider
- Replies, edits (also with ↑ in an empty box), deletes ("This message was deleted")
- Image and file attachments (paste, drag and drop or 📎; up to 10 MB)
- Message history loads as you scroll up; failed sends can be retried
- Profile photo, name and username; light / dark / system theme
- Desktop notifications while the tab is in the background
- Works on phones: the list and the chat take turns on small screens

## How it is built

```
supabase/migrations/   the whole backend: tables, security rules, functions
src/chat/ChatProvider  conversation list, live feed, presence, unread counts
src/chat/useMessages   one chat's messages: paging, sending, edits, deletes
src/chat/useTyping     typing indicator
src/components/        UI (ChatView, Sidebar, MessageBubble, Composer, …)
scripts/               smoke test and demo seed
```

Security lives in the database. Clients can only read conversations they are
members of, send messages as themselves, and edit their own profile.
Sign-up needs an invite: a `before insert` trigger on `auth.users` uses up
one code or refuses the account. Everything else (starting chats, membership, edits, deletes, read receipts)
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

## Deploying later

1. Create a Supabase project, then `supabase link` and `supabase db push`
   (applies the migrations). Then make the first invite in the SQL editor:
   `insert into public.invites (code, max_uses) values ('YOUR-CODE', 1);`
2. In Auth settings: set the Site URL and redirect URLs to your domain, keep
   email confirmation on, and set minimum password length to 8.
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for the build.
   The secret key never goes in the frontend.
