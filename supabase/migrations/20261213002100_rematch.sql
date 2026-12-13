-- Post-match rematch: the host can deal a brand new round in the same room
-- without walking everyone back through the lobby. The finished session stays
-- in history; start_game owns seating, deck assignment and room state.

create or replace function public.rematch_game(p_game uuid)
returns table (game_id uuid, room_code text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_game public.game_sessions;
  v_room public.rooms;
  v_members integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_game from public.game_sessions where id = p_game;
  if not found then
    raise exception 'game_not_found';
  end if;
  if v_game.phase <> 'ended' and v_game.status <> 'ended' then
    raise exception 'game_not_ended';
  end if;
  if v_game.is_practice then
    raise exception 'practice_no_rematch';
  end if;

  select * into v_room from public.rooms where id = v_game.room_id for update;
  if not found then
    raise exception 'room_not_found';
  end if;
  if v_room.host_id <> v_uid then
    raise exception 'not_host';
  end if;
  if exists (
    select 1 from public.game_sessions gs
    where gs.room_id = v_room.id and gs.status <> 'ended'
  ) then
    raise exception 'already_started';
  end if;

  select count(*) into v_members from public.room_members m where m.room_id = v_room.id;
  if v_members < 4 then
    raise exception 'need_more_players';
  end if;

  update public.room_members set is_ready = true where room_id = v_room.id;
  update public.rooms set status = 'lobby', is_locked = false where id = v_room.id;

  return query select * from public.start_game(v_room.id);
end;
$$;

revoke execute on function public.rematch_game(uuid) from public, anon;
grant execute on function public.rematch_game(uuid) to authenticated, service_role;
