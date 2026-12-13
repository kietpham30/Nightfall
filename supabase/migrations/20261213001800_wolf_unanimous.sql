-- NIGHTFALL: pack consensus
--
-- Werewolves now hunt by unanimity: every living werewolf must mark the same
-- soul, or the pack kills no one that night. Custom rulesets may still opt
-- into the legacy plurality vote with "wolf_vote_rule": "plurality".
--
-- The state payload exposes the current pack ballots to werewolves only so
-- the client can show who has chosen whom while the pack decides.

create or replace function public.night_rules_defaults()
returns jsonb
language sql
immutable
as $$
  select '{
    "version": 1,
    "order": ["pack", "white_wolf", "seer", "guardian", "alchemist", "hunter", "assassin"],
    "first_night_order": ["thief", "cupid", "lovers", "wild_child", "twin_brothers", "three_brothers"],
    "white_wolf_night_mode": "every",
    "hunter_night_action": false,
    "hunter_shot_on_death": true,
    "wolf_vote_rule": "unanimous",
    "wolf_tie_rule": "seat",
    "protection_blocks": ["pack", "white_wolf", "assassin"],
    "heal_blocks": ["pack", "white_wolf", "assassin"],
    "guardian_allow_repeat": false,
    "witch_one_potion_per_night": true,
    "witch_self_heal": true,
    "lovers_die_together": true,
    "thief_rule": "swap_player",
    "action_timeout_seconds": 0
  }'::jsonb;
$$;

create or replace function public.night_rules_valid(p_rules jsonb)
returns boolean
language sql
immutable
as $$
  select case
    when p_rules is null then true
    when jsonb_typeof(p_rules) <> 'object' then false
    when p_rules ? 'white_wolf_night_mode'
      and p_rules ->> 'white_wolf_night_mode' not in ('every', 'odd', 'even') then false
    when p_rules ? 'hunter_night_action'
      and jsonb_typeof(p_rules -> 'hunter_night_action') <> 'boolean' then false
    when p_rules ? 'hunter_shot_on_death'
      and jsonb_typeof(p_rules -> 'hunter_shot_on_death') <> 'boolean' then false
    when p_rules ? 'guardian_allow_repeat'
      and jsonb_typeof(p_rules -> 'guardian_allow_repeat') <> 'boolean' then false
    when p_rules ? 'witch_one_potion_per_night'
      and jsonb_typeof(p_rules -> 'witch_one_potion_per_night') <> 'boolean' then false
    when p_rules ? 'witch_self_heal'
      and jsonb_typeof(p_rules -> 'witch_self_heal') <> 'boolean' then false
    when p_rules ? 'lovers_die_together'
      and jsonb_typeof(p_rules -> 'lovers_die_together') <> 'boolean' then false
    when p_rules ? 'wolf_tie_rule'
      and p_rules ->> 'wolf_tie_rule' not in ('seat', 'none') then false
    when p_rules ? 'wolf_vote_rule'
      and p_rules ->> 'wolf_vote_rule' not in ('plurality', 'unanimous') then false
    when p_rules ? 'thief_rule'
      and p_rules ->> 'thief_rule' not in ('swap_player', 'none') then false
    when p_rules ? 'action_timeout_seconds'
      and jsonb_typeof(p_rules -> 'action_timeout_seconds') <> 'number' then false
    when p_rules ? 'action_timeout_seconds'
      and (p_rules ->> 'action_timeout_seconds')::numeric not between 0 and 300 then false
    when p_rules ? 'order' and (
      jsonb_typeof(p_rules -> 'order') <> 'array'
      or not ((p_rules -> 'order') <@
        '["pack","white_wolf","seer","guardian","alchemist","hunter","assassin"]'::jsonb)) then false
    when p_rules ? 'first_night_order' and (
      jsonb_typeof(p_rules -> 'first_night_order') <> 'array'
      or not ((p_rules -> 'first_night_order') <@
        '["thief","cupid","lovers","wild_child","twin_brothers","three_brothers"]'::jsonb)) then false
    when p_rules ? 'protection_blocks' and (
      jsonb_typeof(p_rules -> 'protection_blocks') <> 'array'
      or not ((p_rules -> 'protection_blocks') <@
        '["pack","white_wolf","assassin","hunter","silent_kill","poison","curse"]'::jsonb)) then false
    when p_rules ? 'heal_blocks' and (
      jsonb_typeof(p_rules -> 'heal_blocks') <> 'array'
      or not ((p_rules -> 'heal_blocks') <@
        '["pack","white_wolf","assassin","hunter","silent_kill","poison","curse"]'::jsonb)) then false
    else true
  end;
