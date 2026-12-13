import { tr } from './lang'
import { supabase } from './supabase'

export const XP_BASE = 40
export const XP_SURVIVAL = 20
export const XP_VICTORY = 60

export type LevelProgress = {
  level: number
  floorXp: number
  nextXp: number
  ratio: number
  remaining: number
}

// Mirrors public.level_for_xp: cumulative XP for level L is 50 * L * (L - 1).
export function levelFromXp(xp: number): number {
  return Math.max(1, Math.floor((1 + Math.sqrt(1 + Math.max(0, xp) / 12.5)) / 2))
}

export function levelProgress(xp: number): LevelProgress {
  const safeXp = Math.max(0, xp)
  const level = levelFromXp(safeXp)
  const floorXp = 50 * (level - 1) * level
  const nextXp = 50 * level * (level + 1)
  const span = Math.max(1, nextXp - floorXp)
  return {
    level,
    floorXp,
    nextXp,
    ratio: Math.min(1, Math.max(0, (safeXp - floorXp) / span)),
    remaining: Math.max(0, nextXp - safeXp),
  }
}

export type LeaderboardRow = {
  rank: number
  user_id: string
  username: string
  avatar: string
  level: number
  xp: number
  games_won: number
  games_played: number
}

function client() {
  if (!supabase) throw new Error('supabase_not_configured')
  return supabase
}

export async function getLeaderboard(): Promise<LeaderboardRow[]> {
  const { data, error } = await client().rpc('get_leaderboard')
  if (error) throw error
  return (data ?? []) as LeaderboardRow[]
}

export async function setAvatar(avatar: string): Promise<void> {
  const { error } = await client().rpc('set_avatar', { p_avatar: avatar })
  if (error) throw error
}

export async function setCharacter(character: string): Promise<void> {
  const { error } = await client().rpc('set_character', { p_character: character })
  if (error) throw error
}

export async function getCharacters(ids: string[]): Promise<Record<string, string>> {
  if (ids.length === 0) return {}
  const { data, error } = await client()
    .from('profiles')
    .select('id, character')
    .in('id', ids)
  if (error) throw error
  const map: Record<string, string> = {}
  for (const row of data ?? []) {
    map[row.id as string] = row.character as string
  }
  return map
}

export function mapProgressError(error: unknown): string {
  const message =
    error && typeof error === 'object' && 'message' in error
      ? String((error as { message: unknown }).message)
      : ''
  if (message.includes('invalid_avatar'))
    return tr('That sigil is not available.', 'Ấn hiệu đó không khả dụng.')
  if (message.includes('invalid_character'))
    return tr('That appearance is not available.', 'Ngoại hình đó không khả dụng.')
  if (message.includes('not_authenticated'))
    return tr('Your session ended. Sign in again.', 'Phiên đăng nhập đã kết thúc. Hãy đăng nhập lại.')
  if (message.includes('supabase_not_configured'))
    return tr('The server is not configured.', 'Máy chủ chưa được cấu hình.')
  return tr('Something went wrong. Try again.', 'Đã có lỗi xảy ra. Hãy thử lại.')
}