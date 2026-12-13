-- NIGHTFALL Phase 3: role registry mirror, game sessions, deterministic GM, secret role assignment
create table public.roles (
  key text primary key,
  name text not null,
  faction text not null check (faction in ('village', 'werewolf', 'neutral', 'independent')),
  category text not null,
  night_priority integer not null default 0 check (night_priority between 0 and 9),
  is_unique boolean not null default true,
  deck_eligible boolean not null default true,
  sees_pack boolean not null default false
);

insert into public.roles (key, name, faction, category, night_priority, is_unique, deck_eligible, sees_pack) values
  -- Village
  ('villager',        'Villager',        'village',     'common',        0, false, true,  false),
  ('seer',            'Seer',            'village',     'investigation', 3, true,  true,  false),
  ('guardian',        'Guardian',        'village',     'protection',    2, true,  true,  false),
  ('alchemist',       'Alchemist',       'village',     'support',       5, true,  true,  false),
  ('hunter',          'Hunter',          'village',     'killing',       0, true,  true,  false),
  ('medium',          'Medium',          'village',     'investigation', 6, true,  true,  false),
  ('investigator',    'Investigator',    'village',     'investigation', 3, true,  true,  false),
  ('mayor',           'Mayor',           'village',     'social',        0, true,  true,  false),
  ('bodyguard',       'Bodyguard',       'village',     'protection',    2, true,  true,  false),
  ('tracker',         'Tracker',         'village',     'investigation', 3, true,  true,  false),
  ('oracle',          'Oracle',          'village',     'investigation', 3, true,  true,  false),
  ('detective',       'Detective',       'village',     'investigation', 3, true,  true,  false),
  ('herbalist',       'Herbalist',       'village',     'protection',    2, true,  true,  false),
  ('trapper',         'Trapper',         'village',     'protection',    2, true,  true,  false),
  ('watcher',         'Watcher',         'village',     'investigation', 3, true,  true,  false),
  ('judge',           'Judge',           'village',     'social',        0, true,  true,  false),
  -- Werewolf
  ('werewolf',        'Werewolf',        'werewolf',    'killing',       4, false, true,  true),
  ('alpha_wolf',      'Alpha Werewolf',  'werewolf',    'killing',       4, true,  true,  true),
  ('shadow_wolf',     'Shadow Wolf',     'werewolf',    'killing',       4, true,  true,  true),
  ('corrupted_wolf',  'Corrupted Wolf',  'werewolf',    'killing',       4, true,  true,  true),
  ('black_wolf',      'Black Wolf',      'werewolf',    'conversion',    4, true,  true,  true),
  ('wolf_shaman',     'Wolf Shaman',     'werewolf',    'conversion',    4, true,  true,  true),
  ('wolf_assassin',   'Wolf Assassin',   'werewolf',    'killing',       4, true,  true,  true),
  -- Neutral
  ('jester',          'Jester',          'neutral',     'social',        0, true,  true,  false),
  ('survivor',        'Survivor',        'neutral',     'survival',      0, true,  true,  false),
  ('cupid',           'Cupid',           'neutral',     'support',       1, true,  true,  false),
  ('thief',           'Thief',           'neutral',     'utility',       0, true,  true,  false),
  ('plague_bringer',  'Plague Bringer',  'neutral',     'killing',       5, true,  true,  false),
  ('doppelganger',    'Doppelganger',    'neutral',     'utility',       0, true,  true,  false),
  -- Independent
  ('white_wolf',      'White Wolf',      'independent', 'killing',       4, true,  true,  true),
  ('assassin',        'Assassin',        'independent', 'killing',       5, true,  true,  false),
  ('dictator',        'Dictator',        'independent', 'social',        0, true,  true,  false),
  ('cult_leader',     'Cult Leader',     'independent', 'conversion',    5, true,  true,  false),
  ('executioner',     'Executioner',     'independent', 'social',        0, true,  true,  false);

create table public.game_sessions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  status text not null default 'role_reveal' check (status in ('role_reveal', 'active', 'ended')),
  phase text not null default 'role_reveal' check (phase in ('role_reveal', 'night', 'day', 'ended')),
  night_number integer not null default 0,
  day_number integer not null default 0,
  confirmed_count integer not null default 0,
  total_players integer not null check (total_players >= 4),
  winner_faction text,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index game_sessions_one_active_per_room
  on public.game_sessions (room_id)
  where status <> 'ended';

