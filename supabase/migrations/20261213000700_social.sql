-- NIGHTFALL Phase 7: friends/social graph and in-game chat
--
-- Friendships are a single row per pair (pending or accepted). All writes go
-- through security-definer RPCs; clients can only read rows involving them.
-- Game chat has two channels: the public table (day only, living players) and
-- the werewolf pack (night only, living wolves write; pack-seers read).

create table public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users (id) on delete cascade,
  addressee_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  check (requester_id <> addressee_id)
);

create unique index friendships_pair_key
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index friendships_requester_idx on public.friendships (requester_id);
create index friendships_addressee_idx on public.friendships (addressee_id);

alter table public.friendships enable row level security;

create policy "Players see their own friendships"
  on public.friendships for select
  to authenticated
  using (requester_id = auth.uid() or addressee_id = auth.uid());

revoke insert, update, delete on public.friendships from anon, authenticated;
grant select on public.friendships to authenticated;

create or replace function public.send_friend_request(p_target uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.friendships;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if p_target is null or not exists (select 1 from public.profiles p where p.id = p_target) then
    raise exception 'player_not_found';
  end if;
  if p_target = v_uid then
    raise exception 'cannot_add_self';
  end if;

  select * into v_existing
  from public.friendships f
  where least(f.requester_id, f.addressee_id) = least(v_uid, p_target)
    and greatest(f.requester_id, f.addressee_id) = greatest(v_uid, p_target)
  for update;

  if found then
    if v_existing.status = 'accepted' then
      raise exception 'already_friends';
    end if;
    if v_existing.requester_id = v_uid then
      raise exception 'request_exists';
    end if;
    -- They already asked us: accepting is the natural response.
    update public.friendships
    set status = 'accepted', responded_at = now()
    where id = v_existing.id;
    return;
  end if;

  begin
    insert into public.friendships (requester_id, addressee_id)
    values (v_uid, p_target);
  exception when unique_violation then
    raise exception 'request_exists';
  end;
end;
$$;

create or replace function public.respond_friend_request(p_request uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.friendships;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_row from public.friendships where id = p_request for update;
  if not found then
    raise exception 'request_not_found';
  end if;
  if v_row.addressee_id <> v_uid then
    raise exception 'not_addressee';
  end if;
  if v_row.status <> 'pending' then
    raise exception 'request_not_found';
  end if;

  if p_accept then
    update public.friendships
    set status = 'accepted', responded_at = now()
    where id = p_request;
  else
    delete from public.friendships where id = p_request;
  end if;
end;
$$;

create or replace function public.cancel_friend_request(p_request uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.friendships;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_row from public.friendships where id = p_request for update;
  if not found then
    raise exception 'request_not_found';
  end if;
  if v_row.requester_id <> v_uid or v_row.status <> 'pending' then
    raise exception 'request_not_found';
  end if;

  delete from public.friendships where id = p_request;
end;
$$;

create or replace function public.remove_friend(p_friend uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  delete from public.friendships f
  where f.status = 'accepted'
    and least(f.requester_id, f.addressee_id) = least(v_uid, p_friend)
    and greatest(f.requester_id, f.addressee_id) = greatest(v_uid, p_friend);

  if not found then
    raise exception 'not_friends';
  end if;
end;
$$;

create or replace function public.list_friends()
returns table (
  user_id uuid,
  username text,
  avatar_url text,
  level integer,
  friends_since timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end,
    p.username,
    p.avatar_url,
    p.level,
    f.responded_at
  from public.friendships f
  join public.profiles p
    on p.id = case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end
  where f.status = 'accepted'
    and auth.uid() in (f.requester_id, f.addressee_id)
  order by p.username;
$$;

create or replace function public.list_friend_requests()
returns table (
  id uuid,
  direction text,
  other_id uuid,
  username text,
  avatar_url text,
  level integer,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    f.id,
    case when f.requester_id = auth.uid() then 'outgoing' else 'incoming' end,
    case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end,
    p.username,
    p.avatar_url,
    p.level,
    f.created_at
  from public.friendships f
  join public.profiles p
    on p.id = case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end
  where f.status = 'pending'
    and auth.uid() in (f.requester_id, f.addressee_id)
  order by f.created_at desc;
$$;

create or replace function public.search_players(p_query text)
returns table (
  user_id uuid,
  username text,
  avatar_url text,
  level integer,
  relation text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id,
    p.username,
    p.avatar_url,
    p.level,
    case
      when f.status = 'accepted' then 'friend'
      when f.status = 'pending' and f.requester_id = auth.uid() then 'outgoing'
      when f.status = 'pending' and f.addressee_id = auth.uid() then 'incoming'
      else 'none'
    end
  from public.profiles p
  left join public.friendships f
    on least(f.requester_id, f.addressee_id) = least(auth.uid(), p.id)
   and greatest(f.requester_id, f.addressee_id) = greatest(auth.uid(), p.id)
  where auth.uid() is not null
    and p.id <> auth.uid()
    and char_length(trim(coalesce(p_query, ''))) >= 2
    and p.username ilike '%' || trim(p_query) || '%'
  order by p.username
  limit 10;
$$;

revoke all on function public.send_friend_request(uuid) from public;
revoke all on function public.respond_friend_request(uuid, boolean) from public;
revoke all on function public.cancel_friend_request(uuid) from public;
revoke all on function public.remove_friend(uuid) from public;
revoke all on function public.list_friends() from public;
revoke all on function public.list_friend_requests() from public;
revoke all on function public.search_players(text) from public;

grant execute on function public.send_friend_request(uuid) to authenticated;
grant execute on function public.respond_friend_request(uuid, boolean) to authenticated;
grant execute on function public.cancel_friend_request(uuid) to authenticated;
grant execute on function public.remove_friend(uuid) to authenticated;
grant execute on function public.list_friends() to authenticated;
grant execute on function public.list_friend_requests() to authenticated;
grant execute on function public.search_players(text) to authenticated;

-- ── Game chat ─────────────────────────────────────────────

create table public.game_messages (
  id bigserial primary key,
  game_id uuid not null references public.game_sessions (id) on delete cascade,
  scope text not null check (scope in ('table', 'pack')),
  sender_id uuid not null references auth.users (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);

create index game_messages_game_scope_idx on public.game_messages (game_id, scope, id);

alter table public.game_messages enable row level security;

create or replace function public.is_game_participant(p_game uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.game_players gp
    where gp.game_id = p_game and gp.user_id = auth.uid()
  );
$$;

create or replace function public.can_read_pack_chat(p_game uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.game_players gp
    join public.roles r on r.key = gp.role_key
    where gp.game_id = p_game
      and gp.user_id = auth.uid()
      and (r.faction = 'werewolf' or r.sees_pack)
  );
$$;

create or replace function public.can_read_game_chat(p_game uuid, p_scope text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    (p_scope = 'table' and public.is_game_participant(p_game))
    or (p_scope = 'pack' and public.can_read_pack_chat(p_game));
$$;

create policy "Participants read table chat; the pack reads pack chat"
  on public.game_messages for select
  to authenticated
  using (public.can_read_game_chat(game_id, scope));

revoke insert, update, delete on public.game_messages from anon, authenticated;
grant select on public.game_messages to authenticated;

create or replace function public.send_game_message(p_game uuid, p_scope text, p_body text)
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
  v_body text;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  v_body := trim(coalesce(p_body, ''));
  if char_length(v_body) < 1 or char_length(v_body) > 500 then
    raise exception 'invalid_message';
  end if;
  if p_scope not in ('table', 'pack') then
    raise exception 'invalid_scope';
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
  if not v_me.is_alive then
    raise exception 'dead_cannot_speak';
  end if;

  if p_scope = 'table' then
    if v_game.phase <> 'day' then
      raise exception 'chat_closed';
    end if;
  else
    select * into v_role from public.roles where key = v_me.role_key;
    if v_game.phase <> 'night' then
      raise exception 'chat_closed';
    end if;
    if v_role.faction <> 'werewolf' then
      raise exception 'pack_only';
    end if;
  end if;

  if exists (
    select 1 from public.game_messages m
    where m.game_id = p_game
      and m.sender_id = v_uid
      and m.created_at > now() - interval '1 second'
  ) then
    raise exception 'message_flood';
  end if;

  insert into public.game_messages (game_id, scope, sender_id, body)
  values (p_game, p_scope, v_uid, v_body);
end;
$$;

revoke all on function public.send_game_message(uuid, text, text) from public;
grant execute on function public.send_game_message(uuid, text, text) to authenticated;

revoke all on function public.is_game_participant(uuid) from public;
revoke all on function public.can_read_pack_chat(uuid) from public;
revoke all on function public.can_read_game_chat(uuid, text) from public;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_messages'
  ) then
    alter publication supabase_realtime add table public.game_messages;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'friendships'
  ) then
    alter publication supabase_realtime add table public.friendships;
  end if;
end $$;