export type Profile = {
  id: string;
  username: string;
  display_name: string;
  first_name: string | null;
  last_name: string | null;
  role: 'user' | 'admin';
  suspended_at: string | null;
  pending_since: string | null;
  invited_by: string | null;
  avatar_path: string | null;
  created_at: string;
  last_seen_at: string;
  bio: string | null;
  lang: 'en' | 'pt' | null;
  hide_last_seen: boolean;
};

export type Member = {
  conversation_id: string;
  user_id: string;
  role: 'admin' | 'member';
  joined_at: string;
  last_read_at: string;
  profile: Profile | null;
};

export type Message = {
  id: string;
  conversation_id: string;
  sender_id: string | null;
  body: string | null;
  reply_to_id: string | null;
  attachment_path: string | null;
  attachment_name: string | null;
  attachment_type: string | null;
  attachment_size: number | null;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
  /** Set on the card message that starts a game. */
  game_id?: string | null;
};

/** A row of public.games (see src/games/logic.ts for the board encoding). */
export type Game = import('../games/logic').GameState & {
  id: string;
  conversation_id: string;
  resigned_by: string | null;
  moves: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  match_id: string | null;
  match_no: number | null;
};

/** "Best of 3/5": games linked by match_id; the database starts the next game. */
export type Match = {
  id: string;
  conversation_id: string;
  kind: 'tictactoe' | 'connect4' | 'dots' | 'pool';
  players: string[];
  best_of: number;
  target: number;
  wins: number[];
  games_played: number;
  status: 'active' | 'finished';
  winner: string | null;
  created_at: string;
  finished_at: string | null;
};

/** A message on this device that the server has not confirmed yet. */
export type LocalMessage = Message & {
  pending?: 'sending' | 'failed';
  /** Kept so a failed send can be retried. */
  localFile?: File;
};

export type Conversation = {
  id: string;
  is_group: boolean;
  title: string | null;
  created_by: string | null;
  created_at: string;
  last_message_at: string | null;
  members: Member[];
  unread: number;
  lastMessage: Message | null;
};
