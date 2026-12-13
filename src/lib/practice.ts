import { errorMessage } from './errors'
import { supabase } from './supabase'

function client() {
  if (!supabase) throw new Error('supabase_not_configured')
  return supabase
}

export async function startPractice(
  players: number,
): Promise<{ game_id: string; room_code: string }> {
  const { data, error } = await client().rpc('start_practice', { p_players: players })
  if (error) throw error
  const row = Array.isArray(data) ? data[0] : data
  if (!row?.game_id || !row?.room_code) throw new Error('start_failed')
  return row as { game_id: string; room_code: string }
}

export async function practiceStep(gameId: string): Promise<void> {
  const { error } = await client().rpc('practice_step', { p_game: gameId })
  if (error) throw error
}

export async function abandonPractice(gameId: string): Promise<void> {
  const { error } = await client().rpc('abandon_practice', { p_game: gameId })
  if (error) throw error
}

const practiceErrorMessages: Record<string, string> = {
  not_authenticated: 'Please sign in again.',
  invalid_practice_size: 'Practice tables hold between 4 and 10 souls.',
  game_not_found: 'This practice hunt no longer exists.',
  not_practice: 'That table is not a practice hunt.',
  not_a_player: 'You are not seated at this table.',
  not_host: 'Only the hunter who opened the table can close it.',
  room_code_failed: 'Could not reserve a table. Try again.',
}

export function mapPracticeError(error: unknown): string {
  const message = errorMessage(error)
  for (const [key, friendly] of Object.entries(practiceErrorMessages)) {
    if (message.includes(key)) return friendly
  }
  return message
}