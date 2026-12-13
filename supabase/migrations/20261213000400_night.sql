-- NIGHTFALL Phase 4: night actions, deterministic resolution, private reports
alter table public.game_sessions
  add column night_submitted_count integer not null default 0,
  add column night_required_count integer not null default 0,
  add column last_night_summary jsonb not null default '{}'::jsonb,
  add column pending_hunter uuid;

alter table public.game_sessions drop constraint game_sessions_phase_check;
alter table public.game_sessions
  add constraint game_sessions_phase_check
  check (phase in ('role_reveal', 'night', 'day', 'hunter', 'ended'));

alter table public.game_players
  add column used_heal boolean not null default false,
  add column used_poison boolean not null default false,
  add column used_override boolean not null default false,
  add column used_silent_kill boolean not null default false,
  add column used_hunter_shot boolean not null default false,
  add column guardian_last_target uuid,
  add column is_cursed boolean not null default false;

create table public.game_actions (
  game_id uuid not null references public.game_sessions (id) on delete cascade,
  night integer not null,
  user_id uuid not null,
  action text not null check (action in (
    'kill', 'override', 'silent_kill', 'inspect', 'protect', 'heal', 'poison', 'curse', 'skip'
  )),
  target_user_id uuid,
  resolved boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (game_id, night, user_id, action)
);

create table public.game_reports (
  id bigserial primary key,
  game_id uuid not null references public.game_sessions (id) on delete cascade,
  night integer not null,
  user_id uuid not null,
  kind text not null,
  title text not null,
  body text not null,
  created_at timestamptz not null default now()
);

create index game_reports_owner_idx on public.game_reports (game_id, user_id, id desc);

alter table public.game_actions enable row level security;
alter table public.game_reports enable row level security;

-- Actions are write-only through the engine; reports are private to their owner.
create policy "Players read only their own reports"
  on public.game_reports for select
  to authenticated
  using (user_id = auth.uid());

revoke all on public.game_actions from anon, authenticated;
revoke insert, update, delete on public.game_reports from anon, authenticated;
grant select on public.game_reports to authenticated;

-- Living players whose night decision is required before resolution.
create or replace function public.night_required_users(p_game uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
  from public.game_players gp
  join public.roles r on r.key = gp.role_key
  where gp.game_id = p_game
    and gp.is_alive
    and (
      r.faction = 'werewolf'
      or r.key in ('seer', 'guardian', 'white_wolf', 'assassin')
      or (r.key = 'alchemist' and (not gp.used_heal or not gp.used_poison))
    );
$$;

create or replace function public.night_submitted_users(p_game uuid, p_night integer)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(distinct a.user_id)::integer
  from public.game_actions a
  join public.game_players gp on gp.game_id = a.game_id and gp.user_id = a.user_id
  join public.roles r on r.key = gp.role_key
  where a.game_id = p_game
    and a.night = p_night
    and not a.resolved
    and gp.is_alive
    and (
      r.faction = 'werewolf'
      or r.key in ('seer', 'guardian', 'white_wolf', 'assassin')
      or (r.key = 'alchemist' and (not gp.used_heal or not gp.used_poison))
    );
$$;

-- Server-side validation for every night decision. Rows can be replaced until
-- the night resolves; the engine resolves as soon as every required soul acts.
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

  v_required := public.night_required_users(p_game);
  v_submitted := public.night_submitted_users(p_game, v_game.night_number);

  update public.game_sessions
  set night_required_count = v_required, night_submitted_count = v_submitted
  where id = p_game;

  if v_required = 0 or v_submitted >= v_required then
    perform public.resolve_night(p_game);
  end if;
end;
$$;

-- Deterministic resolution in priority order. All reads happen against the
-- locked session; roles are never leaked to clients except through reports.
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
      select p.username,
             case when r.key = 'shadow_wolf' then 'village' else r.faction end
        into v_target_name, v_target_faction
      from public.game_players gp
      join public.profiles p on p.id = gp.user_id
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
      select p.username into v_target_name
      from public.game_players gp join public.profiles p on p.id = gp.user_id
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
      select p.username into v_target_name
      from public.game_players gp join public.profiles p on p.id = gp.user_id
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
      select p.username into v_target_name
      from public.game_players gp join public.profiles p on p.id = gp.user_id
      where gp.game_id = p_game and gp.user_id = v_poison_target;

      insert into public.game_reports (game_id, night, user_id, kind, title, body)
      values (p_game, v_night, v_poison_user, 'support', 'Poison',
        'Your poison found ' || v_target_name || '.');
    end if;
  end if;

  if v_curse_user is not null and not v_curse_cursed then
    select p.username into v_target_name
    from public.game_players gp join public.profiles p on p.id = gp.user_id
    where gp.game_id = p_game and gp.user_id = v_curse_target;

    insert into public.game_reports (game_id, night, user_id, kind, title, body)
    values (p_game, v_night, v_curse_user, 'curse', 'Curse',
      'Your curse settles over ' || v_target_name || '.');

    insert into public.game_reports (game_id, night, user_id, kind, title, body)
    values (p_game, v_night, v_curse_target, 'curse', 'A chill',
      'A cold weight clings to you. Your next ability will fail.');
  end if;

  if v_silent_user is not null and not v_silent_cursed then
    select p.username into v_target_name
    from public.game_players gp join public.profiles p on p.id = gp.user_id
    where gp.game_id = p_game and gp.user_id = v_silent_target;

    insert into public.game_reports (game_id, night, user_id, kind, title, body)
    values (p_game, v_night, v_silent_user, 'attack', 'Silent blade',
      'Your silent blade found ' || v_target_name || '.');
  end if;

  if v_override_user is not null and not v_override_cursed then
    select p.username into v_target_name
    from public.game_players gp join public.profiles p on p.id = gp.user_id
    where gp.game_id = p_game and gp.user_id = v_override_target;

    insert into public.game_reports (game_id, night, user_id, kind, title, body)
    values (p_game, v_night, v_override_user, 'attack', 'Alpha override',
      'You overrode the pack. ' || v_target_name || ' was marked.');
  end if;

  if array_length(v_wolves, 1) > 0 then
    if v_pack_target is not null then
      select p.username into v_target_name
      from public.game_players gp join public.profiles p on p.id = gp.user_id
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
      'username', p.username,
      'role_key', gp.role_key
    ) order by gp.seat), '[]'::jsonb)
    into v_death_json
  from public.game_players gp
  join public.profiles p on p.id = gp.user_id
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

