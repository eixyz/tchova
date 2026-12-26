-- Billiards (8-ball) and a hint for the word game.
--
-- games.pool holds the table:
--   balls   16 entries, [x, y] in whole units or null when potted. Ball 0 is
--           the cue ball, 1-7 solids, 8 the eight, 9-15 stripes. The table is
--           1000 wide and 2000 long.
--   groups  per player: null, 's' (solids) or 't' (stripes)
--   hand    the player to move may place the cue ball
--   n       shots so far
--   foul    why the last shot was a foul: scratch, none, wrong (or null)
--   potted  balls potted by the last shot
--   last    {balls, v, by}: the last shot, so the other player can watch it
--
-- The ball physics run on the shooter's phone (src/games/pool.ts). The server
-- checks whose turn it is and that the result is possible (balls only
-- disappear, stay on the table), and decides everything about the rules:
-- fouls, groups, whose turn is next and who wins.

alter table public.games
  add column pool jsonb,
  add column hint text check (hint is null or char_length(hint) <= 40);

alter table public.games drop constraint games_kind_check;
alter table public.games add constraint games_kind_check
  check (kind in ('tictactoe', 'connect4', 'dots', 'word', 'pool'));
alter table public.game_matches drop constraint game_matches_kind_check;
alter table public.game_matches add constraint game_matches_kind_check
  check (kind in ('tictactoe', 'connect4', 'dots', 'pool'));

create or replace function public.game_title(k text)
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
    when 'pool' then 'Billiards'
    else k end;
$$;

create function public.pool_rack()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select '{"balls":[[500,1500],[500,500],[527,453],[554,406],[473,359],[581,359],[392,312],[554,312],[500,406],[473,453],[446,406],[419,359],[527,359],[446,312],[500,312],[608,312]],"groups":[null,null],"hand":true,"n":0,"foul":null,"potted":[],"last":null}'::jsonb;
$$;

-- Same as before, plus billiards and the word hint.
drop function public.create_game(uuid, text, uuid[], text, int);
create function public.create_game(conv uuid, game_kind text, opponents uuid[], secret_word text default null, grid int default null, word_hint text default null)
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
  if game_kind not in ('tictactoe', 'connect4', 'dots', 'word', 'pool') then raise exception 'Unknown game'; end if;

  select coalesce(array_agg(distinct x), '{}') into opp from unnest(opponents) x where x is not null and x <> me;
  if cardinality(opp) = 0 then raise exception 'Choose who to play with'; end if;
  if game_kind in ('tictactoe', 'connect4', 'pool') and cardinality(opp) <> 1 then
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
  elsif game_kind = 'pool' then
    update public.games set pool = public.pool_rack() where id = g_id;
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
    update public.games
       set word_mask = regexp_replace(w, '[A-Z]', '_', 'g'), hint = left(nullif(btrim(word_hint), ''), 40)
     where id = g_id;
  end if;

  insert into public.messages (conversation_id, sender_id, body, game_id)
  values (conv, me, '🎮 Let''s play ' || public.game_title(game_kind), g_id);

  return g_id;
end;
$$;

