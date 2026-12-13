-- NIGHTFALL Phase 2: rooms, membership, lobby RPCs
create extension if not exists pgcrypto with schema extensions;

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (char_length(trim(name)) between 3 and 40),
  host_id uuid not null references auth.users (id) on delete cascade,
  visibility text not null default 'private' check (visibility in ('public', 'private')),
  max_players integer not null default 12 check (max_players between 4 and 24),
  is_locked boolean not null default false,
  status text not null default 'lobby' check (status in ('lobby', 'in_game', 'finished')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index rooms_visibility_status_idx on public.rooms (visibility, status, created_at desc);

-- second FK so PostgREST can embed host profiles
alter table public.rooms
  add constraint rooms_host_profile_fkey
  foreign key (host_id) references public.profiles (id) on delete cascade;

create table public.room_secrets (
  room_id uuid primary key references public.rooms (id) on delete cascade,
  password_hash text not null
);

create table public.room_members (
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  is_ready boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create index room_members_user_idx on public.room_members (user_id);

alter table public.room_members
  add constraint room_members_profile_fkey
  foreign key (user_id) references public.profiles (id) on delete cascade;

create trigger rooms_set_updated_at
  before update on public.rooms
  for each row
  execute function public.set_updated_at();

-- RLS
alter table public.rooms enable row level security;
alter table public.room_secrets enable row level security;
alter table public.room_members enable row level security;

create or replace function public.is_room_member(p_room uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.room_members
    where room_id = p_room and user_id = auth.uid()
  );
$$;

create policy "Visible rooms: public, hosted, or joined"
  on public.rooms for select
  to authenticated
  using (
    visibility = 'public'
    or host_id = auth.uid()
    or public.is_room_member(id)
  );

create policy "Members can see room membership"
  on public.room_members for select
  to authenticated
  using (public.is_room_member(room_id));

-- Clients act through RPCs only.
revoke insert, update, delete on public.rooms from anon, authenticated;
revoke insert, update, delete on public.room_members from anon, authenticated;
revoke all on public.room_secrets from anon, authenticated;

-- lobby queries bypass RLS deliberately (returns public data only)
create or replace function public.list_public_rooms()
returns table (
  id uuid,
  code text,
  name text,
  host_username text,
  max_players integer,
  player_count integer,
  is_locked boolean,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    r.id,
    r.code,
    r.name,
    p.username,
    r.max_players,
    (select count(*)::int from public.room_members m where m.room_id = r.id),
    r.is_locked,
    r.created_at
  from public.rooms r
  left join public.profiles p on p.id = r.host_id
  where r.visibility = 'public' and r.status = 'lobby'
  order by r.created_at desc
  limit 50;
$$;

create or replace function public.generate_room_code()
returns text
language sql
volatile
as $$
  select string_agg(
    substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', floor(random() * 32)::int + 1, 1),
    ''
  )
  from generate_series(1, 6);
$$;

create or replace function public.create_room(
  p_name text,
  p_visibility text default 'private',
  p_max_players integer default 12,
  p_password text default null
)
returns table (room_id uuid, room_code text)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_code text;
  v_room public.rooms;
  v_attempt integer := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if char_length(trim(coalesce(p_name, ''))) < 3 then
    raise exception 'invalid_name';
  end if;
  if p_visibility not in ('public', 'private') then
    raise exception 'invalid_visibility';
  end if;
  if p_max_players < 4 or p_max_players > 24 then
    raise exception 'invalid_max_players';
  end if;

  -- a player can only be in one lobby at a time
  delete from public.room_members m
  using public.rooms r
  where m.room_id = r.id
    and m.user_id = v_uid
    and r.status = 'lobby';

  loop
    v_attempt := v_attempt + 1;
    v_code := public.generate_room_code();
    begin
      insert into public.rooms (code, name, host_id, visibility, max_players)
      values (v_code, trim(p_name), v_uid, p_visibility, p_max_players)
      returning * into v_room;
      exit;
    exception when unique_violation then
      if v_attempt >= 8 then
        raise exception 'code_generation_failed';
      end if;
    end;
  end loop;

  if p_password is not null and length(p_password) > 0 then
    insert into public.room_secrets (room_id, password_hash)
    values (v_room.id, extensions.crypt(p_password, extensions.gen_salt('bf')));
  end if;

  insert into public.room_members (room_id, user_id) values (v_room.id, v_uid);

  return query select v_room.id, v_room.code;
end;
$$;

create or replace function public.join_room(
  p_code text,
  p_password text default null
)
returns table (room_id uuid, room_code text)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.rooms;
  v_count integer;
  v_hash text;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_room
  from public.rooms
  where upper(code) = upper(trim(coalesce(p_code, '')))
  for update;

  if not found then
    raise exception 'room_not_found';
  end if;
  if v_room.status <> 'lobby' then
    raise exception 'room_in_progress';
  end if;
  if exists (
    select 1 from public.room_members m
    where m.room_id = v_room.id and m.user_id = v_uid
  ) then
    return query select v_room.id, v_room.code;
    return;
  end if;
  if v_room.is_locked then
    raise exception 'room_locked';
  end if;

  select s.password_hash into v_hash from public.room_secrets s where s.room_id = v_room.id;
  if v_hash is not null and (
    p_password is null or extensions.crypt(p_password, v_hash) <> v_hash
  ) then
    raise exception 'invalid_password';
  end if;

  select count(*) into v_count from public.room_members m where m.room_id = v_room.id;
  if v_count >= v_room.max_players then
    raise exception 'room_full';
  end if;

  delete from public.room_members m
  using public.rooms r
  where m.room_id = r.id
    and m.user_id = v_uid
    and r.status = 'lobby';

  insert into public.room_members (room_id, user_id) values (v_room.id, v_uid);

  return query select v_room.id, v_room.code;
end;
$$;

create or replace function public.set_ready(p_room uuid, p_ready boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.room_members
  set is_ready = p_ready
  where room_id = p_room and user_id = auth.uid();

  if not found then
    raise exception 'not_a_member';
  end if;
end;
$$;

create or replace function public.leave_room(p_room uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_host uuid;
  v_next uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  delete from public.room_members where room_id = p_room and user_id = v_uid;

  select host_id into v_host from public.rooms where id = p_room;
  if v_host is null then
    return;
  end if;

  if v_host = v_uid then
    select user_id into v_next
    from public.room_members
    where room_id = p_room
    order by joined_at
    limit 1;

    if v_next is null then
      delete from public.rooms where id = p_room;
    else
      update public.rooms set host_id = v_next where id = p_room;
    end if;
  end if;
end;
$$;

create or replace function public.kick_member(p_room uuid, p_member uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_host uuid;
begin
  select host_id into v_host from public.rooms where id = p_room;
  if v_host is null then
    raise exception 'room_not_found';
  end if;
  if v_host <> v_uid then
    raise exception 'not_host';
  end if;
  if p_member = v_uid then
    raise exception 'cannot_kick_self';
  end if;

  delete from public.room_members where room_id = p_room and user_id = p_member;
end;
$$;

create or replace function public.set_room_lock(p_room uuid, p_locked boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_host uuid;
begin
  select host_id into v_host from public.rooms where id = p_room;
  if v_host is null then
    raise exception 'room_not_found';
  end if;
  if v_host <> auth.uid() then
    raise exception 'not_host';
  end if;

  update public.rooms set is_locked = p_locked where id = p_room;
end;
$$;

create or replace function public.close_room(p_room uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_host uuid;
begin
  select host_id into v_host from public.rooms where id = p_room;
  if v_host is null then
    return;
  end if;
  if v_host <> auth.uid() then
    raise exception 'not_host';
  end if;

  delete from public.rooms where id = p_room;
end;
$$;

revoke all on function public.list_public_rooms() from public;
revoke all on function public.generate_room_code() from public;
revoke all on function public.create_room(text, text, integer, text) from public;
revoke all on function public.join_room(text, text) from public;
revoke all on function public.set_ready(uuid, boolean) from public;
revoke all on function public.leave_room(uuid) from public;
revoke all on function public.kick_member(uuid, uuid) from public;
revoke all on function public.set_room_lock(uuid, boolean) from public;
revoke all on function public.close_room(uuid) from public;

grant execute on function public.list_public_rooms() to authenticated;
grant execute on function public.create_room(text, text, integer, text) to authenticated;
grant execute on function public.join_room(text, text) to authenticated;
grant execute on function public.set_ready(uuid, boolean) to authenticated;
grant execute on function public.leave_room(uuid) to authenticated;
grant execute on function public.kick_member(uuid, uuid) to authenticated;
grant execute on function public.set_room_lock(uuid, boolean) to authenticated;
grant execute on function public.close_room(uuid) to authenticated;

-- Realtime streams (RLS still filters rows per subscriber)
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rooms'
  ) then
    alter publication supabase_realtime add table public.rooms;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'room_members'
  ) then
    alter publication supabase_realtime add table public.room_members;
  end if;
end;
$$;

-- Invite links need to resolve private rooms by code (code itself is the secret).
create or replace function public.get_room_by_code(p_code text)
returns table (
  id uuid,
  code text,
  name text,
  host_id uuid,
  visibility text,
  max_players integer,
  is_locked boolean,
  status text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select r.id, r.code, r.name, r.host_id, r.visibility, r.max_players, r.is_locked, r.status, r.created_at
  from public.rooms r
  where upper(r.code) = upper(trim(p_code))
  limit 1;
$$;

revoke all on function public.get_room_by_code(text) from public;
grant execute on function public.get_room_by_code(text) to authenticated;