$$;

create or replace function public.resolve_night(p_game uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_game public.game_sessions;
  v_rules jsonb;
  v_night integer;
  v_cursed uuid[] := '{}';
  v_wolves uuid[] := '{}';
  v_blocks text[] := '{}';
  v_heal_blocks text[] := '{}';
  v_tie_rule text;
  v_wolf_rule text;
  v_lovers boolean;
  v_hunter_death boolean;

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

  v_hunter_user uuid;
  v_hunter_target uuid;
  v_hunter_cursed boolean := false;

  v_thief_user uuid;
  v_thief_target uuid;
  v_thief_cursed boolean := false;

  v_pack_target uuid;
  v_ww_target uuid;
  v_assassin_target uuid;

  v_deaths uuid[] := '{}';
  v_saved uuid[] := '{}';
  v_lover_add uuid[];
  v_death_json jsonb;
  v_hunter uuid;
  v_wolf_id uuid;
  v_target_name text;
  v_target_faction text;
  v_body text;
  v_seq integer;
  v_thief_role text;
  v_swap_role text;
begin
  select * into v_game from public.game_sessions where id = p_game for update;
  if not found then
    raise exception 'game_not_found';
  end if;
  if v_game.phase <> 'night' then
    return;
  end if;
  v_night := v_game.night_number;
  v_rules := public.night_rules(p_game);
  v_tie_rule := coalesce(v_rules ->> 'wolf_tie_rule', 'seat');
  v_wolf_rule := coalesce(v_rules ->> 'wolf_vote_rule', 'unanimous');
  v_lovers := coalesce((v_rules ->> 'lovers_die_together')::boolean, true);
  v_hunter_death := coalesce((v_rules ->> 'hunter_shot_on_death')::boolean, true);
  select coalesce(array_agg(x), '{}') into v_blocks
  from jsonb_array_elements_text(coalesce(v_rules -> 'protection_blocks', '[]'::jsonb)) x;
  select coalesce(array_agg(x), '{}') into v_heal_blocks
  from jsonb_array_elements_text(coalesce(v_rules -> 'heal_blocks', '[]'::jsonb)) x;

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

  -- Witch potions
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

  -- Corrupted wolf curse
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

  -- Hunter's optional nightly strike
  select a.user_id, a.target_user_id into v_hunter_user, v_hunter_target
  from public.game_actions a
  join public.game_players gp on gp.game_id = a.game_id and gp.user_id = a.user_id
  join public.roles r on r.key = gp.role_key
  where a.game_id = p_game and a.night = v_night and a.action = 'kill'
    and gp.is_alive and r.key = 'hunter'
  limit 1;
  if v_hunter_user is not null and v_hunter_user = any(v_cursed) then
    v_hunter_cursed := true;
    v_hunter_target := null;
  end if;

  -- Thief exchange
  select a.user_id, a.target_user_id into v_thief_user, v_thief_target
  from public.game_actions a
  join public.game_players gp on gp.game_id = a.game_id and gp.user_id = a.user_id
  join public.roles r on r.key = gp.role_key
  where a.game_id = p_game and a.night = v_night and a.action = 'swap'
    and gp.is_alive and r.key = 'thief'
  limit 1;
  if v_thief_user is not null and v_thief_user = any(v_cursed) then
    v_thief_cursed := true;
    v_thief_target := null;
  end if;

  -- Pack kill. The default rule is unanimity: every living werewolf must mark
  -- the same soul, otherwise the pack hunts nothing tonight. The old
  -- plurality rule stays available for custom rulesets.
  if v_wolf_rule = 'unanimous' then
    select case
      when count(distinct a.target_user_id) = 1
       and count(distinct a.user_id) = (
         select count(*)
         from public.game_players gp2
         join public.roles r2 on r2.key = gp2.role_key
         where gp2.game_id = p_game and gp2.is_alive and r2.faction = 'werewolf'
           and not (gp2.user_id = any(v_cursed))
       )
      then (array_agg(a.target_user_id))[1]
      else null
    end
    into v_pack_target
    from public.game_actions a
    join public.game_players gp on gp.game_id = a.game_id and gp.user_id = a.user_id
    join public.roles r on r.key = gp.role_key
    where a.game_id = p_game and a.night = v_night and a.action = 'kill'
      and gp.is_alive and r.faction = 'werewolf'
      and a.target_user_id is not null
      and not (a.user_id = any(v_cursed));
  else
    -- Plurality vote; the tie rule is configuration, not query order.
    with tally as (
      select a.target_user_id as target, count(*)::integer as votes, min(t.seat) as seat
      from public.game_actions a
      join public.game_players gp on gp.game_id = a.game_id and gp.user_id = a.user_id
      join public.roles r on r.key = gp.role_key
      join public.game_players t on t.game_id = a.game_id and t.user_id = a.target_user_id
      where a.game_id = p_game and a.night = v_night and a.action = 'kill'
        and gp.is_alive and r.faction = 'werewolf'
        and a.target_user_id is not null
        and not (a.user_id = any(v_cursed))
      group by a.target_user_id
    ), top as (
      select max(votes) as votes from tally
    )
    select case
      when v_tie_rule = 'none'
           and (select count(*) from tally, top where tally.votes = top.votes) > 1 then null
      else (select target from tally order by votes desc, seat asc limit 1)
    end
    into v_pack_target;
  end if;

  if v_override_target is not null then
    v_pack_target := v_override_target;
  end if;

  -- Solo killers are resolved separately so one never masks the other.
  select a.target_user_id into v_ww_target
  from public.game_actions a
  join public.game_players gp on gp.game_id = a.game_id and gp.user_id = a.user_id
  join public.roles r on r.key = gp.role_key
  where a.game_id = p_game and a.night = v_night and a.action = 'kill'
    and gp.is_alive and r.key = 'white_wolf'
    and a.target_user_id is not null
    and not (a.user_id = any(v_cursed))
  limit 1;

  select a.target_user_id into v_assassin_target
  from public.game_actions a
  join public.game_players gp on gp.game_id = a.game_id and gp.user_id = a.user_id
  join public.roles r on r.key = gp.role_key
  where a.game_id = p_game and a.night = v_night and a.action = 'kill'
    and gp.is_alive and r.key = 'assassin'
    and a.target_user_id is not null
    and not (a.user_id = any(v_cursed))
  limit 1;

  -- Deaths: ward and draught stop the configured bite sources only.
  if v_pack_target is not null then
    if ('pack' = any(v_blocks)) and v_pack_target = v_guard_target then
      v_saved := array_append(v_saved, v_pack_target);
    elsif ('pack' = any(v_heal_blocks)) and v_pack_target = v_heal_target then
      v_saved := array_append(v_saved, v_pack_target);
    else
      v_deaths := array_append(v_deaths, v_pack_target);
    end if;
  end if;

  if v_ww_target is not null then
    if ('white_wolf' = any(v_blocks)) and v_ww_target = v_guard_target then
      v_saved := array_append(v_saved, v_ww_target);
    elsif ('white_wolf' = any(v_heal_blocks)) and v_ww_target = v_heal_target then
      v_saved := array_append(v_saved, v_ww_target);
    else
      v_deaths := array_append(v_deaths, v_ww_target);
    end if;
  end if;

  if v_assassin_target is not null then
    if ('assassin' = any(v_blocks)) and v_assassin_target = v_guard_target then
      v_saved := array_append(v_saved, v_assassin_target);
    elsif ('assassin' = any(v_heal_blocks)) and v_assassin_target = v_heal_target then
      v_saved := array_append(v_saved, v_assassin_target);
    else
      v_deaths := array_append(v_deaths, v_assassin_target);
    end if;
  end if;

  if v_hunter_target is not null then
    if ('hunter' = any(v_blocks)) and v_hunter_target = v_guard_target then
      v_saved := array_append(v_saved, v_hunter_target);
    elsif ('hunter' = any(v_heal_blocks)) and v_hunter_target = v_heal_target then
      v_saved := array_append(v_saved, v_hunter_target);
    else
      v_deaths := array_append(v_deaths, v_hunter_target);
    end if;
  end if;

  if v_silent_target is not null then
    if ('silent_kill' = any(v_blocks)) and v_silent_target = v_guard_target then
      v_saved := array_append(v_saved, v_silent_target);
    else
      v_deaths := array_append(v_deaths, v_silent_target);
    end if;
  end if;

  if v_poison_target is not null then
    if ('poison' = any(v_blocks)) and v_poison_target = v_guard_target then
      v_saved := array_append(v_saved, v_poison_target);
    else
      v_deaths := array_append(v_deaths, v_poison_target);
    end if;
  end if;

  -- Lover consequences are applied before the dead are written.
  if v_lovers and coalesce(array_length(v_deaths, 1), 0) > 0 then
    loop
      select array_agg(distinct gp.lover_id) into v_lover_add
      from public.game_players gp
      where gp.game_id = p_game
        and gp.user_id = any(v_deaths)
        and gp.lover_id is not null
        and gp.lover_id <> all(v_deaths)
        and exists (
          select 1 from public.game_players lp
          where lp.game_id = p_game and lp.user_id = gp.lover_id and lp.is_alive
        );
      exit when v_lover_add is null or coalesce(array_length(v_lover_add, 1), 0) = 0;
      v_deaths := v_deaths || v_lover_add;
    end loop;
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

  -- Thief exchange happens after the night's deaths, so this night's actions
  -- still resolve with the roles that owned them.
  if v_thief_user is not null and v_thief_target is not null and not v_thief_cursed then
    select gp.role_key into v_thief_role
    from public.game_players gp
    where gp.game_id = p_game and gp.user_id = v_thief_user and gp.is_alive;
    select gp.role_key into v_swap_role
    from public.game_players gp
    where gp.game_id = p_game and gp.user_id = v_thief_target and gp.is_alive;
    if v_thief_role is not null and v_swap_role is not null and v_swap_role <> 'thief' then
      update public.game_players set role_key = v_swap_role
      where game_id = p_game and user_id = v_thief_user;
      update public.game_players set role_key = 'thief'
      where game_id = p_game and user_id = v_thief_target;

      select coalesce(p.username, gp.bot_name) into v_target_name
      from public.game_players gp
      left join public.profiles p on p.id = gp.user_id
      where gp.game_id = p_game and gp.user_id = v_thief_target;

      insert into public.game_reports (game_id, night, user_id, kind, title, body)
      values (p_game, v_night, v_thief_user, 'swap', 'The exchange',
        'You now wear the role of ' || initcap(replace(v_swap_role, '_', ' ')) || '.');
      insert into public.game_reports (game_id, night, user_id, kind, title, body)
      values (p_game, v_night, v_thief_target, 'swap', 'A fate exchanged',
        'Your role was stolen in the night. You are the Thief now.');
    end if;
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
      from public.game_players gp
      left join public.profiles p on p.id = gp.user_id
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
      from public.game_players gp
      left join public.profiles p on p.id = gp.user_id
      where gp.game_id = p_game and gp.user_id = v_heal_target;

      v_body := 'Your healing draught was poured for ' || v_target_name || '.';
      if v_heal_target = any(v_saved) then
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
      from public.game_players gp
      left join public.profiles p on p.id = gp.user_id
      where gp.game_id = p_game and gp.user_id = v_poison_target;

      insert into public.game_reports (game_id, night, user_id, kind, title, body)
      values (p_game, v_night, v_poison_user, 'support', 'Poison',
        'Your poison found ' || v_target_name || '.');
    end if;
  end if;

  if v_hunter_user is not null and not v_hunter_cursed and v_hunter_target is not null then
    select coalesce(p.username, gp.bot_name) into v_target_name
    from public.game_players gp
    left join public.profiles p on p.id = gp.user_id
    where gp.game_id = p_game and gp.user_id = v_hunter_target;

    insert into public.game_reports (game_id, night, user_id, kind, title, body)
    values (p_game, v_night, v_hunter_user, 'attack', 'Hunter''s mark',
      'Your shot found ' || v_target_name || '.');
  end if;

  if v_curse_user is not null and not v_curse_cursed then
    select coalesce(p.username, gp.bot_name) into v_target_name
    from public.game_players gp
    left join public.profiles p on p.id = gp.user_id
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
    from public.game_players gp
    left join public.profiles p on p.id = gp.user_id
    where gp.game_id = p_game and gp.user_id = v_silent_target;

    insert into public.game_reports (game_id, night, user_id, kind, title, body)
    values (p_game, v_night, v_silent_user, 'attack', 'Silent blade',
      'Your silent blade found ' || v_target_name || '.');
  end if;

  if v_override_user is not null and not v_override_cursed then
    select coalesce(p.username, gp.bot_name) into v_target_name
    from public.game_players gp
    left join public.profiles p on p.id = gp.user_id
    where gp.game_id = p_game and gp.user_id = v_override_target;

    insert into public.game_reports (game_id, night, user_id, kind, title, body)
    values (p_game, v_night, v_override_user, 'attack', 'Alpha override',
      'You overrode the pack. ' || v_target_name || ' was marked.');
  end if;

  if array_length(v_wolves, 1) > 0 then
    if v_pack_target is not null then
      select coalesce(p.username, gp.bot_name) into v_target_name
      from public.game_players gp
      left join public.profiles p on p.id = gp.user_id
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

  -- The Hunter may answer death before dawn, if the ruleset allows it.
  select gp.user_id into v_hunter
  from public.game_players gp
  join public.roles r on r.key = gp.role_key
  where gp.game_id = p_game and gp.user_id = any(v_deaths)
    and r.key = 'hunter' and not gp.used_hunter_shot
  limit 1;

  if v_hunter_death and v_hunter is not null and exists (
    select 1 from public.game_players gp
    where gp.game_id = p_game and gp.is_alive and gp.user_id <> v_hunter
  ) then
    update public.game_sessions
    set phase = 'hunter',
        pending_hunter = v_hunter,
        night_submitted_count = 0,
        night_required_count = 0,
        night_step_deadline = null,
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
        night_step_deadline = null,
        last_night_summary = jsonb_build_object('night', v_night, 'deaths', v_death_json, 'saved', to_jsonb(v_saved))
    where id = p_game;

    select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
    insert into public.game_events (game_id, seq, event_type, payload)
    values (p_game, v_seq, 'night_resolved',
      jsonb_build_object('night', v_night, 'deaths', v_death_json));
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
      'pack_votes', case when v_me_role.faction = 'werewolf' then coalesce((
        select jsonb_agg(jsonb_build_object(
          'user_id', a.user_id,
          'target_user_id', a.target_user_id) order by a.user_id)
        from public.game_actions a
        join public.game_players gp on gp.game_id = a.game_id and gp.user_id = a.user_id
        join public.roles r on r.key = gp.role_key
        where a.game_id = v_game.id
          and a.night = v_game.night_number
          and a.action = 'kill'
          and gp.is_alive
          and r.faction = 'werewolf'
          and a.target_user_id is not null
          and not a.resolved
      ), '[]'::jsonb) else '[]'::jsonb end,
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

grant execute on function public.resolve_night(uuid) to authenticated;
grant execute on function public.get_game_state(text) to authenticated;
