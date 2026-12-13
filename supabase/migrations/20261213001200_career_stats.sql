-- Phase 12: career dossier — aggregate stats over the caller's finished matches.

create or replace function public.get_career_stats()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with m as (
    select
      gs.id as game_id,
      gp.role_key,
      gp.is_alive,
      coalesce(gs.ended_at, gs.updated_at) as ended_at,
      (ros.faction = gs.winner_faction) as won,
      ros.faction
    from public.game_players gp
    join public.game_sessions gs on gs.id = gp.game_id
    join public.roles ros on ros.key = gp.role_key
    where gp.user_id = auth.uid()
      and gs.status = 'ended'
      and not gs.is_practice
  ),
  totals as (
    select
      count(*) as games,
      count(*) filter (where won) as wins,
      count(*) filter (where not won) as losses,
      count(*) filter (where is_alive) as survived,
      coalesce(sum(40 + case when is_alive then 20 else 0 end + case when won then 60 else 0 end), 0) as xp
    from m
  ),
  ordered as (
    select won, row_number() over (order by ended_at desc, game_id) as rn
    from m
  ),
  first_result as (
    select won from ordered where rn = 1
  ),
  streak_parts as (
    select
      o.won,
      sum(case when o.won is distinct from f.won then 1 else 0 end)
        over (order by o.rn rows between unbounded preceding and current row) as grp
    from ordered o
    cross join first_result f
  ),
  role_stats as (
    select role_key, count(*) as games,
           count(*) filter (where won) as wins,
           count(*) filter (where is_alive) as survived
    from m
    group by role_key
  ),
  faction_stats as (
    select faction, count(*) as games, count(*) filter (where won) as wins
    from m
    group by faction
  ),
  recent as (
    select game_id, role_key, won, is_alive, ended_at
    from m
    order by ended_at desc, game_id
    limit 10
  )
  select jsonb_build_object(
    'totals', jsonb_build_object(
      'games', t.games,
      'wins', t.wins,
      'losses', t.losses,
      'win_rate', case when t.games = 0 then 0 else round(100.0 * t.wins / t.games, 1) end,
      'survived', t.survived,
      'survival_rate', case when t.games = 0 then 0 else round(100.0 * t.survived / t.games, 1) end,
      'xp', t.xp
    ),
    'streak', case
      when t.games = 0 then jsonb_build_object('kind', null, 'count', 0)
      else jsonb_build_object(
        'kind', case when f.won then 'win' else 'loss' end,
        'count', (select count(*) from streak_parts where grp = 0)
      )
    end,
    'roles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'role_key', role_key, 'games', games, 'wins', wins, 'survived', survived
      ) order by games desc, wins desc, role_key)
      from role_stats
    ), '[]'::jsonb),
    'factions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'faction', faction, 'games', games, 'wins', wins
      ) order by games desc, faction)
      from faction_stats
    ), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object(
        'game_id', game_id, 'role_key', role_key, 'won', won,
        'was_alive', is_alive, 'ended_at', ended_at
      ) order by ended_at desc, game_id)
      from recent
    ), '[]'::jsonb)
  )
  from totals t
  left join first_result f on true;
$$;

revoke all on function public.get_career_stats() from public, anon;
grant execute on function public.get_career_stats() to authenticated;