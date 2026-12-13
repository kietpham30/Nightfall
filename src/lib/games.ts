import { errorMessage } from './errors'
import { tr } from './lang'
import { supabase } from './supabase'

export type GamePhase = 'role_reveal' | 'night' | 'day' | 'hunter' | 'ended'

export type DayStage = 'mayor' | 'discussion' | 'vote'

export type NightActionKind =
  | 'kill'
  | 'override'
  | 'silent_kill'
  | 'inspect'
  | 'protect'
  | 'heal'
  | 'poison'
  | 'curse'
  | 'swap'
  | 'pair'
  | 'skip'

export type GamePlayerPublic = {
  user_id: string
  username: string
  is_bot: boolean
  is_alive: boolean
  is_confirmed: boolean
  is_mayor: boolean
  seat: number
  is_host: boolean
}

export type DayVoteTally = {
  user_id: string
  votes: number
}

export type GamePackMember = {
  user_id: string
  username: string
  is_bot: boolean
  role_key: string
  is_alive: boolean
}

export type NightSummary = {
  night?: number
  deaths?: { user_id: string; username: string; role_key?: string }[]
  saved?: string[]
}

export type PlayerReveal = {
  user_id: string
  username: string
  is_bot: boolean
  role_key: string
  is_alive: boolean
}

export type DaySummary = {
  day?: number
  executed?: { user_id: string; username: string; role_key?: string } | null
  tied?: boolean
  extra_deaths?: { user_id: string; username: string; role_key?: string }[]
  vote_counts?: { user_id: string; username: string; votes: number }[]
  mayor_id?: string | null
  mayor_name?: string | null
  tie_broken_by_mayor?: boolean
}

export type NightRules = {
  version?: number
  order?: string[]
  first_night_order?: string[]
  white_wolf_night_mode?: 'every' | 'odd' | 'even'
  hunter_night_action?: boolean
  hunter_shot_on_death?: boolean
  wolf_vote_rule?: 'plurality' | 'unanimous'
  wolf_tie_rule?: 'seat' | 'none'
  protection_blocks?: string[]
  heal_blocks?: string[]
  guardian_allow_repeat?: boolean
  witch_one_potion_per_night?: boolean
  witch_self_heal?: boolean
  lovers_die_together?: boolean
  thief_rule?: 'swap_player' | 'none'
  action_timeout_seconds?: number
}

export type GameSettings = {
  deck_mode: 'auto' | 'custom'
  reveal_on_death: boolean
  allow_abstain: boolean
  night_rules?: NightRules
}

export type GameReport = {
  night: number
  kind: string
  title: string
  body: string
}

export type GameState = {
  game: {
    id: string
    room_id: string
    room_code: string
    room_name: string
    status: 'role_reveal' | 'active' | 'ended'
    phase: GamePhase
    night_number: number
    day_number: number
    mayor_id: string | null
    confirmed_count: number
    total_players: number
    winner_faction: string | null
    is_practice: boolean
    created_at: string
  }
  players: GamePlayerPublic[]
  settings: GameSettings
  me: {
    role_key: string
    is_alive: boolean
    is_confirmed: boolean
    used_heal: boolean
    used_poison: boolean
    used_override: boolean
    used_silent_kill: boolean
    used_hunter_shot: boolean
    guardian_last_target: string | null
    is_cursed: boolean
    lover_id: string | null
  } | null
  pack: GamePackMember[] | null
  night: {
    submitted: number
    required: number
    step: number
    call: string | null
    call_label: string | null
    call_index: number
    call_total: number
    stage: string | null
    handler: string | null
    first_night: boolean
    timeout: number
    deadline: string | null
    mine: boolean
    plan: { key: string; label: string }[]
    pack_votes: { user_id: string; target_user_id: string }[]
    my_actions: {
      action: string
      target_user_id: string | null
      second_target_user_id?: string | null
    }[]
  }
  day: {
    stage: DayStage
    deadline: string | null
    submitted: number
    required: number
    my_vote: string | null
    ready: number
    ready_required: number
    my_ready: boolean
    mayor_submitted: number
    mayor_required: number
    my_mayor_vote: string | null
    votes: DayVoteTally[]
  }
  day_summary: DaySummary
  reports: GameReport[]
  summary: NightSummary
  pending_hunter: string | null
  reveal: PlayerReveal[] | null
}

export type ChatScope = 'table' | 'pack'

export type GameMessage = {
  id: number
  game_id: string
  scope: ChatScope
  sender_id: string
  body: string
  created_at: string
}

function client() {
  if (!supabase) throw new Error('supabase_not_configured')
  return supabase
}

/** Client mirror of the SQL default_role_deck used for lobby previews. */
export function defaultRoleDeck(players: number): string[] {
  if (players < 4) return []
  const wolves = Math.min(5, Math.max(1, Math.round(players / 4)))
  const wolfPool = ['werewolf', 'alpha_wolf', 'shadow_wolf', 'corrupted_wolf', 'wolf_assassin']
  const deck = wolfPool.slice(0, wolves)
  if (players >= 5) deck.push('seer')
  if (players >= 6) deck.push('guardian')
  if (players >= 7) deck.push('hunter')
  if (players >= 8) deck.push('alchemist')
  if (players >= 12) deck.push('medium')
  if (players >= 10) deck.push('jester')
  while (deck.length < players) deck.push('villager')
  return deck
}

