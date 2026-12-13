-- NIGHTFALL Phase 6: host-configurable role decks and lobby settings
--
-- The host composes the deck and toggles table rules while the room is still a
-- lobby. start_game re-validates everything server-side before dealing, and the
-- final configuration is frozen into game_sessions.settings for the match.

alter table public.rooms
  add column deck_mode text not null default 'auto'
    check (deck_mode in ('auto', 'custom')),
  add column custom_deck text[] not null default '{}',
  add column settings jsonb not null
    default '{"reveal_on_death": true, "allow_abstain": true}'::jsonb;

-- Shared deck validation: every role must exist, be deck-eligible, and unique
-- roles may not repeat (Villager and Werewolf are repeatable).
create or replace function public.validate_deck_roles(p_deck text[])
returns void
language plpgsql
immutable
set search_path = public
as $$
declare
  v_bad text;
begin
  if p_deck is null or array_length(p_deck, 1) is null then
    return;
  end if;
  if array_length(p_deck, 1) > 24 then
    raise exception 'deck_too_large';
  end if;
  if exists (select 1 from unnest(p_deck) d(key) where d.key is null or trim(d.key) = '') then
    raise exception 'deck_unknown_role';
  end if;

  select d.key into v_bad
  from unnest(p_deck) d(key)
  left join public.roles r on r.key = d.key
  where r.key is null
  limit 1;
  if v_bad is not null then
    raise exception 'deck_unknown_role';
  end if;

  select d.key into v_bad
  from unnest(p_deck) d(key)
  join public.roles r on r.key = d.key
  where not r.deck_eligible
  limit 1;
  if v_bad is not null then
    raise exception 'deck_role_ineligible';
  end if;

  select d.key into v_bad
  from unnest(p_deck) d(key)
  join public.roles r on r.key = d.key
  where r.is_unique
  group by d.key
  having count(*) > 1
  limit 1;
  if v_bad is not null then
    raise exception 'deck_duplicate_unique';
  end if;
end;
$$;

