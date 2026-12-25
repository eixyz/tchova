-- Games inside chats: Tic-tac-toe, Four in a row, Dots and boxes, Word guess.
--
-- A game lives in one conversation and shows up there as a message card
-- (messages.game_id). Moves go through game_move(), which checks the rules
-- on the server, so nobody can cheat by calling the API directly. Finished
-- games write one row per player to game_results (win 3, draw 1, loss 0
-- points), which the chat's scoreboard adds up.
--
-- Board encoding (players are referred to by their index in players, from 0;
-- -1 means empty):
--   tictactoe  board[9]   row by row
--   connect4   board[42]  6 rows x 7 columns, row 0 at the top
--   dots       board[]    lines of an n x n box grid: first the n+1 rows of
--                         n horizontal lines, then the n rows of n+1 vertical
--                         lines; boxes[n*n] owner; scores[] boxes per player
--   word       players[1] chose the word (kept in game_secrets until the
--                         end); the others guess letters, in any order.

create table public.games (
  id               uuid primary key default gen_random_uuid(),
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  kind             text not null check (kind in ('tictactoe', 'connect4', 'dots', 'word')),
  players          uuid[] not null check (cardinality(players) between 2 and 10),
  turn             int not null default 0,
  status           text not null default 'active' check (status in ('active', 'finished')),
  ended            text check (ended in ('win', 'draw', 'resign')),
  winners          uuid[] not null default '{}',
  resigned_by      uuid,
  board            int[] not null default '{}',
  boxes            int[] not null default '{}',
  scores           int[] not null default '{}',
  size             int,
  word_mask        text,
  word             text,          -- revealed when the game ends
  guessed          text not null default '',
  misses           int not null default 0,
  max_misses       int not null default 6,
  last_move        int,
  moves            int not null default 0,
  created_by       uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index games_conversation_idx on public.games (conversation_id, created_at desc);

alter table public.games enable row level security;

create policy "games: members can read" on public.games
  for select to authenticated using (public.is_member(conversation_id));

create table public.game_secrets (
  game_id  uuid primary key references public.games (id) on delete cascade,
  word     text not null
);

alter table public.game_secrets enable row level security;
-- No policies: only the game functions read it.

create table public.game_results (
  game_id          uuid not null references public.games (id) on delete cascade,
  user_id          uuid not null references public.profiles (id) on delete cascade,
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  kind             text not null,
  outcome          text not null check (outcome in ('win', 'draw', 'loss')),
  points           int not null,
  created_at       timestamptz not null default now(),
  primary key (game_id, user_id)
);

create index game_results_conversation_idx on public.game_results (conversation_id);

alter table public.game_results enable row level security;

create policy "game_results: members can read" on public.game_results
  for select to authenticated using (public.is_member(conversation_id));

create trigger games_block_suspended before insert on public.games
  for each row execute function public.block_suspended();

-- The chat card for a game.
alter table public.messages add column game_id uuid references public.games (id) on delete cascade;

create function public.messages_game_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.game_id is not null and not exists (
    select 1 from public.games g
     where g.id = new.game_id
       and g.conversation_id = new.conversation_id
       and g.created_by = new.sender_id
       and not exists (select 1 from public.messages x where x.game_id = g.id)
  ) then
    raise exception 'Invalid game card';
  end if;
  return new;
end;
$$;

create trigger messages_game_check before insert on public.messages
  for each row execute function public.messages_game_check();

-- Live updates: every member's private channel gets the new game state.
create function public.games_after_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  member_id uuid;
begin
  for member_id in
    select m.user_id from public.conversation_members m where m.conversation_id = new.conversation_id
  loop
    perform realtime.send(to_jsonb(new), 'game_updated', 'user:' || member_id::text, true);
  end loop;
  return null;
end;
$$;

create trigger games_after_write after insert or update on public.games
  for each row execute function public.games_after_write();

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------

create function public.game_title(k text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case k
    when 'tictactoe' then 'Tic-tac-toe'
    when 'connect4' then 'Four in a row'
    when 'dots' then 'Dots and boxes'
    when 'word' then 'Word guess'
    else k end;
$$;

-- Letters only, accents removed, single spaces, upper case.
create function public.game_clean_word(w text)
returns text
language sql
immutable
set search_path = ''
as $$
  select upper(regexp_replace(btrim(translate(coalesce(w, ''),
    'áàâãäåéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÅÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
    'aaaaaaeeeeiiiiooooouuuucnAAAAAAEEEEIIIIOOOOOUUUUCN')), '\s+', ' ', 'g'));
$$;

-- End a game: set the result and write one score row per player.
-- tie = true: everyone in winners drew (the rest lost).
create function public.game_finish(g_id uuid, winner_ids uuid[], tie boolean, reason text, resigner uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.games;
begin
  update public.games
     set status = 'finished', ended = reason, winners = coalesce(winner_ids, '{}'),
         resigned_by = resigner, updated_at = now(),
         word = case when kind = 'word' then (select s.word from public.game_secrets s where s.game_id = g_id) else word end
   where id = g_id
  returning * into g;

  insert into public.game_results (game_id, user_id, conversation_id, kind, outcome, points)
  select g.id, p, g.conversation_id, g.kind, o, case o when 'win' then 3 when 'draw' then 1 else 0 end
    from unnest(g.players) as p,
         lateral (select case
                   when p = any (g.winners) then case when tie then 'draw' else 'win' end
                   else 'loss' end as o) x
   where exists (select 1 from public.profiles pr where pr.id = p)
  on conflict do nothing;
end;
$$;

-- ---------------------------------------------------------------------
-- Start a game
-- ---------------------------------------------------------------------

create function public.create_game(conv uuid, game_kind text, opponents uuid[], secret_word text default null, grid int default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me      uuid := auth.uid();
  opp     uuid[];
  o       uuid;
  n       int;
  w       text;
  g_id    uuid;
  plist   uuid[];
begin
  if me is null then raise exception 'Not signed in'; end if;
  if not public.is_member(conv) then raise exception 'You are not in this chat'; end if;
  if game_kind not in ('tictactoe', 'connect4', 'dots', 'word') then raise exception 'Unknown game'; end if;

  select coalesce(array_agg(distinct x), '{}') into opp from unnest(opponents) x where x is not null and x <> me;
  if cardinality(opp) = 0 then raise exception 'Choose who to play with'; end if;
  if game_kind in ('tictactoe', 'connect4') and cardinality(opp) <> 1 then
    raise exception 'This game is for two players';
  end if;
  if game_kind = 'dots' and cardinality(opp) > 3 then raise exception 'Dots and boxes is for 2 to 4 players'; end if;
  if game_kind = 'word' and cardinality(opp) > 9 then raise exception 'Up to 9 people can guess'; end if;

  foreach o in array opp loop
    if not exists (select 1 from public.conversation_members m where m.conversation_id = conv and m.user_id = o) then
      raise exception 'Everyone you play with must be in this chat';
    end if;
    if public.blocked_between(me, o) then
      raise exception 'blocked: you cannot start a game with this person' using errcode = '42501';
    end if;
  end loop;

  if (select count(*) from public.games g where g.conversation_id = conv and g.created_by = me and g.status = 'active') >= 10 then
    raise exception 'You have 10 unfinished games in this chat. Finish or give up one first.';
  end if;

  plist := array[me] || opp;
  insert into public.games (conversation_id, kind, players, created_by) values (conv, game_kind, plist, me)
  returning id into g_id;

  if game_kind = 'tictactoe' then
    update public.games set board = array_fill(-1, array[9]) where id = g_id;
  elsif game_kind = 'connect4' then
    update public.games set board = array_fill(-1, array[42]) where id = g_id;
  elsif game_kind = 'dots' then
    n := coalesce(grid, case when cardinality(plist) = 2 then 3 else 4 end);
    if n not between 2 and 6 then raise exception 'Grid size must be 2 to 6'; end if;
    update public.games
       set size = n, board = array_fill(-1, array[2 * n * (n + 1)]),
           boxes = array_fill(-1, array[n * n]), scores = array_fill(0, array[cardinality(plist)])
     where id = g_id;
  else
    w := public.game_clean_word(secret_word);
    if w !~ '^[A-Z]+( [A-Z]+)*$' or char_length(replace(w, ' ', '')) < 3 or char_length(w) > 30 then
      raise exception 'Choose a word or short phrase of 3 to 30 letters (A to Z)';
    end if;
    insert into public.game_secrets (game_id, word) values (g_id, w);
    update public.games set word_mask = regexp_replace(w, '[A-Z]', '_', 'g') where id = g_id;
  end if;

  insert into public.messages (conversation_id, sender_id, body, game_id)
  values (conv, me, '🎮 Let''s play ' || public.game_title(game_kind), g_id);

  return g_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Moves
-- ---------------------------------------------------------------------

create function public.game_move(game uuid, move text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me     uuid := auth.uid();
  g      public.games;
  me_i   int;
  i      int;
  r      int;
  c      int;
  dr     int;
  dc     int;
  k      int;
  cnt    int;
  n      int;
  hcount int;
  b      int[];
  bx     int[];
  sc     int[];
  done   boolean := false;
  won    boolean := false;
  again  boolean := false;
  best   int;
  lines  int[] := array[1,2,3, 4,5,6, 7,8,9, 1,4,7, 2,5,8, 3,6,9, 1,5,9, 3,5,7];
  secret text;
  letter text;
  mask   text;
  me_name text;
  nxt    uuid;
begin
  if me is null then raise exception 'Not signed in'; end if;
  if exists (select 1 from public.profiles p where p.id = me and p.suspended_at is not null) then
    raise exception 'account_suspended: this account is suspended' using errcode = '42501';
  end if;

  select * into g from public.games x where x.id = game for update;
  if g.id is null or not public.is_member(g.conversation_id) then raise exception 'Game not found'; end if;
  if g.status <> 'active' then raise exception 'This game is over'; end if;
  me_i := array_position(g.players, me) - 1;
  if me_i is null then raise exception 'You are not playing in this game'; end if;

  b := g.board;
  bx := g.boxes;
  sc := g.scores;

  if g.kind = 'word' then
    if me_i = 0 then raise exception 'You chose the word, so you cannot guess'; end if;
    letter := upper(btrim(move));
    if letter !~ '^[A-Z]$' then raise exception 'Guess one letter, A to Z'; end if;
    if position(letter in g.guessed) > 0 then raise exception 'That letter was already guessed'; end if;
    select s.word into secret from public.game_secrets s where s.game_id = g.id;
    g.guessed := g.guessed || letter;
    if position(letter in secret) > 0 then
      select string_agg(case when ch = ' ' then ' ' when position(ch in g.guessed) > 0 then ch else '_' end, '' order by ord)
        into mask
        from unnest(string_to_array(secret, null)) with ordinality as t(ch, ord);
      g.word_mask := mask;
    else
      g.misses := g.misses + 1;
    end if;
    update public.games
       set guessed = g.guessed, word_mask = g.word_mask, misses = g.misses,
           moves = moves + 1, last_move = ascii(letter), updated_at = now()
     where id = g.id;
    if position('_' in g.word_mask) = 0 then
      perform public.game_finish(g.id, g.players[2:], false, 'win');
    elsif g.misses >= g.max_misses then
      perform public.game_finish(g.id, array[g.players[1]], false, 'win');
    end if;
    return;
  end if;

  if g.turn <> me_i then raise exception 'It is not your turn'; end if;
  if move !~ '^\d{1,3}$' then raise exception 'Invalid move'; end if;
  i := move::int;

  if g.kind = 'tictactoe' then
    if i > 8 or b[i + 1] <> -1 then raise exception 'That square is taken'; end if;
    b[i + 1] := me_i;
    for k in 0..7 loop
      if b[lines[k * 3 + 1]] = me_i and b[lines[k * 3 + 2]] = me_i and b[lines[k * 3 + 3]] = me_i then
        won := true;
      end if;
    end loop;
    done := won or not (-1 = any (b));

  elsif g.kind = 'connect4' then
    if i > 6 then raise exception 'Invalid column'; end if;
    r := null;
    for k in reverse 5..0 loop
      if b[k * 7 + i + 1] = -1 then r := k; exit; end if;
    end loop;
    if r is null then raise exception 'That column is full'; end if;
    b[r * 7 + i + 1] := me_i;
    i := r * 7 + i;  -- remember the cell for last_move
    -- Count in a line through the new disc, in each of the 4 directions.
    for k in 1..4 loop
      dr := (array[0, 1, 1, 1])[k];
      dc := (array[1, 0, 1, -1])[k];
      cnt := 1;
      c := 1;
      while r + dr * c between 0 and 5 and (i % 7) + dc * c between 0 and 6
            and b[(r + dr * c) * 7 + (i % 7) + dc * c + 1] = me_i loop
        cnt := cnt + 1; c := c + 1;
      end loop;
      c := 1;
      while r - dr * c between 0 and 5 and (i % 7) - dc * c between 0 and 6
            and b[(r - dr * c) * 7 + (i % 7) - dc * c + 1] = me_i loop
        cnt := cnt + 1; c := c + 1;
      end loop;
      if cnt >= 4 then won := true; end if;
    end loop;
    done := won or not (-1 = any (b));

  else -- dots
    n := g.size;
    hcount := n * (n + 1);
    if i >= 2 * hcount or b[i + 1] <> -1 then raise exception 'That line is taken'; end if;
    b[i + 1] := me_i;
    -- The (up to two) boxes this line borders.
    for k in 1..2 loop
      if i < hcount then
        r := i / n - (k - 1);  -- box below (k=1) or above (k=2) the line
        c := i % n;
      else
        r := (i - hcount) / (n + 1);
        c := (i - hcount) % (n + 1) - (k - 1);  -- box right (k=1) or left (k=2)
      end if;
      if r between 0 and n - 1 and c between 0 and n - 1 and bx[r * n + c + 1] = -1
         and b[r * n + c + 1] <> -1                                -- top
         and b[(r + 1) * n + c + 1] <> -1                          -- bottom
         and b[hcount + r * (n + 1) + c + 1] <> -1                 -- left
         and b[hcount + r * (n + 1) + c + 2] <> -1 then            -- right
        bx[r * n + c + 1] := me_i;
        sc[me_i + 1] := sc[me_i + 1] + 1;
        again := true;
      end if;
    end loop;
    done := not (-1 = any (bx));
  end if;

  update public.games
     set board = b, boxes = bx, scores = sc, last_move = i, moves = moves + 1, updated_at = now(),
         turn = case when done or again then turn else (turn + 1) % cardinality(players) end
   where id = g.id;

  if done then
    if g.kind = 'dots' then
      select max(s) into best from unnest(sc) s;
      perform public.game_finish(
        g.id,
        (select array_agg(g.players[o::int]) from unnest(sc) with ordinality as t(s, o) where s = best),
        (select count(*) from unnest(sc) s where s = best) > 1,
        case when (select count(*) from unnest(sc) s where s = best) > 1 then 'draw' else 'win' end);
    elsif won then
      perform public.game_finish(g.id, array[me], false, 'win');
    else
      perform public.game_finish(g.id, g.players, true, 'draw');
    end if;
  else
    select p.display_name into me_name from public.profiles p where p.id = me;
    nxt := g.players[(case when again then me_i else (me_i + 1) % cardinality(g.players) end) + 1];
    if nxt <> me then
      perform public.push_to_users(array[nxt], coalesce(me_name, 'Someone') || ' · ' || public.game_title(g.kind),
        'Your turn 🎮', '/c/' || g.conversation_id, 'game-' || g.id);
    end if;
  end if;
end;
$$;

-- Give up. Two-player games: the other player wins. Dots and boxes: the
-- best of the others wins. Word guess: if the chooser gives up the guessers
-- win, if a guesser gives up the chooser wins.
create function public.game_resign(game uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me   uuid := auth.uid();
  g    public.games;
  me_i int;
  best int;
  w    uuid[];
begin
  select * into g from public.games x where x.id = game for update;
  if g.id is null or not public.is_member(g.conversation_id) then raise exception 'Game not found'; end if;
  if g.status <> 'active' then raise exception 'This game is over'; end if;
  me_i := array_position(g.players, me) - 1;
  if me_i is null then raise exception 'You are not playing in this game'; end if;

  if g.kind = 'word' then
    w := case when me_i = 0 then g.players[2:] else array[g.players[1]] end;
  elsif g.kind = 'dots' then
    select max(s) into best from unnest(g.scores) with ordinality as t(s, o) where o <> me_i + 1;
    select array_agg(g.players[o::int]) into w from unnest(g.scores) with ordinality as t(s, o)
     where o <> me_i + 1 and s = best;
  else
    w := array_remove(g.players, me);
  end if;
  perform public.game_finish(g.id, w, g.kind = 'dots' and cardinality(w) > 1, 'resign', me);
end;
$$;

-- The person who chose the word may see it while the game runs.
create function public.game_my_word(game uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select s.word from public.game_secrets s join public.games g on g.id = s.game_id
   where g.id = game and g.players[1] = auth.uid();
$$;

-- Scoreboard for one chat.
create function public.game_scores(conv uuid)
returns table (user_id uuid, kind text, played bigint, wins bigint, draws bigint, losses bigint, points bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select r.user_id, r.kind, count(*),
         count(*) filter (where r.outcome = 'win'),
         count(*) filter (where r.outcome = 'draw'),
         count(*) filter (where r.outcome = 'loss'),
         sum(r.points)
    from public.game_results r
   where r.conversation_id = conv and public.is_member(conv)
   group by r.user_id, r.kind;
$$;

-- ---------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------

revoke execute on function public.messages_game_check() from public, anon, authenticated;
revoke execute on function public.games_after_write() from public, anon, authenticated;
revoke execute on function public.game_finish(uuid, uuid[], boolean, text, uuid) from public, anon, authenticated;
revoke execute on function public.create_game(uuid, text, uuid[], text, int) from public, anon;
revoke execute on function public.game_move(uuid, text) from public, anon;
revoke execute on function public.game_resign(uuid) from public, anon;
revoke execute on function public.game_scores(uuid) from public, anon;
revoke execute on function public.game_my_word(uuid) from public, anon;

grant execute on function public.create_game(uuid, text, uuid[], text, int) to authenticated;
grant execute on function public.game_move(uuid, text) to authenticated;
grant execute on function public.game_resign(uuid) to authenticated;
grant execute on function public.game_scores(uuid) to authenticated;
grant execute on function public.game_my_word(uuid) to authenticated;