-- Hunter's dying shot: a real extra step between the night and the dawn.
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
  v_death jsonb;
  v_seq integer;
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

  v_summary := coalesce(v_game.last_night_summary, '{}'::jsonb);
  v_summary := jsonb_set(
    v_summary,
    '{deaths}',
    coalesce(v_summary->'deaths', '[]'::jsonb),
    true
  );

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

    v_summary := jsonb_set(
      v_summary,
      '{deaths}',
      coalesce(v_summary->'deaths', '[]'::jsonb) || jsonb_build_array(v_death),
      true
    );

    select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
    insert into public.game_events (game_id, seq, event_type, payload)
    values (p_game, v_seq, 'hunter_shot',
      jsonb_build_object('night', v_game.night_number, 'target', p_target));
  end if;

  update public.game_players set used_hunter_shot = true
  where game_id = p_game and user_id = v_uid;

  update public.game_sessions
  set phase = 'day',
      day_number = v_game.night_number,
      pending_hunter = null,
      last_night_summary = v_summary
  where id = p_game;
end;
$$;

-- Host-driven transition while day voting is still being built: the next night
-- opens after the village has seen the dawn summary.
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
  v_required integer;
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
  v_required := public.night_required_users(p_game);

  update public.game_sessions
  set phase = 'night',
      night_number = v_night,
      night_submitted_count = 0,
      night_required_count = v_required
  where id = p_game;

  select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
  insert into public.game_events (game_id, seq, event_type, payload)
  values (p_game, v_seq, 'night_fell', jsonb_build_object('night', v_night));

  if v_required = 0 then
    perform public.resolve_night(p_game);
  end if;
end;
$$;

-- confirm_role now seeds the night counters and resolves trivial nights.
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
  v_required integer;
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
    v_required := public.night_required_users(p_game);

    update public.game_sessions
    set status = 'active',
        phase = 'night',
        night_number = 1,
        night_required_count = v_required,
        night_submitted_count = 0
    where id = p_game;

    select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
    insert into public.game_events (game_id, seq, event_type, payload)
    values (p_game, v_seq, 'night_fell', jsonb_build_object('night', 1));

    if v_required = 0 then
      perform public.resolve_night(p_game);
    end if;
  end if;
end;
$$;

-- Player-scoped state now includes night progress, personal flags and reports.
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
    'pending_hunter', v_game.pending_hunter
  );
end;
$$;

revoke all on function public.night_required_users(uuid) from public;
revoke all on function public.night_submitted_users(uuid, integer) from public;
revoke all on function public.submit_night_action(uuid, text, uuid) from public;
revoke all on function public.resolve_night(uuid) from public;
revoke all on function public.submit_hunter_shot(uuid, uuid) from public;
revoke all on function public.begin_next_night(uuid) from public;
revoke all on function public.confirm_role(uuid) from public;
revoke all on function public.get_game_state(text) from public;

grant execute on function public.submit_night_action(uuid, text, uuid) to authenticated;
grant execute on function public.submit_hunter_shot(uuid, uuid) to authenticated;
grant execute on function public.begin_next_night(uuid) to authenticated;
grant execute on function public.confirm_role(uuid) to authenticated;
grant execute on function public.get_game_state(text) to authenticated;
