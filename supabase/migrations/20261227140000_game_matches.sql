-- Matches: "best of 3" or "best of 5" for tic-tac-toe, four in a row and dots.
-- When a game in a match ends, the database counts the win and, until someone
-- reaches the target, starts the next game itself (players take turns going
-- first) and posts its card. Draws don't count; after 2 × target + 1 games the
-- match ends with whoever has most wins (or a draw).

create table public.game_matches (
  id               uuid primary key default gen_random_uuid(),
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  kind             text not null check (kind in ('tictactoe', 'connect4', 'dots')),
  players          uuid[] not null check (cardinality(players) between 2 and 4),
  best_of          int not null check (best_of in (3, 5)),
  target           int not null,
  wins             int[] not null,
  games_played     int not null default 0,
  size             int,
  status           text not null default 'active' check (status in ('active', 'finished')),
  winner           uuid,
  created_by       uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  finished_at      timestamptz
);
create index game_matches_conversation_idx on public.game_matches (conversation_id, created_at desc);

alter table public.game_matches enable row level security;
create policy "game_matches: members can read" on public.game_matches
  for select to authenticated using (public.is_member(conversation_id));

alter table public.games
  add column match_id uuid references public.game_matches (id) on delete set null,
  add column match_no int;
create index games_match_idx on public.games (match_id) where match_id is not null;

-- Empty board for a new game (same rules as create_game).
create function public.game_reset_board(g_id uuid)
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
  elsif g.kind = 'dots' then
    n := coalesce(g.size, case when cardinality(g.players) = 2 then 3 else 4 end);
    update public.games
       set size = n, board = array_fill(-1, array[2 * n * (n + 1)]),
           boxes = array_fill(-1, array[n * n]), scores = array_fill(0, array[cardinality(g.players)])
     where id = g_id;
  end if;
end;
$$;

-- Start a match: the first game is a normal create_game, then linked to the match.
create function public.create_match(conv uuid, game_kind text, opponents uuid[], best_of int, grid int default null)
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
  if game_kind not in ('tictactoe', 'connect4', 'dots') then raise exception 'Matches are for tic-tac-toe, four in a row and dots'; end if;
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

-- Called by game_finish: count the result and start the next game if needed.
create function public.match_after_game(g_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.games;
  m public.game_matches;
  idx int;
  top int;
  leaders uuid[];
  plist uuid[];
  shift int;
  next_id uuid;
begin
  select * into g from public.games where id = g_id;
  if g.match_id is null then return; end if;
  select * into m from public.game_matches where id = g.match_id for update;
  if m.status <> 'active' then return; end if;

  -- One winner, not a draw: that player gets a point.
  if g.ended <> 'draw' and cardinality(g.winners) = 1 then
    idx := array_position(m.players, g.winners[1]);
    if idx is not null then m.wins[idx] := m.wins[idx] + 1; end if;
  end if;
  m.games_played := m.games_played + 1;

  select max(x) into top from unnest(m.wins) x;
  if top >= m.target or m.games_played >= 2 * m.target + 1 then
    select array_agg(m.players[i]) into leaders from generate_subscripts(m.wins, 1) i where m.wins[i] = top and top > 0;
    update public.game_matches
       set wins = m.wins, games_played = m.games_played, status = 'finished', finished_at = now(),
           winner = case when cardinality(leaders) = 1 then leaders[1] end
     where id = m.id;
    return;
  end if;

  update public.game_matches set wins = m.wins, games_played = m.games_played where id = m.id;

  -- Next game: the order rotates so everyone takes a turn going first.
  shift := m.games_played % cardinality(m.players);
  plist := m.players[shift + 1:] || m.players[:shift];
  begin
    insert into public.games (conversation_id, kind, players, size, created_by, match_id, match_no)
    values (m.conversation_id, m.kind, plist, m.size, plist[1], m.id, m.games_played + 1)
    returning id into next_id;
    perform public.game_reset_board(next_id);
    insert into public.messages (conversation_id, sender_id, body, game_id)
    values (m.conversation_id, plist[1],
            '🎮 ' || public.game_title(m.kind) || ': game ' || (m.games_played + 1) || ' of best of ' || m.best_of, next_id);
  exception when others then
    -- Someone left or blocked: end the match instead of failing the move.
    update public.game_matches set status = 'finished', finished_at = now() where id = m.id;
  end;
end;
$$;

-- game_finish now also moves the match along.
create or replace function public.game_finish(g_id uuid, winner_ids uuid[], tie boolean, reason text, resigner uuid default null)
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

  perform public.match_after_game(g_id);
end;
$$;

-- Matches won per person in a chat, for the scoreboard.
create function public.match_scores(conv uuid)
returns table (user_id uuid, matches bigint, match_wins bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select p, count(*), count(*) filter (where m.winner = p)
    from public.game_matches m, unnest(m.players) p
   where m.conversation_id = conv and m.status = 'finished' and public.is_member(conv)
   group by p;
$$;

revoke execute on function public.game_reset_board(uuid), public.match_after_game(uuid),
  public.create_match(uuid, text, uuid[], int, int), public.match_scores(uuid) from public, anon, authenticated;
revoke execute on function public.game_finish(uuid, uuid[], boolean, text, uuid) from public, anon, authenticated;
grant execute on function public.create_match(uuid, text, uuid[], int, int), public.match_scores(uuid) to authenticated;
