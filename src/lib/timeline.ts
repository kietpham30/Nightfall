import { errorMessage } from './errors'
import { supabase } from './supabase'

export type TimelineDeath = {
  user_id: string
  username: string
  role_key?: string
}

export type TimelineCastMember = {
  user_id: string
  username: string
  is_bot: boolean
  seat: number
  role_key: string
  is_alive: boolean
  died_at_phase: 'night' | 'vote' | 'hunter_shot' | null
  died_at_round: number | null
}

export type TimelineEvent = {
  seq: number
  type: string
  payload: {
    night?: number
    day?: number
    deaths?: TimelineDeath[]
    hunter?: string
    target?: string | TimelineDeath | null
    target_name?: string
    winner_faction?: string
    by_vote?: boolean
    players?: number
    deck_mode?: string
  }
  at: string
}

export type TimelineAction = {
  night: number
  actor_id: string
  action: string
  target_id: string | null
}

export type TimelineVote = {
  day: number
  voter_id: string
  target_id: string | null
}

export type MatchTimeline = {
  match: {
    id: string
    room_name: string
    room_code: string
    map: string
    winner_faction: string | null
    total_players: number
    day_number: number
    night_number: number
    is_practice: boolean
    settings: { reveal_on_death: boolean; allow_abstain: boolean }
    created_at: string
    ended_at: string | null
  }
  me: {
    user_id: string
    role_key: string
    is_alive: boolean
    died_at_phase: string | null
    died_at_round: number | null
    won: boolean
  } | null
  cast: TimelineCastMember[]
  events: TimelineEvent[]
  actions: TimelineAction[]
  votes: TimelineVote[]
}

function client() {
  if (!supabase) throw new Error('supabase_not_configured')
  return supabase
}

export async function getMatchTimeline(gameId: string): Promise<MatchTimeline> {
  const { data, error } = await client().rpc('get_match_timeline', { p_game: gameId })
  if (error) throw error
  if (!data) throw new Error('timeline_not_found')
  return data as MatchTimeline
}

const timelineErrorMessages: Record<string, string> = {
  not_authenticated: 'Please sign in again.',
  game_not_found: 'This match no longer exists.',
  not_a_player: 'Only the players of this match can read its chronicle.',
  match_not_ended: 'This hunt is still unfolding — the chronicle opens once a winner is declared.',
  timeline_not_found: 'No chronicle was recorded for this match.',
  supabase_not_configured: 'Supabase is not configured.',
}

export function mapTimelineError(error: unknown): string {
  const message = errorMessage(error)
  for (const [key, friendly] of Object.entries(timelineErrorMessages)) {
    if (message.includes(key)) return friendly
  }
  return message
}