create or replace function public.game_reset_board(g_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.games;
  n int;
begin
  select * into g from public.games where id = g_id;
  if g.kind = 'tictactoe' then
    update public.games set board = array_fill(-1, array[9]) where id = g_id;
  elsif g.kind = 'connect4' then
    update public.games set board = array_fill(-1, array[42]) where id = g_id;
  elsif g.kind = 'pool' then
    update public.games set pool = public.pool_rack() where id = g_id;
  elsif g.kind = 'dots' then
    n := coalesce(g.size, case when cardinality(g.players) = 2 then 3 else 4 end);
    update public.games
       set size = n, board = array_fill(-1, array[2 * n * (n + 1)]),
           boxes = array_fill(-1, array[n * n]), scores = array_fill(0, array[cardinality(g.players)])
     where id = g_id;
  end if;
end;
$$;

create or replace function public.create_match(conv uuid, game_kind text, opponents uuid[], best_of int, grid int default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  g_id uuid;
  m_id uuid;
  g public.games;
begin
  if game_kind not in ('tictactoe', 'connect4', 'dots', 'pool') then raise exception 'This game has no matches'; end if;
  if best_of not in (3, 5) then raise exception 'A match is best of 3 or best of 5'; end if;
  g_id := public.create_game(conv, game_kind, opponents, null, grid);
  select * into g from public.games where id = g_id;
  insert into public.game_matches (conversation_id, kind, players, best_of, target, wins, size, created_by)
  values (conv, game_kind, g.players, best_of, best_of / 2 + 1, array_fill(0, array[cardinality(g.players)]), g.size, auth.uid())
  returning id into m_id;
  update public.games set match_id = m_id, match_no = 1, updated_at = now() where id = g_id;
  return m_id;
end;
$$;

-- Billiards has its own move function; the rest go on as before.
alter function public.game_move(uuid, text) rename to game_move_board;
create function public.game_move(game uuid, move text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.games g where g.id = game and g.kind = 'pool') then
    raise exception 'Invalid move';
  end if;
  perform public.game_move_board(game, move);
end;
$$;

-- shot: {"v": [vx, vy], "cue": [x, y], "balls": [16 entries], "first": n|null}
create function public.pool_shot(game uuid, shot jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me      uuid := auth.uid();
  g       public.games;
  me_i    int;
  before  jsonb;
  after   jsonb := shot -> 'balls';
  cue     jsonb;
  vx      int;
  vy      int;
  a       jsonb;
  b       jsonb;
  i       int;
  shots   int;
  first   int := (shot ->> 'first')::int;
  potted  int[] := '{}';
  own     text;
  own_left int := 0;
  foul    text;
  cont    boolean;
  s_in    int := 0;
  t_in    int := 0;
  grp     jsonb;
  legal8  boolean;
  me_name text;
begin
  if me is null then raise exception 'Not signed in'; end if;
  if exists (select 1 from public.profiles p where p.id = me and p.suspended_at is not null) then
    raise exception 'account_suspended: this account is suspended' using errcode = '42501';
  end if;
  select * into g from public.games x where x.id = game for update;
  if g.id is null or g.kind <> 'pool' or not public.is_member(g.conversation_id) then raise exception 'Game not found'; end if;
  if g.status <> 'active' then raise exception 'This game is over'; end if;
  me_i := array_position(g.players, me) - 1;
  if me_i is null then raise exception 'You are not playing in this game'; end if;
  if g.turn <> me_i then raise exception 'It is not your turn'; end if;

  before := g.pool -> 'balls';
  shots := (g.pool ->> 'n')::int;
  vx := (shot -> 'v' ->> 0)::int;
  vy := (shot -> 'v' ->> 1)::int;
  if vx is null or vy is null or abs(vx) > 7000 or abs(vy) > 7000 or (vx = 0 and vy = 0)
     or vx::bigint * vx + vy::bigint * vy > 49200000 then
    raise exception 'Invalid shot';
  end if;

  if (g.pool ->> 'hand')::boolean then
    cue := shot -> 'cue';
    if cue is null or jsonb_typeof(cue) <> 'array' or jsonb_array_length(cue) <> 2
       or not ((cue ->> 0)::int between 26 and 974 and (cue ->> 1)::int between 26 and 1974)
       or (shots = 0 and (cue ->> 1)::int < 1500) then
      raise exception 'The white ball cannot go there';
    end if;
    before := jsonb_set(before, '{0}', jsonb_build_array((cue ->> 0)::int, (cue ->> 1)::int));
  end if;

  if after is null or jsonb_typeof(after) <> 'array' or jsonb_array_length(after) <> 16 then raise exception 'Invalid shot'; end if;
  if first is not null and (first not between 1 and 15 or jsonb_typeof(before -> first) = 'null') then raise exception 'Invalid shot'; end if;
  for i in 0..15 loop
    a := after -> i;
    b := before -> i;
    if jsonb_typeof(a) = 'null' then
      if jsonb_typeof(b) <> 'null' and i > 0 then potted := potted || i; end if;
    elsif jsonb_typeof(b) = 'null' or jsonb_typeof(a) <> 'array' or jsonb_array_length(a) <> 2
       or not ((a ->> 0)::int between 0 and 1000 and (a ->> 1)::int between 0 and 2000) then
      raise exception 'Invalid shot';
    end if;
  end loop;
  -- Nothing was hit: then nothing else can have been potted.
  if first is null and cardinality(potted) > 0 then raise exception 'Invalid shot'; end if;

  grp := g.pool -> 'groups';
  own := grp ->> me_i;
  if own is not null then
    select count(*) into own_left from generate_series(1, 15) k
     where k <> 8 and (k < 8) = (own = 's') and jsonb_typeof(before -> k) <> 'null';
  end if;

  foul := case
    when jsonb_typeof(after -> 0) = 'null' then 'scratch'
    when first is null then 'none'
    when first = 8 and shots > 0 and not (own is not null and own_left = 0) then 'wrong'
    when first <> 8 and own is not null and (first < 8) <> (own = 's') then 'wrong'
  end;

  select count(*) filter (where k < 8), count(*) filter (where k > 8) into s_in, t_in from unnest(potted) k;

  if foul is null and own is null and shots > 0 and (s_in > 0) <> (t_in > 0) and not (8 = any (potted)) then
    own := case when s_in > 0 then 's' else 't' end;
    grp := case when (own = 's') = (me_i = 0) then '["s","t"]'::jsonb else '["t","s"]'::jsonb end;
  end if;

  cont := foul is null and case own when 's' then s_in > 0 when 't' then t_in > 0 else s_in + t_in > 0 end;

  update public.games
     set pool = jsonb_build_object(
           'balls', after, 'groups', grp, 'hand', foul is not null, 'n', shots + 1, 'foul', foul,
           'potted', to_jsonb(potted),
           'last', jsonb_build_object('balls', before, 'v', jsonb_build_array(vx, vy), 'by', me_i)),
         turn = case when cont or 8 = any (potted) then turn else 1 - turn end,
         moves = moves + 1, updated_at = now()
   where id = g.id;

  if 8 = any (potted) then
    -- Fair only after your own balls are gone, or straight from the break.
    legal8 := foul is null and (shots = 0 or ((g.pool -> 'groups') ->> me_i is not null and own_left = 0));
    perform public.game_finish(g.id, array[case when legal8 then me else g.players[2 - me_i] end], false, 'win');
  elsif not cont then
    select p.display_name into me_name from public.profiles p where p.id = me;
    perform public.push_to_users(array[g.players[2 - me_i]], coalesce(me_name, 'Someone') || ' · ' || public.game_title(g.kind),
      'Your turn 🎮', '/c/' || g.conversation_id, 'game-' || g.id);
  end if;
end;
$$;

revoke execute on function
  public.pool_rack(), public.create_game(uuid, text, uuid[], text, int, text),
  public.game_move(uuid, text), public.game_move_board(uuid, text), public.pool_shot(uuid, jsonb)
from public, anon, authenticated;
grant execute on function
  public.create_game(uuid, text, uuid[], text, int, text), public.game_move(uuid, text), public.pool_shot(uuid, jsonb)
to authenticated;
