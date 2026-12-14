import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AppearancePicker } from '../components/lobby/AppearancePicker'
import { GameSetup, deckStats, type RoomSetup } from '../components/lobby/GameSetup'
import { Ambience } from '../components/Ambience'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { Kbd } from '../components/ui/Kbd'
import { LangToggle } from '../components/ui/LangToggle'
import { MoonLoader } from '../components/ui/MoonLoader'
import { avatarOf } from '../lib/avatars'
import { defaultRoleDeck, startGame } from '../lib/games'
import { useT } from '../lib/lang'
import { MAP_PRESETS, mapOf } from '../lib/maps'
import {
  closeRoom,
  getRoomByCode,
  getRoomMembers,
  joinRoom,
  kickMember,
  leaveRoom,
  mapRoomError,
  setReady,
  setRoomLock,
  updateRoomMap,
  updateRoomSettings,
  type Room,
  type RoomMember,
} from '../lib/rooms'
import { supabase } from '../lib/supabase'
import { useAuthStore } from '../stores/authStore'

export function LobbyPage() {
  const t = useT()
  const { code = '' } = useParams()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)

  const [room, setRoom] = useState<Room | null>(null)
  const [members, setMembers] = useState<RoomMember[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [copied, setCopied] = useState<'code' | 'link' | null>(null)

  const [joinPassword, setJoinPassword] = useState('')
  const [joinError, setJoinError] = useState<string | null>(null)
  const [joining, setJoining] = useState(false)

  const refresh = useCallback(async () => {
    try {
      const next = await getRoomByCode(code)
      if (!next) {
        setRoom(null)
        setStatus('missing')
        return
      }
      setRoom(next)
      setMembers(await getRoomMembers(next.id))
      setStatus('ready')
    } catch (err) {
      setError(mapRoomError(err))
      setStatus('error')
    }
  }, [code])

  useEffect(() => {
    setStatus('loading')
    void refresh()
  }, [refresh])

  const roomId = room?.id

  useEffect(() => {
    const sb = supabase
    if (!sb || !roomId) return
    const channel = sb
      .channel(`room:${roomId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${roomId}` },
        () => void refresh(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'room_members', filter: `room_id=eq.${roomId}` },
        () => void refresh(),
      )
      .subscribe()
    return () => {
      void sb.removeChannel(channel)
    }
  }, [roomId, refresh])

  const me = members.find((m) => m.user_id === user?.id)
  const isMember = Boolean(me)
  const isHost = room?.host_id === user?.id
  const host = members.find((m) => m.user_id === room?.host_id)
  const readyCount = members.filter((m) => m.is_ready).length

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key.toLowerCase() !== 'r') return
      const target = event.target as HTMLElement | null
      if (
        target &&
        (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)
      ) {
        return
      }
      if (!isMember || !room || busy) return
      event.preventDefault()
      void run('ready', () => setReady(room.id, !me?.is_ready))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isMember, room, busy, me?.is_ready])

  const setupDeck =
    room?.deck_mode === 'custom' ? (room.custom_deck ?? []) : defaultRoleDeck(members.length)
  const setupStats = deckStats(setupDeck, members.length)
  const setupReady =
    room?.deck_mode === 'custom' ? setupStats.sizeOk && setupStats.wolvesOk : true
  const [setupDirty, setSetupDirty] = useState(false)
  const allReady = members.length >= 4 && members.every((m) => m.is_ready)
  const canStart = allReady && setupReady && !setupDirty

  useEffect(() => {
    if (room && room.status !== 'lobby') {
      navigate(`/village/${room.code}`)
    }
  }, [room, navigate])

  async function run(key: string, action: () => Promise<void>) {
    setBusy(key)
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(mapRoomError(err))
    } finally {
      setBusy(null)
    }
  }

  async function saveSetup(setup: RoomSetup): Promise<boolean> {
    if (!room) return false
    setBusy('setup')
    setError(null)
    try {
      await updateRoomSettings({
        roomId: room.id,
        deckMode: setup.deckMode,
        customDeck: setup.customDeck,
        settings: setup.settings,
      })
      return true
    } catch (err) {
      setError(mapRoomError(err))
      return false
    } finally {
      setBusy(null)
    }
  }

  async function copy(value: string, kind: 'code' | 'link') {    try {
      await navigator.clipboard.writeText(value)
      setCopied(kind)
      setTimeout(() => setCopied(null), 1500)
    } catch {
      setError(t('Could not copy to clipboard.', 'Không thể sao chép vào bộ nhớ tạm.'))
    }
  }

  async function handleJoin(event: FormEvent) {
    event.preventDefault()
    if (!room) return
    setJoining(true)
    setJoinError(null)
    try {
      await joinRoom(room.code, joinPassword)
      await refresh()
    } catch (err) {
      setJoinError(mapRoomError(err))
    } finally {
      setJoining(false)
    }
  }

  if (status === 'loading') return <MoonLoader label={t('Opening the gate…', 'Đang mở cổng…')} />

  if (status === 'missing') {
    return (
      <CenteredCard title={t('The gate is sealed', 'Cổng đã bị niêm phong')}>
        <p className="text-sm text-white/60">
          {t(
            'This room does not exist, was closed, or the invite code is wrong.',
            'Phòng này không tồn tại, đã bị đóng, hoặc mã mời không đúng.',
          )}
        </p>
        <Link
          to="/rooms"
          className="mt-6 inline-flex items-center justify-center rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-midnight transition hover:brightness-110"
        >
          {t('Browse rooms', 'Xem các phòng')}
        </Link>
      </CenteredCard>
    )
  }

  if (status === 'error' || !room) {
    return (
      <CenteredCard title={t('Something stirred in the dark', 'Có gì đó đang động đậy trong bóng tối')}>
        <p className="text-sm text-crimson">{error ?? t('Could not load this room.', 'Không thể tải phòng này.')}</p>
        <button
          type="button"
          onClick={() => void refresh()}
          className="mt-6 text-sm text-gold hover:underline"
        >
          {t('Try again', 'Thử lại')}
        </button>
      </CenteredCard>
    )
  }

  return (
    <div className="flex min-h-full flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-5">
        <Link to="/rooms" className="font-display text-lg tracking-[0.35em] text-gold/90 uppercase">
          Nightfall
        </Link>
        <div className="flex items-center gap-3">
          <Link to="/rooms" className="text-sm text-white/60 transition hover:text-white">
            {t('All rooms', 'Tất cả phòng')}
          </Link>
          <LangToggle compact />
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 pb-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[10px] font-medium tracking-[0.35em] text-white/30 uppercase">
              {t('Lobby', 'Phòng chờ')}
            </p>
            <h1 className="mt-2 truncate font-display text-3xl text-white sm:text-4xl">{room.name}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-white/45">
              <span className="rounded border border-white/12 bg-white/[0.03] px-2 py-0.5 font-mono tracking-[0.25em] text-white/70">
                {room.code}
              </span>
              <span className="tracking-[0.15em] text-white/40 uppercase">
                {room.visibility === 'public' ? t('Public', 'Công khai') : t('Private', 'Riêng tư')}
              </span>
              {room.is_locked && (
                <span className="rounded bg-crimson/15 px-2 py-0.5 text-[10px] tracking-[0.12em] text-crimson uppercase">
                  {t('Locked', 'Đã khóa')}
                </span>
              )}
              <span className="flex items-center gap-1.5">
                <span className="text-white/30">{t('Host', 'Chủ phòng')}</span>
                <span className="text-white/70">{host?.profiles?.username ?? t('unknown', 'không rõ')}</span>
              </span>
              <span className="text-white/20">·</span>
              <span>
                {members.length}/{room.max_players} {t('players', 'người chơi')}
              </span>
              <span className="text-white/20">·</span>
              <span
                className={
                  members.length > 0 && readyCount === members.length ? 'text-emerald-300/90' : ''
                }
              >
                {readyCount} {t('ready', 'sẵn sàng')}
              </span>
            </div>
          </div>
          {isMember && (
            <div className="flex gap-2">
              <Button
                variant={me?.is_ready ? 'ghost' : 'primary'}
                onClick={() => void run('ready', () => setReady(room.id, !me?.is_ready))}
                loading={busy === 'ready'}
              >
                {me?.is_ready ? t('Not ready', 'Chưa sẵn sàng') : t('Ready', 'Sẵn sàng')}
                <Kbd>R</Kbd>
              </Button>
              <Button
                variant="ghost"
                onClick={() =>
                  void run('leave', async () => {
                    await leaveRoom(room.id)
                    navigate('/rooms')
                  })
                }
                loading={busy === 'leave'}
              >
                {t('Leave', 'Rời phòng')}
              </Button>
            </div>
          )}
        </div>

        {error && (
          <p role="alert" className="mt-4 rounded-lg border border-crimson/40 bg-crimson/10 px-3 py-2 text-xs text-crimson">
            {error}
          </p>
        )}

        <section className="relative mt-6 overflow-hidden rounded-2xl border border-white/8 bg-charcoal/60 backdrop-blur">
          <Ambience mapKey={room.map} className="opacity-70" />
          <div className="relative flex flex-wrap items-end justify-between gap-6 p-6">
            <div className="min-w-0">
              <h2 className="font-display text-lg text-gold">{t('Ambience', 'Không khí')}</h2>
              <p className="mt-2 font-display text-2xl text-white">{mapOf(room.map).label}</p>
              <p className="mt-1 text-xs text-white/45">{mapOf(room.map).tagline}</p>
              <p className="mt-3 text-[11px] text-white/30">
                {isHost
                  ? t(
                      'Set the mood while the room is still a lobby. It is locked once the match begins.',
                      'Hãy chọn không khí khi phòng còn ở giai đoạn chờ. Lựa chọn sẽ bị khóa khi ván bắt đầu.',
                    )
                  : t('The host sets the mood of the village.', 'Chủ phòng quyết định không khí của ngôi làng.')}
              </p>
            </div>
            {isHost && (
              <div className="grid grid-cols-2 gap-2">
                {MAP_PRESETS.map((preset) => {
                  const selected = room.map === preset.key
                  return (
                    <button
                      key={preset.key}
                      type="button"
                      aria-pressed={selected}
                      disabled={busy !== null}
                      onClick={() => {
                        if (!selected) void run('map', () => updateRoomMap(room.id, preset.key))
                      }}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-[11px] transition disabled:opacity-50 ${
                        selected
                          ? 'border-gold/50 bg-gold/[0.08] text-white'
                          : 'border-white/10 bg-white/[0.03] text-white/60 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${preset.swatch}`} />
                      {preset.label}
                      {busy === 'map' && selected && <span className="text-gold/70">…</span>}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </section>

        <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_320px]">
          <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg text-gold">{t('Gathered souls', 'Những linh hồn tụ họp')}</h2>
              <span className="text-[10px] tracking-[0.2em] text-white/30 uppercase">
                {readyCount}/{members.length} {t('ready', 'sẵn sàng')}
              </span>
            </div>

            {members.length === 0 ? (
              <p className="mt-4 text-sm text-white/40">
                {t(
                  'Membership is hidden until you join this room.',
                  'Danh sách thành viên được ẩn cho đến khi bạn tham gia phòng này.',
                )}
              </p>
            ) : (
              <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                {members.map((member) => {
                  const name = member.profiles?.username ?? 'unknown'
                  const memberIsHost = member.user_id === room.host_id
                  return (
                    <li
                      key={member.user_id}
                      className="flex items-center gap-3 rounded-xl border border-white/8 bg-white/[0.03] px-4 py-3"
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border font-display text-sm ${avatarOf(member.profiles?.avatar).ring} ${avatarOf(member.profiles?.avatar).disc}`}
                      >
                        {name.charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-white">
                          {name}
                          {member.user_id === user?.id && (
                            <span className="ml-1.5 text-[10px] text-white/35">{t('(you)', '(bạn)')}</span>
                          )}
                        </p>
                        <p className="mt-0.5 flex items-center gap-2 text-[11px]">
                          {memberIsHost && (
                            <span className="tracking-[0.12em] text-gold uppercase">
                              {t('HOST', 'CHỦ PHÒNG')}
                            </span>
                          )}
                          <span
                            className={`inline-flex items-center gap-1.5 ${
                              member.is_ready ? 'text-emerald-400/90' : 'text-white/35'
                            }`}
                          >
                            <span
                              aria-hidden
                              className={`h-1 w-1 rounded-full ${
                                member.is_ready ? 'bg-emerald-400/90' : 'bg-white/30'
                              }`}
                            />
                            {member.is_ready ? t('Ready', 'Sẵn sàng') : t('Waiting', 'Đang chờ')}
                          </span>
                        </p>
                      </div>
                      {isHost && !memberIsHost && (
                        <button
                          type="button"
                          onClick={() => {
                            if (confirm(t(`Remove ${name} from the room?`, `Xóa ${name} khỏi phòng?`))) {
                              void run(`kick:${member.user_id}`, () =>
                                kickMember(room.id, member.user_id),
                              )
                            }
                          }}
                          disabled={busy === `kick:${member.user_id}`}
                          className="text-[11px] text-crimson/80 transition hover:text-crimson disabled:opacity-40"
                        >
                          {t('Remove', 'Xóa')}
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          <aside className="flex flex-col gap-6">
            {!isMember ? (
              <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
                <h2 className="font-display text-lg text-gold">{t('Join this room', 'Tham gia phòng này')}</h2>
                <form onSubmit={handleJoin} className="mt-4 flex flex-col gap-4">
                  {room.visibility === 'private' && (
                    <Input
                      label={t('Password (if set)', 'Mật khẩu (nếu có)')}
                      type="password"
                      value={joinPassword}
                      onChange={(e) => setJoinPassword(e.target.value)}
                      placeholder={t('Room password', 'Mật khẩu phòng')}
                    />
                  )}
                  {joinError && (
                    <p role="alert" className="rounded-lg border border-crimson/40 bg-crimson/10 px-3 py-2 text-xs text-crimson">
                      {joinError}
                    </p>
                  )}
                  <Button type="submit" className="w-full" loading={joining} disabled={room.is_locked}>
                    {room.is_locked ? t('Room locked', 'Phòng đã khóa') : t('Join room', 'Tham gia phòng')}
                  </Button>
                </form>
              </section>
            ) : (
              <>
                <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
                  <h2 className="font-display text-lg text-gold">{t('Invite', 'Lời mời')}</h2>
                  <p className="mt-1 text-[11px] leading-relaxed text-white/35">
                    {t(
                      'Share the code or the link — both lead to this table.',
                      'Chia sẻ mã hoặc liên kết — cả hai đều dẫn tới bàn này.',
                    )}
                  </p>
                  <div className="mt-3 rounded-xl border border-white/12 bg-black/30 px-3 py-3 text-center font-mono text-xl tracking-[0.4em] text-white">
                    {room.code}
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void copy(room.code, 'code')}
                      className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] text-white/60 transition hover:border-white/25 hover:text-white"
                    >
                      {copied === 'code' ? t('Code copied', 'Đã chép mã') : t('Copy code', 'Chép mã')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void copy(`${window.location.origin}/rooms/${room.code}`, 'link')}
                      className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] text-white/60 transition hover:border-white/25 hover:text-white"
                    >
                      {copied === 'link'
                        ? t('Link copied', 'Đã chép liên kết')
                        : t('Copy link', 'Chép liên kết')}
                    </button>
                  </div>
                </section>

                <AppearancePicker />

                <GameSetup
                  room={room}
                  playerCount={members.length}
                  isHost={isHost}
                  busy={busy}
                  onSave={saveSetup}
                  onDirtyChange={setSetupDirty}
                />

                {isHost && (
                  <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
                    <h2 className="font-display text-lg text-gold">{t('Host controls', 'Điều khiển chủ phòng')}</h2>
                    <Button
                      className="mt-4 w-full"
                      onClick={() =>
                        void run('start', async () => {
                          await startGame(room.id)
                        })
                      }
                      loading={busy === 'start'}
                      disabled={!canStart}
                    >
                      {t('Start match', 'Bắt đầu ván')}
                    </Button>
                    <p className="mt-2 text-[11px] leading-relaxed text-white/35">
                      {canStart
                        ? t(
                            'All souls are ready. The Game Master will deal the roles.',
                            'Mọi linh hồn đã sẵn sàng. Quản trò sẽ chia vai trò.',
                          )
                        : setupDirty
                          ? t('Save the match setup before starting.', 'Hãy lưu thiết lập ván trước khi bắt đầu.')
                          : !setupReady && members.length >= 4
                            ? t(
                                'The custom deck does not fit this table yet — ask the host to fix the setup.',
                                'Bộ bài tùy chỉnh chưa khớp với bàn này — hãy nhờ chủ phòng chỉnh lại thiết lập.',
                              )
                            : t(
                                `Need at least 4 players, all ready (${members.length}/4, ${readyCount} ready).`,
                                `Cần ít nhất 4 người chơi và tất cả đều sẵn sàng (${members.length}/4, ${readyCount} đã sẵn sàng).`,
                              )}
                    </p>
                    <div className="mt-4 flex items-center justify-between border-t border-white/8 pt-3">
                      <button
                        type="button"
                        onClick={() => void run('lock', () => setRoomLock(room.id, !room.is_locked))}
                        disabled={busy === 'lock'}
                        className="text-[11px] text-white/50 transition hover:text-white disabled:opacity-40"
                      >
                        {busy === 'lock'
                          ? '…'
                          : room.is_locked
                            ? t('Unlock room', 'Mở khóa phòng')
                            : t('Lock room', 'Khóa phòng')}
                      </button>
                      <button
                        type="button"
                        disabled={busy === 'close'}
                        onClick={() => {
                          if (
                            confirm(
                              t('Close this room for everyone?', 'Đóng phòng này với tất cả mọi người?'),
                            )
                          ) {
                            void run('close', async () => {
                              await closeRoom(room.id)
                              navigate('/rooms')
                            })
                          }
                        }}
                        className="text-[11px] text-crimson/70 transition hover:text-crimson disabled:opacity-40"
                      >
                        {busy === 'close' ? '…' : t('Close room', 'Đóng phòng')}
                      </button>
                    </div>
                  </section>
                )}
              </>
            )}

            <p className="text-xs leading-relaxed text-white/30">
              {t(
                "The host's deck and table rules are frozen when the match starts. Every role is dealt server-side; night actions and day ballots resolve deterministically in the database.",
                'Bộ bài và luật bàn của chủ phòng sẽ được khóa khi ván bắt đầu. Mọi vai trò được chia ở phía máy chủ; hành động ban đêm và lá phiếu ban ngày được xử lý tất định trong cơ sở dữ liệu.',
              )}
            </p>
          </aside>
        </div>
      </main>
    </div>
  )
}

function CenteredCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="flex min-h-full items-center justify-center px-6">
      <section className="w-full max-w-md rounded-2xl border border-white/8 bg-charcoal/60 p-8 text-center backdrop-blur">
        <h1 className="font-display text-2xl text-white">{title}</h1>
        <div className="mt-3">{children}</div>
      </section>
    </main>
  )
}
