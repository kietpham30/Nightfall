-- NIGHTFALL Phase 24: default night ruleset & data-driven night orchestrator
--
-- The default order is now the official Werewolf order:
--   first-night setup (thief, cupid -> lovers, wild child, brothers)
--   -> werewolves -> white wolf -> seer -> guardian -> witch -> hunter (opt-in)
--   -> other special roles
--
-- Calling order and resolution order are separate:
--   * night_call_plan() builds the script from the match ruleset + living cast.
--   * resolve_night() applies effects in a fixed, ruleset-driven order that
--     never depends on which role was called first.
--
-- Everything is server-side state: the plan, the step cursor, first-night-done
-- flags, deadlines and the ruleset live on game_sessions. Clients only mirror.

alter table public.game_sessions
  add column if not exists night_step_deadline timestamptz,
  add column if not exists night_flags jsonb not null default '{}'::jsonb;

alter table public.game_players
  add column if not exists lover_id uuid;

alter table public.game_actions
  add column if not exists second_target_user_id uuid;

-- ---------------------------------------------------------------------------
-- Ruleset
-- ---------------------------------------------------------------------------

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
    "wolf_vote_rule": "plurality",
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

create or replace function public.night_rules(p_game uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select public.night_rules_defaults()
         || coalesce((select gs.settings -> 'night_rules'
                      from public.game_sessions gs where gs.id = p_game), '{}'::jsonb);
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
      and p_rules ->> 'wolf_vote_rule' not in ('plurality') then false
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

-- ---------------------------------------------------------------------------
-- Night Action Manager metadata (data-driven catalogue)
-- ---------------------------------------------------------------------------

create or replace function public.night_role_catalog()
returns table (
  role_id text,
  night_priority integer,
  first_night_only boolean,
  every_night boolean,
  activation_condition text,
  action_timeout integer,
  skip_condition text,
  resolution_priority integer,
  requires_living_player boolean,
  target_validation text,
  action_handler text,
  information_visibility text
)
language sql
immutable
as $$
  values
    ('cupid',          5,  true,  false, 'role present on night one',                45, 'no living Cupid',            5,  true,  'two distinct living souls',       'pair_lovers',    'private_bond'),
    ('thief',          6,  true,  false, 'role present and thief_rule enabled',      45, 'no living Thief',            90, true,  'one other living soul',           'swap_roles',     'private_swap'),
    ('lovers',         7,  true,  false, 'Cupid completed a pairing',                45, 'no paired lovers',           95, false, 'none',                            'inform_lovers',  'private_bond'),
    ('wild_child',     8,  true,  false, 'role present on night one',                45, 'role absent',                80, true,  'one living role model',           'choose_model',   'private_model'),
    ('twin_brothers',  9,  true,  false, 'role present on night one',                45, 'role absent',                0,  true,  'none',                            'recognize_twins','private_bond'),
    ('three_brothers', 10, true,  false, 'role present on night one',                45, 'role absent',                0,  true,  'none',                            'recognize_twins','private_bond'),
    ('pack',           20, false, true,  'living werewolf faction member',           45, 'no living werewolves',       50, true,  'living non-wolf',                 'pack_vote',      'none'),
    ('white_wolf',     30, false, true,  'living White Wolf and night mode allows',  45, 'no living White Wolf',       60, true,  'living other soul',               'solo_kill',      'none'),
    ('seer',           40, false, true,  'living Seer',                              45, 'no living Seer',             10, true,  'one other living soul',           'inspect',        'private_report'),
    ('guardian',       50, false, true,  'living Guardian',                          45, 'no living Guardian',         20, true,  'living soul, repeat restriction', 'protect',        'private_report'),
    ('alchemist',      60, false, true,  'living Witch / Alchemist',                 45, 'no living Witch',            25, true,  'heal any living; poison another', 'heal_or_poison', 'private_report'),
    ('hunter',         70, false, false, 'ruleset.hunter_night_action = true',       45, 'nightly activation disabled',55, true,  'living other soul',               'hunter_strike',  'none'),
    ('assassin',       80, false, true,  'living Assassin',                          45, 'no living Assassin',         65, true,  'living other soul',               'solo_kill',      'none');
$$;

create or replace function public.night_step_handler(p_step text)
returns text
language sql
stable
as $$
  select c.action_handler from public.night_role_catalog() c where c.role_id = p_step;
$$;

create or replace function public.night_step_visibility(p_step text)
returns text
language sql
stable
as $$
  select c.information_visibility from public.night_role_catalog() c where c.role_id = p_step;
$$;

create or replace function public.night_stage(p_step text)
returns text
language sql
immutable
as $$
  select case
    when p_step in ('thief', 'cupid', 'lovers', 'wild_child', 'twin_brothers', 'three_brothers')
      then 'first_night_setup'
    when p_step = 'pack' then 'werewolf_turn'
    when p_step = 'white_wolf' then 'white_wolf_turn'
    when p_step = 'seer' then 'seer_turn'
    when p_step = 'guardian' then 'guardian_turn'
    when p_step = 'alchemist' then 'witch_turn'
    when p_step = 'hunter' then 'hunter_turn'
    when p_step is not null then 'other_special_roles'
    else 'night_start'
  end;
$$;

create or replace function public.night_mode_allows(p_mode text, p_night integer)
returns boolean
language sql
immutable
as $$
  select case coalesce(p_mode, 'every')
    when 'odd' then p_night % 2 = 1
    when 'even' then p_night % 2 = 0
    else true
  end;
$$;

-- ---------------------------------------------------------------------------
-- Plan builder
-- ---------------------------------------------------------------------------

create or replace function public.night_has_living_role(p_game uuid, p_role text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.game_players gp
    where gp.game_id = p_game and gp.is_alive and gp.role_key = p_role
  );
$$;

create or replace function public.night_first_step_active(p_game uuid, p_step text, p_rules jsonb)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_flags jsonb;
begin
  select coalesce(gs.night_flags, '{}'::jsonb) into v_flags
  from public.game_sessions gs where gs.id = p_game;

  return case p_step
    when 'thief' then
      -- Once night one starts the script keeps every first-night slot so the
      -- cursor never shifts; the night_number gate keeps them out of later
      -- nights, and the cursor skips answered steps.
      coalesce(p_rules ->> 'thief_rule', 'swap_player') <> 'none'
      and public.night_has_living_role(p_game, 'thief')
    when 'cupid' then
      public.night_has_living_role(p_game, 'cupid')
    when 'lovers' then
      (v_flags ? 'cupid_done')
      and exists (
        select 1 from public.game_players gp
        where gp.game_id = p_game and gp.lover_id is not null
      )
    when 'wild_child' then public.night_has_living_role(p_game, 'wild_child')
    when 'twin_brothers' then public.night_has_living_role(p_game, 'twin_brothers')
    when 'three_brothers' then public.night_has_living_role(p_game, 'three_brothers')
    else false
  end;
end;
$$;

create or replace function public.night_call_active(p_game uuid, p_step text, p_rules jsonb)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_night integer;
begin
  select gs.night_number into v_night from public.game_sessions gs where gs.id = p_game;

  return case p_step
    when 'pack' then exists (
      select 1 from public.game_players gp
      join public.roles r on r.key = gp.role_key
      where gp.game_id = p_game and gp.is_alive and r.faction = 'werewolf'
    )
    when 'white_wolf' then
      public.night_has_living_role(p_game, 'white_wolf')
      and public.night_mode_allows(p_rules ->> 'white_wolf_night_mode', v_night)
    when 'seer' then public.night_has_living_role(p_game, 'seer')
    when 'guardian' then public.night_has_living_role(p_game, 'guardian')
    when 'alchemist' then public.night_has_living_role(p_game, 'alchemist')
    when 'hunter' then
      coalesce((p_rules ->> 'hunter_night_action')::boolean, false)
      and public.night_has_living_role(p_game, 'hunter')
    when 'assassin' then public.night_has_living_role(p_game, 'assassin')
    else exists (
      select 1 from public.game_players gp
      where gp.game_id = p_game and gp.is_alive and gp.role_key = p_step
    )
  end;
end;
$$;

create or replace function public.night_mark_done(p_game uuid, p_step text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.game_sessions
  set night_flags = coalesce(night_flags, '{}'::jsonb)
                    || jsonb_build_object(p_step || '_done', night_number)
  where id = p_game;
end;
$$;

create or replace function public.night_call_plan(p_game uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_game public.game_sessions;
  v_rules jsonb;
  v_steps text[] := '{}';
  v_step text;
begin
  select * into v_game from public.game_sessions where id = p_game;
  if not found then
    return '{}';
  end if;
  v_rules := public.night_rules(p_game);

  if v_game.night_number = 1 then
    for v_step in
      select jsonb_array_elements_text(coalesce(v_rules -> 'first_night_order',
        public.night_rules_defaults() -> 'first_night_order'))
    loop
      if public.night_first_step_active(p_game, v_step, v_rules) then
        v_steps := array_append(v_steps, v_step);
      end if;
    end loop;
  end if;

  for v_step in
    select jsonb_array_elements_text(coalesce(v_rules -> 'order',
      public.night_rules_defaults() -> 'order'))
  loop
    if public.night_call_active(p_game, v_step, v_rules) then
      v_steps := array_append(v_steps, v_step);
    end if;
  end loop;

  return v_steps;
end;
$$;

create or replace function public.night_call_label(p_step text)
returns text
language sql
immutable
as $$
  select case p_step
    when 'thief' then 'The Thief stirs'
    when 'cupid' then 'Cupid draws the bow'
    when 'lovers' then 'The lovers wake'
    when 'wild_child' then 'The Wild Child chooses'
    when 'twin_brothers' then 'The twins wake'
    when 'three_brothers' then 'The three brothers wake'
    when 'pack' then 'The wolves are called'
    when 'white_wolf' then 'The White Wolf is called'
    when 'seer' then 'The Seer is called'
    when 'guardian' then 'The Guardian is called'
    when 'alchemist' then 'The Alchemist is called'
    when 'hunter' then 'The Hunter is called'
    when 'assassin' then 'A lone blade is called'
  end;
$$;

-- Living souls belonging to one call. Passive calls return no rows.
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
      when 'thief' then r.key = 'thief'
      when 'cupid' then r.key = 'cupid'
      when 'lovers' then false
      when 'wild_child' then r.key = 'wild_child'
      when 'twin_brothers' then r.key = 'twin_brothers'
      when 'three_brothers' then r.key = 'three_brothers'
      when 'pack' then r.faction = 'werewolf'
      when 'white_wolf' then r.key = 'white_wolf'
      when 'seer' then r.key = 'seer'
      when 'guardian' then r.key = 'guardian'
      when 'alchemist' then r.key = 'alchemist'
      when 'hunter' then r.key = 'hunter'
      when 'assassin' then r.key = 'assassin'
      else r.key = p_step
    end;
$$;

create or replace function public.is_first_night_step(p_step text)
returns boolean
language sql
immutable
as $$
  select p_step in ('thief', 'cupid', 'lovers', 'wild_child', 'twin_brothers', 'three_brothers');
$$;

-- ---------------------------------------------------------------------------
-- Executing the script
-- ---------------------------------------------------------------------------

create or replace function public.night_enter_step(p_game uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_game public.game_sessions;
  v_rules jsonb;
  v_plan text[];
  v_len integer;
  v_step text;
  v_required integer;
  v_submitted integer;
  v_timeout integer;
begin
  select * into v_game from public.game_sessions where id = p_game for update;
  if not found then
    raise exception 'game_not_found';
  end if;
  if v_game.phase <> 'night' then
    return;
  end if;

  v_rules := public.night_rules(p_game);
  v_plan := public.night_call_plan(p_game);
  v_len := coalesce(array_length(v_plan, 1), 0);
  v_timeout := coalesce((v_rules ->> 'action_timeout_seconds')::integer, 0);

  loop
    if v_game.night_step >= v_len then
      update public.game_sessions
      set night_step_deadline = null,
          night_required_count = 0,
          night_submitted_count = 0
      where id = p_game;
      perform public.resolve_night(p_game);
      return;
    end if;

    v_step := v_plan[v_game.night_step + 1];
    select count(*)::integer into v_required
    from public.night_step_users(p_game, v_step);
    v_submitted := public.night_step_submitted(p_game, v_game.night_number, v_step);

    if v_required > 0 and v_submitted >= v_required then
      if public.is_first_night_step(v_step) then
        perform public.night_mark_done(p_game, v_step);
      end if;
      v_game.night_step := v_game.night_step + 1;
      update public.game_sessions
      set night_step = v_game.night_step,
          night_step_deadline = null
      where id = p_game;
      continue;
    end if;

    if v_required = 0 then
      -- Passive call (for example the lovers learning their bond): no one may
      -- act, so the phase completes itself.
      if public.is_first_night_step(v_step) then
        perform public.night_mark_done(p_game, v_step);
      end if;
      v_game.night_step := v_game.night_step + 1;
      update public.game_sessions
      set night_step = v_game.night_step,
          night_step_deadline = null
      where id = p_game;
      continue;
    end if;

    update public.game_sessions
    set night_required_count = v_required,
        night_submitted_count = v_submitted,
        night_step_deadline = case
          when v_timeout > 0 then now() + make_interval(secs => v_timeout)
          else null
        end
    where id = p_game;
    return;
  end loop;
end;
$$;

create or replace function public.night_tick(p_game uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_game public.game_sessions;
  v_plan text[];
  v_step text;
  v_who record;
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
  if v_game.phase <> 'night' or v_game.night_step_deadline is null then
    return;
  end if;
  if now() < v_game.night_step_deadline then
    return;
  end if;

  v_plan := public.night_call_plan(p_game);
  if coalesce(array_length(v_plan, 1), 0) <= v_game.night_step then
    return;
  end if;
  v_step := v_plan[v_game.night_step + 1];

  for v_who in select u.user_id from public.night_step_users(p_game, v_step) u loop
    if not exists (
      select 1 from public.game_actions a
      where a.game_id = p_game and a.night = v_game.night_number
        and a.user_id = v_who.user_id and not a.resolved
    ) then
      insert into public.game_actions (game_id, night, user_id, action, target_user_id)
      values (p_game, v_game.night_number, v_who.user_id, 'skip', null);
    end if;
  end loop;

  if public.is_first_night_step(v_step) then
    perform public.night_mark_done(p_game, v_step);
  end if;

  update public.game_sessions
  set night_step = v_game.night_step + 1,
      night_step_deadline = null
  where id = p_game;

  perform public.night_enter_step(p_game);
end;
$$;

-- ---------------------------------------------------------------------------
-- Action submission (server authority, turn gate, duplicate guard)
-- ---------------------------------------------------------------------------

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
  v_rules jsonb;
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

  -- A timed-out call is skipped by the server clock. The raise aborts this
  -- transaction, so the caller reports the timeout and a follow-up night_tick
  -- performs the skip in its own transaction.
  if v_game.night_step_deadline is not null and now() >= v_game.night_step_deadline then
    raise exception 'turn_timed_out';
  end if;

  select * into v_me from public.game_players where game_id = p_game and user_id = v_uid;
  if not found then
    raise exception 'not_a_player';
  end if;
  if not v_me.is_alive then
    raise exception 'dead_players_cannot_act';
  end if;

  -- A sealed decision is final for this night.
  if exists (
    select 1 from public.game_actions a
    where a.game_id = p_game and a.night = v_game.night_number
      and a.user_id = v_uid and not a.resolved
  ) then
    raise exception 'action_already_submitted';
  end if;

  select * into v_role from public.roles where key = v_me.role_key;
  v_rules := public.night_rules(p_game);

  if p_action not in ('kill', 'override', 'silent_kill', 'inspect', 'protect',
                      'heal', 'poison', 'curse', 'swap', 'skip') then
    raise exception 'invalid_action';
  end if;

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
      if v_step = 'pack' and v_role.faction = 'werewolf' then
        if p_target is null then
          raise exception 'invalid_target';
        end if;
        if v_target_faction = 'werewolf' then
          raise exception 'invalid_target';
        end if;
      elsif v_step = 'white_wolf' and v_role.key = 'white_wolf' then
        if p_target is null then
          raise exception 'invalid_target';
        end if;
      elsif v_step = 'assassin' and v_role.key = 'assassin' then
        if p_target is null then
          raise exception 'invalid_target';
        end if;
      elsif v_step = 'hunter' and v_role.key = 'hunter' then
        if p_target is null then
          raise exception 'invalid_target';
        end if;
      else
        raise exception 'action_not_allowed';
      end if;
    when 'override' then
      if v_role.key <> 'alpha_wolf' or v_me.used_override or v_step <> 'pack' then
        raise exception 'action_not_allowed';
      end if;
      if p_target is null or v_target_faction = 'werewolf' then
        raise exception 'invalid_target';
      end if;
    when 'silent_kill' then
      if v_role.key <> 'wolf_assassin' or v_me.used_silent_kill or v_step <> 'pack' then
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
      if not coalesce((v_rules ->> 'guardian_allow_repeat')::boolean, false)
         and p_target = v_me.guardian_last_target then
        raise exception 'guardian_repeat';
      end if;
    when 'heal' then
      if v_role.key <> 'alchemist' or v_me.used_heal then
        raise exception 'action_not_allowed';
      end if;
      if p_target is null then
        raise exception 'invalid_target';
      end if;
      if p_target = v_uid and not coalesce((v_rules ->> 'witch_self_heal')::boolean, true) then
        raise exception 'invalid_target';
      end if;
      if coalesce((v_rules ->> 'witch_one_potion_per_night')::boolean, true) then
        select a.action into v_other
        from public.game_actions a
        where a.game_id = p_game and a.night = v_game.night_number
          and a.user_id = v_uid and a.action = 'poison';
        if found then
          raise exception 'one_potion_per_night';
        end if;
      end if;
    when 'poison' then
      if v_role.key <> 'alchemist' or v_me.used_poison then
        raise exception 'action_not_allowed';
      end if;
      if p_target is null or p_target = v_uid then
        raise exception 'invalid_target';
      end if;
      if coalesce((v_rules ->> 'witch_one_potion_per_night')::boolean, true) then
        select a.action into v_other
        from public.game_actions a
        where a.game_id = p_game and a.night = v_game.night_number
          and a.user_id = v_uid and a.action = 'heal';
        if found then
          raise exception 'one_potion_per_night';
        end if;
      end if;
    when 'curse' then
      if v_role.key <> 'corrupted_wolf' or v_step <> 'pack' then
        raise exception 'action_not_allowed';
      end if;
      if p_target is null then
        raise exception 'invalid_target';
      end if;
    when 'swap' then
      if v_role.key <> 'thief' then
        raise exception 'action_not_allowed';
      end if;
      if p_target is null or p_target = v_uid then
        raise exception 'invalid_target';
      end if;
    when 'skip' then
      null;
  end case;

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
    if public.is_first_night_step(v_step) then
      perform public.night_mark_done(p_game, v_step);
    end if;
    update public.game_sessions
    set night_step = v_game.night_step + 1,
        night_step_deadline = null
    where id = p_game;
    perform public.night_enter_step(p_game);
  end if;
end;
$$;

-- Cupid needs two targets, so the pairing has its own validated entry point.
create or replace function public.submit_cupid_pair(
  p_game uuid,
  p_first uuid,
  p_second uuid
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
  v_plan text[];
  v_step text;
  v_first_name text;
  v_second_name text;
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
  if not found or not v_me.is_alive then
    raise exception 'dead_players_cannot_act';
  end if;
  if v_me.role_key <> 'cupid' then
    raise exception 'action_not_allowed';
  end if;
  if exists (
    select 1 from public.game_actions a
    where a.game_id = p_game and a.night = v_game.night_number
      and a.user_id = v_uid and not a.resolved
  ) then
    raise exception 'action_already_submitted';
  end if;

  v_plan := public.night_call_plan(p_game);
  if coalesce(array_length(v_plan, 1), 0) <= v_game.night_step then
    raise exception 'not_night_phase';
  end if;
  v_step := v_plan[v_game.night_step + 1];
  if v_step <> 'cupid' or not exists (
    select 1 from public.night_step_users(p_game, 'cupid') u where u.user_id = v_uid
  ) then
    raise exception 'not_your_turn';
  end if;

  if p_first is null or p_second is null or p_first = p_second then
    raise exception 'invalid_target';
  end if;
  if not exists (
    select 1 from public.game_players gp
    where gp.game_id = p_game and gp.user_id = p_first and gp.is_alive
  ) or not exists (
    select 1 from public.game_players gp
    where gp.game_id = p_game and gp.user_id = p_second and gp.is_alive
  ) then
    raise exception 'invalid_target';
  end if;

  insert into public.game_actions
    (game_id, night, user_id, action, target_user_id, second_target_user_id)
  values (p_game, v_game.night_number, v_uid, 'pair', p_first, p_second);

  update public.game_players set lover_id = p_second
  where game_id = p_game and user_id = p_first;
  update public.game_players set lover_id = p_first
  where game_id = p_game and user_id = p_second;

  select coalesce(p.username, gp.bot_name) into v_first_name
  from public.game_players gp
  left join public.profiles p on p.id = gp.user_id
  where gp.game_id = p_game and gp.user_id = p_first;
  select coalesce(p.username, gp.bot_name) into v_second_name
  from public.game_players gp
  left join public.profiles p on p.id = gp.user_id
  where gp.game_id = p_game and gp.user_id = p_second;

  insert into public.game_reports (game_id, night, user_id, kind, title, body)
  values (p_game, v_game.night_number, p_first, 'bond', 'Cupid''s bond',
    'You are bound to ' || v_second_name || '. If one of you falls, the other follows.');
  insert into public.game_reports (game_id, night, user_id, kind, title, body)
  values (p_game, v_game.night_number, p_second, 'bond', 'Cupid''s bond',
    'You are bound to ' || v_first_name || '. If one of you falls, the other follows.');
  insert into public.game_reports (game_id, night, user_id, kind, title, body)
  values (p_game, v_game.night_number, v_uid, 'bond', 'The arrow flies',
    v_first_name || ' and ' || v_second_name || ' are now lovers.');

  perform public.night_mark_done(p_game, 'cupid');

  select count(*)::integer into v_required
  from public.night_step_users(p_game, v_step);
  v_submitted := public.night_step_submitted(p_game, v_game.night_number, v_step);

  update public.game_sessions
  set night_step = v_game.night_step + 1,
      night_required_count = v_required,
      night_submitted_count = v_submitted,
      night_step_deadline = null
  where id = p_game;

  perform public.night_enter_step(p_game);
end;
$$;

-- ---------------------------------------------------------------------------
-- Deterministic resolution engine
--
-- Resolution order is fixed by the ruleset, independent of the calling order:
--   information (seer) -> bond -> protection -> healing -> bites (pack, white
--   wolf, assassin) -> hunter strike -> silent blade -> poison -> curse ->
--   lover consequences -> thief exchange.
-- Ward/draught block only the configured bite sources; blades and poison are
-- lethal unless the host explicitly adds them to protection_blocks.
-- ---------------------------------------------------------------------------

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

  -- Pack plurality vote; the tie rule is configuration, not query order.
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

-- First-night setup adds new action verbs; extend the table contract.
alter table public.game_actions
  drop constraint if exists game_actions_action_check;
alter table public.game_actions
  add constraint game_actions_action_check
  check (action in (
    'kill', 'override', 'silent_kill', 'inspect', 'protect', 'heal', 'poison',
    'curse', 'swap', 'pair', 'skip'
  ));

-- ---------------------------------------------------------------------------
-- Day resolution: execution, jester, hunter, lover consequences
-- ---------------------------------------------------------------------------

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
  v_extra jsonb := '[]'::jsonb;
  v_partner uuid;
  v_partner_json jsonb;
  v_summary jsonb;
  v_seq integer;
  v_lovers boolean;
begin
  select * into v_game from public.game_sessions where id = p_game for update;
  if not found then
    raise exception 'game_not_found';
  end if;
  if v_game.phase <> 'day' then
    return;
  end if;
  v_day := v_game.day_number;
  v_lovers := coalesce(
    (public.night_rules(p_game) ->> 'lovers_die_together')::boolean, true);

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

  if v_target is not null then
    v_summary := jsonb_build_object(
      'day', v_day, 'executed', v_exec_json, 'tied', v_tied,
      'extra_deaths', v_extra);
  else
    v_summary := jsonb_build_object(
      'day', v_day, 'executed', null, 'tied', v_tied,
      'extra_deaths', v_extra);
  end if;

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

-- ---------------------------------------------------------------------------
-- Host configuration of the ruleset
-- ---------------------------------------------------------------------------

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
  v_night jsonb;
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
    if p_settings ? 'night_rules' and not public.night_rules_valid(p_settings->'night_rules') then
      raise exception 'invalid_settings';
    end if;
  end if;

  perform public.validate_deck_roles(coalesce(p_custom_deck, '{}'));

  v_night := public.night_rules_defaults()
             || coalesce(p_settings->'night_rules', '{}'::jsonb);

  update public.rooms
  set deck_mode = p_deck_mode,
      custom_deck = coalesce(p_custom_deck, '{}'),
      settings = jsonb_build_object(
        'reveal_on_death', coalesce((p_settings->>'reveal_on_death')::boolean, true),
        'allow_abstain', coalesce((p_settings->>'allow_abstain')::boolean, true),
        'night_rules', v_night
      )
  where id = p_room;
end;
$$;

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
    'allow_abstain', coalesce((v_room.settings->>'allow_abstain')::boolean, true),
    'night_rules', public.night_rules_defaults() || coalesce(v_room.settings->'night_rules', '{}'::jsonb)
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

-- ---------------------------------------------------------------------------
-- Night openers: clear the call cursor, keep match flags
-- ---------------------------------------------------------------------------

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
      night_step_deadline = null
  where id = p_game;

  select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
  insert into public.game_events (game_id, seq, event_type, payload)
  values (p_game, v_seq, 'night_fell', jsonb_build_object('night', v_night));

  perform public.night_enter_step(p_game);
end;
$$;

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
        night_submitted_count = 0,
        night_step_deadline = null
    where id = p_game;

    select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
    insert into public.game_events (game_id, seq, event_type, payload)
    values (p_game, v_seq, 'night_fell', jsonb_build_object('night', 1));

    perform public.night_enter_step(p_game);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Practice bots follow the same script, including first-night setup
-- ---------------------------------------------------------------------------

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
  v_rules jsonb;
  v_target uuid;
  v_first uuid;
  v_second uuid;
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
    v_rules := public.night_rules(p_game);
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
      elsif v_bot.role_key = 'hunter' then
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
          and (coalesce((v_rules ->> 'guardian_allow_repeat')::boolean, false)
               or gp.user_id is distinct from v_bot.guardian_last_target)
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
      elsif v_bot.role_key = 'thief' then
        select gp.user_id into v_target
        from public.game_players gp
        where gp.game_id = p_game and gp.is_alive and gp.user_id <> v_bot.user_id
        order by gen_random_uuid() limit 1;
        insert into public.game_actions (game_id, night, user_id, action, target_user_id)
        values (p_game, v_game.night_number, v_bot.user_id,
                case when v_target is null then 'skip' else 'swap' end, v_target);
      elsif v_bot.role_key = 'cupid' then
        select gp.user_id into v_first
        from public.game_players gp
        where gp.game_id = p_game and gp.is_alive and gp.user_id <> v_bot.user_id
        order by gen_random_uuid() limit 1;
        select gp.user_id into v_second
        from public.game_players gp
        where gp.game_id = p_game and gp.is_alive
          and gp.user_id not in (v_bot.user_id, coalesce(v_first, v_bot.user_id))
        order by gen_random_uuid() limit 1;

        if v_first is null or v_second is null then
          insert into public.game_actions (game_id, night, user_id, action, target_user_id)
          values (p_game, v_game.night_number, v_bot.user_id, 'skip', null);
        else
          insert into public.game_actions
            (game_id, night, user_id, action, target_user_id, second_target_user_id)
          values (p_game, v_game.night_number, v_bot.user_id, 'pair', v_first, v_second);

          update public.game_players set lover_id = v_second
          where game_id = p_game and user_id = v_first;
          update public.game_players set lover_id = v_first
          where game_id = p_game and user_id = v_second;

          insert into public.game_reports (game_id, night, user_id, kind, title, body)
          select p_game, v_game.night_number, gp.user_id, 'bond', 'Cupid''s bond',
                 'You are bound to ' ||
                 (select coalesce(p.username, other.bot_name)
                  from public.game_players other
                  left join public.profiles p on p.id = other.user_id
                  where other.game_id = p_game
                    and other.user_id = case when gp.user_id = v_first then v_second else v_first end) ||
                 '. If one of you falls, the other follows.'
          from public.game_players gp
          where gp.game_id = p_game and gp.user_id in (v_first, v_second);

          perform public.night_mark_done(p_game, 'cupid');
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
      if public.is_first_night_step(v_step) then
        perform public.night_mark_done(p_game, v_step);
      end if;
      update public.game_sessions
      set night_step = v_game.night_step + 1,
          night_required_count = v_required,
          night_submitted_count = v_submitted,
          night_step_deadline = null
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

-- ---------------------------------------------------------------------------
-- Player-scoped state: same contract plus stage/deadline/bond/ruleset
-- ---------------------------------------------------------------------------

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
  v_rules jsonb;
  v_timeout integer := 0;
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
revoke all on function public.night_tick(uuid) from public, anon;
revoke all on function public.submit_cupid_pair(uuid, uuid, uuid) from public, anon;
revoke all on function public.submit_night_action(uuid, text, uuid) from public, anon;
revoke all on function public.resolve_night(uuid) from public, anon;
revoke all on function public.resolve_day(uuid) from public, anon;
revoke all on function public.night_enter_step(uuid) from public, anon;
revoke all on function public.night_mark_done(uuid, text) from public, anon;
revoke all on function public.night_call_plan(uuid) from public, anon;
revoke all on function public.night_step_users(uuid, text) from public, anon;
revoke all on function public.night_step_submitted(uuid, integer, text) from public, anon;
revoke all on function public.night_rules(uuid) from public, anon;
revoke all on function public.night_rules_defaults() from public, anon;
revoke all on function public.night_rules_valid(jsonb) from public, anon;
revoke all on function public.night_role_catalog() from public, anon;
revoke all on function public.start_next_night(uuid) from public, anon;
revoke all on function public.begin_next_night(uuid) from public, anon;
revoke all on function public.confirm_role(uuid) from public, anon;
revoke all on function public.start_game(uuid) from public, anon;
revoke all on function public.update_room_settings(uuid, text, text[], jsonb) from public, anon;

grant execute on function public.practice_step(uuid) to authenticated;
grant execute on function public.get_game_state(text) to authenticated;
grant execute on function public.night_tick(uuid) to authenticated;
grant execute on function public.submit_cupid_pair(uuid, uuid, uuid) to authenticated;
grant execute on function public.submit_night_action(uuid, text, uuid) to authenticated;
grant execute on function public.begin_next_night(uuid) to authenticated;
grant execute on function public.confirm_role(uuid) to authenticated;
grant execute on function public.start_game(uuid) to authenticated;
grant execute on function public.update_room_settings(uuid, text, text[], jsonb) to authenticated;
