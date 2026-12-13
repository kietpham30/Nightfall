-- NIGHTFALL Phase 8: player progression, sigils and leaderboard
--
-- XP and levels are server-owned: only the engine awards them when a match
-- ends, and direct profile writes are revoked. Players pick a cosmetic sigil
-- from a fixed preset list.

alter table public.profiles
  add column avatar text not null default 'moon'
    check (avatar in ('moon', 'ember', 'frost', 'moss', 'rose', 'gold')),
  add column games_played integer not null default 0 check (games_played >= 0),
  add column games_won integer not null default 0 check (games_won >= 0);

alter table public.game_sessions
  add column progress_awarded boolean not null default false;

-- Progression must never be client-writable. Profiles stay readable so the
-- lobby, friends list and leaderboard can show names.
revoke insert, update, delete on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;

-- Cumulative XP for level L: 50 * L * (L - 1); level 1 starts at 0 XP.
create or replace function public.level_for_xp(p_xp integer)
returns integer
language sql
immutable
as $$
  select greatest(
    1,
    floor((1 + sqrt(1 + greatest(coalesce(p_xp, 0), 0)::numeric / 12.5)) / 2)::integer
  );
$$;

revoke all on function public.level_for_xp(integer) from public, anon;
grant execute on function public.level_for_xp(integer) to authenticated;

create or replace function public.award_game_progress(p_game uuid, p_winner text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_claimed integer;
begin
  update public.game_sessions
  set progress_awarded = true
  where id = p_game and progress_awarded = false;

  get diagnostics v_claimed = row_count;
  if v_claimed = 0 then
    return;
  end if;

  update public.profiles p
  set xp = p.xp + gained.gained_xp,
      level = public.level_for_xp(p.xp + gained.gained_xp),
      games_played = p.games_played + 1,
      games_won = p.games_won + gained.won
  from (
    select
      gp.user_id,
      40
        + case when gp.is_alive then 20 else 0 end
        + case when r.faction = p_winner then 60 else 0 end as gained_xp,
      case when r.faction = p_winner then 1 else 0 end as won
    from public.game_players gp
    join public.roles r on r.key = gp.role_key
    where gp.game_id = p_game
  ) gained
  where p.id = gained.user_id;
end;
$$;

revoke all on function public.award_game_progress(uuid, text) from public, anon, authenticated;

-- Same end-of-match logic as Phase 5, plus the one-time progress award.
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
      pending_hunter = null
  where id = p_game;

  select coalesce(max(seq), 0) + 1 into v_seq from public.game_events where game_id = p_game;
  insert into public.game_events (game_id, seq, event_type, payload)
  values (p_game, v_seq, 'game_ended', jsonb_build_object('winner_faction', v_winner));

  perform public.award_game_progress(p_game, v_winner);

  return true;
end;
$$;

revoke all on function public.check_game_end(uuid) from public;

create or replace function public.set_avatar(p_avatar text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if p_avatar is null or p_avatar not in ('moon', 'ember', 'frost', 'moss', 'rose', 'gold') then
    raise exception 'invalid_avatar';
  end if;

  update public.profiles set avatar = p_avatar where id = auth.uid();
end;
$$;

revoke all on function public.set_avatar(text) from public, anon;
grant execute on function public.set_avatar(text) to authenticated;

create or replace function public.get_leaderboard()
returns table (
  rank bigint,
  user_id uuid,
  username text,
  avatar text,
  level integer,
  xp integer,
  games_won integer,
  games_played integer
)
language sql
stable
security definer
set search_path = public
as $$
  select
    row_number() over (order by p.xp desc, p.games_won desc, p.username),
    p.id,
    p.username,
    p.avatar,
    p.level,
    p.xp,
    p.games_won,
    p.games_played
  from public.profiles p
  order by p.xp desc, p.games_won desc, p.username
  limit 10;
$$;

revoke all on function public.get_leaderboard() from public, anon;
grant execute on function public.get_leaderboard() to authenticated;

-- Social RPCs now return the chosen sigil instead of the unused avatar_url.
drop function if exists public.list_friends();
drop function if exists public.list_friend_requests();
drop function if exists public.search_players(text);

create function public.list_friends()
returns table (
  user_id uuid,
  username text,
  avatar text,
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
    p.avatar,
    p.level,
    f.responded_at
  from public.friendships f
  join public.profiles p
    on p.id = case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end
  where f.status = 'accepted'
    and auth.uid() in (f.requester_id, f.addressee_id)
  order by p.username;
$$;

create function public.list_friend_requests()
returns table (
  id uuid,
  direction text,
  other_id uuid,
  username text,
  avatar text,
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
    p.avatar,
    p.level,
    f.created_at
  from public.friendships f
  join public.profiles p
    on p.id = case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end
  where f.status = 'pending'
    and auth.uid() in (f.requester_id, f.addressee_id)
  order by f.created_at desc;
$$;

create function public.search_players(p_query text)
returns table (
  user_id uuid,
  username text,
  avatar text,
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
    p.avatar,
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

revoke all on function public.list_friends() from public, anon;
revoke all on function public.list_friend_requests() from public, anon;
revoke all on function public.search_players(text) from public, anon;

grant execute on function public.list_friends() to authenticated;
grant execute on function public.list_friend_requests() to authenticated;
grant execute on function public.search_players(text) to authenticated;

-- Supabase grants EXECUTE to anon by default; these RPCs are for signed-in
-- players only.
revoke all on function public.send_friend_request(uuid) from anon;
revoke all on function public.respond_friend_request(uuid, boolean) from anon;
revoke all on function public.cancel_friend_request(uuid) from anon;
revoke all on function public.remove_friend(uuid) from anon;
revoke all on function public.send_game_message(uuid, text, text) from anon;