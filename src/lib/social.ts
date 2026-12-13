import { errorMessage } from './errors'
import { tr } from './lang'
import { supabase } from './supabase'

export type Friend = {
  user_id: string
  username: string
  avatar: string
  level: number
  friends_since: string | null
}

export type FriendRequest = {
  id: string
  direction: 'incoming' | 'outgoing'
  other_id: string
  username: string
  avatar: string
  level: number
  created_at: string
}

export type PlayerRelation = 'none' | 'friend' | 'outgoing' | 'incoming'

export type PlayerResult = {
  user_id: string
  username: string
  avatar: string
  level: number
  relation: PlayerRelation
}

function client() {
  if (!supabase) throw new Error('supabase_not_configured')
  return supabase
}

export async function searchPlayers(query: string): Promise<PlayerResult[]> {
  const { data, error } = await client().rpc('search_players', { p_query: query.trim() })
  if (error) throw error
  return (data ?? []) as PlayerResult[]
}

export async function listFriends(): Promise<Friend[]> {
  const { data, error } = await client().rpc('list_friends')
  if (error) throw error
  return (data ?? []) as Friend[]
}

export async function listFriendRequests(): Promise<FriendRequest[]> {
  const { data, error } = await client().rpc('list_friend_requests')
  if (error) throw error
  return (data ?? []) as FriendRequest[]
}

export async function sendFriendRequest(targetId: string): Promise<void> {
  const { error } = await client().rpc('send_friend_request', { p_target: targetId })
  if (error) throw error
}

export async function respondFriendRequest(requestId: string, accept: boolean): Promise<void> {
  const { error } = await client().rpc('respond_friend_request', {
    p_request: requestId,
    p_accept: accept,
  })
  if (error) throw error
}

export async function cancelFriendRequest(requestId: string): Promise<void> {
  const { error } = await client().rpc('cancel_friend_request', { p_request: requestId })
  if (error) throw error
}

export async function removeFriend(friendId: string): Promise<void> {
  const { error } = await client().rpc('remove_friend', { p_friend: friendId })
  if (error) throw error
}

const socialErrorMessages: Record<string, [string, string]> = {
  player_not_found: ['That player does not exist.', 'Không tìm thấy người chơi đó.'],
  cannot_add_self: ['You cannot add yourself.', 'Bạn không thể kết bạn với chính mình.'],
  already_friends: ['You are already friends.', 'Hai người đã là bạn bè.'],
  request_exists: [
    'A request between you two is already pending.',
    'Đã có lời mời kết bạn đang chờ giữa hai người.',
  ],
  request_not_found: ['That request no longer exists.', 'Lời mời đó không còn tồn tại.'],
  not_addressee: [
    'Only the recipient can answer this request.',
    'Chỉ người nhận mới có thể trả lời lời mời này.',
  ],
  not_friends: ['You are not friends with that player.', 'Bạn không phải bạn bè của người chơi đó.'],
  not_authenticated: ['Please sign in again.', 'Vui lòng đăng nhập lại.'],
}

export function mapSocialError(error: unknown): string {
  const message = errorMessage(error)
  for (const [key, friendly] of Object.entries(socialErrorMessages)) {
    if (message.includes(key)) return tr(friendly[0], friendly[1])
  }
  return message
}