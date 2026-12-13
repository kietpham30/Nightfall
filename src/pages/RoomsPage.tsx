import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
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
  const [rooms, setRooms] = useState<PublicRoom[]>([])
  const [loadingRooms, setLoadingRooms] = useState(true)
  const [listError, setListError] = useState<string | null>(null)

  const [code, setCode] = useState('')
  const [joinPassword, setJoinPassword] = useState('')
  const [needsPassword, setNeedsPassword] = useState(false)
  const [joining, setJoining] = useState(false)
  const [joinError, setJoinError] = useState<string | null>(null)

  const [showCreate, setShowCreate] = useState(false)
  const [name, setName] = useState('')
  const [visibility, setVisibility] = useState<'private' | 'public'>('private')
  const [maxPlayers, setMaxPlayers] = useState(12)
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
        setJoinError(joinPassword ? 'Wrong room password.' : 'This room needs a password.')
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
        <Link to="/menu" className="text-sm text-white/60 transition hover:text-white">
          Back to menu
        </Link>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 pb-20">
        <h1 className="font-display text-4xl text-white">The gathering</h1>
        <p className="mt-2 text-sm text-white/50">Join a village or open your own gates.</p>

        <div className="mt-8 grid gap-6 lg:grid-cols-[340px_1fr]">
          <div className="flex flex-col gap-6">
            <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
              <h2 className="font-display text-lg text-gold">Join by code</h2>
              <form onSubmit={handleJoinByCode} className="mt-4 flex flex-col gap-4">
                <Input
                  label="Room code"
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value.toUpperCase())
                    setNeedsPassword(false)
                    setJoinError(null)
                  }}
                  placeholder="e.g. Q6V7UF"
                  maxLength={6}
                  className="font-mono tracking-[0.3em] uppercase"
                />
                {needsPassword && (
                  <Input
                    label="Room password"
                    type="password"
                    value={joinPassword}
                    onChange={(e) => setJoinPassword(e.target.value)}
                    placeholder="Room password"
                  />
                )}
                {joinError && (
                  <p role="alert" className="rounded-lg border border-crimson/40 bg-crimson/10 px-3 py-2 text-xs text-crimson">
                    {joinError}
                  </p>
                )}
                <Button type="submit" loading={joining} disabled={code.trim().length < 4}>
                  Join room
                </Button>
              </form>
            </section>

            <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg text-gold">Create a room</h2>
                <button
                  type="button"
                  onClick={() => setShowCreate((value) => !value)}
                  className="text-xs text-white/50 transition hover:text-white"
                >
                  {showCreate ? 'Hide' : 'Open'}
                </button>
              </div>

              {showCreate && (
                <form onSubmit={handleCreate} className="mt-4 flex flex-col gap-4">
                  <Input
                    label="Room name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Forgotten Village"
                    maxLength={40}
                  />
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="visibility" className="text-xs font-medium tracking-wide text-white/60 uppercase">
                      Visibility
                    </label>
                    <select
                      id="visibility"
                      value={visibility}
                      onChange={(e) => setVisibility(e.target.value as 'private' | 'public')}
                      className="rounded-lg border border-white/12 bg-white/[0.04] px-3.5 py-2.5 text-sm text-white transition focus:border-gold/70 focus:outline-none"
                    >
                      <option value="private" className="bg-charcoal">
                        Private — invite code only
                      </option>
                      <option value="public" className="bg-charcoal">
                        Public — listed in browser
                      </option>
                    </select>
                  </div>
                  <Input
                    label="Player capacity"
                    type="number"
                    min={4}
                    max={24}
                    value={maxPlayers}
                    onChange={(e) => setMaxPlayers(Number(e.target.value))}
                    hint="4–24 players"
                  />
                  {visibility === 'private' && (
                    <Input
                      label="Password (optional)"
                      type="password"
                      value={createPassword}
                      onChange={(e) => setCreatePassword(e.target.value)}
                      placeholder="Leave empty for code-only access"
                    />
                  )}
                  {createError && (
                    <p role="alert" className="rounded-lg border border-crimson/40 bg-crimson/10 px-3 py-2 text-xs text-crimson">
                      {createError}
                    </p>
                  )}
                  <Button type="submit" loading={creating}>
                    Open room
                  </Button>
                </form>
              )}
            </section>
          </div>

          <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg text-gold">Public rooms</h2>
              <span className="text-xs text-white/35">{rooms.length} live</span>
            </div>

            {listError && (
              <p role="alert" className="mt-4 rounded-lg border border-crimson/40 bg-crimson/10 px-3 py-2 text-xs text-crimson">
                {listError}
              </p>
            )}

            {loadingRooms ? (
              <p className="mt-6 text-sm text-white/40">Scanning the village…</p>
            ) : rooms.length === 0 ? (
              <p className="mt-6 text-sm text-white/40">
                No public rooms right now. Open one and it will appear here.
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
                        Host {room.host_username ?? 'unknown'} · {room.player_count}/{room.max_players}{' '}
                        players · {mapOf(room.map).label}
                        {room.is_locked ? ' · locked' : ''}
                      </p>
                    </div>
                    <Button variant="ghost" onClick={() => navigate(`/rooms/${room.code}`)}>
                      View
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
