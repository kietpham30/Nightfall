-- NIGHTFALL Phase 11: per-match timeline
-- The chronicle of a finished match: cast, engine events, every night action
-- and every secret ballot. Only participants of an ended match may read it,
-- and only through this SECURITY DEFINER projection.

create or replace function public.get_match_timeline(p_game uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_game public.game_sessions;
  v_room public.rooms;
  v_me public.game_players;
  v_me_role public.roles;
  v_cast jsonb;
  v_events jsonb;
  v_actions jsonb;
  v_votes jsonb;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_game from public.game_sessions where id = p_game;
  if not found then
    raise exception 'game_not_found';
  end if;

  select * into v_me from public.game_players
  where game_id = p_game and user_id = v_uid;
  if not found then
    raise exception 'not_a_player';
  end if;

  if v_game.status <> 'ended' and v_game.phase <> 'ended' then
    raise exception 'match_not_ended';
  end if;

  select * into v_room from public.rooms where id = v_game.room_id;
  if v_room.id is null then
    raise exception 'game_not_found';
  end if;

  select * into v_me_role from public.roles where key = v_me.role_key;

  select jsonb_agg(jsonb_build_object(
      'user_id', gp.user_id,
      'username', coalesce(p.username, gp.bot_name),
      'is_bot', gp.is_bot,
      'seat', gp.seat,
      'role_key', gp.role_key,
      'is_alive', gp.is_alive,
      'died_at_phase', gp.died_at_phase,
      'died_at_round', gp.died_at_round
    ) order by gp.seat)
    into v_cast
  from public.game_players gp
  left join public.profiles p on p.id = gp.user_id
  where gp.game_id = p_game;

  select coalesce(jsonb_agg(jsonb_build_object(
      'seq', e.seq,
      'type', e.event_type,
      'payload', e.payload,
      'at', e.created_at
    ) order by e.seq), '[]'::jsonb)
    into v_events
  from public.game_events e
  where e.game_id = p_game;

  select coalesce(jsonb_agg(jsonb_build_object(
      'night', a.night,
      'actor_id', a.user_id,
      'action', a.action,
      'target_id', a.target_user_id
    ) order by a.night, a.created_at, a.user_id), '[]'::jsonb)
    into v_actions
  from public.game_actions a
  where a.game_id = p_game;

  select coalesce(jsonb_agg(jsonb_build_object(
      'day', v.day,
      'voter_id', v.user_id,
      'target_id', v.target_user_id
    ) order by v.day, v.created_at, v.user_id), '[]'::jsonb)
    into v_votes
  from public.game_votes v
  where v.game_id = p_game;

  return jsonb_build_object(
    'match', jsonb_build_object(
      'id', v_game.id,
      'room_name', v_room.name,
      'room_code', v_room.code,
      'map', v_room.map,
      'winner_faction', v_game.winner_faction,
      'total_players', v_game.total_players,
      'day_number', v_game.day_number,
      'night_number', v_game.night_number,
      'is_practice', v_game.is_practice,
      'settings', jsonb_build_object(
        'reveal_on_death', coalesce((v_game.settings->>'reveal_on_death')::boolean, true),
        'allow_abstain', coalesce((v_game.settings->>'allow_abstain')::boolean, true)
      ),
      'created_at', v_game.created_at,
      'ended_at', coalesce(v_game.ended_at, v_game.updated_at)
    ),
    'me', jsonb_build_object(
      'user_id', v_me.user_id,
      'role_key', v_me.role_key,
      'is_alive', v_me.is_alive,
      'died_at_phase', v_me.died_at_phase,
      'died_at_round', v_me.died_at_round,
      'won', coalesce(v_me_role.faction = v_game.winner_faction, false)
    ),
    'cast', coalesce(v_cast, '[]'::jsonb),
    'events', v_events,
    'actions', v_actions,
    'votes', v_votes
  );
end;
$$;

revoke all on function public.get_match_timeline(uuid) from public, anon;
grant execute on function public.get_match_timeline(uuid) to authenticated;