import { errorMessage } from './errors'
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

import type { NightRules } from './games'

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

const roomErrorMessages: Record<string, string> = {
  room_not_found: 'Room not found. Check the code and try again.',
  room_full: 'That room is full.',
  room_locked: 'That room is locked by the host.',
  room_in_progress: 'That room is already in a match.',
  room_in_game: 'That room is already in a match.',
  invalid_password: 'Wrong room password.',
  not_a_member: 'You are not in this room.',
  not_host: 'Only the host can do that.',
  cannot_kick_self: 'You cannot kick yourself.',
  invalid_name: 'Room name must be 3–40 characters.',
  invalid_max_players: 'Player count must be between 4 and 24.',
  not_authenticated: 'Please sign in again.',
  need_more_players: 'At least 4 players are required to start a match.',
  players_not_ready: 'Every player must be ready before the match can start.',
  already_started: 'This room already has a match in progress.',
  game_not_found: 'This match no longer exists.',
  not_a_player: 'You are not seated in this match.',
  assignment_failed: 'The Game Master could not seat the roles. Try again.',
  not_night_phase: 'The night is not open right now.',
  not_day_phase: 'The village is not at dawn right now.',
  action_not_allowed: 'Your role cannot take that action.',
  invalid_action: 'Unknown night action.',
  invalid_target: 'That target is not valid.',
  guardian_repeat: 'The Guardian cannot ward the same player twice in a row.',
  one_potion_per_night: 'The Alchemist can use only one potion per night.',
  dead_players_cannot_act: 'The dead do not act at night.',
  not_hunter: 'Only the fallen Hunter can take this shot.',
  abstain_disabled: 'The host disabled abstaining — cast a vote for someone.',
  invalid_deck_mode: 'Unknown deck mode.',
  invalid_settings: 'Those table rules are not valid.',
  deck_too_large: 'A deck can hold at most 24 roles.',
  deck_unknown_role: 'The deck contains an unknown role.',
  deck_role_ineligible: 'The deck contains a role that cannot be dealt.',
  deck_duplicate_unique: 'That role is unique and cannot appear twice.',
  deck_size_mismatch: 'The deck size must match the number of seated players.',
  deck_has_no_wolves: 'A custom deck needs at least one werewolf.',
  deck_unbalanced: 'Too many wolves — they would already outnumber the village.',
  settings_locked: 'The match has already started; the setup is sealed.',
  invalid_map: 'That ambience is not available.',
}

export function mapRoomError(error: unknown): string {
  const message = errorMessage(error)
  for (const [key, friendly] of Object.entries(roomErrorMessages)) {
    if (message.includes(key)) return friendly
  }
  return message
}
