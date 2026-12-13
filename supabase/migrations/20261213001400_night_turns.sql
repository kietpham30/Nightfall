-- NIGHTFALL Phase 21: roles are called in turn during the night
--
-- A night is now an ordered script of calls built from the living roster:
--   guardian -> pack (all wolves) -> seer -> lone blades (white wolf, assassin)
--   -> alchemist
-- Only the souls of the current call may act; once each of them has sealed an
-- action (or abstained) the script advances. The last call resolves the night
-- through the same deterministic resolver as before.

alter table public.game_sessions
  add column night_step integer not null default 0;

-- The ordered calls for this roster, restricted to living actors.
create or replace function public.night_call_plan(p_game uuid)
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  with living as (
    select r.key as role_key, r.faction
    from public.game_players gp
    join public.roles r on r.key = gp.role_key
    where gp.game_id = p_game and gp.is_alive
  )
  select coalesce(array_agg(step order by pos), '{}')
  from (
    select 'guardian' as step, 1 as pos
      where exists (select 1 from living where role_key = 'guardian')
    union all
    select 'pack', 2
      where exists (select 1 from living where faction = 'werewolf')
    union all
    select 'seer', 3
      where exists (select 1 from living where role_key = 'seer')
    union all
    select 'lone', 4
      where exists (select 1 from living where role_key in ('white_wolf', 'assassin'))
    union all
    select 'alchemist', 5
      where exists (select 1 from living where role_key = 'alchemist')
  ) steps;
$$;

create or replace function public.night_call_label(p_step text)
returns text
language sql
immutable
as $$
  select case p_step
    when 'guardian' then 'The Guardian is called'
    when 'pack' then 'The wolves are called'
    when 'seer' then 'The Seer is called'
    when 'lone' then 'A lone blade is called'
    when 'alchemist' then 'The Alchemist is called'
  end;
$$;

