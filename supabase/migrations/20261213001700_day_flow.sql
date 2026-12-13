-- NIGHTFALL Phase 17: Agrou-style day flow
--
-- The day now opens with a discussion window instead of an instant ballot.
-- On the first day (and whenever the mayor has fallen) the table first elects
-- a mayor: one ballot per living player, plurality wins, ties fall to the
-- earliest seat. The mayor's exile vote counts twice and breaks a tied vote.
-- Every step is server-authoritative; clients only drive the timers.

alter table public.game_sessions
  add column if not exists day_stage text not null default 'discussion',
  add column if not exists day_stage_deadline timestamptz,
  add column if not exists mayor_id uuid,
  add column if not exists mayor_elected_day integer;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'game_sessions_day_stage_check'
  ) then
    alter table public.game_sessions
      add constraint game_sessions_day_stage_check
      check (day_stage in ('mayor', 'discussion', 'vote'));
  end if;
end;
$$;

create table if not exists public.game_day_ready (
  game_id uuid not null references public.game_sessions (id) on delete cascade,
  day integer not null,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (game_id, day, user_id)
);

create table if not exists public.game_mayor_votes (
  game_id uuid not null references public.game_sessions (id) on delete cascade,
  day integer not null,
  user_id uuid not null,
  target_user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (game_id, day, user_id)
);

alter table public.game_day_ready enable row level security;
alter table public.game_mayor_votes enable row level security;
revoke all on public.game_day_ready from anon, authenticated;
revoke all on public.game_mayor_votes from anon, authenticated;

-- Stage windows in seconds. Practice tables advance faster because the bots
-- answer immediately and only the human needs time to read the room.
create or replace function public.day_stage_seconds(p_stage text)
returns integer
language sql
immutable
as $$
  select case p_stage
    when 'mayor' then 45
    when 'discussion' then 60
    when 'vote' then 45
    else 30
  end;
$$;

create or replace function public.day_ready_users(p_game uuid, p_day integer)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(distinct r.user_id)::integer
  from public.game_day_ready r
  join public.game_players gp on gp.game_id = r.game_id and gp.user_id = r.user_id
  where r.game_id = p_game and r.day = p_day and gp.is_alive;
$$;

create or replace function public.mayor_voted_users(p_game uuid, p_day integer)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(distinct v.user_id)::integer
  from public.game_mayor_votes v
  join public.game_players gp on gp.game_id = v.game_id and gp.user_id = v.user_id
  where v.game_id = p_game and v.day = p_day and gp.is_alive;
$$;

-- Plurality among living players. A tie is settled by seat order on purpose:
-- it stays deterministic and the client explains it in the banner.
create or replace function public.resolve_mayor_election(p_game uuid)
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
  v_mayor_name text;
  v_votes_json jsonb := '[]'::jsonb;
  v_seq integer;
  v_seconds integer;
begin
  select * into v_game from public.game_sessions where id = p_game for update;
  if not found then
    raise exception 'game_not_found';
  end if;
  if v_game.phase <> 'day' or v_game.day_stage <> 'mayor' then
    return;
  end if;
  v_day := v_game.day_number;

  select array_agg(target order by votes desc, seat asc),
         array_agg(votes order by votes desc, seat asc)
    into v_targets, v_counts
  from (
    select v.target_user_id as target,
           count(*)::integer as votes,
           min(t.seat) as seat
    from public.game_mayor_votes v
    join public.game_players t on t.game_id = v.game_id and t.user_id = v.target_user_id
    where v.game_id = p_game
      and v.day = v_day
      and t.is_alive
    group by v.target_user_id
  ) q;

  if v_counts is not null and array_length(v_counts, 1) > 0 and v_counts[1] > 0 then
    if array_length(v_counts, 1) > 1 and v_counts[2] = v_counts[1] then
      v_tied := true;
    end if;
    v_target := v_targets[1];
  end if;

  if v_target is not null then
    select coalesce(p.username, gp.bot_name) into v_mayor_name
    from public.game_players gp
    left join public.profiles p on p.id = gp.user_id
    where gp.game_id = p_game and gp.user_id = v_target;

    select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', q.target,
        'username', q.username,
        'votes', q.votes) order by q.votes desc, q.seat asc), '[]'::jsonb)
      into v_votes_json
    from (
      select v.target_user_id as target,
             coalesce(p.username, gp.bot_name) as username,
             count(*)::integer as votes,
             min(gp.seat) as seat
      from public.game_mayor_votes v
      join public.game_players gp on gp.game_id = v.game_id and gp.user_id = v.target_user_id
      left join public.profiles p on p.id = gp.user_id
      where v.game_id = p_game and v.day = v_day and gp.is_alive
      group by v.target_user_id, p.username, gp.bot_name
    ) q;
  end if;

  v_seconds := public.day_stage_seconds('discussion');

  update public.game_sessions
  set mayor_id = v_target,
      mayor_elected_day = v_day,
      day_stage = 'discussion',
      day_stage_deadline = now() + make_interval(secs => v_seconds),
      day_submitted_count = 0,
      day_required_count = 0
  where id = p_game;

  delete from public.game_mayor_votes where game_id = p_game and day = v_day;

  select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
  insert into public.game_events (game_id, seq, event_type, payload)
  values (p_game, v_seq, 'mayor_elected',
    jsonb_build_object(
      'day', v_day,
      'mayor_id', v_target,
      'mayor_name', v_mayor_name,
      'tied', v_tied,
      'votes', v_votes_json));
