-- Security hardening from the Supabase advisors:
-- 1. SECURITY DEFINER RPCs keep the implicit PUBLIC grant, so anonymous
--    clients reach them over PostgREST. None of them accept an anonymous
--    caller (they raise not_authenticated), so drop the grant and hand
--    execute only to authenticated/service_role. is_username_available is
--    the exception: the sign-up form calls it before a session exists.
-- 2. Trigger-only helpers lose every grant.
-- 3. Pin search_path on the older helpers.
-- 4. Cover the four unindexed foreign keys.

create index if not exists game_messages_sender_id_idx on public.game_messages (sender_id);
create index if not exists game_players_role_key_idx on public.game_players (role_key);
create index if not exists rooms_host_id_idx on public.rooms (host_id);

alter function public.set_updated_at() set search_path = public, pg_temp;
alter function public.generate_room_code() set search_path = public, pg_temp;
alter function public.default_role_deck(integer) set search_path = public, pg_temp;
alter function public.level_for_xp(integer) set search_path = public, pg_temp;
alter function public.night_call_label(text) set search_path = public, pg_temp;
alter function public.is_first_night_step(text) set search_path = public, pg_temp;
alter function public.night_step_handler(text) set search_path = public, pg_temp;
alter function public.night_step_visibility(text) set search_path = public, pg_temp;
alter function public.night_stage(text) set search_path = public, pg_temp;
alter function public.night_mode_allows(text, integer) set search_path = public, pg_temp;
alter function public.night_role_catalog() set search_path = public, pg_temp;
alter function public.day_stage_seconds(text) set search_path = public, pg_temp;
alter function public.night_rules_defaults() set search_path = public, pg_temp;
alter function public.night_rules_valid(jsonb) set search_path = public, pg_temp;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

revoke execute on function public.can_read_game_chat(uuid, text) from public, anon;
grant execute on function public.can_read_game_chat(uuid, text) to authenticated, service_role;
revoke execute on function public.can_read_pack_chat(uuid) from public, anon;
grant execute on function public.can_read_pack_chat(uuid) to authenticated, service_role;
revoke execute on function public.check_game_end(uuid) from public, anon;
grant execute on function public.check_game_end(uuid) to authenticated, service_role;
revoke execute on function public.close_room(uuid) from public, anon;
grant execute on function public.close_room(uuid) to authenticated, service_role;
revoke execute on function public.create_room(text, text, integer, text) from public, anon;
grant execute on function public.create_room(text, text, integer, text) to authenticated, service_role;
revoke execute on function public.day_required_users(uuid) from public, anon;
grant execute on function public.day_required_users(uuid) to authenticated, service_role;
revoke execute on function public.day_voted_users(uuid, integer) from public, anon;
grant execute on function public.day_voted_users(uuid, integer) to authenticated, service_role;
revoke execute on function public.is_game_participant(uuid) from public, anon;
grant execute on function public.is_game_participant(uuid) to authenticated, service_role;
revoke execute on function public.is_room_member(uuid) from public, anon;
grant execute on function public.is_room_member(uuid) to authenticated, service_role;
revoke execute on function public.join_room(text, text) from public, anon;
grant execute on function public.join_room(text, text) to authenticated, service_role;
revoke execute on function public.kick_member(uuid, uuid) from public, anon;
grant execute on function public.kick_member(uuid, uuid) to authenticated, service_role;
revoke execute on function public.leave_room(uuid) from public, anon;
grant execute on function public.leave_room(uuid) to authenticated, service_role;
revoke execute on function public.night_call_active(uuid, text, jsonb) from public, anon;
grant execute on function public.night_call_active(uuid, text, jsonb) to authenticated, service_role;
revoke execute on function public.night_first_step_active(uuid, text, jsonb) from public, anon;
grant execute on function public.night_first_step_active(uuid, text, jsonb) to authenticated, service_role;
revoke execute on function public.night_has_living_role(uuid, text) from public, anon;
grant execute on function public.night_has_living_role(uuid, text) to authenticated, service_role;
revoke execute on function public.night_required_users(uuid) from public, anon;
grant execute on function public.night_required_users(uuid) to authenticated, service_role;
revoke execute on function public.night_submitted_users(uuid, integer) from public, anon;
grant execute on function public.night_submitted_users(uuid, integer) to authenticated, service_role;
revoke execute on function public.set_ready(uuid, boolean) from public, anon;
grant execute on function public.set_ready(uuid, boolean) to authenticated, service_role;
revoke execute on function public.set_room_lock(uuid, boolean) from public, anon;
grant execute on function public.set_room_lock(uuid, boolean) to authenticated, service_role;
revoke execute on function public.submit_hunter_shot(uuid, uuid) from public, anon;
grant execute on function public.submit_hunter_shot(uuid, uuid) to authenticated, service_role;

revoke execute on function public.is_username_available(text) from public;
grant execute on function public.is_username_available(text) to anon, authenticated, service_role;