-- Living souls belonging to one call.
create or replace function public.night_step_users(p_game uuid, p_step text)
returns table (user_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select gp.user_id
  from public.game_players gp
  join public.roles r on r.key = gp.role_key
  where gp.game_id = p_game
    and gp.is_alive
    and case p_step
      when 'guardian' then r.key = 'guardian'
      when 'pack' then r.faction = 'werewolf'
      when 'seer' then r.key = 'seer'
      when 'lone' then r.key in ('white_wolf', 'assassin')
      when 'alchemist' then r.key = 'alchemist'
      else false
    end;
$$;

create or replace function public.night_step_submitted(
  p_game uuid,
  p_night integer,
  p_step text
)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(distinct a.user_id)::integer
  from public.game_actions a
  where a.game_id = p_game
    and a.night = p_night
    and not a.resolved
    and a.user_id in (select u.user_id from public.night_step_users(p_game, p_step) u);
$$;

-- Enter the call at night_step, skip calls that are already answered, and
-- resolve the night once the script is exhausted.
create or replace function public.night_enter_step(p_game uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_game public.game_sessions;
  v_plan text[];
  v_len integer;
  v_step text;
  v_required integer;
  v_submitted integer;
begin
  select * into v_game from public.game_sessions where id = p_game for update;
  if not found then
    raise exception 'game_not_found';
  end if;
  if v_game.phase <> 'night' then
    return;
  end if;

  v_plan := public.night_call_plan(p_game);
  v_len := coalesce(array_length(v_plan, 1), 0);

  loop
    if v_game.night_step >= v_len then
      perform public.resolve_night(p_game);
      return;
    end if;

    v_step := v_plan[v_game.night_step + 1];
    select count(*)::integer into v_required
    from public.night_step_users(p_game, v_step);
    v_submitted := public.night_step_submitted(p_game, v_game.night_number, v_step);

    if v_required > 0 and v_submitted >= v_required then
      v_game.night_step := v_game.night_step + 1;
      update public.game_sessions set night_step = v_game.night_step where id = p_game;
      continue;
    end if;

    update public.game_sessions
    set night_required_count = v_required,
        night_submitted_count = v_submitted
    where id = p_game;
    return;
  end loop;
end;
$$;

-- Same validation as before, plus the turn gate: only the souls of the
-- current call may seal an action.
create or replace function public.submit_night_action(
  p_game uuid,
  p_action text,
  p_target uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_game public.game_sessions;
  v_me public.game_players;
  v_role public.roles;
  v_target public.game_players;
  v_target_faction text;
  v_other text;
  v_plan text[];
  v_step text;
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
  if v_game.phase <> 'night' then
    raise exception 'not_night_phase';
  end if;

  select * into v_me from public.game_players where game_id = p_game and user_id = v_uid;
  if not found then
    raise exception 'not_a_player';
  end if;
  if not v_me.is_alive then
    raise exception 'dead_players_cannot_act';
  end if;

  select * into v_role from public.roles where key = v_me.role_key;

  if p_action not in ('kill', 'override', 'silent_kill', 'inspect', 'protect', 'heal', 'poison', 'curse', 'skip') then
    raise exception 'invalid_action';
  end if;

  -- Turn gate: the night script calls one role group at a time.
  v_plan := public.night_call_plan(p_game);
  if coalesce(array_length(v_plan, 1), 0) <= v_game.night_step then
    raise exception 'not_night_phase';
  end if;
  v_step := v_plan[v_game.night_step + 1];
  if not exists (
    select 1 from public.night_step_users(p_game, v_step) u where u.user_id = v_uid
  ) then
    raise exception 'not_your_turn';
  end if;

  if p_action <> 'skip' and p_target is not null then
    select * into v_target from public.game_players where game_id = p_game and user_id = p_target;
    if not found or not v_target.is_alive then
      raise exception 'invalid_target';
    end if;
    if p_target = v_uid and p_action not in ('protect', 'heal') then
      raise exception 'invalid_target';
    end if;
    select r.faction into v_target_faction
    from public.roles r where r.key = v_target.role_key;
  end if;

  case p_action
    when 'kill' then
      if v_role.faction = 'werewolf' then
        if p_target is null then
          raise exception 'invalid_target';
        end if;
        if v_target_faction = 'werewolf' then
          raise exception 'invalid_target';
        end if;
      elsif v_role.key in ('white_wolf', 'assassin') then
        if p_target is null then
          raise exception 'invalid_target';
        end if;
      else
        raise exception 'action_not_allowed';
      end if;
    when 'override' then
      if v_role.key <> 'alpha_wolf' or v_me.used_override then
        raise exception 'action_not_allowed';
      end if;
      if p_target is null or v_target_faction = 'werewolf' then
        raise exception 'invalid_target';
      end if;
    when 'silent_kill' then
      if v_role.key <> 'wolf_assassin' or v_me.used_silent_kill then
        raise exception 'action_not_allowed';
      end if;
      if p_target is null or v_target_faction = 'werewolf' then
        raise exception 'invalid_target';
      end if;
    when 'inspect' then
      if v_role.key <> 'seer' then
        raise exception 'action_not_allowed';
      end if;
      if p_target is null then
        raise exception 'invalid_target';
      end if;
    when 'protect' then
      if v_role.key <> 'guardian' then
        raise exception 'action_not_allowed';
      end if;
      if p_target is null then
        raise exception 'invalid_target';
      end if;
      if p_target = v_me.guardian_last_target then
        raise exception 'guardian_repeat';
      end if;
    when 'heal' then
      if v_role.key <> 'alchemist' or v_me.used_heal then
        raise exception 'action_not_allowed';
      end if;
      if p_target is null then
        raise exception 'invalid_target';
      end if;
      select a.action into v_other
      from public.game_actions a
      where a.game_id = p_game and a.night = v_game.night_number
        and a.user_id = v_uid and a.action = 'poison';
      if found then
        raise exception 'one_potion_per_night';
      end if;
    when 'poison' then
      if v_role.key <> 'alchemist' or v_me.used_poison then
        raise exception 'action_not_allowed';
      end if;
      if p_target is null or p_target = v_uid then
        raise exception 'invalid_target';
      end if;
      select a.action into v_other
      from public.game_actions a
      where a.game_id = p_game and a.night = v_game.night_number
        and a.user_id = v_uid and a.action = 'heal';
      if found then
        raise exception 'one_potion_per_night';
      end if;
    when 'curse' then
      if v_role.key <> 'corrupted_wolf' then
        raise exception 'action_not_allowed';
      end if;
      if p_target is null then
        raise exception 'invalid_target';
      end if;
    when 'skip' then
      null;
  end case;

  delete from public.game_actions
  where game_id = p_game and night = v_game.night_number
    and user_id = v_uid and action = p_action;

  insert into public.game_actions (game_id, night, user_id, action, target_user_id)
  values (p_game, v_game.night_number, v_uid, p_action, p_target);

  select count(*)::integer into v_required
  from public.night_step_users(p_game, v_step);
  v_submitted := public.night_step_submitted(p_game, v_game.night_number, v_step);

  update public.game_sessions
  set night_required_count = v_required,
      night_submitted_count = v_submitted
  where id = p_game;

  if v_required = 0 or v_submitted >= v_required then
    update public.game_sessions
    set night_step = v_game.night_step + 1
    where id = p_game;
    perform public.night_enter_step(p_game);
  end if;
end;
$$;

revoke all on function public.night_call_plan(uuid) from public, anon, authenticated;
revoke all on function public.night_step_users(uuid, text) from public, anon, authenticated;
revoke all on function public.night_step_submitted(uuid, integer, text) from public, anon, authenticated;
revoke all on function public.night_enter_step(uuid) from public, anon, authenticated;

-- Leaving a day (auto or host-driven) becomes Call 1 of the new script.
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
      day_submitted_count = 0,
      day_required_count = 0,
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
      night_required_count = 0
  where id = p_game;

  select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
  insert into public.game_events (game_id, seq, event_type, payload)
  values (p_game, v_seq, 'night_fell', jsonb_build_object('night', v_night));

  perform public.night_enter_step(p_game);
end;
$$;

-- First night: the script starts once all roles are confirmed.
create or replace function public.confirm_role(p_game uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_game public.game_sessions;
  v_total integer;
  v_confirmed integer;
  v_seq integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_game from public.game_sessions where id = p_game for update;
  if not found then
    raise exception 'game_not_found';
  end if;
  if not exists (
    select 1 from public.game_players gp where gp.game_id = p_game and gp.user_id = v_uid
  ) then
    raise exception 'not_a_player';
  end if;
  if v_game.phase <> 'role_reveal' then
    return;
  end if;

  update public.game_players
  set is_role_confirmed = true
  where game_id = p_game and user_id = v_uid and is_alive;

  select count(*) filter (where is_alive),
         count(*) filter (where is_alive and is_role_confirmed)
    into v_total, v_confirmed
  from public.game_players
  where game_id = p_game;

  update public.game_sessions set confirmed_count = v_confirmed where id = p_game;

  if v_total > 0 and v_confirmed >= v_total then
    update public.game_sessions
    set status = 'active',
        phase = 'night',
        night_number = 1,
        night_step = 0,
        night_required_count = 0,
        night_submitted_count = 0
    where id = p_game;

    select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
    insert into public.game_events (game_id, seq, event_type, payload)
    values (p_game, v_seq, 'night_fell', jsonb_build_object('night', 1));

    perform public.night_enter_step(p_game);
  end if;
end;
$$;

-- Practice bots answer only the call in progress; each invocation advances at
-- most one call so the client can pace the script cinematically.
create or replace function public.practice_step(p_game uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_game public.game_sessions;
  v_me public.game_players;
  v_bot record;
  v_target uuid;
  v_pack_target uuid;
  v_inserted integer := 0;
  v_required integer;
  v_submitted integer;
  v_plan text[];
  v_step text;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_game from public.game_sessions where id = p_game for update;
  if not found then
    raise exception 'game_not_found';
  end if;
  if not v_game.is_practice then
    raise exception 'not_practice';
  end if;
  if v_game.phase = 'ended' or v_game.status = 'ended' then
    return;
  end if;

  select * into v_me from public.game_players
  where game_id = p_game and user_id = v_uid;
  if not found or v_me.is_bot then
    raise exception 'not_a_player';
  end if;

  if v_game.phase = 'role_reveal' then
    return;
  end if;

  if v_game.phase = 'hunter' then
    if v_game.pending_hunter is null then
      return;
    end if;
    select gp.* into v_bot from public.game_players gp
    where gp.game_id = p_game and gp.user_id = v_game.pending_hunter;
    if not found or not v_bot.is_bot then
      return;
    end if;

    select gp.user_id into v_target
    from public.game_players gp
    where gp.game_id = p_game
      and gp.is_alive
      and gp.user_id <> v_game.pending_hunter
    order by gen_random_uuid()
    limit 1;

    perform public.practice_hunter_shot(p_game, v_game.pending_hunter, v_target);
    return;
  end if;

  if v_game.phase = 'night' then
    v_plan := public.night_call_plan(p_game);
    if coalesce(array_length(v_plan, 1), 0) <= v_game.night_step then
      perform public.night_enter_step(p_game);
      return;
    end if;
    v_step := v_plan[v_game.night_step + 1];

    -- The pack hunts together. The engine still tallies the votes itself.
    select gp.user_id into v_pack_target
    from public.game_players gp
    join public.roles r on r.key = gp.role_key
    where gp.game_id = p_game
      and gp.is_alive
      and r.faction <> 'werewolf'
    order by gen_random_uuid()
    limit 1;

    for v_bot in
      select gp.user_id, gp.used_heal, gp.used_poison, gp.guardian_last_target,
             r.key as role_key, r.faction
      from public.game_players gp
      join public.roles r on r.key = gp.role_key
      where gp.game_id = p_game and gp.is_bot and gp.is_alive
        and gp.user_id in (select u.user_id from public.night_step_users(p_game, v_step) u)
    loop
      if exists (
        select 1 from public.game_actions a
        where a.game_id = p_game
          and a.night = v_game.night_number
          and a.user_id = v_bot.user_id
      ) then
        continue;
      end if;

      v_target := null;

      if v_bot.faction = 'werewolf' then
        v_target := v_pack_target;
        insert into public.game_actions (game_id, night, user_id, action, target_user_id)
        values (p_game, v_game.night_number, v_bot.user_id,
                case when v_target is null then 'skip' else 'kill' end, v_target);
      elsif v_bot.role_key in ('white_wolf', 'assassin') then
        select gp.user_id into v_target
        from public.game_players gp
        where gp.game_id = p_game and gp.is_alive and gp.user_id <> v_bot.user_id
        order by gen_random_uuid() limit 1;
        insert into public.game_actions (game_id, night, user_id, action, target_user_id)
        values (p_game, v_game.night_number, v_bot.user_id,
                case when v_target is null then 'skip' else 'kill' end, v_target);
      elsif v_bot.role_key = 'seer' then
        select gp.user_id into v_target
        from public.game_players gp
        where gp.game_id = p_game and gp.is_alive and gp.user_id <> v_bot.user_id
        order by gen_random_uuid() limit 1;
        insert into public.game_actions (game_id, night, user_id, action, target_user_id)
        values (p_game, v_game.night_number, v_bot.user_id,
                case when v_target is null then 'skip' else 'inspect' end, v_target);
      elsif v_bot.role_key = 'guardian' then
        select gp.user_id into v_target
        from public.game_players gp
        where gp.game_id = p_game
          and gp.is_alive
          and gp.user_id is distinct from v_bot.guardian_last_target
        order by gen_random_uuid() limit 1;
        insert into public.game_actions (game_id, night, user_id, action, target_user_id)
        values (p_game, v_game.night_number, v_bot.user_id,
                case when v_target is null then 'skip' else 'protect' end, v_target);
      elsif v_bot.role_key = 'alchemist' then
        if not v_bot.used_heal then
          select gp.user_id into v_target
          from public.game_players gp
          where gp.game_id = p_game and gp.is_alive
          order by gen_random_uuid() limit 1;
          insert into public.game_actions (game_id, night, user_id, action, target_user_id)
          values (p_game, v_game.night_number, v_bot.user_id,
                  case when v_target is null then 'skip' else 'heal' end, v_target);
        elsif not v_bot.used_poison then
          select gp.user_id into v_target
          from public.game_players gp
          where gp.game_id = p_game and gp.is_alive and gp.user_id <> v_bot.user_id
          order by gen_random_uuid() limit 1;
          insert into public.game_actions (game_id, night, user_id, action, target_user_id)
          values (p_game, v_game.night_number, v_bot.user_id,
                  case when v_target is null then 'skip' else 'poison' end, v_target);
        else
          insert into public.game_actions (game_id, night, user_id, action, target_user_id)
          values (p_game, v_game.night_number, v_bot.user_id, 'skip', null);
        end if;
      else
        insert into public.game_actions (game_id, night, user_id, action, target_user_id)
        values (p_game, v_game.night_number, v_bot.user_id, 'skip', null);
      end if;

      v_inserted := v_inserted + 1;
    end loop;

    select count(*)::integer into v_required
    from public.night_step_users(p_game, v_step);
    v_submitted := public.night_step_submitted(p_game, v_game.night_number, v_step);

    if v_required > 0 and v_submitted >= v_required then
      update public.game_sessions
      set night_step = v_game.night_step + 1,
          night_required_count = v_required,
          night_submitted_count = v_submitted
      where id = p_game;
      perform public.night_enter_step(p_game);
    else
      update public.game_sessions
      set night_required_count = v_required,
          night_submitted_count = v_submitted
      where id = p_game;
    end if;
    return;
  end if;

  if v_game.phase = 'day' then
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
      if exists (
        select 1 from public.game_votes v
        where v.game_id = p_game and v.day = v_game.day_number and v.user_id = v_bot.user_id
      ) then
        continue;
      end if;

      if v_bot.faction = 'werewolf' then
        v_target := v_pack_target;
      else
        select gp.user_id into v_target
        from public.game_players gp
        where gp.game_id = p_game and gp.is_alive and gp.user_id <> v_bot.user_id
        order by gen_random_uuid() limit 1;
      end if;

      insert into public.game_votes (game_id, day, user_id, target_user_id)
      values (p_game, v_game.day_number, v_bot.user_id, v_target);

      v_inserted := v_inserted + 1;
    end loop;

    if v_inserted = 0 then
      return;
    end if;

    v_required := public.day_required_users(p_game);
    v_submitted := public.day_voted_users(p_game, v_game.day_number);
    update public.game_sessions
    set day_required_count = v_required, day_submitted_count = v_submitted
    where id = p_game;

    if v_required = 0 or v_submitted >= v_required then
      perform public.resolve_day(p_game);
    end if;
    return;
  end if;
end;
$$;

-- Player-scoped state now carries the night script (which call is live, whose
-- turn it is, and the overall order) so the village can announce each call.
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
  v_night_summary jsonb;
  v_day_summary jsonb;
  v_plan text[] := '{}';
  v_plan_json jsonb := '[]'::jsonb;
  v_call text;
  v_mine boolean := false;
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
    'username', coalesce(p.username, gp.bot_name), 'is_bot', gp.is_bot,
    'is_alive', gp.is_alive,
    'is_confirmed', gp.is_role_confirmed,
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
      'is_cursed', v_me.is_cursed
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
      'confirmed_count', v_game.confirmed_count,
      'total_players', v_game.total_players,
      'winner_faction', v_game.winner_faction,
      'is_practice', v_game.is_practice,
      'created_at', v_game.created_at
    ),
    'settings', jsonb_build_object(
      'deck_mode', coalesce(v_game.settings->>'deck_mode', 'auto'),
      'reveal_on_death', coalesce((v_game.settings->>'reveal_on_death')::boolean, true),
      'allow_abstain', coalesce((v_game.settings->>'allow_abstain')::boolean, true)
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
      'mine', v_mine,
      'plan', v_plan_json,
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

revoke all on function public.practice_step(uuid) from public, anon;
revoke all on function public.get_game_state(text) from public;
grant execute on function public.practice_step(uuid) to authenticated;
grant execute on function public.get_game_state(text) to authenticated;
