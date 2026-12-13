import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { MoonLoader } from '../components/ui/MoonLoader'
import { errorMessage } from '../lib/errors'
import { getGameState, type GameState } from '../lib/games'
import { getCharacters } from '../lib/progress'
import { FACTIONS, getRole, type Faction } from '../lib/roles'
import { supabase } from '../lib/supabase'
import { openVillageChannel } from '../lib/villageChannel'
import { useAuthStore } from '../stores/authStore'
import { isCharacterChoice, type CharacterChoice } from '../three/village/characterModels'
import { VillageScene } from '../three/village/VillageScene'
import type {
  CameraSettings,
  VillageCinematic,
  VillageCinematicKind,
  VillageEffect,
  VillagePhase,
  VillagePosition,
  VillagePositions,
} from '../three/village/types'

type StoredPosition = VillagePosition & { at: number }

const DEFAULT_CAMERA: CameraSettings = { sensitivity: 1, invertY: false }

const ACTION_FX: Record<
  string,
  { kind: VillageCinematicKind; color: string; label: string }
> = {
  inspect: { kind: 'vision', color: '#5f9bff', label: 'Scrying' },
  protect: { kind: 'ward', color: '#e8c66a', label: 'Golden ward' },
  heal: { kind: 'potion', color: '#7ddc8a', label: 'Healing draught' },
  poison: { kind: 'potion', color: '#b07dff', label: 'Poison vial' },
  kill: { kind: 'hunt', color: '#d85353', label: 'Pack hunt' },
  override: { kind: 'hunt', color: '#d85353', label: 'Alpha command' },
  silent_kill: { kind: 'hunt', color: '#a8456e', label: 'Silent kill' },
  curse: { kind: 'hunt', color: '#8a5a9e', label: 'Wolven curse' },
}

function loadCameraSettings(): CameraSettings {
  try {
    const raw = localStorage.getItem('nightfall:camera')
    if (!raw) return DEFAULT_CAMERA
    const parsed = JSON.parse(raw) as Partial<CameraSettings>
    const sensitivity = Number(parsed.sensitivity)
    return {
      sensitivity: Number.isFinite(sensitivity)
        ? Math.min(2, Math.max(0.4, sensitivity))
        : 1,
      invertY: Boolean(parsed.invertY),
    }
  } catch {
    return DEFAULT_CAMERA
  }
}

function phaseLabel(state: GameState): string {
  const { phase } = state.game
  if (phase === 'role_reveal') return 'Role reveal'
  if (phase === 'night') return `Night ${state.game.night_number}`
  if (phase === 'day') return `Day ${state.game.day_number}`
  if (phase === 'hunter') return 'Hunter’s shot'
  return 'Ended'
}

function friendlyError(error: unknown): string {
  const message = errorMessage(error)
  if (message.includes('not_a_player')) return 'Only the players of this match may walk its village.'
  if (message.includes('game_not_found')) return 'This hunt no longer exists.'
  if (message.includes('not_authenticated')) return 'Please sign in again.'
  return message
}

