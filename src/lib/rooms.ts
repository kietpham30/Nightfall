import { errorMessage } from './errors'
import type { NightRules } from './games'
import { tr } from './lang'
import type { MapKey } from './maps'
import { supabase } from './supabase'

export type PublicRoom = {
  id: string
  code: string
  name: string
  host_username: string | null
  max_players: number
  player_count: number
  is_locked: boolean
  map: MapKey
  created_at: string
}

export type DeckMode = 'auto' | 'custom'

export type RoomSettings = {
  reveal_on_death?: boolean
  allow_abstain?: boolean
  night_rules?: NightRules
}

export type Room = {
  id: string
  code: string
  name: string
  host_id: string
  visibility: 'public' | 'private'
  max_players: number
  is_locked: boolean
  status: 'lobby' | 'in_game' | 'finished'
  deck_mode: DeckMode
  custom_deck: string[] | null
  settings: RoomSettings
  map: MapKey
  created_at: string
}

export type RoomMember = {
  user_id: string
  is_ready: boolean
  joined_at: string
  profiles: { username: string; avatar: string } | null
}

export type RoomTicket = { room_id: string; room_code: string }

function client() {
  if (!supabase) throw new Error('supabase_not_configured')
  return supabase
}

function unwrapTicket(data: unknown): RoomTicket {
  const row = Array.isArray(data) ? data[0] : data
  if (!row?.room_id || !row?.room_code) throw new Error('room_not_created')
  return row as RoomTicket
}

export async function listPublicRooms(): Promise<PublicRoom[]> {
  const { data, error } = await client().rpc('list_public_rooms')
  if (error) throw error
  return (data ?? []) as PublicRoom[]
}

export async function createRoom(input: {
  name: string
  visibility: 'public' | 'private'
  maxPlayers: number
  password?: string
}): Promise<RoomTicket> {
  const { data, error } = await client().rpc('create_room', {
    p_name: input.name.trim(),
    p_visibility: input.visibility,
    p_max_players: input.maxPlayers,
    p_password: input.password && input.password.length > 0 ? input.password : null,
  })
  if (error) throw error
  return unwrapTicket(data)
}

export async function joinRoom(code: string, password?: string): Promise<RoomTicket> {
  const { data, error } = await client().rpc('join_room', {
    p_code: code.trim().toUpperCase(),
    p_password: password && password.length > 0 ? password : null,
  })
  if (error) throw error
  return unwrapTicket(data)
}

export async function getRoomByCode(code: string): Promise<Room | null> {
  const { data, error } = await client().rpc('get_room_by_code', {
    p_code: code.trim().toUpperCase(),
  })
  if (error) throw error
  const row = Array.isArray(data) ? data[0] : data
  return (row ?? null) as Room | null
}

export async function getRoomMembers(roomId: string): Promise<RoomMember[]> {
  const { data, error } = await client()
    .from('room_members')
    .select('user_id, is_ready, joined_at, profiles!room_members_profile_fkey(username, avatar)')
    .eq('room_id', roomId)
    .order('joined_at')
  if (error) throw error
  return (data ?? []) as unknown as RoomMember[]
}

export async function setReady(roomId: string, ready: boolean): Promise<void> {
  const { error } = await client().rpc('set_ready', { p_room: roomId, p_ready: ready })
  if (error) throw error
}

export async function leaveRoom(roomId: string): Promise<void> {
  const { error } = await client().rpc('leave_room', { p_room: roomId })
  if (error) throw error
}

export async function kickMember(roomId: string, memberId: string): Promise<void> {
  const { error } = await client().rpc('kick_member', { p_room: roomId, p_member: memberId })
  if (error) throw error
}

export async function setRoomLock(roomId: string, locked: boolean): Promise<void> {
  const { error } = await client().rpc('set_room_lock', { p_room: roomId, p_locked: locked })
  if (error) throw error
}

export async function updateRoomSettings(input: {
  roomId: string
  deckMode: DeckMode
  customDeck: string[]
  settings: { revealOnDeath: boolean; allowAbstain: boolean; nightRules?: NightRules }
}): Promise<void> {
  const { error } = await client().rpc('update_room_settings', {
    p_room: input.roomId,
    p_deck_mode: input.deckMode,
    p_custom_deck: input.deckMode === 'custom' ? input.customDeck : [],
    p_settings: {
      reveal_on_death: input.settings.revealOnDeath,
      allow_abstain: input.settings.allowAbstain,
      ...(input.settings.nightRules ? { night_rules: input.settings.nightRules } : {}),
    },
  })
  if (error) throw error
}

export async function updateRoomMap(roomId: string, map: MapKey): Promise<void> {
  const { error } = await client().rpc('update_room_map', { p_room: roomId, p_map: map })
  if (error) throw error
}

export async function closeRoom(roomId: string): Promise<void> {
  const { error } = await client().rpc('close_room', { p_room: roomId })
  if (error) throw error
}