end;
$$;

-- The discussion window is skipped as soon as every living soul is ready.
create or replace function public.open_day_vote(p_game uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_game public.game_sessions;
  v_required integer;
  v_seconds integer;
  v_seq integer;
begin
  select * into v_game from public.game_sessions where id = p_game for update;
  if not found then
    raise exception 'game_not_found';
  end if;
  if v_game.phase <> 'day' or v_game.day_stage <> 'discussion' then
    return;
  end if;

  v_required := public.day_required_users(p_game);
  v_seconds := public.day_stage_seconds('vote');

  update public.game_sessions
  set day_stage = 'vote',
      day_stage_deadline = now() + make_interval(secs => v_seconds),
      day_required_count = v_required,
      day_submitted_count = 0
  where id = p_game;

  delete from public.game_votes
  where game_id = p_game and day = v_game.day_number;

  select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
  insert into public.game_events (game_id, seq, event_type, payload)
  values (p_game, v_seq, 'vote_opened',
    jsonb_build_object('day', v_game.day_number, 'required', v_required));
end;
$$;

create or replace function public.ready_day_vote(p_game uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_game public.game_sessions;
  v_me public.game_players;
  v_required integer;
  v_ready integer;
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

  if v_game.day_stage <> 'discussion' then
    -- The stage may already have advanced on another client; treat as a no-op.
    return;
  end if;
  if v_game.day_stage_deadline is not null and now() > v_game.day_stage_deadline then
    perform public.open_day_vote(p_game);
    return;
  end if;

  insert into public.game_day_ready (game_id, day, user_id)
  values (p_game, v_game.day_number, v_uid)
  on conflict do nothing;

  update public.game_sessions set updated_at = now() where id = p_game;

  v_required := public.day_required_users(p_game);
  v_ready := public.day_ready_users(p_game, v_game.day_number);
  if v_required = 0 or v_ready >= v_required then
    perform public.open_day_vote(p_game);
  end if;
end;
$$;

create or replace function public.submit_mayor_vote(p_game uuid, p_target uuid)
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
  v_submitted integer;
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
  if v_game.day_stage <> 'mayor' then
    raise exception 'mayor_not_open';
  end if;
  if v_game.day_stage_deadline is not null and now() > v_game.day_stage_deadline then
    perform public.resolve_mayor_election(p_game);
    return;
  end if;

  select * into v_me from public.game_players
  where game_id = p_game and user_id = v_uid;
  if not found then
    raise exception 'not_a_player';
  end if;
  if not v_me.is_alive then
    raise exception 'dead_players_cannot_act';
  end if;

  select * into v_target from public.game_players
  where game_id = p_game and user_id = p_target;
  if not found or not v_target.is_alive or p_target = v_uid then
    raise exception 'invalid_target';
  end if;

  delete from public.game_mayor_votes
  where game_id = p_game and day = v_game.day_number and user_id = v_uid;
  insert into public.game_mayor_votes (game_id, day, user_id, target_user_id)
  values (p_game, v_game.day_number, v_uid, p_target);

  update public.game_sessions set updated_at = now() where id = p_game;

  v_required := public.day_required_users(p_game);
  v_submitted := public.mayor_voted_users(p_game, v_game.day_number);
  if v_required = 0 or v_submitted >= v_required then
    perform public.resolve_mayor_election(p_game);
  end if;
end;
$$;

-- The old submitter now only accepts ballots once the discussion has ended.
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
  if v_game.day_stage <> 'vote' then
    raise exception 'vote_not_open';
  end if;
  if v_game.day_stage_deadline is not null and now() > v_game.day_stage_deadline then
    perform public.resolve_day(p_game);
    return;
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

-- Exile tally with the mayor's double ballot. If the weighted result is still
-- tied, the living mayor's own target is exiled; otherwise nobody falls.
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
  v_tie_broken boolean := false;
  v_mayor uuid;
  v_mayor_alive boolean := false;
  v_mayor_choice uuid;
  v_choice_votes integer;
  v_exec_json jsonb;
  v_exec_role text;
  v_exec_used_hunter boolean;
  v_extra jsonb := '[]'::jsonb;
  v_partner uuid;
  v_partner_json jsonb;
  v_summary jsonb;
  v_vote_counts jsonb := '[]'::jsonb;
  v_mayor_name text;
  v_seq integer;
  v_lovers boolean;
begin
  select * into v_game from public.game_sessions where id = p_game for update;
  if not found then
    raise exception 'game_not_found';
  end if;
  if v_game.phase <> 'day' or v_game.day_stage <> 'vote' then
    return;
  end if;
  v_day := v_game.day_number;
  v_mayor := v_game.mayor_id;
  v_lovers := coalesce(
    (public.night_rules(p_game) ->> 'lovers_die_together')::boolean, true);

  if v_mayor is not null then
    select exists (
      select 1 from public.game_players gp
      where gp.game_id = p_game and gp.user_id = v_mayor and gp.is_alive
    ) into v_mayor_alive;
    select coalesce(p.username, gp.bot_name) into v_mayor_name
    from public.game_players gp
    left join public.profiles p on p.id = gp.user_id
    where gp.game_id = p_game and gp.user_id = v_mayor;
  end if;

  select array_agg(target order by votes desc, seat asc),
         array_agg(votes order by votes desc, seat asc)
    into v_targets, v_counts
  from (
    select v.target_user_id as target,
           sum(case when v.user_id = v_mayor and v_mayor_alive then 2 else 1 end)::integer as votes,
           min(t.seat) as seat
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
      if v_mayor_alive then
        select v.target_user_id into v_mayor_choice
        from public.game_votes v
        join public.game_players t on t.game_id = v.game_id and t.user_id = v.target_user_id
        where v.game_id = p_game and v.day = v_day
          and v.user_id = v_mayor and v.target_user_id is not null
          and t.is_alive
        limit 1;
      end if;
    else
      v_target := v_targets[1];
    end if;
  end if;

  if v_tied and v_mayor_alive and v_mayor_choice is not null then
    select sum(case when v.user_id = v_mayor then 2 else 1 end)::integer
      into v_choice_votes
    from public.game_votes v
    join public.game_players t on t.game_id = v.game_id and t.user_id = v.target_user_id
    where v.game_id = p_game and v.day = v_day
      and v.target_user_id = v_mayor_choice and t.is_alive;

    if v_choice_votes is not null and v_choice_votes = (
      select max(w.votes) from (
        select sum(case when v.user_id = v_mayor then 2 else 1 end)::integer as votes
        from public.game_votes v
        join public.game_players t on t.game_id = v.game_id and t.user_id = v.target_user_id
        where v.game_id = p_game and v.day = v_day
          and v.target_user_id is not null and t.is_alive
        group by v.target_user_id
      ) w
    ) then
      v_target := v_mayor_choice;
      v_tied := false;
      v_tie_broken := true;
    end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'user_id', q.target,
      'username', q.username,
      'votes', q.votes) order by q.votes desc, q.seat asc), '[]'::jsonb)
    into v_vote_counts
  from (
    select v.target_user_id as target,
           coalesce(p.username, gp.bot_name) as username,
           sum(case when v.user_id = v_mayor and v_mayor_alive then 2 else 1 end)::integer as votes,
           min(gp.seat) as seat
    from public.game_votes v
    join public.game_players gp on gp.game_id = v.game_id and gp.user_id = v.target_user_id
    left join public.profiles p on p.id = gp.user_id
    where v.game_id = p_game and v.day = v_day
      and v.target_user_id is not null and gp.is_alive
    group by v.target_user_id, p.username, gp.bot_name
  ) q;

  if v_target is not null then
    select gp.role_key, gp.used_hunter_shot
      into v_exec_role, v_exec_used_hunter
    from public.game_players gp
    where gp.game_id = p_game and gp.user_id = v_target;

    update public.game_players
    set is_alive = false, died_at_phase = 'vote', died_at_round = v_day
    where game_id = p_game and user_id = v_target;

    select jsonb_build_object(
        'user_id', gp.user_id,
        'username', coalesce(p.username, gp.bot_name),
        'role_key', gp.role_key)
      into v_exec_json
    from public.game_players gp
    left join public.profiles p on p.id = gp.user_id
    where gp.game_id = p_game and gp.user_id = v_target;

    select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
    insert into public.game_events (game_id, seq, event_type, payload)
    values (p_game, v_seq, 'player_executed',
      jsonb_build_object('day', v_day, 'target', v_exec_json));

    -- The bond is a death trigger: the surviving lover follows at once.
    if v_lovers then
      select gp.lover_id into v_partner
      from public.game_players gp
      where gp.game_id = p_game and gp.user_id = v_target
        and gp.lover_id is not null
        and exists (
          select 1 from public.game_players lp
          where lp.game_id = p_game and lp.user_id = gp.lover_id and lp.is_alive
        );

      if v_partner is not null then
        update public.game_players
        set is_alive = false, died_at_phase = 'lovers', died_at_round = v_day
        where game_id = p_game and user_id = v_partner;

        select jsonb_build_object(
            'user_id', gp.user_id,
            'username', coalesce(p.username, gp.bot_name),
            'role_key', gp.role_key,
            'cause', 'lovers')
          into v_partner_json
        from public.game_players gp
        left join public.profiles p on p.id = gp.user_id
        where gp.game_id = p_game and gp.user_id = v_partner;

        v_extra := v_extra || jsonb_build_array(v_partner_json);

        select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
        insert into public.game_events (game_id, seq, event_type, payload)
        values (p_game, v_seq, 'lover_died', jsonb_build_object('day', v_day, 'target', v_partner_json));
      end if;
    end if;
  else
    select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
    insert into public.game_events (game_id, seq, event_type, payload)
    values (p_game, v_seq, case when v_tied then 'vote_tied' else 'vote_abstained' end,
      jsonb_build_object('day', v_day));
  end if;

  v_summary := jsonb_build_object(
    'day', v_day,
    'executed', v_exec_json,
    'tied', v_tied,
    'extra_deaths', v_extra,
    'vote_counts', v_vote_counts,
    'mayor_id', v_mayor,
    'mayor_name', v_mayor_name,
    'tie_broken_by_mayor', v_tie_broken);

  update public.game_sessions
  set last_day_summary = v_summary,
      day_submitted_count = 0,
      day_required_count = 0,
      day_stage_deadline = null
  where id = p_game;

  delete from public.game_day_ready where game_id = p_game and day = v_day;
  delete from public.game_mayor_votes where game_id = p_game and day = v_day;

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

