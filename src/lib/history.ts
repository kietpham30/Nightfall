import { errorMessage } from './errors'
import { tr } from './lang'
import { supabase } from './supabase'

export type MatchHistoryRow = {
  game_id: string
  room_name: string
  room_code: string
  map: string
  winner_faction: string
  role_key: string
  was_alive: boolean
  won: boolean
  xp_earned: number
  day_number: number
  night_number: number
  total_players: number
  ended_at: string
}

function client() {
  if (!supabase) throw new Error('supabase_not_configured')
  return supabase
}

export async function getMatchHistory(limit = 20): Promise<MatchHistoryRow[]> {
  const { data, error } = await client().rpc('get_match_history', { p_limit: limit })
  if (error) throw error
  return (data ?? []) as MatchHistoryRow[]
}

export function mapHistoryError(error: unknown): string {
  const message = errorMessage(error)
  if (message.includes('not_authenticated'))
    return tr('Please sign in again.', 'Vui lòng đăng nhập lại.')
  if (message.includes('supabase_not_configured'))
    return tr('Supabase is not configured.', 'Supabase chưa được cấu hình.')
  return message
}