export default function VillagePage() {
  const { code = '' } = useParams()
  const user = useAuthStore((state) => state.user)
  const profileCharacter = useAuthStore((state) => state.profile?.character)
  const [state, setState] = useState<GameState | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [positions, setPositions] = useState<Record<string, StoredPosition>>({})
  const [characters, setCharacters] = useState<Record<string, CharacterChoice>>({})
  const [desktop, setDesktop] = useState(true)
  const [tryAnyway, setTryAnyway] = useState(false)
  const [cameraSettings, setCameraSettings] = useState<CameraSettings>(loadCameraSettings)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [cameraResetAt, setCameraResetAt] = useState(0)
  const sendRef = useRef<((x: number, z: number, yaw: number) => void) | null>(null)

  useEffect(() => {
    try {
      localStorage.setItem('nightfall:camera', JSON.stringify(cameraSettings))
    } catch {
      // Storage can be unavailable in private mode; defaults still apply.
    }
  }, [cameraSettings])

  const webglOk = useMemo(() => {
    try {
      const canvas = document.createElement('canvas')
      return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'))
    } catch {
      return false
    }
  }, [])

  useEffect(() => {
    const query = window.matchMedia('(min-width: 900px) and (pointer: fine)')
    const update = () => setDesktop(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  const refresh = useCallback(async () => {
    try {
      const next = await getGameState(code)
      if (!next) {
        setError('This hunt no longer exists.')
        setStatus('error')
        return
      }
      setState(next)
      setStatus('ready')
    } catch (err) {
      setError(friendlyError(err))
      setStatus('error')
    }
  }, [code])

  useEffect(() => {
    setStatus('loading')
    void refresh()
  }, [refresh])

  const gameId = state?.game.id

  useEffect(() => {
    if (!gameId) return
    const sb = supabase
    if (!sb) return
    const channel = sb
      .channel(`village-session:${gameId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'game_sessions', filter: `id=eq.${gameId}` },
        () => void refresh(),
      )
      .subscribe()
    const timer = window.setInterval(() => void refresh(), 9000)
    return () => {
      window.clearInterval(timer)
      void sb.removeChannel(channel)
    }
  }, [gameId, refresh])

  useEffect(() => {
    if (!state || !gameId) return
    const ids = state.players.map((player) => player.user_id)
    let cancelled = false
    void getCharacters(ids)
      .then((map) => {
        if (cancelled) return
        const next: Record<string, CharacterChoice> = {}
        for (const [id, value] of Object.entries(map)) {
          if (isCharacterChoice(value)) next[id] = value
        }
        setCharacters(next)
      })
      .catch(() => {
        // Bots and unreadable profiles fall back to a per-user look.
      })
    return () => {
      cancelled = true
    }
    // The roster is frozen once the match starts; one read per game is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId])

  const roomCode = state?.game.room_code
  const userId = user?.id

  useEffect(() => {
    if (!roomCode || !userId || !state) return
    const roster = new Set(state.players.map((player) => player.user_id))
    const connection = openVillageChannel(roomCode, userId, (message) => {
      if (message.user_id === userId || !roster.has(message.user_id)) return
      const clamp = (value: number) => Math.max(-32, Math.min(32, value))
      setPositions((previous) => ({
        ...previous,
        [message.user_id]: {
          x: clamp(message.x),
          z: clamp(message.z),
          yaw: message.yaw,
          at: Date.now(),
        },
      }))
    })
    if (!connection) return
    sendRef.current = connection.send

    const prune = window.setInterval(() => {
      setPositions((previous) => {
        const now = Date.now()
        let changed = false
        const next: Record<string, StoredPosition> = {}
        for (const [id, position] of Object.entries(previous)) {
          if (now - position.at < 20000) next[id] = position
          else changed = true
        }
        return changed ? next : previous
      })
    }, 5000)

    return () => {
      window.clearInterval(prune)
      sendRef.current = null
      connection.close()
    }
    // Roster is fixed once the match starts, so the room identity is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomCode, userId])

  const onMove = useCallback((x: number, z: number, yaw: number) => {
    sendRef.current?.(x, z, yaw)
  }, [])

  const effects = useMemo(() => {
    const map: Record<string, VillageEffect | undefined> = {}
    if (!state?.me) return map
    const ended = state.game.phase === 'ended'
    if (ended && state.reveal) {
      for (const reveal of state.reveal) {
        const role = getRole(reveal.role_key)
        if (!role) continue
        map[reveal.user_id] = {
          color: FACTIONS[role.faction].color,
          kind: 'reveal',
          label: role.name,
        }
      }
      return map
    }
    for (const player of state.players) {
      if (player.user_id === userId) {
        const role = getRole(state.me.role_key)
        if (role) {
          map[player.user_id] = {
            color: FACTIONS[role.faction].color,
            kind: 'self',
            label: role.name,
          }
        }
        continue
      }
      const packmate = state.pack?.find((member) => member.user_id === player.user_id)
      if (packmate) {
        const role = getRole(packmate.role_key)
        map[player.user_id] = {
          color: role ? FACTIONS[role.faction].color : '#d85353',
          kind: 'pack',
          label: role?.name ?? 'Wolf',
        }
      }
    }
    return map
  }, [state, userId])

  const cinematicRequest = useMemo<VillageCinematic | null>(() => {
    if (!state?.me || !userId) return null
    const own = getRole(state.me.role_key)
    if (!own) return null
    if (state.game.phase === 'night') {
      const actions = state.night.my_actions.filter((entry) => entry.action !== 'skip')
      const last = actions[actions.length - 1]
      if (!last) return null
      const fx = ACTION_FX[last.action]
      if (!fx) return null
      return {
        key: `${state.game.id}:n${state.game.night_number}:${last.action}:${last.target_user_id ?? 'none'}`,
        kind: fx.kind,
        color: fx.color,
        title: own.name,
        subtitle: fx.label,
      }
    }
    if (state.game.phase === 'hunter' && state.pending_hunter === userId) {
      return {
        key: `${state.game.id}:hunter`,
        kind: 'shot',
        color: '#ffd98a',
        title: own.name,
        subtitle: 'Last shot',
      }
    }
    return null
  }, [state, userId])

  const [cinematic, setCinematic] = useState<VillageCinematic | null>(null)
  const seenCinematics = useRef<Set<string>>(new Set())

  useEffect(() => {
    if (!cinematicRequest) return
    if (seenCinematics.current.has(cinematicRequest.key)) return
    seenCinematics.current.add(cinematicRequest.key)
    setCinematic(cinematicRequest)
  }, [cinematicRequest])

  useEffect(() => {
    if (!cinematic) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCinematic(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cinematic])

  const finishCinematic = useCallback(() => setCinematic(null), [])

  const scenePlayers = useMemo(() => {
    if (!state) return []
    const selfKind = isCharacterChoice(profileCharacter) ? profileCharacter : undefined
    return state.players.map((player) => ({
      ...player,
      character:
        characters[player.user_id] ??
        (player.user_id === user?.id ? selfKind : undefined),
    }))
  }, [state, characters, profileCharacter, user?.id])

  if (status === 'loading') {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-midnight">
        <MoonLoader label="Walking into the village…" />
      </div>
    )
  }

  if (status === 'error' || !state) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-midnight px-6">
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-charcoal/70 p-8 text-center backdrop-blur">
          <p className="font-display text-2xl text-white">The village is out of reach</p>
          <p className="mt-3 text-sm text-crimson">{error ?? 'Could not open this village.'}</p>
          <Link
            to={`/game/${code}`}
            className="mt-6 inline-flex items-center justify-center rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-midnight transition hover:brightness-110"
          >
            Back to the table
          </Link>
        </div>
      </div>
    )
  }

  if (!webglOk || (!desktop && !tryAnyway)) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-midnight px-6">
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-charcoal/70 p-8 text-center backdrop-blur">
          <p className="font-display text-2xl text-white">
            {webglOk ? 'The village needs a larger window' : 'This device cannot render the village'}
          </p>
          <p className="mt-3 text-sm text-white/50">
            {webglOk
              ? 'The 3D village is desktop-first. On this screen the command table keeps every action, ballot, and whisper available.'
              : 'WebGL is unavailable here. The command table works everywhere, with the full match unchanged.'}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              to={`/game/${code}`}
              className="inline-flex items-center justify-center rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-midnight transition hover:brightness-110"
            >
              Open command table
            </Link>
            {webglOk && (
              <button
                type="button"
                onClick={() => setTryAnyway(true)}
                className="rounded-lg border border-white/15 px-5 py-2.5 text-sm text-white/70 transition hover:border-white/30 hover:text-white"
              >
                Try the village anyway
              </button>
            )}
          </div>
        </div>
      </div>
    )
  }

  const me = state.me
  const myRole = me ? getRole(me.role_key) : null
  const myFaction = myRole ? FACTIONS[myRole.faction] : null
  const aliveCount = state.players.filter((player) => player.is_alive).length
  const packNames =
    state.pack?.filter((member) => member.user_id !== userId).map((member) => member.username) ??
    []
  const ended = state.game.phase === 'ended'
  const winner =
    ended && state.game.winner_faction
      ? (FACTIONS[state.game.winner_faction as Faction]?.label ?? state.game.winner_faction)
      : null
  const scenePositions: VillagePositions = positions
  // Only the wolf's own client ever sees the beast: transforming is gated on
  // the owner's hunt cinematic, so other clients never learn the role.
  const wolfForm = Boolean(myRole && myRole.faction === 'werewolf' && cinematic?.kind === 'hunt')

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#050811]">
      <div className="absolute inset-0">
        <VillageScene
          phase={state.game.phase as VillagePhase}
          players={scenePlayers}
          effects={effects}
          meId={user?.id ?? null}
          positions={scenePositions}
          cameraSettings={cameraSettings}
          cameraResetAt={cameraResetAt}
          cinematic={cinematic}
          onCinematicDone={finishCinematic}
          onMove={onMove}
          wolfForm={wolfForm}
        />
      </div>

      {cinematic && (
        <div className="absolute top-24 left-1/2 z-20 -translate-x-1/2">
          <div
            className="flex items-center gap-3 rounded-full border bg-black/75 px-4 py-2 backdrop-blur"
            style={{ borderColor: `${cinematic.color}66` }}
          >
            <span
              className="h-2 w-2 animate-pulse rounded-full"
              style={{ backgroundColor: cinematic.color }}
            />
            <p
              className="font-display text-xs tracking-[0.2em] uppercase"
              style={{ color: cinematic.color }}
            >
              {cinematic.title} · {cinematic.subtitle}
            </p>
            <button
              type="button"
              onClick={finishCinematic}
              className="rounded-md border border-white/20 px-2 py-0.5 text-[10px] text-white/60 transition hover:border-white/40 hover:text-white"
            >
              Skip · Esc
            </button>
          </div>
        </div>
      )}

      <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between gap-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="rounded-xl border border-white/10 bg-black/55 px-4 py-3 backdrop-blur">
            <p className="font-display text-sm tracking-[0.28em] text-gold uppercase">
              {state.game.room_name}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-white/50">
              <span className="font-mono tracking-[0.25em]">{state.game.room_code}</span>
              <span className="text-white/20">·</span>
              <span className="text-gold">{phaseLabel(state)}</span>
              <span className="text-white/20">·</span>
              <span>
                {aliveCount}/{state.players.length} standing
              </span>
              {winner && (
                <>
                  <span className="text-white/20">·</span>
                  <span className="text-emerald-300">{winner} prevailed</span>
                </>
              )}
            </div>
          </div>
          <div className="flex flex-col items-end gap-2">
            <div className="flex items-center gap-2">
              {state.game.is_practice && (
                <span className="rounded-full border border-moonlight/40 bg-moonlight/10 px-3 py-1 text-[10px] tracking-[0.15em] text-moonlight uppercase">
                  AI practice
                </span>
              )}
              <button
                type="button"
                onClick={() => setCameraOpen((open) => !open)}
                aria-expanded={cameraOpen}
                className="pointer-events-auto rounded-lg border border-white/15 bg-black/50 px-4 py-2 text-xs text-white/75 backdrop-blur transition hover:border-white/35 hover:text-white"
              >
                Camera
              </button>
              <Link
                to={`/game/${state.game.room_code}`}
                className="pointer-events-auto rounded-lg bg-gold px-4 py-2 text-xs font-medium text-midnight shadow-[0_0_24px_-8px_rgba(216,179,106,0.7)] transition hover:brightness-110"
              >
                Open command table
              </Link>
            </div>
            {cameraOpen && (
              <div className="pointer-events-auto w-64 rounded-xl border border-white/10 bg-black/70 p-4 text-[11px] text-white/65 backdrop-blur">
                <p className="text-[10px] tracking-[0.2em] text-white/35 uppercase">
                  Camera
                </p>
                <label className="mt-3 block">
                  <span className="flex items-center justify-between">
                    <span>Drag sensitivity</span>
                    <span className="text-white/40">
                      {cameraSettings.sensitivity.toFixed(1)}×
                    </span>
                  </span>
                  <input
                    type="range"
                    min={0.4}
                    max={2}
                    step={0.1}
                    value={cameraSettings.sensitivity}
                    onChange={(event) =>
                      setCameraSettings((settings) => ({
                        ...settings,
                        sensitivity: Number(event.target.value),
                      }))
                    }
                    className="mt-1 w-full accent-gold"
                  />
                </label>
                <label className="mt-3 flex items-center justify-between">
                  <span>Invert vertical drag</span>
                  <input
                    type="checkbox"
                    checked={cameraSettings.invertY}
                    onChange={(event) =>
                      setCameraSettings((settings) => ({
                        ...settings,
                        invertY: event.target.checked,
                      }))
                    }
                    className="h-3.5 w-3.5 accent-gold"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setCameraResetAt(Date.now())}
                  className="mt-3 w-full rounded-lg border border-white/15 px-3 py-1.5 text-white/70 transition hover:border-white/30 hover:text-white"
                >
                  Reset view
                </button>
                <p className="mt-3 text-[10px] leading-relaxed text-white/30">
                  Drag to orbit, scroll to zoom. The camera pulls in near walls and
                  cottages.
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="max-w-md rounded-xl border border-white/10 bg-black/50 px-4 py-3 text-[11px] leading-relaxed text-white/55 backdrop-blur">
            <p>
              <span className="text-white/85">WASD / arrow keys</span> to walk,{' '}
              <span className="text-white/85">Shift</span> to run,{' '}
              <span className="text-white/85">drag</span> to look,{' '}
              <span className="text-white/85">scroll</span> to zoom.
            </p>
            <p className="mt-1 text-white/35">
              Steps are cosmetic. Night calls, ballots, and whispers stay in the
              command table.
            </p>
            {me && !me.is_alive && (
              <p className="mt-1 text-crimson/80">You have fallen — you wander as a shade.</p>
            )}
          </div>

          {me && myRole && (
            <div
              className="w-full max-w-[280px] rounded-xl border bg-black/60 px-4 py-3 backdrop-blur sm:w-auto"
              style={{ borderColor: `${myFaction?.color ?? '#d8b36a'}55` }}
            >
              <p className="text-[10px] tracking-[0.2em] text-white/35 uppercase">
                Your role · sealed
              </p>
              <p
                className="mt-1 font-display text-lg"
                style={{ color: myFaction?.color ?? '#d8b36a' }}
              >
                {myRole.name}
              </p>
              <p className="text-[11px] text-white/45">
                {myFaction?.label} · only you can see this
              </p>
              {packNames.length > 0 && (
                <p className="mt-1 text-[11px] text-crimson/80">Pack: {packNames.join(', ')}</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}