export async function startGame(roomId: string): Promise<{ game_id: string; room_code: string }> {
  const { data, error } = await client().rpc('start_game', { p_room: roomId })
  if (error) throw error
  const row = Array.isArray(data) ? data[0] : data
  if (!row?.game_id || !row?.room_code) throw new Error('start_failed')
  return row as { game_id: string; room_code: string }
}

export async function rematchGame(gameId: string): Promise<{ game_id: string; room_code: string }> {
  const { data, error } = await client().rpc('rematch_game', { p_game: gameId })
  if (error) throw error
  const row = Array.isArray(data) ? data[0] : data
  if (!row?.game_id || !row?.room_code) throw new Error('rematch_failed')
  return row as { game_id: string; room_code: string }
}

export async function getGameState(code: string): Promise<GameState | null> {
  const { data, error } = await client().rpc('get_game_state', {
    p_code: code.trim().toUpperCase(),
  })
  if (error) throw error
  return (data as GameState | null) ?? null
}

export async function confirmRole(gameId: string): Promise<void> {
  const { error } = await client().rpc('confirm_role', { p_game: gameId })
  if (error) throw error
}

export async function submitNightAction(
  gameId: string,
  action: NightActionKind,
  target: string | null,
): Promise<void> {
  const { error } = await client().rpc('submit_night_action', {
    p_game: gameId,
    p_action: action,
    p_target: target,
  })
  if (error) throw error
}

export async function submitCupidPair(
  gameId: string,
  first: string,
  second: string,
): Promise<void> {
  const { error } = await client().rpc('submit_cupid_pair', {
    p_game: gameId,
    p_first: first,
    p_second: second,
  })
  if (error) throw error
}

export async function nightTick(gameId: string): Promise<void> {
  const { error } = await client().rpc('night_tick', { p_game: gameId })
  if (error) throw error
}

export async function submitHunterShot(gameId: string, target: string | null): Promise<void> {
  const { error } = await client().rpc('submit_hunter_shot', {
    p_game: gameId,
    p_target: target,
  })
  if (error) throw error
}

export async function submitDayVote(gameId: string, target: string | null): Promise<void> {
  const { error } = await client().rpc('submit_day_vote', {
    p_game: gameId,
    p_target: target,
  })
  if (error) throw error
}

export async function submitMayorVote(gameId: string, target: string): Promise<void> {
  const { error } = await client().rpc('submit_mayor_vote', {
    p_game: gameId,
    p_target: target,
  })
  if (error) throw error
}

export async function readyDayVote(gameId: string): Promise<void> {
  const { error } = await client().rpc('ready_day_vote', { p_game: gameId })
  if (error) throw error
}

export async function dayTick(gameId: string): Promise<void> {
  const { error } = await client().rpc('day_tick', { p_game: gameId })
  if (error) throw error
}

export async function listGameMessages(gameId: string, scope: ChatScope): Promise<GameMessage[]> {
  const { data, error } = await client()
    .from('game_messages')
    .select('id, game_id, scope, sender_id, body, created_at')
    .eq('game_id', gameId)
    .eq('scope', scope)
    .order('id', { ascending: true })
    .limit(100)
  if (error) throw error
  return (data ?? []) as GameMessage[]
}

export async function sendGameMessage(
  gameId: string,
  scope: ChatScope,
  body: string,
): Promise<void> {
  const { error } = await client().rpc('send_game_message', {
    p_game: gameId,
    p_scope: scope,
    p_body: body,
  })
  if (error) throw error
}

const chatErrorMessages: Record<string, [string, string]> = {
  invalid_message: [
    'Messages must be 1–500 characters.',
    'Tin nhắn phải có từ 1–500 ký tự.',
  ],
  invalid_scope: ['Unknown chat channel.', 'Kênh trò chuyện không hợp lệ.'],
  game_not_found: ['This match no longer exists.', 'Ván đấu này không còn tồn tại.'],
  not_a_player: ['Only seated players can speak.', 'Chỉ người ngồi trong ván mới được nói.'],
  dead_cannot_speak: [
    'The dead may read, but they cannot speak.',
    'Người đã chết có thể đọc, nhưng không thể nói.',
  ],
  chat_closed: ['This channel is closed right now.', 'Kênh này hiện đang đóng.'],
  pack_only: ['Only the werewolf pack may write here.', 'Chỉ bầy ma sói mới được viết ở đây.'],
  message_flood: ['Slow down — one message per second.', 'Chậm thôi — mỗi giây một tin nhắn.'],
  not_authenticated: ['Please sign in again.', 'Vui lòng đăng nhập lại.'],
}

export function mapChatError(error: unknown): string {
  const message = errorMessage(error)
  for (const [key, friendly] of Object.entries(chatErrorMessages)) {
    if (message.includes(key)) return tr(friendly[0], friendly[1])
  }
  return message
}
