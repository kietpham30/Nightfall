import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { LangToggle } from '../components/ui/LangToggle'
import { useT } from '../lib/lang'
import { mapOf } from '../lib/maps'
import {
  createRoom,
  joinRoom,
  listPublicRooms,
  mapRoomError,
  type PublicRoom,
} from '../lib/rooms'
import { supabase } from '../lib/supabase'

export function RoomsPage() {
  const navigate = useNavigate()
  const t = useT()
  const [rooms, setRooms] = useState<PublicRoom[]>([])
  const [loadingRooms, setLoadingRooms] = useState(true)
  const [listError, setListError] = useState<string | null>(null)

  const [code, setCode] = useState('')
  const [joinPassword, setJoinPassword] = useState('')
  const [needsPassword, setNeedsPassword] = useState(false)
  const [joining, setJoining] = useState(false)
  const [joinError, setJoinError] = useState<string | null>(null)

  const [showCreate, setShowCreate] = useState(true)
  const [name, setName] = useState('')
  const [visibility, setVisibility] = useState<'private' | 'public'>('private')
  const [maxPlayers, setMaxPlayers] = useState(20)
  const [createPassword, setCreatePassword] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      setRooms(await listPublicRooms())
      setListError(null)
    } catch (error) {
      setListError(mapRoomError(error))
    } finally {
      setLoadingRooms(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    const sb = supabase
    if (!sb) return
    const channel = sb
      .channel('public-rooms')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms' }, () => {
        void refresh()
      })
      .subscribe()
    return () => {
      void sb.removeChannel(channel)
    }
  }, [refresh])

  async function handleJoinByCode(event: FormEvent) {
    event.preventDefault()
    setJoinError(null)
    setJoining(true)
    try {
      const ticket = await joinRoom(code, joinPassword)
      navigate(`/rooms/${ticket.room_code}`)
    } catch (error) {
      const message = mapRoomError(error)
      if (message.toLowerCase().includes('password')) {
        setNeedsPassword(true)
        setJoinError(
          joinPassword
            ? t('Wrong room password.', 'Sai mật khẩu phòng.')
            : t('This room needs a password.', 'Phòng này cần mật khẩu.'),
        )
      } else {
        setJoinError(message)
      }
    } finally {
      setJoining(false)
    }
  }

  async function handleCreate(event: FormEvent) {
    event.preventDefault()
    setCreateError(null)
    setCreating(true)
    try {
      const ticket = await createRoom({
        name,
        visibility,
        maxPlayers,
        password: visibility === 'private' ? createPassword : undefined,
      })
      navigate(`/rooms/${ticket.room_code}`)
    } catch (error) {
      setCreateError(mapRoomError(error))
    } finally {
      setCreating(false)
    }
  }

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
        <h1 className="font-display text-4xl text-white">{t('The gathering', 'Buổi tụ họp')}</h1>
        <p className="mt-2 text-sm text-white/50">
          {t('Join a village or open your own gates.', 'Gia nhập một ngôi làng hoặc mở cổng của riêng bạn.')}
        </p>

        <div className="mt-8 grid gap-6 lg:grid-cols-[340px_1fr]">
          <div className="flex flex-col gap-6">
            <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
              <h2 className="font-display text-lg text-gold">
                {t('Join by code', 'Tham gia bằng mã')}
              </h2>
              <form onSubmit={handleJoinByCode} className="mt-4 flex flex-col gap-4">
                <Input
                  label={t('Room code', 'Mã phòng')}
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value.toUpperCase())
                    setNeedsPassword(false)
                    setJoinError(null)
                  }}
                  placeholder={t('e.g. Q6V7UF', 'ví dụ: Q6V7UF')}
                  maxLength={6}
                  className="font-mono tracking-[0.3em] uppercase"
                />
                {needsPassword && (
                  <Input
                    label={t('Room password', 'Mật khẩu phòng')}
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
                <Button type="submit" loading={joining} disabled={code.trim().length < 4}>
                  {t('Join room', 'Tham gia phòng')}
                </Button>
              </form>
            </section>

            <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg text-gold">
                  {t('Create a room', 'Tạo phòng')}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowCreate((value) => !value)}
                  className="text-xs text-white/50 transition hover:text-white"
                >
                  {showCreate ? t('Hide', 'Ẩn') : t('Open', 'Mở')}
                </button>
              </div>

              {showCreate && (
                <form onSubmit={handleCreate} className="mt-4 flex flex-col gap-4">
                  <Input
                    label={t('Room name', 'Tên phòng')}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t('Forgotten Village', 'Ngôi làng bị lãng quên')}
                    maxLength={40}
                  />
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="visibility" className="text-xs font-medium tracking-wide text-white/60 uppercase">
                      {t('Visibility', 'Hiển thị')}
                    </label>
                    <select
                      id="visibility"
                      value={visibility}
                      onChange={(e) => setVisibility(e.target.value as 'private' | 'public')}
                      className="rounded-lg border border-white/12 bg-white/[0.04] px-3.5 py-2.5 text-sm text-white transition focus:border-gold/70 focus:outline-none"
                    >
                      <option value="private" className="bg-charcoal">
                        {t('Private — invite code only', 'Riêng tư — chỉ vào bằng mã mời')}
                      </option>
                      <option value="public" className="bg-charcoal">
                        {t('Public — listed in browser', 'Công khai — hiển thị trong danh sách')}
                      </option>
                    </select>
                  </div>
                  <Input
                    label={t('Player capacity', 'Sức chứa người chơi')}
                    type="number"
                    min={4}
                    max={20}
                    value={maxPlayers}
                    onChange={(e) => setMaxPlayers(Number(e.target.value))}
                    hint={t('4–20 players', '4–20 người chơi')}
                  />
                  {visibility === 'private' && (
                    <Input
                      label={t('Password (optional)', 'Mật khẩu (không bắt buộc)')}
                      type="password"
                      value={createPassword}
                      onChange={(e) => setCreatePassword(e.target.value)}
                      placeholder={t(
                        'Leave empty for code-only access',
                        'Để trống nếu chỉ dùng mã phòng',
                      )}
                    />
                  )}
                  {createError && (
                    <p role="alert" className="rounded-lg border border-crimson/40 bg-crimson/10 px-3 py-2 text-xs text-crimson">
                      {createError}
                    </p>
                  )}
                  <Button type="submit" loading={creating}>
                    {t('Open room', 'Mở phòng')}
                  </Button>
                </form>
              )}
            </section>
          </div>

          <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg text-gold">
                {t('Public rooms', 'Phòng công khai')}
              </h2>
              <span className="text-xs text-white/35">
                {t(`${rooms.length} live`, `${rooms.length} đang mở`)}
              </span>
            </div>

            {listError && (
              <p role="alert" className="mt-4 rounded-lg border border-crimson/40 bg-crimson/10 px-3 py-2 text-xs text-crimson">
                {listError}
              </p>
            )}

            {loadingRooms ? (
              <p className="mt-6 text-sm text-white/40">
                {t('Scanning the village…', 'Đang quét ngôi làng…')}
              </p>
            ) : rooms.length === 0 ? (
              <p className="mt-6 text-sm text-white/40">
                {t(
                  'No public rooms right now. Open one and it will appear here.',
                  'Hiện không có phòng công khai. Hãy mở một phòng và nó sẽ xuất hiện ở đây.',
                )}
              </p>
            ) : (
              <ul className="mt-4 flex flex-col gap-3">
                {rooms.map((room) => (
                  <li
                    key={room.id}
                    className="flex items-center justify-between gap-4 rounded-xl border border-white/8 bg-white/[0.03] px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-display text-base text-white">{room.name}</p>
                      <p className="mt-0.5 text-xs text-white/40">
                        {t(
                          `Host ${room.host_username ?? 'unknown'}`,
                          `Chủ phòng ${room.host_username ?? 'không rõ'}`,
                        )}{' '}
                        · {room.player_count}/{room.max_players} {t('players', 'người')} ·{' '}
                        {mapOf(room.map).label}
                        {room.is_locked ? t(' · locked', ' · đã khóa') : ''}
                      </p>
                    </div>
                    <Button variant="ghost" onClick={() => navigate(`/rooms/${room.code}`)}>
                      {t('View', 'Xem')}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </main>
    </div>
  )
}