-- One shared tick drives all three day windows. Any seated client may call it;
-- the server only advances on deadline or when every living player answered.
-- Practice tables also give their bots a ballot here.
create or replace function public.day_tick(p_game uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_game public.game_sessions;
  v_bot record;
  v_target uuid;
  v_pack_target uuid;
  v_required integer;
  v_submitted integer;
  v_seconds integer;
  v_stage text;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if not exists (
    select 1 from public.game_players gp
    where gp.game_id = p_game and gp.user_id = v_uid
  ) then
    raise exception 'not_a_player';
  end if;

  select * into v_game from public.game_sessions where id = p_game for update;
  if not found then
    raise exception 'game_not_found';
  end if;
  if v_game.phase <> 'day' then
    return;
  end if;

  v_stage := v_game.day_stage;
  if v_game.day_stage_deadline is null then
    v_seconds := public.day_stage_seconds(v_stage);
    update public.game_sessions
    set day_stage_deadline = now() + make_interval(secs => v_seconds)
    where id = p_game;
    v_game.day_stage_deadline := now() + make_interval(secs => v_seconds);
  end if;

  if v_game.is_practice then
    if v_stage = 'mayor' then
      for v_bot in
        select gp.user_id from public.game_players gp
        where gp.game_id = p_game and gp.is_bot and gp.is_alive
      loop
        if not exists (
          select 1 from public.game_mayor_votes v
          where v.game_id = p_game and v.day = v_game.day_number and v.user_id = v_bot.user_id
        ) then
          select gp.user_id into v_target
          from public.game_players gp
          where gp.game_id = p_game and gp.is_alive and gp.user_id <> v_bot.user_id
          order by gen_random_uuid() limit 1;
          if v_target is not null then
            insert into public.game_mayor_votes (game_id, day, user_id, target_user_id)
            values (p_game, v_game.day_number, v_bot.user_id, v_target)
            on conflict do nothing;
          end if;
        end if;
      end loop;
    elsif v_stage = 'discussion' then
      for v_bot in
        select gp.user_id from public.game_players gp
        where gp.game_id = p_game and gp.is_bot and gp.is_alive
      loop
        insert into public.game_day_ready (game_id, day, user_id)
        values (p_game, v_game.day_number, v_bot.user_id)
        on conflict do nothing;
      end loop;
      update public.game_sessions set updated_at = now() where id = p_game;
    elsif v_stage = 'vote' then
      select gp.user_id into v_pack_target
      from public.game_players gp
      join public.roles r on r.key = gp.role_key
      where gp.game_id = p_game and gp.is_alive and r.faction <> 'werewolf'
      order by gen_random_uuid()
      limit 1;

      for v_bot in
        select gp.user_id, r.faction
        from public.game_players gp
        join public.roles r on r.key = gp.role_key
        where gp.game_id = p_game and gp.is_bot and gp.is_alive
      loop
        if not exists (
          select 1 from public.game_votes v
          where v.game_id = p_game and v.day = v_game.day_number and v.user_id = v_bot.user_id
        ) then
          if v_bot.faction = 'werewolf' then
            v_target := v_pack_target;
          else
            select gp.user_id into v_target
            from public.game_players gp
            where gp.game_id = p_game and gp.is_alive and gp.user_id <> v_bot.user_id
            order by gen_random_uuid() limit 1;
          end if;

          if v_target is not null then
            insert into public.game_votes (game_id, day, user_id, target_user_id)
            values (p_game, v_game.day_number, v_bot.user_id, v_target)
            on conflict do nothing;
          end if;
        end if;
      end loop;
      update public.game_sessions set updated_at = now() where id = p_game;
    end if;

    select * into v_game from public.game_sessions where id = p_game;
  end if;

  v_required := public.day_required_users(p_game);

  if v_stage = 'mayor' then
    v_submitted := public.mayor_voted_users(p_game, v_game.day_number);
    if v_required = 0 or v_submitted >= v_required
       or now() >= v_game.day_stage_deadline then
      perform public.resolve_mayor_election(p_game);
    end if;
  elsif v_stage = 'discussion' then
    v_submitted := public.day_ready_users(p_game, v_game.day_number);
    if v_required = 0 or v_submitted >= v_required
       or now() >= v_game.day_stage_deadline then
      perform public.open_day_vote(p_game);
    end if;
  elsif v_stage = 'vote' then
    v_submitted := public.day_voted_users(p_game, v_game.day_number);
    update public.game_sessions
    set day_required_count = v_required, day_submitted_count = v_submitted
    where id = p_game;
    if v_required = 0 or v_submitted >= v_required
       or now() >= v_game.day_stage_deadline then
      perform public.resolve_day(p_game);
    end if;
  end if;
end;
$$;

-- Dawn opens the election when nobody living wears the chain, otherwise the
-- table gets a discussion window before the ballot.
create or replace function public.on_game_day_open()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_required integer;
  v_mayor_alive boolean := false;
  v_stage text;
  v_seconds integer;
begin
  select count(*)::integer into v_required
  from public.game_players gp
  where gp.game_id = new.id and gp.is_alive;

  if new.mayor_id is not null then
    select exists (
      select 1 from public.game_players gp
      where gp.game_id = new.id and gp.user_id = new.mayor_id and gp.is_alive
    ) into v_mayor_alive;
  end if;

  v_stage := case when v_mayor_alive then 'discussion' else 'mayor' end;
  v_seconds := public.day_stage_seconds(v_stage);

  update public.game_sessions
  set day_required_count = v_required,
      day_submitted_count = 0,
      day_stage = v_stage,
      day_stage_deadline = now() + make_interval(secs => v_seconds),
      mayor_id = case when v_mayor_alive then mayor_id else null end
  where id = new.id;

  delete from public.game_day_ready where game_id = new.id and day <> new.day_number;
  delete from public.game_mayor_votes where game_id = new.id and day <> new.day_number;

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

-- Night openers clear the day windows so stale deadlines never leak forward.
create or replace function public.start_next_night(p_game uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_game public.game_sessions;
  v_night integer;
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

  update public.game_sessions
  set phase = 'night',
      night_number = v_night,
      night_step = 0,
      night_submitted_count = 0,
      night_required_count = 0,
      night_step_deadline = null,
      day_submitted_count = 0,
      day_required_count = 0,
      day_stage = 'discussion',
      day_stage_deadline = null,
      pending_hunter = null,
      hunter_next = null
  where id = p_game;

  select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
  insert into public.game_events (game_id, seq, event_type, payload)
  values (p_game, v_seq, 'night_fell', jsonb_build_object('night', v_night));

  perform public.night_enter_step(p_game);
end;
$$;

create or replace function public.begin_next_night(p_game uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_game public.game_sessions;
  v_host uuid;
  v_seq integer;
  v_night integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_game from public.game_sessions where id = p_game for update;
  if not found then
    raise exception 'game_not_found';
  end if;

  select r.host_id into v_host
  from public.rooms r
  where r.id = v_game.room_id;

  if v_host is distinct from v_uid then
    raise exception 'not_host';
  end if;
  if v_game.phase <> 'day' then
    raise exception 'not_day_phase';
  end if;

  v_night := v_game.night_number + 1;

  update public.game_sessions
  set phase = 'night',
      night_number = v_night,
      night_step = 0,
      night_submitted_count = 0,
      night_required_count = 0,
      night_step_deadline = null,
      day_stage_deadline = null
  where id = p_game;

  select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
  insert into public.game_events (game_id, seq, event_type, payload)
  values (p_game, v_seq, 'night_fell', jsonb_build_object('night', v_night));

  perform public.night_enter_step(p_game);
end;
$$;

-- The mayor is a public office, not a dealt card.
update public.roles set deck_eligible = false where key = 'mayor';

create or replace function public.default_role_deck(p_players integer)
returns text[]
language plpgsql
immutable
as $$
declare
  v_wolves integer;
  v_deck text[] := '{}';
  v_wolf_pool text[] := array['werewolf', 'alpha_wolf', 'shadow_wolf', 'corrupted_wolf', 'wolf_assassin'];
  i integer;
begin
  if p_players < 4 then
    raise exception 'need_more_players';
  end if;

  v_wolves := least(5, greatest(1, round(p_players / 4.0)::integer));

  for i in 1..v_wolves loop
    v_deck := array_append(v_deck, v_wolf_pool[i]);
  end loop;

  if p_players >= 5 then v_deck := array_append(v_deck, 'seer'); end if;
  if p_players >= 6 then v_deck := array_append(v_deck, 'guardian'); end if;
  if p_players >= 7 then v_deck := array_append(v_deck, 'hunter'); end if;
  if p_players >= 8 then v_deck := array_append(v_deck, 'alchemist'); end if;
  if p_players >= 12 then v_deck := array_append(v_deck, 'medium'); end if;
  if p_players >= 10 then v_deck := array_append(v_deck, 'jester'); end if;

  while array_length(v_deck, 1) < p_players loop
    v_deck := array_append(v_deck, 'villager');
  end loop;

  return v_deck;
end;
$$;

-- Player-scoped state gains the day stage, its clock, the election ballots and
-- the live exile tally. Vote counts are public; individual ballots stay sealed.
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
  v_my_mayor_vote uuid;
  v_reveal jsonb;
  v_night_summary jsonb;
  v_day_summary jsonb;
  v_plan text[] := '{}';
  v_plan_json jsonb := '[]'::jsonb;
  v_call text;
  v_mine boolean := false;
  v_rules jsonb;
  v_timeout integer := 0;
  v_mayor_alive boolean := false;
  v_day_votes jsonb := '[]'::jsonb;
  v_ready integer := 0;
  v_mayor_submitted integer := 0;
  v_my_ready boolean := false;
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

  v_rules := public.night_rules(v_game.id);
  v_timeout := coalesce((v_rules ->> 'action_timeout_seconds')::integer, 0);

  if v_game.mayor_id is not null then
    select exists (
      select 1 from public.game_players gp
      where gp.game_id = v_game.id and gp.user_id = v_game.mayor_id and gp.is_alive
    ) into v_mayor_alive;
  end if;

  select jsonb_agg(jsonb_build_object(
    'user_id', gp.user_id,
    'username', coalesce(p.username, gp.bot_name), 'is_bot', gp.is_bot,
    'is_alive', gp.is_alive,
    'is_confirmed', gp.is_role_confirmed,
    'is_mayor', gp.user_id = v_game.mayor_id and gp.is_alive,
    'seat', gp.seat,
    'is_host', gp.user_id = v_room.host_id
  ) order by gp.seat)
  into v_players
  from public.game_players gp
  left join public.profiles p on p.id = gp.user_id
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
      'is_cursed', v_me.is_cursed,
      'lover_id', v_me.lover_id
    );

    -- Only the werewolf pack is mutually visible; the white wolf sees them alone.
    if v_me_role.faction = 'werewolf' or v_me_role.sees_pack then
      select jsonb_agg(jsonb_build_object(
        'user_id', gp.user_id,
        'username', coalesce(p.username, gp.bot_name), 'is_bot', gp.is_bot,
        'role_key', gp.role_key,
        'is_alive', gp.is_alive
      ) order by gp.seat)
      into v_pack
      from public.game_players gp
      left join public.profiles p on p.id = gp.user_id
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

  select v.target_user_id into v_my_mayor_vote
  from public.game_mayor_votes v
  where v.game_id = v_game.id
    and v.day = v_game.day_number
    and v.user_id = v_uid;

  v_ready := public.day_ready_users(v_game.id, v_game.day_number);
  v_mayor_submitted := public.mayor_voted_users(v_game.id, v_game.day_number);
  select exists (
    select 1 from public.game_day_ready r
    where r.game_id = v_game.id and r.day = v_game.day_number and r.user_id = v_uid
  ) into v_my_ready;

  select coalesce(jsonb_agg(jsonb_build_object(
      'user_id', q.target,
      'votes', q.votes) order by q.votes desc, q.seat asc), '[]'::jsonb)
    into v_day_votes
  from (
    select v.target_user_id as target,
           sum(case when v.user_id = v_game.mayor_id and v_mayor_alive then 2 else 1 end)::integer as votes,
           min(t.seat) as seat
    from public.game_votes v
    join public.game_players t on t.game_id = v.game_id and t.user_id = v.target_user_id
    where v.game_id = v_game.id
      and v.day = v_game.day_number
      and v.target_user_id is not null
      and t.is_alive
    group by v.target_user_id
  ) q;

  if v_game.phase = 'ended' then
    select jsonb_agg(jsonb_build_object(
      'user_id', gp.user_id,
      'username', coalesce(p.username, gp.bot_name), 'is_bot', gp.is_bot,
      'role_key', gp.role_key,
      'is_alive', gp.is_alive
    ) order by gp.seat)
    into v_reveal
    from public.game_players gp
    left join public.profiles p on p.id = gp.user_id
    where gp.game_id = v_game.id;
  end if;

  if v_game.phase = 'night' then
    v_plan := public.night_call_plan(v_game.id);
    if v_game.night_step < coalesce(array_length(v_plan, 1), 0) then
      v_call := v_plan[v_game.night_step + 1];
      v_mine := exists (
        select 1 from public.night_step_users(v_game.id, v_call) u where u.user_id = v_uid
      );
    end if;
    select coalesce(jsonb_agg(
             jsonb_build_object('key', s, 'label', public.night_call_label(s))
             order by ord), '[]'::jsonb)
      into v_plan_json
    from unnest(v_plan) with ordinality as t(s, ord);
  end if;

  v_night_summary := coalesce(v_game.last_night_summary, '{}'::jsonb);
  v_day_summary := coalesce(v_game.last_day_summary, '{}'::jsonb);

  if not coalesce((v_game.settings->>'reveal_on_death')::boolean, true) then
    if v_night_summary ? 'deaths' then
      v_night_summary := jsonb_set(v_night_summary, '{deaths}',
        coalesce((select jsonb_agg(d - 'role_key') from jsonb_array_elements(v_night_summary->'deaths') d),
                 '[]'::jsonb));
    end if;
    if v_day_summary ? 'executed' and jsonb_typeof(v_day_summary->'executed') = 'object' then
      v_day_summary := jsonb_set(v_day_summary, '{executed}', (v_day_summary->'executed') - 'role_key');
    end if;
    if v_day_summary ? 'extra_deaths' then
      v_day_summary := jsonb_set(v_day_summary, '{extra_deaths}',
        coalesce((select jsonb_agg(d - 'role_key') from jsonb_array_elements(v_day_summary->'extra_deaths') d),
                 '[]'::jsonb));
    end if;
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
      'mayor_id', v_game.mayor_id,
      'confirmed_count', v_game.confirmed_count,
      'total_players', v_game.total_players,
      'winner_faction', v_game.winner_faction,
      'is_practice', v_game.is_practice,
      'created_at', v_game.created_at
    ),
    'settings', jsonb_build_object(
      'deck_mode', coalesce(v_game.settings->>'deck_mode', 'auto'),
      'reveal_on_death', coalesce((v_game.settings->>'reveal_on_death')::boolean, true),
      'allow_abstain', coalesce((v_game.settings->>'allow_abstain')::boolean, true),
      'night_rules', v_rules
    ),
    'players', coalesce(v_players, '[]'::jsonb),
    'me', v_me_json,
    'pack', v_pack,
    'night', jsonb_build_object(
      'submitted', v_game.night_submitted_count,
      'required', v_game.night_required_count,
      'step', v_game.night_step,
      'call', v_call,
      'call_label', public.night_call_label(v_call),
      'call_index', case when v_call is null then 0 else v_game.night_step + 1 end,
      'call_total', coalesce(array_length(v_plan, 1), 0),
      'stage', public.night_stage(v_call),
      'handler', public.night_step_handler(v_call),
      'first_night', v_game.night_number = 1,
      'timeout', v_timeout,
      'deadline', v_game.night_step_deadline,
      'mine', v_mine,
      'plan', v_plan_json,
      'my_actions', coalesce((
        select jsonb_agg(jsonb_build_object(
          'action', a.action,
          'target_user_id', a.target_user_id,
          'second_target_user_id', a.second_target_user_id))
        from public.game_actions a
        where a.game_id = v_game.id
          and a.night = v_game.night_number
          and a.user_id = v_uid
          and not a.resolved
      ), '[]'::jsonb)
    ),
    'day', jsonb_build_object(
      'stage', v_game.day_stage,
      'deadline', v_game.day_stage_deadline,
      'submitted', v_game.day_submitted_count,
      'required', v_game.day_required_count,
      'my_vote', v_my_vote,
      'ready', v_ready,
      'ready_required', public.day_required_users(v_game.id),
      'my_ready', v_my_ready,
      'mayor_submitted', v_mayor_submitted,
      'mayor_required', public.day_required_users(v_game.id),
      'my_mayor_vote', v_my_mayor_vote,
      'votes', v_day_votes
    ),
    'day_summary', v_day_summary,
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
    'summary', v_night_summary,
    'pending_hunter', v_game.pending_hunter,
    'reveal', v_reveal
  );