create table public.game_players (
  game_id uuid not null references public.game_sessions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role_key text not null references public.roles (key),
  seat integer not null,
  is_alive boolean not null default true,
  is_role_confirmed boolean not null default false,
  died_at_phase text,
  died_at_round integer,
  primary key (game_id, user_id),
  unique (game_id, seat)
);

create table public.game_events (
  id bigserial primary key,
  game_id uuid not null references public.game_sessions (id) on delete cascade,
  seq integer not null,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (game_id, seq)
);

create trigger game_sessions_set_updated_at
  before update on public.game_sessions
  for each row
  execute function public.set_updated_at();

-- RLS: roles are read-only metadata. Session/state reads are restricted to participants.
alter table public.roles enable row level security;
alter table public.game_sessions enable row level security;
alter table public.game_players enable row level security;
alter table public.game_events enable row level security;

create policy "Roles are readable by players"
  on public.roles for select
  to authenticated
  using (true);

create policy "Participants can read their game"
  on public.game_sessions for select
  to authenticated
  using (
    exists (
      select 1 from public.game_players gp
      where gp.game_id = public.game_sessions.id and gp.user_id = auth.uid()
    )
  );

-- A row on game_players holds a secret role. Each player reads only their own row.
create policy "Players read only their own seat"
  on public.game_players for select
  to authenticated
  using (user_id = auth.uid());

create policy "Participants can read game events"
  on public.game_events for select
  to authenticated
  using (
    exists (
      select 1 from public.game_players gp
      where gp.game_id = public.game_events.game_id and gp.user_id = auth.uid()
    )
  );

revoke insert, update, delete on public.roles from anon, authenticated;
revoke insert, update, delete on public.game_sessions from anon, authenticated;
revoke insert, update, delete on public.game_players from anon, authenticated;
revoke insert, update, delete on public.game_events from anon, authenticated;

grant select on public.roles to authenticated;
grant select on public.game_sessions to authenticated;
grant select on public.game_players to authenticated;
grant select on public.game_events to authenticated;

-- Deterministic default deck: wolf count grows with table size, unique village roles
-- unlock at fixed thresholds, remaining seats are filled with Villagers.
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
  if p_players >= 10 then v_deck := array_append(v_deck, 'mayor'); end if;
  if p_players >= 12 then v_deck := array_append(v_deck, 'medium'); end if;
  if p_players >= 10 then v_deck := array_append(v_deck, 'jester'); end if;

  while array_length(v_deck, 1) < p_players loop
    v_deck := array_append(v_deck, 'villager');
  end loop;

  return v_deck;
end;
$$;

-- Server-side assignment: host starts the match, engine shuffles seats and roles
-- with the database RNG. Role rows never leave the server except to their owner.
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

  v_deck := public.default_role_deck(v_count);

  insert into public.game_sessions (room_id, total_players)
  values (p_room, v_count)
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
  values (v_game.id, 1, 'game_started', jsonb_build_object('players', v_count));

  return query select v_game.id, v_room.code;
end;
$$;

-- Role reveal gate: once every living player confirms, night 1 begins.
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
    set status = 'active', phase = 'night', night_number = 1
    where id = p_game;

    select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
    insert into public.game_events (game_id, seq, event_type, payload)
    values (p_game, v_seq, 'night_fell', jsonb_build_object('night', 1));
  end if;
end;
$$;

-- Player-scoped projection: public roster + the caller's own secret role.
-- Wolf pack rosters are only included for roles that see the pack.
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
      'is_confirmed', v_me.is_role_confirmed
    );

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
        and (r.faction = 'werewolf' or r.key = 'white_wolf');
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
    'pack', v_pack
  );
end;
$$;

revoke all on function public.default_role_deck(integer) from public;
revoke all on function public.start_game(uuid) from public;
revoke all on function public.confirm_role(uuid) from public;
revoke all on function public.get_game_state(text) from public;

grant execute on function public.default_role_deck(integer) to authenticated;
grant execute on function public.start_game(uuid) to authenticated;
grant execute on function public.confirm_role(uuid) to authenticated;
grant execute on function public.get_game_state(text) to authenticated;

-- Realtime streams for phase/confirmation updates (RLS filters per subscriber)
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_sessions'
  ) then
    alter publication supabase_realtime add table public.game_sessions;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_events'
  ) then
    alter publication supabase_realtime add table public.game_events;
  end if;
end;
$$;
