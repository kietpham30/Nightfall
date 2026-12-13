-- NIGHTFALL Phase 10: AI practice rounds
--
-- Practice matches seat the caller plus AI-controlled bots in a private room.
-- Bots never authenticate: their seats carry a synthetic user_id and a
-- bot_name, and practice_step lets the human client drive every bot decision
-- through the same deterministic engine. Practice games award no renown and
-- stay out of the match history ledger.

alter table public.game_sessions
  add column is_practice boolean not null default false;

-- Bots need synthetic identities. Every write still goes through engine RPCs.
alter table public.game_players
  drop constraint if exists game_players_user_id_fkey,
  add column is_bot boolean not null default false,
  add column bot_name text,
  add constraint game_players_bot_identity
    check ((is_bot and bot_name is not null) or (not is_bot));

create index if not exists game_players_game_bot_idx
  on public.game_players (game_id, is_bot);


-- Bot hunter: the same parting shot, resolved for an AI seat.
create or replace function public.practice_hunter_shot(
  p_game uuid,
  p_hunter uuid,
  p_target uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_game public.game_sessions;
  v_target public.game_players;
  v_summary jsonb;
  v_day_summary jsonb;
  v_death jsonb;
  v_seq integer;
  v_next text;
begin
  select * into v_game from public.game_sessions where id = p_game for update;
  if not found then
    raise exception 'game_not_found';
  end if;
  if v_game.phase <> 'hunter' or v_game.pending_hunter is distinct from p_hunter then
    raise exception 'not_hunter';
  end if;

  v_next := coalesce(v_game.hunter_next, 'day');
  v_summary := coalesce(v_game.last_night_summary, '{}'::jsonb);
  v_day_summary := coalesce(v_game.last_day_summary, '{}'::jsonb);

  if p_target is not null then
    select * into v_target from public.game_players
    where game_id = p_game and user_id = p_target;
    if not found or not v_target.is_alive or p_target = p_hunter then
      raise exception 'invalid_target';
    end if;

    update public.game_players
    set is_alive = false, died_at_phase = 'hunter_shot', died_at_round = v_game.night_number
    where game_id = p_game and user_id = p_target;

    select jsonb_build_object(
        'user_id', gp.user_id,
        'username', coalesce(p.username, gp.bot_name),
        'role_key', gp.role_key)
      into v_death
    from public.game_players gp
    left join public.profiles p on p.id = gp.user_id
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
  where game_id = p_game and user_id = p_hunter;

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

-- Create a private practice table: the caller plus AI seats, roles dealt
-- server-side. A previous practice room of the caller is replaced.
create or replace function public.start_practice(
  p_players integer default 6,
  p_map text default null
)
returns table (game_id uuid, room_code text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_username text;
  v_map text;
  v_players integer := coalesce(p_players, 6);
  v_deck text[];
  v_names text[];
  v_code text;
  v_room public.rooms;
  v_game public.game_sessions;
  v_attempt integer := 0;
  v_name_pool text[] := array[
    'Ada', 'Bram', 'Cora', 'Dain', 'Elsa', 'Fenn', 'Greta', 'Hale',
    'Iris', 'Jory', 'Kael', 'Lena', 'Milo', 'Nell', 'Orin', 'Pike',
    'Quill', 'Rhea', 'Soren', 'Tamsin', 'Ulric', 'Vale', 'Wren', 'Yara'
  ];
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if v_players < 4 or v_players > 10 then
    raise exception 'invalid_practice_size';
  end if;

  if p_map is null then
    v_map := (array['moonlit_village', 'black_forest', 'frozen_hamlet', 'blood_marsh'])
      [1 + floor(random() * 4)::int];
  elsif p_map not in ('moonlit_village', 'black_forest', 'frozen_hamlet', 'blood_marsh') then
    raise exception 'invalid_map';
  else
    v_map := p_map;
  end if;

  select username into v_username from public.profiles where id = v_uid;
  v_username := coalesce(v_username, 'Wanderer');

  delete from public.rooms r
  using public.game_sessions gs, public.game_players gp
  where r.id = gs.room_id
    and gs.is_practice
    and gp.game_id = gs.id
    and gp.user_id = v_uid
    and not gp.is_bot
    and r.host_id = v_uid;

  loop
    v_attempt := v_attempt + 1;
    v_code := public.generate_room_code();
    begin
      insert into public.rooms (code, name, host_id, visibility, max_players, is_locked, status, map)
      values (v_code, 'Practice · ' || v_username, v_uid, 'private', v_players, true, 'in_game', v_map)
      returning * into v_room;
      exit;
    exception when unique_violation then
      if v_attempt >= 20 then
        raise exception 'room_code_failed';
      end if;
    end;
  end loop;

  insert into public.room_members (room_id, user_id, is_ready)
  values (v_room.id, v_uid, true);

  v_deck := public.default_role_deck(v_players);

  select array_agg(n) into v_names
  from (
    select n from unnest(v_name_pool) n
    order by gen_random_uuid()
    limit (v_players - 1)
  ) picked;

  insert into public.game_sessions
    (room_id, total_players, settings, is_practice, confirmed_count)
  values (
    v_room.id,
    v_players,
    jsonb_build_object(
      'deck_mode', 'auto',
      'custom_deck', to_jsonb(v_deck),
      'reveal_on_death', true,
      'allow_abstain', true,
      'practice', true
    ),
    true,
    v_players - 1
  )
  returning * into v_game;

  with seats as (
    select 1 as seat, v_uid as user_id, false as is_bot, null::text as bot_name
    union all
    select s as seat, gen_random_uuid(), true, v_names[s - 1]
    from generate_series(2, v_players) as s
  ),
  deck as (
    select role_key, row_number() over (order by gen_random_uuid()) as bucket
    from unnest(v_deck) as role_key
  )
  insert into public.game_players
    (game_id, user_id, role_key, seat, is_bot, bot_name, is_role_confirmed)
  select v_game.id, seats.user_id, deck.role_key, seats.seat, seats.is_bot,
         seats.bot_name, seats.is_bot
  from seats
  join deck on deck.bucket = seats.seat;

  if (select count(*) from public.game_players gp where gp.game_id = v_game.id) <> v_players then
    raise exception 'assignment_failed';
  end if;

  insert into public.game_events (game_id, seq, event_type, payload)
  values (v_game.id, 1, 'game_started',
    jsonb_build_object('players', v_players, 'practice', true, 'bots', v_players - 1));

  return query select v_game.id, v_room.code;
end;
$$;

-- One bot turn. The human client calls this while a practice match is open;
-- it only ever acts for bot seats and never for the caller.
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

    if v_inserted = 0 then
      return;
    end if;

    v_required := public.night_required_users(p_game);
    v_submitted := public.night_submitted_users(p_game, v_game.night_number);
    update public.game_sessions
    set night_required_count = v_required, night_submitted_count = v_submitted
    where id = p_game;

    if v_required = 0 or v_submitted >= v_required then
      perform public.resolve_night(p_game);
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

-- Leaving practice discards the private room (and its bot seats).
create or replace function public.abandon_practice(p_game uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_game public.game_sessions;
  v_host uuid;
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

  select host_id into v_host from public.rooms where id = v_game.room_id;
  if v_host is distinct from v_uid then
    raise exception 'not_host';
  end if;

  delete from public.rooms where id = v_game.room_id;
end;
$$;

revoke all on function public.practice_hunter_shot(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.start_practice(integer, text) from public, anon;
revoke all on function public.practice_step(uuid) from public, anon;
revoke all on function public.abandon_practice(uuid) from public, anon;

grant execute on function public.start_practice(integer, text) to authenticated;
grant execute on function public.practice_step(uuid) to authenticated;
grant execute on function public.abandon_practice(uuid) to authenticated;


-- Existing resolvers now tolerate bot seats: names fall back to bot_name.
create or replace function public.resolve_night(p_game uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_game public.game_sessions;
  v_night integer;
  v_cursed uuid[] := '{}';
  v_wolves uuid[] := '{}';

  v_guard_user uuid;
  v_guard_target uuid;
  v_guard_cursed boolean := false;

  v_seer_user uuid;
  v_seer_target uuid;
  v_seer_cursed boolean := false;

  v_heal_user uuid;
  v_heal_target uuid;
  v_heal_cursed boolean := false;

  v_poison_user uuid;
  v_poison_target uuid;
  v_poison_cursed boolean := false;

  v_curse_user uuid;
  v_curse_target uuid;
  v_curse_cursed boolean := false;

  v_override_user uuid;
  v_override_target uuid;
  v_override_cursed boolean := false;

  v_silent_user uuid;
  v_silent_target uuid;
  v_silent_cursed boolean := false;

  v_pack_target uuid;
  v_solo_target uuid;

  v_deaths uuid[] := '{}';
  v_saved uuid[] := '{}';
  v_death_json jsonb;
  v_hunter uuid;
  v_wolf_id uuid;
  v_target_name text;
  v_target_faction text;
  v_body text;
  v_seq integer;
begin
  select * into v_game from public.game_sessions where id = p_game for update;
  if not found then
    raise exception 'game_not_found';
  end if;
  if v_game.phase <> 'night' then
    return;
  end if;
  v_night := v_game.night_number;

  select coalesce(array_agg(gp.user_id), '{}') into v_cursed
  from public.game_players gp
  where gp.game_id = p_game and gp.is_cursed;

  select coalesce(array_agg(gp.user_id), '{}') into v_wolves
  from public.game_players gp
  join public.roles r on r.key = gp.role_key
  where gp.game_id = p_game and gp.is_alive and r.faction = 'werewolf';

  -- Protection
  select a.user_id, a.target_user_id into v_guard_user, v_guard_target
  from public.game_actions a
  join public.game_players gp on gp.game_id = a.game_id and gp.user_id = a.user_id
  join public.roles r on r.key = gp.role_key
  where a.game_id = p_game and a.night = v_night and a.action = 'protect'
    and gp.is_alive and r.key = 'guardian'
  limit 1;
  if v_guard_user is not null and v_guard_user = any(v_cursed) then
    v_guard_cursed := true;
    v_guard_target := null;
  end if;

  -- Investigation
  select a.user_id, a.target_user_id into v_seer_user, v_seer_target
  from public.game_actions a
  join public.game_players gp on gp.game_id = a.game_id and gp.user_id = a.user_id
  join public.roles r on r.key = gp.role_key
  where a.game_id = p_game and a.night = v_night and a.action = 'inspect'
    and gp.is_alive and r.key = 'seer'
  limit 1;
  if v_seer_user is not null and v_seer_user = any(v_cursed) then
    v_seer_cursed := true;
    v_seer_target := null;
  end if;

  -- Alchemist potions
  select a.user_id, a.target_user_id into v_heal_user, v_heal_target
  from public.game_actions a
  join public.game_players gp on gp.game_id = a.game_id and gp.user_id = a.user_id
  join public.roles r on r.key = gp.role_key
  where a.game_id = p_game and a.night = v_night and a.action = 'heal'
    and gp.is_alive and r.key = 'alchemist'
  limit 1;
  if v_heal_user is not null and v_heal_user = any(v_cursed) then
    v_heal_cursed := true;
    v_heal_target := null;
  end if;

  select a.user_id, a.target_user_id into v_poison_user, v_poison_target
  from public.game_actions a
  join public.game_players gp on gp.game_id = a.game_id and gp.user_id = a.user_id
  join public.roles r on r.key = gp.role_key
  where a.game_id = p_game and a.night = v_night and a.action = 'poison'
    and gp.is_alive and r.key = 'alchemist'
  limit 1;
  if v_poison_user is not null and v_poison_user = any(v_cursed) then
    v_poison_cursed := true;
    v_poison_target := null;
  end if;

  -- Corrupted wolf curse (takes effect on the victim's next action)
  select a.user_id, a.target_user_id into v_curse_user, v_curse_target
  from public.game_actions a
  join public.game_players gp on gp.game_id = a.game_id and gp.user_id = a.user_id
  join public.roles r on r.key = gp.role_key
  where a.game_id = p_game and a.night = v_night and a.action = 'curse'
    and gp.is_alive and r.key = 'corrupted_wolf'
  limit 1;
  if v_curse_user is not null and v_curse_user = any(v_cursed) then
    v_curse_cursed := true;
    v_curse_target := null;
  end if;

  -- Alpha override
  select a.user_id, a.target_user_id into v_override_user, v_override_target
  from public.game_actions a
  join public.game_players gp on gp.game_id = a.game_id and gp.user_id = a.user_id
  join public.roles r on r.key = gp.role_key
  where a.game_id = p_game and a.night = v_night and a.action = 'override'
    and gp.is_alive and r.key = 'alpha_wolf'
  limit 1;
  if v_override_user is not null and v_override_user = any(v_cursed) then
    v_override_cursed := true;
    v_override_target := null;
  end if;

  -- Wolf assassin silent strike
  select a.user_id, a.target_user_id into v_silent_user, v_silent_target
  from public.game_actions a
  join public.game_players gp on gp.game_id = a.game_id and gp.user_id = a.user_id
  join public.roles r on r.key = gp.role_key
  where a.game_id = p_game and a.night = v_night and a.action = 'silent_kill'
    and gp.is_alive and r.key = 'wolf_assassin'
  limit 1;
  if v_silent_user is not null and v_silent_user = any(v_cursed) then
    v_silent_cursed := true;
    v_silent_target := null;
  end if;

  -- Pack plurality vote, tie broken by target seat order
  select a.target_user_id into v_pack_target
  from public.game_actions a
  join public.game_players gp on gp.game_id = a.game_id and gp.user_id = a.user_id
  join public.roles r on r.key = gp.role_key
  join public.game_players t on t.game_id = a.game_id and t.user_id = a.target_user_id
  where a.game_id = p_game and a.night = v_night and a.action = 'kill'
    and gp.is_alive and r.faction = 'werewolf'
    and a.target_user_id is not null
    and not (a.user_id = any(v_cursed))
  group by a.target_user_id
  order by count(*) desc, min(t.seat) asc
  limit 1;

  if v_override_target is not null then
    v_pack_target := v_override_target;
  end if;

  -- Lone killers (white wolf, assassin)
  select a.target_user_id into v_solo_target
  from public.game_actions a
  join public.game_players gp on gp.game_id = a.game_id and gp.user_id = a.user_id
  join public.roles r on r.key = gp.role_key
  where a.game_id = p_game and a.night = v_night and a.action = 'kill'
    and gp.is_alive and r.key in ('white_wolf', 'assassin')
    and a.target_user_id is not null
    and not (a.user_id = any(v_cursed))
  limit 1;

  -- Deaths: ward and draught stop bites, not poison or the silent blade.
  if v_pack_target is not null then
    if v_pack_target = v_guard_target or v_pack_target = v_heal_target then
      v_saved := array_append(v_saved, v_pack_target);
    else
      v_deaths := array_append(v_deaths, v_pack_target);
    end if;
  end if;

  if v_solo_target is not null then
    if v_solo_target = v_guard_target or v_solo_target = v_heal_target then
      v_saved := array_append(v_saved, v_solo_target);
    else
      v_deaths := array_append(v_deaths, v_solo_target);
    end if;
  end if;

  if v_silent_target is not null then
    v_deaths := array_append(v_deaths, v_silent_target);
  end if;

  if v_poison_target is not null then
    v_deaths := array_append(v_deaths, v_poison_target);
  end if;

  select coalesce(array_agg(distinct d), '{}') into v_deaths from unnest(v_deaths) as d;
  select coalesce(array_agg(distinct s), '{}') into v_saved from unnest(v_saved) as s;

  -- Consume curses from earlier nights when the victim finally acts.
  update public.game_players gp
  set is_cursed = false
  where gp.game_id = p_game
    and gp.is_cursed
    and exists (
      select 1 from public.game_actions a
      where a.game_id = p_game and a.night = v_night and a.user_id = gp.user_id
    );

  update public.game_players
  set is_alive = false, died_at_phase = 'night', died_at_round = v_night
  where game_id = p_game and user_id = any(v_deaths) and is_alive;

  if v_guard_user is not null and not v_guard_cursed and v_guard_target is not null then
    update public.game_players set guardian_last_target = v_guard_target
    where game_id = p_game and user_id = v_guard_user;
  end if;

  if v_heal_user is not null and not v_heal_cursed and v_heal_target is not null then
    update public.game_players set used_heal = true
    where game_id = p_game and user_id = v_heal_user;
  end if;

  if v_poison_user is not null and not v_poison_cursed and v_poison_target is not null then
    update public.game_players set used_poison = true
    where game_id = p_game and user_id = v_poison_user;
  end if;

  if v_override_user is not null and not v_override_cursed and v_override_target is not null then
    update public.game_players set used_override = true
    where game_id = p_game and user_id = v_override_user;
  end if;

  if v_silent_user is not null and not v_silent_cursed and v_silent_target is not null then
    update public.game_players set used_silent_kill = true
    where game_id = p_game and user_id = v_silent_user;
  end if;

  if v_curse_target is not null and not v_curse_cursed then
    update public.game_players set is_cursed = true
    where game_id = p_game and user_id = v_curse_target;
  end if;

  -- Private reports
  if v_seer_user is not null then
    if v_seer_cursed then
      insert into public.game_reports (game_id, night, user_id, kind, title, body)
      values (p_game, v_night, v_seer_user, 'investigation', 'Vision clouded',
        'A dark pall smothered your sight. Nothing was revealed.');
    else
      select coalesce(p.username, gp.bot_name),
             case when r.key = 'shadow_wolf' then 'village' else r.faction end
        into v_target_name, v_target_faction
      from public.game_players gp
      left join public.profiles p on p.id = gp.user_id
      join public.roles r on r.key = gp.role_key
      where gp.game_id = p_game and gp.user_id = v_seer_target;

      insert into public.game_reports (game_id, night, user_id, kind, title, body)
      values (p_game, v_night, v_seer_user, 'investigation', 'Vision',
        v_target_name || ' — ' || initcap(v_target_faction));
    end if;
  end if;

  if v_guard_user is not null then
    if v_guard_cursed then
      insert into public.game_reports (game_id, night, user_id, kind, title, body)
      values (p_game, v_night, v_guard_user, 'protection', 'Ward broken',
        'Your ward shattered before it could take shape.');
    else
      select coalesce(p.username, gp.bot_name) into v_target_name
      from public.game_players gp left join public.profiles p on p.id = gp.user_id
      where gp.game_id = p_game and gp.user_id = v_guard_target;

      insert into public.game_reports (game_id, night, user_id, kind, title, body)
      values (p_game, v_night, v_guard_user, 'protection', 'Ward',
        'Your ward rested on ' || v_target_name || '.');
    end if;
  end if;

  if v_heal_user is not null then
    if v_heal_cursed then
      insert into public.game_reports (game_id, night, user_id, kind, title, body)
      values (p_game, v_night, v_heal_user, 'support', 'Draught curdled',
        'Your healing draught turned to sludge in your hands.');
    else
      select coalesce(p.username, gp.bot_name) into v_target_name
      from public.game_players gp left join public.profiles p on p.id = gp.user_id
      where gp.game_id = p_game and gp.user_id = v_heal_target;

      v_body := 'Your healing draught was poured for ' || v_target_name || '.';
      if v_heal_target = v_pack_target or v_heal_target = v_solo_target then
        v_body := v_body || ' Death was turned aside.';
      end if;

      insert into public.game_reports (game_id, night, user_id, kind, title, body)
      values (p_game, v_night, v_heal_user, 'support', 'Draught', v_body);
    end if;
  end if;

  if v_poison_user is not null then
    if v_poison_cursed then
      insert into public.game_reports (game_id, night, user_id, kind, title, body)
      values (p_game, v_night, v_poison_user, 'support', 'Poison spoiled',
        'The vial had lost its venom. Nothing happened.');
    else
      select coalesce(p.username, gp.bot_name) into v_target_name
      from public.game_players gp left join public.profiles p on p.id = gp.user_id
      where gp.game_id = p_game and gp.user_id = v_poison_target;

      insert into public.game_reports (game_id, night, user_id, kind, title, body)
      values (p_game, v_night, v_poison_user, 'support', 'Poison',
        'Your poison found ' || v_target_name || '.');
    end if;
  end if;

  if v_curse_user is not null and not v_curse_cursed then
    select coalesce(p.username, gp.bot_name) into v_target_name
    from public.game_players gp left join public.profiles p on p.id = gp.user_id
    where gp.game_id = p_game and gp.user_id = v_curse_target;

    insert into public.game_reports (game_id, night, user_id, kind, title, body)
    values (p_game, v_night, v_curse_user, 'curse', 'Curse',
      'Your curse settles over ' || v_target_name || '.');

    insert into public.game_reports (game_id, night, user_id, kind, title, body)
    values (p_game, v_night, v_curse_target, 'curse', 'A chill',
      'A cold weight clings to you. Your next ability will fail.');
  end if;

  if v_silent_user is not null and not v_silent_cursed then
    select coalesce(p.username, gp.bot_name) into v_target_name
    from public.game_players gp left join public.profiles p on p.id = gp.user_id
    where gp.game_id = p_game and gp.user_id = v_silent_target;

    insert into public.game_reports (game_id, night, user_id, kind, title, body)
    values (p_game, v_night, v_silent_user, 'attack', 'Silent blade',
      'Your silent blade found ' || v_target_name || '.');
  end if;

  if v_override_user is not null and not v_override_cursed then
    select coalesce(p.username, gp.bot_name) into v_target_name
    from public.game_players gp left join public.profiles p on p.id = gp.user_id
    where gp.game_id = p_game and gp.user_id = v_override_target;

    insert into public.game_reports (game_id, night, user_id, kind, title, body)
    values (p_game, v_night, v_override_user, 'attack', 'Alpha override',
      'You overrode the pack. ' || v_target_name || ' was marked.');
  end if;

  if array_length(v_wolves, 1) > 0 then
    if v_pack_target is not null then
      select coalesce(p.username, gp.bot_name) into v_target_name
      from public.game_players gp left join public.profiles p on p.id = gp.user_id
      where gp.game_id = p_game and gp.user_id = v_pack_target;

      v_body := 'The pack marked ' || v_target_name || '.';
      if v_override_target is not null then
        v_body := v_body || ' The Alpha overrode the vote.';
      end if;
    else
      v_body := 'No prey was chosen tonight.';
    end if;

    foreach v_wolf_id in array v_wolves loop
      insert into public.game_reports (game_id, night, user_id, kind, title, body)
      values (p_game, v_night, v_wolf_id, 'pack', 'The hunt', v_body);
    end loop;
  end if;

  update public.game_actions set resolved = true
  where game_id = p_game and night = v_night;

  select coalesce(jsonb_agg(jsonb_build_object(
      'user_id', gp.user_id,
      'username', coalesce(p.username, gp.bot_name),
      'role_key', gp.role_key
    ) order by gp.seat), '[]'::jsonb)
    into v_death_json
  from public.game_players gp
  left join public.profiles p on p.id = gp.user_id
  where gp.game_id = p_game and gp.user_id = any(v_deaths);

  -- The Hunter may answer death before dawn.
  select gp.user_id into v_hunter
  from public.game_players gp
  join public.roles r on r.key = gp.role_key
  where gp.game_id = p_game and gp.user_id = any(v_deaths)
    and r.key = 'hunter' and not gp.used_hunter_shot
  limit 1;

  if v_hunter is not null and exists (
    select 1 from public.game_players gp
    where gp.game_id = p_game and gp.is_alive and gp.user_id <> v_hunter
  ) then
    update public.game_sessions
    set phase = 'hunter',
        pending_hunter = v_hunter,
        night_submitted_count = 0,
        night_required_count = 0,
        last_night_summary = jsonb_build_object('night', v_night, 'deaths', v_death_json, 'saved', to_jsonb(v_saved))
    where id = p_game;

    select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
    insert into public.game_events (game_id, seq, event_type, payload)
    values (p_game, v_seq, 'hunter_called',
      jsonb_build_object('night', v_night, 'hunter', v_hunter));
  else
    update public.game_sessions
    set phase = 'day',
        day_number = v_night,
        pending_hunter = null,
        night_submitted_count = 0,
        night_required_count = 0,
        last_night_summary = jsonb_build_object('night', v_night, 'deaths', v_death_json, 'saved', to_jsonb(v_saved))
    where id = p_game;

    select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
    insert into public.game_events (game_id, seq, event_type, payload)
    values (p_game, v_seq, 'night_resolved',
      jsonb_build_object('night', v_night, 'deaths', v_death_json));
  end if;
end;
$$;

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

    select jsonb_build_object('user_id', gp.user_id, 'username', coalesce(p.username, gp.bot_name), 'role_key', gp.role_key)
      into v_exec_json
    from public.game_players gp
    left join public.profiles p on p.id = gp.user_id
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

    select jsonb_build_object('user_id', gp.user_id, 'username', coalesce(p.username, gp.bot_name), 'role_key', gp.role_key)
      into v_death
    from public.game_players gp
    left join public.profiles p on p.id = gp.user_id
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

  if not v_game.is_practice then
    perform public.award_game_progress(p_game, v_winner);
  end if;

  return true;
end;
$$;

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
    and not gs.is_practice
  order by coalesce(gs.ended_at, gs.updated_at) desc
  limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;

revoke all on function public.resolve_night(uuid) from public;
revoke all on function public.resolve_day(uuid) from public;
revoke all on function public.submit_hunter_shot(uuid, uuid) from public;
revoke all on function public.get_game_state(text) from public;
revoke all on function public.check_game_end(uuid) from public;
revoke all on function public.get_match_history(integer) from public, anon;

grant execute on function public.submit_hunter_shot(uuid, uuid) to authenticated;
grant execute on function public.get_game_state(text) to authenticated;
grant execute on function public.get_match_history(integer) to authenticated;
