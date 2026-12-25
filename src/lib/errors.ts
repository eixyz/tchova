/** Turn Supabase / Postgres errors into something a person can read. */
export function errorMessage(e: unknown): string {
  if (!e) return 'Something went wrong';
  if (typeof e === 'string') return e;
  const err = e as { message?: string; code?: string };
  const msg = err.message ?? 'Something went wrong';
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'Cannot reach the server. Check your connection.';
  if (/account_suspended/i.test(msg)) return 'Your account is suspended, so you cannot send or start chats.';
  if (/blocked:/i.test(msg)) return /game/.test(msg) ? 'You cannot start a game with this person.' : 'You cannot send messages in this chat.';
  if (/account_pending/i.test(msg)) return 'Your account is waiting for an admin to approve it.';
  if (/invite_required|Database error saving new user/i.test(msg)) return 'That invite code does not work. Check it, ask a friend for their link, or leave it empty to send a request.';
  if (/Invalid login credentials/i.test(msg)) return 'Wrong email or password.';
  if (/User already registered/i.test(msg)) return 'An account with this email already exists.';
  if (/duplicate key.*username/i.test(msg)) return 'That username is taken.';
  if (/check constraint "profiles_username_check"/i.test(msg)) return 'Usernames are 3–24 characters: lowercase letters, numbers and _.';
  if (/exceeded the maximum allowed size|Payload too large/i.test(msg)) return 'That file is too large.';
  return msg;
}
