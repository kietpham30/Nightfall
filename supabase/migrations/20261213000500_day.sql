-- NIGHTFALL Phase 5: day voting, executions, win conditions
alter table public.game_sessions
  add column day_submitted_count integer not null default 0,
  add column day_required_count integer not null default 0,
  add column last_day_summary jsonb not null default '{}'::jsonb,
  add column hunter_next text;

alter table public.game_sessions
  add constraint game_sessions_hunter_next_check
  check (hunter_next in ('day', 'night'));

-- Secret ballots. Rows are visible only to the engine; clients get counts and
-- their own vote through get_game_state.
create table public.game_votes (
  game_id uuid not null references public.game_sessions (id) on delete cascade,
  day integer not null,
  user_id uuid not null,
  target_user_id uuid,
  created_at timestamptz not null default now(),
  primary key (game_id, day, user_id)
);

alter table public.game_votes enable row level security;
revoke all on public.game_votes from anon, authenticated;

create or replace function public.day_required_users(p_game uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
  from public.game_players gp
  where gp.game_id = p_game and gp.is_alive;
$$;

create or replace function public.day_voted_users(p_game uuid, p_day integer)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(distinct v.user_id)::integer
  from public.game_votes v
  join public.game_players gp on gp.game_id = v.game_id and gp.user_id = v.user_id
  where v.game_id = p_game and v.day = p_day and gp.is_alive;
$$;

-- Deterministic win evaluation. Jester victories are triggered at execution;
-- this covers the factional endings after every death event.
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
      pending_hunter = null
  where id = p_game;

  select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
  insert into public.game_events (game_id, seq, event_type, payload)
  values (p_game, v_seq, 'game_ended', jsonb_build_object('winner_faction', v_winner));

  return true;
end;
$$;

-- Internal-only night opener shared by day resolution and hunter shots.
create or replace function public.start_next_night(p_game uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_game public.game_sessions;
  v_night integer;
  v_required integer;
  v_seq integer;
begin
  select * into v_game from public.game_sessions where id = p_game for update;
  if not found then
    raise exception 'game_not_found';
  end if;
  if v_game.phase = 'ended' or v_game.status = 'ended' then
    return;
  end if;

  v_night := v_game.night_number + 1;
  v_required := public.night_required_users(p_game);

  update public.game_sessions
  set phase = 'night',
      night_number = v_night,
      night_submitted_count = 0,
      night_required_count = v_required,
      day_submitted_count = 0,
      day_required_count = 0,
      pending_hunter = null,
      hunter_next = null
  where id = p_game;

  select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
  insert into public.game_events (game_id, seq, event_type, payload)
  values (p_game, v_seq, 'night_fell', jsonb_build_object('night', v_night));

  if v_required = 0 then
    perform public.resolve_night(p_game);
  end if;
end;
$$;

create or replace function public.submit_day_vote(p_game uuid, p_target uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_game public.game_sessions;
  v_me public.game_players;
  v_target public.game_players;
  v_required integer;
  v_voted integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_game from public.game_sessions where id = p_game for update;
  if not found then
    raise exception 'game_not_found';
  end if;
  if v_game.phase <> 'day' then
    raise exception 'not_day_phase';
  end if;

  select * into v_me from public.game_players
  where game_id = p_game and user_id = v_uid;
  if not found then
    raise exception 'not_a_player';
  end if;
  if not v_me.is_alive then
    raise exception 'dead_players_cannot_act';
  end if;

  if p_target is not null then
    select * into v_target from public.game_players
    where game_id = p_game and user_id = p_target;
    if not found or not v_target.is_alive or p_target = v_uid then
      raise exception 'invalid_target';
    end if;
  end if;

  delete from public.game_votes
  where game_id = p_game and day = v_game.day_number and user_id = v_uid;

  insert into public.game_votes (game_id, day, user_id, target_user_id)
  values (p_game, v_game.day_number, v_uid, p_target);

  v_required := public.day_required_users(p_game);
  v_voted := public.day_voted_users(p_game, v_game.day_number);

  update public.game_sessions
  set day_required_count = v_required, day_submitted_count = v_voted
  where id = p_game;

  if v_required = 0 or v_voted >= v_required then
    perform public.resolve_day(p_game);
  end if;
end;
$$;

-- Plurality vote; an exact tie means nobody is exiled. The executed player's
-- role is revealed to the table. Jester exits end the match immediately.
create or replace function public.resolve_day(p_game uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_game public.game_sessions;
  v_day integer;
  v_targets uuid[];
  v_counts integer[];
  v_target uuid;
  v_tied boolean := false;
  v_exec_json jsonb;
  v_exec_role text;
  v_exec_used_hunter boolean;
  v_summary jsonb;
  v_seq integer;
begin
  select * into v_game from public.game_sessions where id = p_game for update;
  if not found then
    raise exception 'game_not_found';
  end if;
  if v_game.phase <> 'day' then
    return;
  end if;
  v_day := v_game.day_number;

  select array_agg(target order by votes desc, seat asc),
         array_agg(votes order by votes desc, seat asc)
    into v_targets, v_counts
  from (
    select v.target_user_id as target, count(*)::integer as votes, min(t.seat) as seat
    from public.game_votes v
    join public.game_players t on t.game_id = v.game_id and t.user_id = v.target_user_id
    where v.game_id = p_game
      and v.day = v_day
      and v.target_user_id is not null
      and t.is_alive
    group by v.target_user_id
  ) q;

  if v_counts is not null and array_length(v_counts, 1) > 0 and v_counts[1] > 0 then
    if array_length(v_counts, 1) > 1 and v_counts[2] = v_counts[1] then
      v_tied := true;
    else
      v_target := v_targets[1];
    end if;
  end if;

  if v_target is not null then
    select gp.role_key, gp.used_hunter_shot
      into v_exec_role, v_exec_used_hunter
    from public.game_players gp
    where gp.game_id = p_game and gp.user_id = v_target;

    update public.game_players
    set is_alive = false, died_at_phase = 'vote', died_at_round = v_day
    where game_id = p_game and user_id = v_target;

    select jsonb_build_object('user_id', gp.user_id, 'username', p.username, 'role_key', gp.role_key)
      into v_exec_json
    from public.game_players gp
    join public.profiles p on p.id = gp.user_id
    where gp.game_id = p_game and gp.user_id = v_target;

    select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
    insert into public.game_events (game_id, seq, event_type, payload)
    values (p_game, v_seq, 'player_executed',
      jsonb_build_object('day', v_day, 'target', v_exec_json));
  else
    select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
    insert into public.game_events (game_id, seq, event_type, payload)
    values (p_game, v_seq, case when v_tied then 'vote_tied' else 'vote_abstained' end,
      jsonb_build_object('day', v_day));
  end if;

  v_summary := jsonb_build_object('day', v_day, 'executed', v_exec_json, 'tied', v_tied);

  update public.game_sessions
  set last_day_summary = v_summary,
      day_submitted_count = 0,
      day_required_count = 0
  where id = p_game;

  -- The Jester wins alone the moment the village votes them out.
  if v_target is not null and v_exec_role = 'jester' then
    update public.game_sessions
    set status = 'ended',
        phase = 'ended',
        winner_faction = 'neutral',
        pending_hunter = null
    where id = p_game;

    select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
    insert into public.game_events (game_id, seq, event_type, payload)
    values (p_game, v_seq, 'game_ended',
      jsonb_build_object('winner_faction', 'neutral', 'by_vote', true));

    return;
  end if;

  -- A voted-out Hunter still gets their parting shot before the next night.
  if v_target is not null
     and v_exec_role = 'hunter'
     and not v_exec_used_hunter
     and exists (
       select 1 from public.game_players gp
       where gp.game_id = p_game and gp.is_alive
     ) then
    update public.game_sessions
    set phase = 'hunter',
        pending_hunter = v_target,
        hunter_next = 'night'
    where id = p_game;

    select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
    insert into public.game_events (game_id, seq, event_type, payload)
    values (p_game, v_seq, 'hunter_called',
      jsonb_build_object('day', v_day, 'hunter', v_target));

    return;
  end if;

  if public.check_game_end(p_game) then
    return;
  end if;

  perform public.start_next_night(p_game);
end;
$$;

-- Hunter shot now honours where the Hunter fell: a night death leads to dawn,
-- a voted-out Hunter leads straight into the next night.
create or replace function public.submit_hunter_shot(p_game uuid, p_target uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_game public.game_sessions;
  v_target public.game_players;
  v_summary jsonb;
  v_day_summary jsonb;
  v_death jsonb;
  v_seq integer;
  v_next text;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_game from public.game_sessions where id = p_game for update;
  if not found then
    raise exception 'game_not_found';
  end if;
  if v_game.phase <> 'hunter' or v_game.pending_hunter is distinct from v_uid then
    raise exception 'not_hunter';
  end if;

  v_next := coalesce(v_game.hunter_next, 'day');
  v_summary := coalesce(v_game.last_night_summary, '{}'::jsonb);
  v_day_summary := coalesce(v_game.last_day_summary, '{}'::jsonb);

  if p_target is not null then
    select * into v_target from public.game_players
    where game_id = p_game and user_id = p_target;
    if not found or not v_target.is_alive or p_target = v_uid then
      raise exception 'invalid_target';
    end if;

    update public.game_players
    set is_alive = false, died_at_phase = 'hunter_shot', died_at_round = v_game.night_number
    where game_id = p_game and user_id = p_target;

    select jsonb_build_object('user_id', gp.user_id, 'username', p.username, 'role_key', gp.role_key)
      into v_death
    from public.game_players gp
    join public.profiles p on p.id = gp.user_id
    where gp.game_id = p_game and gp.user_id = p_target;

    if v_next = 'day' then
      v_summary := jsonb_set(
        v_summary,
        '{deaths}',
        coalesce(v_summary->'deaths', '[]'::jsonb) || jsonb_build_array(v_death),
        true
      );
    else
      v_day_summary := jsonb_set(
        v_day_summary,
        '{extra_deaths}',
        coalesce(v_day_summary->'extra_deaths', '[]'::jsonb) || jsonb_build_array(v_death),
        true
      );
    end if;

    select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
    insert into public.game_events (game_id, seq, event_type, payload)
    values (p_game, v_seq, 'hunter_shot',
      jsonb_build_object('target', p_target, 'target_name', v_death->>'username'));
  end if;

  update public.game_players set used_hunter_shot = true
  where game_id = p_game and user_id = v_uid;

  update public.game_sessions
  set pending_hunter = null,
      hunter_next = null,
      last_night_summary = v_summary,
      last_day_summary = v_day_summary
  where id = p_game;

  if v_next = 'day' then
    update public.game_sessions
    set phase = 'day',
        day_number = v_game.night_number
    where id = p_game;
  else
    if public.check_game_end(p_game) then
      return;
    end if;
    perform public.start_next_night(p_game);
  end if;
end;
$$;

-- Day counters are seeded the moment a day opens, and the board is evaluated
-- for an ending before any vote can be cast.
create or replace function public.on_game_day_open()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_required integer;
begin
  select count(*)::integer into v_required
  from public.game_players gp
  where gp.game_id = new.id and gp.is_alive;

  update public.game_sessions
  set day_required_count = v_required, day_submitted_count = 0
  where id = new.id;

  perform public.check_game_end(new.id);

  return new;
end;
$$;

drop trigger if exists game_day_opened on public.game_sessions;
create trigger game_day_opened
after update of phase on public.game_sessions
for each row
when (new.phase = 'day' and old.phase is distinct from 'day')
execute function public.on_game_day_open();

drop function if exists public.begin_next_night(uuid);

revoke all on function public.day_required_users(uuid) from public;
revoke all on function public.day_voted_users(uuid, integer) from public;
revoke all on function public.check_game_end(uuid) from public;
revoke all on function public.start_next_night(uuid) from public;
revoke all on function public.submit_day_vote(uuid, uuid) from public;
revoke all on function public.resolve_day(uuid) from public;
revoke all on function public.on_game_day_open() from public;
revoke all on function public.submit_hunter_shot(uuid, uuid) from public;

grant execute on function public.submit_day_vote(uuid, uuid) to authenticated;
grant execute on function public.submit_hunter_shot(uuid, uuid) to authenticated;

-- Player-scoped state gains day ballots and the end-of-match role reveal.
create or replace function public.get_game_state(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms;
  v_game public.game_sessions;
  v_me public.game_players;
  v_me_role public.roles;
  v_players jsonb;
  v_pack jsonb;
  v_me_json jsonb;
  v_my_vote uuid;
  v_reveal jsonb;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_room from public.rooms r
  where upper(r.code) = upper(trim(p_code))
  limit 1;
  if not found then
    raise exception 'room_not_found';
  end if;
  if not exists (
    select 1 from public.room_members m where m.room_id = v_room.id and m.user_id = v_uid
  ) then
    raise exception 'not_a_member';
  end if;

  select * into v_game from public.game_sessions gs
  where gs.room_id = v_room.id
  order by (gs.status <> 'ended') desc, gs.created_at desc
  limit 1;
  if not found then
    return null;
  end if;

  select jsonb_agg(jsonb_build_object(
    'user_id', gp.user_id,
    'username', p.username,
    'is_alive', gp.is_alive,
    'is_confirmed', gp.is_role_confirmed,
    'seat', gp.seat,
    'is_host', gp.user_id = v_room.host_id
  ) order by gp.seat)
  into v_players
  from public.game_players gp
  join public.profiles p on p.id = gp.user_id
  where gp.game_id = v_game.id;

  select * into v_me from public.game_players gp
  where gp.game_id = v_game.id and gp.user_id = v_uid;

  if found then
    select * into v_me_role from public.roles r where r.key = v_me.role_key;
    v_me_json := jsonb_build_object(
      'role_key', v_me.role_key,
      'is_alive', v_me.is_alive,
      'is_confirmed', v_me.is_role_confirmed,
      'used_heal', v_me.used_heal,
      'used_poison', v_me.used_poison,
      'used_override', v_me.used_override,
      'used_silent_kill', v_me.used_silent_kill,
      'used_hunter_shot', v_me.used_hunter_shot,
      'guardian_last_target', v_me.guardian_last_target,
      'is_cursed', v_me.is_cursed
    );

    -- Only the werewolf pack is mutually visible; the white wolf sees them alone.
    if v_me_role.faction = 'werewolf' or v_me_role.sees_pack then
      select jsonb_agg(jsonb_build_object(
        'user_id', gp.user_id,
        'username', p.username,
        'role_key', gp.role_key,
        'is_alive', gp.is_alive
      ) order by gp.seat)
      into v_pack
      from public.game_players gp
      join public.profiles p on p.id = gp.user_id
      join public.roles r on r.key = gp.role_key
      where gp.game_id = v_game.id
        and gp.user_id <> v_uid
        and r.faction = 'werewolf';
    end if;
  end if;

  select v.target_user_id into v_my_vote
  from public.game_votes v
  where v.game_id = v_game.id
    and v.day = v_game.day_number
    and v.user_id = v_uid;

  if v_game.phase = 'ended' then
    select jsonb_agg(jsonb_build_object(
      'user_id', gp.user_id,
      'username', p.username,
      'role_key', gp.role_key,
      'is_alive', gp.is_alive
    ) order by gp.seat)
    into v_reveal
    from public.game_players gp
    join public.profiles p on p.id = gp.user_id
    where gp.game_id = v_game.id;
  end if;

  return jsonb_build_object(
    'game', jsonb_build_object(
      'id', v_game.id,
      'room_id', v_game.room_id,
      'room_code', v_room.code,
      'room_name', v_room.name,
      'status', v_game.status,
      'phase', v_game.phase,
      'night_number', v_game.night_number,
      'day_number', v_game.day_number,
      'confirmed_count', v_game.confirmed_count,
      'total_players', v_game.total_players,
      'winner_faction', v_game.winner_faction,
      'created_at', v_game.created_at
    ),
    'players', coalesce(v_players, '[]'::jsonb),
    'me', v_me_json,
    'pack', v_pack,
    'night', jsonb_build_object(
      'submitted', v_game.night_submitted_count,
      'required', v_game.night_required_count,
      'my_actions', coalesce((
        select jsonb_agg(jsonb_build_object('action', a.action, 'target_user_id', a.target_user_id))
        from public.game_actions a
        where a.game_id = v_game.id
          and a.night = v_game.night_number
          and a.user_id = v_uid
          and not a.resolved
      ), '[]'::jsonb)
    ),
    'day', jsonb_build_object(
      'submitted', v_game.day_submitted_count,
      'required', v_game.day_required_count,
      'my_vote', v_my_vote
    ),
    'day_summary', v_game.last_day_summary,
    'reports', coalesce((
      select jsonb_agg(jsonb_build_object(
        'night', rep.night,
        'kind', rep.kind,
        'title', rep.title,
        'body', rep.body
      ) order by rep.id desc)
      from public.game_reports rep
      where rep.game_id = v_game.id and rep.user_id = v_uid
    ), '[]'::jsonb),
    'summary', v_game.last_night_summary,
    'pending_hunter', v_game.pending_hunter,
    'reveal', v_reveal
  );
end;
$$;

revoke all on function public.get_game_state(text) from public;
grant execute on function public.get_game_state(text) to authenticated;