end;
$$;

revoke all on function public.day_stage_seconds(text) from public, anon;
revoke all on function public.day_ready_users(uuid, integer) from public, anon;
revoke all on function public.mayor_voted_users(uuid, integer) from public, anon;
revoke all on function public.resolve_mayor_election(uuid) from public, anon;
revoke all on function public.open_day_vote(uuid) from public, anon;
revoke all on function public.ready_day_vote(uuid) from public, anon;
revoke all on function public.submit_mayor_vote(uuid, uuid) from public, anon;
revoke all on function public.submit_day_vote(uuid, uuid) from public, anon;
revoke all on function public.resolve_day(uuid) from public, anon;
revoke all on function public.day_tick(uuid) from public, anon;
revoke all on function public.start_next_night(uuid) from public, anon;
revoke all on function public.begin_next_night(uuid) from public, anon;
revoke all on function public.on_game_day_open() from public, anon;
revoke all on function public.default_role_deck(integer) from public, anon;
revoke all on function public.get_game_state(text) from public, anon;

grant execute on function public.ready_day_vote(uuid) to authenticated;
grant execute on function public.submit_mayor_vote(uuid, uuid) to authenticated;
grant execute on function public.submit_day_vote(uuid, uuid) to authenticated;
grant execute on function public.day_tick(uuid) to authenticated;
grant execute on function public.begin_next_night(uuid) to authenticated;
grant execute on function public.get_game_state(text) to authenticated;