const roomErrorMessages: Record<string, [string, string]> = {
  room_not_found: ['Room not found. Check the code and try again.', 'Không tìm thấy phòng. Kiểm tra lại mã và thử lại.'],
  room_full: ['That room is full.', 'Phòng đã đầy.'],
  room_locked: ['That room is locked by the host.', 'Chủ phòng đã khóa phòng này.'],
  room_in_progress: ['That room is already in a match.', 'Phòng đang trong một ván đấu.'],
  room_in_game: ['That room is already in a match.', 'Phòng đang trong một ván đấu.'],
  invalid_password: ['Wrong room password.', 'Sai mật khẩu phòng.'],
  not_a_member: ['You are not in this room.', 'Bạn không ở trong phòng này.'],
  not_host: ['Only the host can do that.', 'Chỉ chủ phòng mới có thể làm vậy.'],
  cannot_kick_self: ['You cannot kick yourself.', 'Bạn không thể tự đá mình.'],
  invalid_name: ['Room name must be 3–40 characters.', 'Tên phòng phải từ 3–40 ký tự.'],
  invalid_max_players: ['Player count must be between 4 and 24.', 'Số người chơi phải từ 4 đến 24.'],
  not_authenticated: ['Please sign in again.', 'Vui lòng đăng nhập lại.'],
  need_more_players: [
    'At least 4 players are required to start a match.',
    'Cần ít nhất 4 người chơi để bắt đầu ván.',
  ],
  players_not_ready: [
    'Every player must be ready before the match can start.',
    'Mọi người phải sẵn sàng trước khi ván bắt đầu.',
  ],
  already_started: [
    'This room already has a match in progress.',
    'Phòng này đã có ván đang diễn ra.',
  ],
  game_not_found: ['This match no longer exists.', 'Ván đấu này không còn tồn tại.'],
  not_a_player: ['You are not seated in this match.', 'Bạn không ngồi trong ván này.'],
  assignment_failed: [
    'The Game Master could not seat the roles. Try again.',
    'Quản trò không thể chia vai trò. Hãy thử lại.',
  ],
  not_night_phase: ['The night is not open right now.', 'Đêm chưa mở.'],
  not_day_phase: ['The village is not at dawn right now.', 'Làng chưa đến lúc rạng đông.'],
  action_not_allowed: [
    'Your role cannot take that action.',
    'Vai trò của bạn không thể thực hiện hành động đó.',
  ],
  invalid_action: ['Unknown night action.', 'Hành động ban đêm không hợp lệ.'],
  invalid_target: ['That target is not valid.', 'Mục tiêu đó không hợp lệ.'],
  guardian_repeat: [
    'The Guardian cannot ward the same player twice in a row.',
    'Hộ vệ không thể bảo vệ cùng một người hai đêm liên tiếp.',
  ],
  one_potion_per_night: [
    'The Alchemist can use only one potion per night.',
    'Giả kim chỉ dùng được một bình mỗi đêm.',
  ],
  dead_players_cannot_act: [
    'The dead do not act at night.',
    'Người đã chết không hành động ban đêm.',
  ],
  not_hunter: [
    'Only the fallen Hunter can take this shot.',
    'Chỉ Thợ săn đã ngã xuống mới có thể nổ phát súng này.',
  ],
  abstain_disabled: [
    'The host disabled abstaining — cast a vote for someone.',
    'Chủ phòng đã tắt bỏ phiếu trắng — hãy bỏ phiếu cho ai đó.',
  ],
  invalid_deck_mode: ['Unknown deck mode.', 'Chế độ bộ bài không hợp lệ.'],
  invalid_settings: ['Those table rules are not valid.', 'Luật bàn chơi đó không hợp lệ.'],
  deck_too_large: ['A deck can hold at most 24 roles.', 'Bộ bài tối đa 24 vai trò.'],
  deck_unknown_role: ['The deck contains an unknown role.', 'Bộ bài chứa vai trò không xác định.'],
  deck_role_ineligible: [
    'The deck contains a role that cannot be dealt.',
    'Bộ bài chứa vai trò không thể chia.',
  ],
  deck_duplicate_unique: [
    'That role is unique and cannot appear twice.',
    'Vai trò đó là duy nhất và không thể xuất hiện hai lần.',
  ],
  deck_size_mismatch: [
    'The deck size must match the number of seated players.',
    'Số lá bộ bài phải khớp với số người ngồi.',
  ],
  deck_has_no_wolves: [
    'A custom deck needs at least one werewolf.',
    'Bộ bài tùy chỉnh cần ít nhất một ma sói.',
  ],
  deck_unbalanced: [
    'Too many wolves — they would already outnumber the village.',
    'Quá nhiều sói — chúng sẽ áp đảo làng ngay.',
  ],
  settings_locked: [
    'The match has already started; the setup is sealed.',
    'Ván đã bắt đầu; phần thiết lập đã niêm phong.',
  ],
  invalid_map: ['That ambience is not available.', 'Bối cảnh đó không khả dụng.'],
}

export function mapRoomError(error: unknown): string {
  const message = errorMessage(error)
  for (const [key, friendly] of Object.entries(roomErrorMessages)) {
    if (message.includes(key)) return tr(friendly[0], friendly[1])
  }
  return message
}
