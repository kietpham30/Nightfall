import { errorMessage } from './errors'
import { tr } from './lang'
import { supabase } from './supabase'

export type CareerTotals = {
  games: number
  wins: number
  losses: number
  win_rate: number
  survived: number
  survival_rate: number
  xp: number
}

export type CareerStreak = {
  kind: 'win' | 'loss' | null
  count: number
}

export type CareerRoleStat = {
  role_key: string
  games: number
  wins: number
  survived: number
}

export type CareerFactionStat = {
  faction: string
  games: number
  wins: number
}

export type CareerRecentMatch = {
  game_id: string
  role_key: string
  won: boolean
  was_alive: boolean
  ended_at: string
}

export type CareerStats = {
  totals: CareerTotals
  streak: CareerStreak
  roles: CareerRoleStat[]
  factions: CareerFactionStat[]
  recent: CareerRecentMatch[]
}

function client() {
  if (!supabase) throw new Error('supabase_not_configured')
  return supabase
}

export async function getCareerStats(): Promise<CareerStats> {
  const { data, error } = await client().rpc('get_career_stats')
  if (error) throw error
  if (!data) throw new Error('stats_not_found')
  return data as CareerStats
}

const statsErrorMessages: Record<string, [string, string]> = {
  not_authenticated: ['Please sign in again.', 'Vui lòng đăng nhập lại.'],
  stats_not_found: ['Your dossier could not be read.', 'Không thể đọc hồ sơ của bạn.'],
  supabase_not_configured: ['Supabase is not configured.', 'Supabase chưa được cấu hình.'],
}

export function mapStatsError(error: unknown): string {
  const message = errorMessage(error)
  for (const [key, friendly] of Object.entries(statsErrorMessages)) {
    if (message.includes(key)) return tr(friendly[0], friendly[1])
  }
  return message
}