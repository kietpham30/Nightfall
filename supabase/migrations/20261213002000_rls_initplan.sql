-- Performance lint 0003: these eight policies called auth.uid() directly in
-- the expression, so Postgres re-evaluated it for every candidate row.
-- Wrapping it in a scalar subselect makes it an InitPlan, evaluated once per
-- query. Policy names, commands and roles stay untouched.

alter policy "Users can insert their own profile" on public.profiles
  with check ((select auth.uid()) = id);

alter policy "Users can update their own profile" on public.profiles
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

alter policy "Visible rooms: public, hosted, or joined" on public.rooms
  using (
    visibility = 'public'
    or host_id = (select auth.uid())
    or is_room_member(id)
  );

alter policy "Participants can read their game" on public.game_sessions
  using (
    exists (
      select 1
      from public.game_players gp
      where gp.game_id = game_sessions.id
        and gp.user_id = (select auth.uid())
    )
  );

alter policy "Players read only their own seat" on public.game_players
  using (user_id = (select auth.uid()));

alter policy "Participants can read game events" on public.game_events
  using (
    exists (
      select 1
      from public.game_players gp
      where gp.game_id = game_events.game_id
        and gp.user_id = (select auth.uid())
    )
  );

alter policy "Players read only their own reports" on public.game_reports
  using (user_id = (select auth.uid()));

alter policy "Players see their own friendships" on public.friendships
  using (
    requester_id = (select auth.uid())
    or addressee_id = (select auth.uid())
  );
