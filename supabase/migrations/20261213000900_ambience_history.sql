-- NIGHTFALL Phase 9: room ambience (maps) and match history
--
-- Rooms pick a cosmetic ambience from a fixed list; the host can change it
-- while the room is still a lobby. Ended matches now record ended_at and can
-- be listed per player through get_match_history.

alter table public.rooms
  add column map text not null default 'moonlit_village'
    check (map in ('moonlit_village', 'black_forest', 'frozen_hamlet', 'blood_marsh'));

alter table public.game_sessions
  add column ended_at timestamptz;

update public.game_sessions
set ended_at = updated_at
where status = 'ended' and ended_at is null;

create index if not exists game_players_user_idx on public.game_players (user_id);

create or replace function public.update_room_map(p_room uuid, p_map text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.rooms;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_room from public.rooms where id = p_room for update;
  if not found then
    raise exception 'room_not_found';
  end if;
  if v_room.host_id <> auth.uid() then
    raise exception 'not_host';
  end if;
  if v_room.status <> 'lobby' then
    raise exception 'settings_locked';
  end if;
  if p_map is null or p_map not in ('moonlit_village', 'black_forest', 'frozen_hamlet', 'blood_marsh') then
    raise exception 'invalid_map';
  end if;

  update public.rooms set map = p_map where id = p_room;
end;
$$;

revoke all on function public.update_room_map(uuid, text) from public, anon;
grant execute on function public.update_room_map(uuid, text) to authenticated;

drop function if exists public.get_room_by_code(text);
create function public.get_room_by_code(p_code text)
returns table (
  id uuid,
  code text,
  name text,
  host_id uuid,
  visibility text,
  max_players integer,
  is_locked boolean,
  status text,
  deck_mode text,
  custom_deck text[],
  settings jsonb,
  map text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select r.id, r.code, r.name, r.host_id, r.visibility, r.max_players, r.is_locked, r.status,
         r.deck_mode, r.custom_deck, r.settings, r.map, r.created_at
  from public.rooms r
  where upper(r.code) = upper(trim(p_code))
  limit 1;
$$;

revoke all on function public.get_room_by_code(text) from public, anon;
grant execute on function public.get_room_by_code(text) to authenticated;

drop function if exists public.list_public_rooms();
create function public.list_public_rooms()
returns table (
  id uuid,
  code text,
  name text,
  host_username text,
  max_players integer,
  player_count integer,
  is_locked boolean,
  map text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    r.id,
    r.code,
    r.name,
    p.username,
    r.max_players,
    (select count(*)::int from public.room_members m where m.room_id = r.id),
    r.is_locked,
    r.map,
    r.created_at
  from public.rooms r
  left join public.profiles p on p.id = r.host_id
  where r.visibility = 'public' and r.status = 'lobby'
  order by r.created_at desc
  limit 50;
$$;

revoke all on function public.list_public_rooms() from public, anon;
grant execute on function public.list_public_rooms() to authenticated;

-- Record when the match ended, alongside the one-time progress award.
create or replace function public.check_game_end(p_game uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_game public.game_sessions;
  v_wolves integer;
  v_village integer;
  v_independent integer;
  v_neutral integer;
  v_winner text;
  v_seq integer;
begin
  select * into v_game from public.game_sessions where id = p_game for update;
  if not found then
    raise exception 'game_not_found';
  end if;
  if v_game.phase = 'ended' or v_game.status = 'ended' then
    return true;
  end if;

  select
    count(*) filter (where r.faction = 'werewolf'),
    count(*) filter (where r.faction = 'village'),
    count(*) filter (where r.faction = 'independent'),
    count(*) filter (where r.faction = 'neutral')
    into v_wolves, v_village, v_independent, v_neutral
  from public.game_players gp
  join public.roles r on r.key = gp.role_key
  where gp.game_id = p_game and gp.is_alive;

  if v_wolves > 0 and v_wolves >= v_village + v_independent + v_neutral then
    v_winner := 'werewolf';
  elsif v_wolves = 0 and v_independent = 0 and v_village > 0 then
    v_winner := 'village';
  elsif v_wolves = 0 and v_village = 0 and v_independent > 0 then
    v_winner := 'independent';
  elsif v_wolves = 0 and v_village = 0 and v_independent = 0 and v_neutral > 0 then
    v_winner := 'neutral';
  elsif v_wolves = 0 and v_village = 0 and v_independent = 0 and v_neutral = 0 then
    v_winner := 'none';
  end if;

  if v_winner is null then
    return false;
  end if;

  update public.game_sessions
  set status = 'ended',
      phase = 'ended',
      winner_faction = v_winner,
      pending_hunter = null,
      ended_at = now()
  where id = p_game;

  select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
  insert into public.game_events (game_id, seq, event_type, payload)
  values (p_game, v_seq, 'game_ended', jsonb_build_object('winner_faction', v_winner));

  perform public.award_game_progress(p_game, v_winner);

  return true;
end;
$$;

revoke all on function public.check_game_end(uuid) from public;

create or replace function public.get_match_history(p_limit integer default 20)
returns table (
  game_id uuid,
  room_name text,
  room_code text,
  map text,
  winner_faction text,
  role_key text,
  was_alive boolean,
  won boolean,
  xp_earned integer,
  day_number integer,
  night_number integer,
  total_players integer,
  ended_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    gs.id,
    r.name,
    r.code,
    r.map,
    gs.winner_faction,
    gp.role_key,
    gp.is_alive,
    (ros.faction = gs.winner_faction) as won,
    40
      + case when gp.is_alive then 20 else 0 end
      + case when ros.faction = gs.winner_faction then 60 else 0 end as xp_earned,
    gs.day_number,
    gs.night_number,
    gs.total_players,
    coalesce(gs.ended_at, gs.updated_at)
  from public.game_players gp
  join public.game_sessions gs on gs.id = gp.game_id
  join public.rooms r on r.id = gs.room_id
  join public.roles ros on ros.key = gp.role_key
  where gp.user_id = auth.uid()
    and gs.status = 'ended'
  order by coalesce(gs.ended_at, gs.updated_at) desc
  limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;

revoke all on function public.get_match_history(integer) from public, anon;
grant execute on function public.get_match_history(integer) to authenticated;