-- Host-only write of the room's match setup. Normalizes the boolean flags so
-- arbitrary JSON cannot poison the start_game cast.
create or replace function public.update_room_settings(
  p_room uuid,
  p_deck_mode text,
  p_custom_deck text[] default '{}',
  p_settings jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.rooms;
begin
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
  if p_deck_mode not in ('auto', 'custom') then
    raise exception 'invalid_deck_mode';
  end if;

  if p_settings is not null then
    if jsonb_typeof(p_settings) <> 'object' then
      raise exception 'invalid_settings';
    end if;
    if p_settings ? 'reveal_on_death' and jsonb_typeof(p_settings->'reveal_on_death') <> 'boolean' then
      raise exception 'invalid_settings';
    end if;
    if p_settings ? 'allow_abstain' and jsonb_typeof(p_settings->'allow_abstain') <> 'boolean' then
      raise exception 'invalid_settings';
    end if;
  end if;

  perform public.validate_deck_roles(coalesce(p_custom_deck, '{}'));

  update public.rooms
  set deck_mode = p_deck_mode,
      custom_deck = coalesce(p_custom_deck, '{}'),
      settings = jsonb_build_object(
        'reveal_on_death', coalesce((p_settings->>'reveal_on_death')::boolean, true),
        'allow_abstain', coalesce((p_settings->>'allow_abstain')::boolean, true)
      )
  where id = p_room;
end;
$$;

revoke all on function public.validate_deck_roles(text[]) from public;
revoke all on function public.update_room_settings(uuid, text, text[], jsonb) from public;
grant execute on function public.update_room_settings(uuid, text, text[], jsonb) to authenticated;

-- Invite/lobby reads now expose the setup so every member sees the table rules.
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
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select r.id, r.code, r.name, r.host_id, r.visibility, r.max_players, r.is_locked, r.status,
         r.deck_mode, r.custom_deck, r.settings, r.created_at
  from public.rooms r
  where upper(r.code) = upper(trim(p_code))
  limit 1;
$$;

revoke all on function public.get_room_by_code(text) from public;
grant execute on function public.get_room_by_code(text) to authenticated;

-- start_game now honours the host's deck and freezes the settings on the match.
create or replace function public.start_game(p_room uuid)
returns table (game_id uuid, room_code text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms;
  v_count integer;
  v_not_ready integer;
  v_deck text[];
  v_wolves integer;
  v_settings jsonb;
  v_game public.game_sessions;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_room from public.rooms where id = p_room for update;
  if not found then
    raise exception 'room_not_found';
  end if;
  if v_room.host_id <> v_uid then
    raise exception 'not_host';
  end if;
  if v_room.status <> 'lobby' then
    raise exception 'room_in_game';
  end if;

  select count(*), count(*) filter (where not m.is_ready)
    into v_count, v_not_ready
  from public.room_members m
  where m.room_id = p_room;

  if v_count < 4 then
    raise exception 'need_more_players';
  end if;
  if v_not_ready > 0 then
    raise exception 'players_not_ready';
  end if;
  if exists (
    select 1 from public.game_sessions gs
    where gs.room_id = p_room and gs.status <> 'ended'
  ) then
    raise exception 'already_started';
  end if;

  if v_room.deck_mode = 'custom' then
    v_deck := coalesce(v_room.custom_deck, '{}');
    if array_length(v_deck, 1) is distinct from v_count then
      raise exception 'deck_size_mismatch';
    end if;
    perform public.validate_deck_roles(v_deck);

    select count(*) into v_wolves
    from unnest(v_deck) d(key)
    join public.roles r on r.key = d.key
    where r.faction = 'werewolf';
    if v_wolves = 0 then
      raise exception 'deck_has_no_wolves';
    end if;
    if v_wolves * 2 >= v_count then
      raise exception 'deck_unbalanced';
    end if;
  else
    v_deck := public.default_role_deck(v_count);
  end if;

  v_settings := jsonb_build_object(
    'deck_mode', v_room.deck_mode,
    'custom_deck', to_jsonb(v_deck),
    'reveal_on_death', coalesce((v_room.settings->>'reveal_on_death')::boolean, true),
    'allow_abstain', coalesce((v_room.settings->>'allow_abstain')::boolean, true)
  );

  insert into public.game_sessions (room_id, total_players, settings)
  values (p_room, v_count, v_settings)
  returning * into v_game;

  with members as (
    select m.user_id, row_number() over (order by gen_random_uuid()) as bucket
    from public.room_members m
    where m.room_id = p_room
  ),
  deck as (
    select role_key, row_number() over (order by gen_random_uuid()) as bucket
    from unnest(v_deck) as role_key
  )
  insert into public.game_players (game_id, user_id, role_key, seat)
  select v_game.id, members.user_id, deck.role_key, members.bucket
  from members
  join deck on deck.bucket = members.bucket;

  if (select count(*) from public.game_players gp where gp.game_id = v_game.id) <> v_count then
    raise exception 'assignment_failed';
  end if;

  update public.rooms set status = 'in_game', is_locked = true where id = p_room;

  insert into public.game_events (game_id, seq, event_type, payload)
  values (v_game.id, 1, 'game_started',
    jsonb_build_object('players', v_count, 'deck_mode', v_room.deck_mode));

  return query select v_game.id, v_room.code;
end;
$$;

revoke all on function public.start_game(uuid) from public;
grant execute on function public.start_game(uuid) to authenticated;

-- Day ballots: hosts may forbid abstaining.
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

  if p_target is null
     and coalesce((v_game.settings->>'allow_abstain')::boolean, true) = false then
    raise exception 'abstain_disabled';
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

revoke all on function public.submit_day_vote(uuid, uuid) from public;
grant execute on function public.submit_day_vote(uuid, uuid) to authenticated;

-- State gains the frozen match settings, and summaries hide death roles when
-- the host turned reveal_on_death off (the final cast reveal still happens).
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

revoke all on function public.get_game_state(text) from public;
grant execute on function public.get_game_state(text) to authenticated;
