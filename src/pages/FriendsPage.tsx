import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { LangToggle } from '../components/ui/LangToggle'
import { MoonLoader } from '../components/ui/MoonLoader'
import { avatarOf } from '../lib/avatars'
import { useT } from '../lib/lang'
import {
  cancelFriendRequest,
  listFriendRequests,
  listFriends,
  mapSocialError,
  removeFriend,
  respondFriendRequest,
  searchPlayers,
  sendFriendRequest,
  type Friend,
  type FriendRequest,
  type PlayerResult,
} from '../lib/social'
import { supabase } from '../lib/supabase'

export function FriendsPage() {
  const t = useT()
  const [friends, setFriends] = useState<Friend[]>([])
  const [requests, setRequests] = useState<FriendRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PlayerResult[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)

  const searchRef = useRef({ query: '', hasResults: false })
  searchRef.current = { query, hasResults: results !== null }

  const refresh = useCallback(async () => {
    try {
      const [nextFriends, nextRequests] = await Promise.all([listFriends(), listFriendRequests()])
      setFriends(nextFriends)
      setRequests(nextRequests)
      setError(null)
    } catch (err) {
      setError(mapSocialError(err))
    }
  }, [])

  useEffect(() => {
    void refresh().finally(() => setLoading(false))
  }, [refresh])

  useEffect(() => {
    const sb = supabase
    if (!sb) return
    const channel = sb
      .channel('friendships')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'friendships' },
        () => {
          void refresh()
          const { query: currentQuery, hasResults } = searchRef.current
          if (hasResults) {
            void searchPlayers(currentQuery)
              .then(setResults)
              .catch(() => {
                // keep the previous results; the action error banner already shows details
              })
          }
        },
      )
      .subscribe()
    return () => {
      void sb.removeChannel(channel)
    }
  }, [refresh])

  async function run(key: string, action: () => Promise<void>) {
    setBusy(key)
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(mapSocialError(err))
    } finally {
      setBusy(null)
    }
  }

  async function refreshSearch() {
    if (!results) return
    try {
      setResults(await searchPlayers(query))
    } catch {
      // keep the previous results; the action error banner already shows details
    }
  }

  async function handleSearch(event: FormEvent) {
    event.preventDefault()
    if (query.trim().length < 2) {
      setSearchError(t('Type at least 2 characters.', 'Nhập ít nhất 2 ký tự.'))
      return
    }
    setSearching(true)
    setSearchError(null)
    try {
      setResults(await searchPlayers(query))
    } catch (err) {
      setSearchError(mapSocialError(err))
    } finally {
      setSearching(false)
    }
  }

  async function act(key: string, action: () => Promise<void>) {
    await run(key, async () => {
      await action()
      await refresh()
      await refreshSearch()
    })
  }

  const incoming = requests.filter((r) => r.direction === 'incoming')
  const outgoing = requests.filter((r) => r.direction === 'outgoing')

  if (loading) return <MoonLoader label={t('Gathering allies…', 'Đang tập hợp đồng minh…')} />

  return (
    <div className="flex min-h-full flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-5">
        <Link to="/menu" className="font-display text-lg tracking-[0.35em] text-gold/90 uppercase">
          Nightfall
        </Link>
        <div className="flex items-center gap-3">
          <LangToggle compact />
          <Link to="/menu" className="text-sm text-white/60 transition hover:text-white">
            {t('Back to menu', 'Về menu')}
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 pb-20">
        <h1 className="font-display text-4xl text-white">
          {t('Allies in the dark', 'Đồng minh trong bóng tối')}
        </h1>
        <p className="mt-2 text-sm text-white/45">
          {t(
            'Trust is scarce in the village. Find players by name, send requests, and keep your friends close — they might still be wolves.',
            'Niềm tin thật hiếm hoi trong ngôi làng. Tìm người chơi theo tên, gửi lời mời và giữ bạn bè thật gần — biết đâu họ vẫn là ma sói.',
          )}
        </p>

        {error && (
          <p role="alert" className="mt-4 rounded-lg border border-crimson/40 bg-crimson/10 px-3 py-2 text-xs text-crimson">
            {error}
          </p>
        )}

        <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_360px]">
          <section className="flex flex-col gap-6">
            <div className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
              <h2 className="font-display text-lg text-gold">
                {t('Find a player', 'Tìm người chơi')}
              </h2>
              <form onSubmit={handleSearch} className="mt-4 flex items-end gap-2">
                <div className="flex-1">
                  <Input
                    label={t('Username', 'Tên người chơi')}
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value)
                      setSearchError(null)
                    }}
                    placeholder={t('Search by username…', 'Tìm theo tên người chơi…')}
                  />
                </div>
                <Button type="submit" variant="ghost" loading={searching}>
                  {t('Search', 'Tìm kiếm')}
                </Button>
              </form>
              {searchError && <p className="mt-2 text-xs text-crimson">{searchError}</p>}

              {results !== null && (
                <ul className="mt-4 flex flex-col gap-2">
                  {results.length === 0 ? (
                    <li className="text-xs text-white/35">
                      {t('No players match that name.', 'Không có người chơi nào khớp tên đó.')}
                    </li>
                  ) : (
                    results.map((player) => (
                      <li
                        key={player.user_id}
                        className="flex items-center gap-3 rounded-xl border border-white/8 bg-white/[0.03] px-4 py-3"
                      >
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border font-display text-sm ${avatarOf(player.avatar).ring} ${avatarOf(player.avatar).disc}`}
                        >
                          {player.username.charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm text-white">{player.username}</p>
                          <p className="text-[10px] tracking-[0.15em] text-white/35 uppercase">
                            {t(`Level ${player.level}`, `Cấp ${player.level}`)}
                          </p>
                        </div>
                        {player.relation === 'none' && (
                          <button
                            type="button"
                            disabled={busy === `add:${player.user_id}`}
                            onClick={() =>
                              void act(`add:${player.user_id}`, () =>
                                sendFriendRequest(player.user_id),
                              )
                            }
                            className="rounded-lg border border-gold/40 px-3 py-1 text-[11px] text-gold transition hover:bg-gold/10 disabled:opacity-40"
                          >
                            {t('Add friend', 'Kết bạn')}
                          </button>
                        )}
                        {player.relation === 'outgoing' && (
                          <span className="text-[11px] text-white/35">
                            {t('Request sent', 'Đã gửi lời mời')}
                          </span>
                        )}
                        {player.relation === 'incoming' && (
                          <button
                            type="button"
                            disabled={busy === `add:${player.user_id}`}
                            onClick={() =>
                              void act(`add:${player.user_id}`, () =>
                                sendFriendRequest(player.user_id),
                              )
                            }
                            className="rounded-lg border border-emerald-400/40 px-3 py-1 text-[11px] text-emerald-300 transition hover:bg-emerald-400/10 disabled:opacity-40"
                          >
                            {t('Accept', 'Chấp nhận')}
                          </button>
                        )}
                        {player.relation === 'friend' && (
                          <button
                            type="button"
                            disabled={busy === `remove:${player.user_id}`}
                            onClick={() => {
                              if (
                                confirm(
                                  t(
                                    `Remove ${player.username} from your friends?`,
                                    `Xóa ${player.username} khỏi danh sách bạn bè?`,
                                  ),
                                )
                              ) {
                                void act(`remove:${player.user_id}`, () =>
                                  removeFriend(player.user_id),
                                )
                              }
                            }}
                            className="text-[11px] text-crimson/80 transition hover:text-crimson disabled:opacity-40"
                          >
                            {t('Remove', 'Xóa')}
                          </button>
                        )}
                      </li>
                    ))
                  )}
                </ul>
              )}
            </div>

            <div className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-lg text-gold">{t('Friends', 'Bạn bè')}</h2>
                <span className="text-[11px] tracking-[0.15em] text-white/35 uppercase">
                  {t(`${friends.length} allied`, `${friends.length} đồng minh`)}
                </span>
              </div>
              {friends.length === 0 ? (
                <p className="mt-4 text-xs text-white/35">
                  {t(
                    'No allies yet. Search for a name above and send a request.',
                    'Chưa có đồng minh nào. Hãy tìm một cái tên ở trên và gửi lời mời.',
                  )}
                </p>
              ) : (
                <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                  {friends.map((friend) => (
                    <li
                      key={friend.user_id}
                      className="flex items-center gap-3 rounded-xl border border-white/8 bg-white/[0.03] px-4 py-3"
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border font-display text-sm ${avatarOf(friend.avatar).ring} ${avatarOf(friend.avatar).disc}`}
                      >
                        {friend.username.charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-white">{friend.username}</p>
                        <p className="text-[10px] tracking-[0.15em] text-white/35 uppercase">
                          {t(`Level ${friend.level}`, `Cấp ${friend.level}`)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy === `remove:${friend.user_id}`}
                        onClick={() => {
                          if (
                            confirm(
                              t(
                                `Remove ${friend.username} from your friends?`,
                                `Xóa ${friend.username} khỏi danh sách bạn bè?`,
                              ),
                            )
                          ) {
                            void act(`remove:${friend.user_id}`, () =>
                              removeFriend(friend.user_id),
                            )
                          }
                        }}
                        className="text-[11px] text-crimson/80 transition hover:text-crimson disabled:opacity-40"
                      >
                        {t('Remove', 'Xóa')}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <aside className="flex flex-col gap-6">
            <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
              <h2 className="font-display text-lg text-gold">
                {t('Incoming requests', 'Lời mời đến')}
              </h2>
              {incoming.length === 0 ? (
                <p className="mt-4 text-xs text-white/35">
                  {t('No one is asking for your trust.', 'Chưa ai tìm đến sự tin cậy của bạn.')}
                </p>
              ) : (
                <ul className="mt-4 flex flex-col gap-2">
                  {incoming.map((request) => (
                    <li
                      key={request.id}
                      className="flex items-center gap-3 rounded-xl border border-white/8 bg-white/[0.03] px-4 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-white">{request.username}</p>
                        <p className="text-[10px] tracking-[0.15em] text-white/35 uppercase">
                          {t(`Level ${request.level}`, `Cấp ${request.level}`)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy === `accept:${request.id}`}
                        onClick={() =>
                          void act(`accept:${request.id}`, () =>
                            respondFriendRequest(request.id, true),
                          )
                        }
                        className="rounded-lg border border-emerald-400/40 px-2.5 py-1 text-[11px] text-emerald-300 transition hover:bg-emerald-400/10 disabled:opacity-40"
                      >
                        {t('Accept', 'Chấp nhận')}
                      </button>
                      <button
                        type="button"
                        disabled={busy === `decline:${request.id}`}
                        onClick={() =>
                          void act(`decline:${request.id}`, () =>
                            respondFriendRequest(request.id, false),
                          )
                        }
                        className="text-[11px] text-white/40 transition hover:text-crimson disabled:opacity-40"
                      >
                        {t('Decline', 'Từ chối')}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
              <h2 className="font-display text-lg text-gold">
                {t('Sent requests', 'Lời mời đã gửi')}
              </h2>
              {outgoing.length === 0 ? (
                <p className="mt-4 text-xs text-white/35">
                  {t('No requests waiting for an answer.', 'Không có lời mời nào đang chờ hồi đáp.')}
                </p>
              ) : (
                <ul className="mt-4 flex flex-col gap-2">
                  {outgoing.map((request) => (
                    <li
                      key={request.id}
                      className="flex items-center gap-3 rounded-xl border border-white/8 bg-white/[0.03] px-4 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-white">{request.username}</p>
                        <p className="text-[10px] tracking-[0.15em] text-white/35 uppercase">
                          {t('Pending', 'Đang chờ')}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy === `cancel:${request.id}`}
                        onClick={() =>
                          void act(`cancel:${request.id}`, () =>
                            cancelFriendRequest(request.id),
                          )
                        }
                        className="text-[11px] text-white/40 transition hover:text-white disabled:opacity-40"
                      >
                        {t('Cancel', 'Hủy')}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <p className="text-xs leading-relaxed text-white/30">
              {t(
                'Requests and answers sync live. Friendships never expose private match data — roles, ballots, and night actions stay sealed by the server.',
                'Lời mời và hồi đáp được đồng bộ trực tiếp. Tình bạn không bao giờ làm lộ dữ liệu trận đấu riêng tư — vai trò, lá phiếu và hành động ban đêm đều được máy chủ niêm phong.',
              )}
            </p>
          </aside>
        </div>
      </main>
    </div>
  )
}