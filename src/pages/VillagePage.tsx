import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { GameChat } from '../components/game/GameChat'
import { RoleCard } from '../components/game/RoleCard'
import { AppearancePicker } from '../components/lobby/AppearancePicker'
import { MoonLoader } from '../components/ui/MoonLoader'
import { VoiceBar } from '../components/voice/VoiceBar'
import { errorMessage } from '../lib/errors'
import {
  confirmRole,
  dayTick,
  getGameState,
  nightTick,
  readyDayVote,
  submitCupidPair,
  submitDayVote,
  submitHunterShot,
  submitMayorVote,
  submitNightAction,
  type GameState,
  type NightActionKind,
} from '../lib/games'
import { mapOf, type MapKey } from '../lib/maps'
import { abandonPractice, mapPracticeError, practiceStep } from '../lib/practice'
import { getCharacters } from '../lib/progress'
import { getRoomByCode } from '../lib/rooms'
import { FACTIONS, getRole, type Faction } from '../lib/roles'
import { supabase } from '../lib/supabase'
import { openVillageChannel } from '../lib/villageChannel'
import { useAuthStore } from '../stores/authStore'
import { isCharacterChoice, type CharacterChoice } from '../three/village/characterModels'
import { BOUNDARY_RADIUS } from '../three/village/layout'
import { VillageScene } from '../three/village/VillageScene'
import type {
  CameraSettings,
  VillageCinematic,
  VillageCinematicKind,
  VillageEffect,
  VillagePhase,
  VillagePosition,
  VillagePositions,
  WorldFxEvent,
} from '../three/village/types'

type StoredPosition = VillagePosition & { at: number }

const DEFAULT_CAMERA: CameraSettings = { sensitivity: 1, invertY: false, mode: 'third' }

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
  pair: { kind: 'bond', color: '#e79bd0', label: 'Cupid’s bond' },
  swap: { kind: 'vision', color: '#c9a6ff', label: 'Fates exchanged' },
}

type UiActionKind = NightActionKind | 'vote' | 'mayor' | 'shot'

type UiAction = {
  kind: UiActionKind
  label: string
  targets: Set<string>
}

const PICK_VERBS: Record<UiActionKind, string> = {
  kill: 'Hunt',
  override: 'Command the pack against',
  silent_kill: 'Silently kill',
  curse: 'Curse',
  inspect: 'Inspect',
  protect: 'Raise a ward over',
  heal: 'Feed the draught to',
  poison: 'Poison',
  swap: 'Exchange fates with',
  pair: 'Bind as lovers',
  skip: 'Abstain',
  vote: 'Cast a ballot against',
  mayor: 'Elect as mayor',
  shot: 'Fire at',
}

const ACTION_ERRORS: Record<string, string> = {
  action_not_allowed: 'That action cannot be used right now.',
  target_not_allowed: 'That soul cannot be chosen.',
  invalid_target: 'That soul cannot be chosen.',
  invalid_action: 'That action is not part of the night script.',
  already_submitted: 'Your decision is already sealed.',
  action_already_submitted: 'Your decision is already sealed for tonight.',
  turn_timed_out: 'The call has passed. The night moves on without you.',
  one_potion_per_night: 'Only one potion may be used each night.',
  guardian_repeat: 'The ward cannot rest on the same soul twice in a row.',
  not_night: 'The night has passed.',
  not_your_turn: 'Not your call yet — the roles are called one by one.',
  not_day: 'The vote is closed.',
  not_day_phase: 'The day has passed.',
  vote_not_open: 'The ballot opens after the discussion.',
  mayor_not_open: 'The mayoral election is closed.',
  not_hunter: 'The last shot has passed.',
  dead_cannot: 'The dead cannot act.',
  dead_players_cannot_act: 'The dead cannot act.',
  not_a_player: 'Only the players of this match may act.',
}

function friendlyActionError(error: unknown): string {
  const message = errorMessage(error)
  for (const [key, friendly] of Object.entries(ACTION_ERRORS)) {
    if (message.includes(key)) return friendly
  }
  return message
}

function loadCameraSettings(): CameraSettings {  try {
    const raw = localStorage.getItem('nightfall:camera')
    if (!raw) return DEFAULT_CAMERA
    const parsed = JSON.parse(raw) as Partial<CameraSettings>
    const sensitivity = Number(parsed.sensitivity)
    return {
      sensitivity: Number.isFinite(sensitivity)
        ? Math.min(2, Math.max(0.4, sensitivity))
        : 1,
      invertY: Boolean(parsed.invertY),
      mode: parsed.mode === 'first' ? 'first' : 'third',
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
  const navigate = useNavigate()
  const user = useAuthStore((state) => state.user)
  const profileCharacter = useAuthStore((state) => state.profile?.character)
  const [state, setState] = useState<GameState | null>(null)
  const [mapKey, setMapKey] = useState<MapKey>('moonlit_village')
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [positions, setPositions] = useState<Record<string, StoredPosition>>({})
  const [characters, setCharacters] = useState<Record<string, CharacterChoice>>({})
  const [desktop, setDesktop] = useState(true)
  const [tryAnyway, setTryAnyway] = useState(false)
  const [cameraSettings, setCameraSettings] = useState<CameraSettings>(loadCameraSettings)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [appearanceOpen, setAppearanceOpen] = useState(false)
  const [roleOpen, setRoleOpen] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)
  const [reportsOpen, setReportsOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [nowTs, setNowTs] = useState(() => Date.now())
  const [cameraResetAt, setCameraResetAt] = useState(0)
  const revealShown = useRef<string | null>(null)
  const sendRef = useRef<((x: number, z: number, yaw: number) => void) | null>(null)

  const locked = Boolean(
    state &&
      (state.game.phase === 'night' ||
        state.game.phase === 'day' ||
        state.game.phase === 'hunter'),
  )
  // Seated play is first-person only: the stored third-person preference is
  // kept for free roam but never used during a live match.
  const sceneCameraSettings = useMemo<CameraSettings>(
    () => (locked ? { ...cameraSettings, mode: 'first' } : cameraSettings),
    [locked, cameraSettings],
  )

  useEffect(() => {
    try {
      localStorage.setItem('nightfall:camera', JSON.stringify(cameraSettings))
    } catch {
      // Storage can be unavailable in private mode; defaults still apply.
    }
  }, [cameraSettings])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key.toLowerCase() !== 'v') return
      if (locked) return
      const target = event.target as HTMLElement | null
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
      setCameraSettings((settings) => ({
        ...settings,
        mode: settings.mode === 'first' ? 'third' : 'first',
      }))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [locked])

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

  useEffect(() => {
    let active = true
    void getRoomByCode(code)
      .then((room) => {
        if (active && room?.map) setMapKey(room.map)
      })
      .catch(() => {
        // The chosen ambience is cosmetic; the hunt still loads without it.
      })
    return () => {
      active = false
    }
  }, [code])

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
    if (!state?.me || state.game.phase !== 'role_reveal') return
    if (revealShown.current === state.game.id) return
    revealShown.current = state.game.id
    setRoleOpen(true)
  }, [state])

  const practice = state?.game.is_practice ?? false
  const phase = state?.game.phase

  useEffect(() => {
    if (!practice || !gameId) return
    if (phase !== 'night' && phase !== 'day' && phase !== 'hunter') return
    let active = true
    let running = false
    const tick = async () => {
      if (!active || running) return
      running = true
      try {
        if (phase === 'day') await dayTick(gameId)
        else await practiceStep(gameId)
        if (active) await refresh()
      } catch (err) {
        if (active) setError(mapPracticeError(err))
      } finally {
        running = false
      }
    }
    const timer = window.setInterval(() => void tick(), 2600)
    void tick()
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [practice, phase, gameId, refresh])

  useEffect(() => {
    if (state?.game.phase !== 'day' || !state.day.deadline) return
    const timer = window.setInterval(() => setNowTs(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [state?.game.phase, state?.day.stage, state?.day.deadline])

  useEffect(() => {
    if (!roleOpen && !chatOpen && !reportsOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setRoleOpen(false)
      setChatOpen(false)
      setReportsOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [roleOpen, chatOpen, reportsOpen])

  const leavePractice = useCallback(async () => {
    if (!state || leaving) return
    setLeaving(true)
    try {
      await abandonPractice(state.game.id)
    } catch {
      // The table may already be gone.
    }
    navigate('/menu', { replace: true })
  }, [state, leaving, navigate])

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
      const limit = BOUNDARY_RADIUS + 2
      const clamp = (value: number) => Math.max(-limit, Math.min(limit, value))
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

  const [worldFx, setWorldFx] = useState<WorldFxEvent[]>([])
  const seenWorldFx = useRef<Set<string>>(new Set())
  const fxPrimed = useRef(false)

  const pushWorldFx = useCallback((event: WorldFxEvent) => {
    if (seenWorldFx.current.has(event.key)) return
    seenWorldFx.current.add(event.key)
    setWorldFx((list) => [...list, event])
    window.setTimeout(() => {
      setWorldFx((list) => list.filter((entry) => entry.key !== event.key))
    }, 5200)
  }, [])

  useEffect(() => {
    if (!state || !userId) return
    const game = state.game.id
    const night = state.game.night_number
    const day = state.game.day_number
    const collect: WorldFxEvent[] = []
    if (state.game.phase === 'night' && state.night.mine && state.night.call_total > 0) {
      collect.push({
        key: `${game}:call:${night}:${state.night.step}`,
        kind: 'call',
        color: '#e8c66a',
        userId,
      })
    }
    for (const death of state.summary.deaths ?? []) {
      collect.push({
        key: `${game}:soul:n${night}:${death.user_id}`,
        kind: 'soul',
        color: '#9fc6ff',
        userId: death.user_id,
      })
    }
    if (state.day_summary.executed) {
      collect.push({
        key: `${game}:judgment:d${day}:${state.day_summary.executed.user_id}`,
        kind: 'judgment',
        color: '#d85353',
        userId: state.day_summary.executed.user_id,
      })
    }
    for (const death of state.day_summary.extra_deaths ?? []) {
      collect.push({
        key: `${game}:soul:extra:d${day}:${death.user_id}`,
        kind: 'soul',
        color: '#9fc6ff',
        userId: death.user_id,
      })
    }
    if (state.game.phase === 'day' && state.day.my_vote) {
      collect.push({
        key: `${game}:ballot:d${day}:${state.day.my_vote}`,
        kind: 'ballot',
        color: '#f0cf7f',
        userId: state.day.my_vote,
      })
    }
    if (!fxPrimed.current) {
      // A fresh load must not replay last night's deaths or an old verdict.
      fxPrimed.current = true
      for (const event of collect) seenWorldFx.current.add(event.key)
      return
    }
    for (const event of collect) pushWorldFx(event)
  }, [state, userId, pushWorldFx])

  useEffect(() => {
    if (!state || !userId || !cinematic || cinematic.kind !== 'hunt') return
    const role = getRole(state.me?.role_key ?? '')
    if (role?.faction !== 'werewolf') return
    pushWorldFx({ key: `${cinematic.key}:shift`, kind: 'shift', color: '#b07dff', userId })
  }, [state, userId, cinematic, pushWorldFx])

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

  useEffect(() => {
    if (!appearanceOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAppearanceOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [appearanceOpen])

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

  const actionOptions = useMemo<UiAction[]>(() => {
    const options: UiAction[] = []
    const meState = state?.me
    if (!state || !meState) return options
    const phase = state.game.phase
    const hunterTurn = phase === 'hunter' && state.pending_hunter === userId
    if (!meState.is_alive && !hunterTurn) return options
    const alive = state.players.filter((player) => player.is_alive)
    const others = alive.filter((player) => player.user_id !== userId)
    const add = (kind: UiActionKind, label: string, targets: GameState['players']) => {
      const existing = options.find((option) => option.kind === kind)
      if (existing) {
        for (const target of targets) existing.targets.add(target.user_id)
        return
      }
      options.push({ kind, label, targets: new Set(targets.map((target) => target.user_id)) })
    }

    if (phase === 'night') {
      if (!state.night.mine) return options
      // A sealed decision is final: the server refuses a second submission.
      if (state.night.my_actions.length > 0) return options
      const role = getRole(meState.role_key)
      if (!role) return options
      const rules = state.settings.night_rules
      const packIds = new Set((state.pack ?? []).map((member) => member.user_id))
      const isWolf = role.faction === 'werewolf'
      const wolfTargets = others.filter((player) => !packIds.has(player.user_id))
      if (isWolf) add('kill', 'Pack vote', wolfTargets)
      if (role.key === 'white_wolf' || role.key === 'assassin') add('kill', 'Night kill', others)
      if (role.key === 'hunter') add('kill', 'Nightly shot', others)
      if (role.key === 'alpha_wolf' && !meState.used_override) {
        add('override', 'Alpha override', wolfTargets)
      }
      if (role.key === 'wolf_assassin' && !meState.used_silent_kill) {
        add('silent_kill', 'Silent kill', wolfTargets)
      }
      if (role.key === 'corrupted_wolf') add('curse', 'Curse', others)
      if (role.key === 'seer') add('inspect', 'Inspect', others)
      if (role.key === 'guardian') {
        add(
          'protect',
          'Raise a ward',
          rules?.guardian_allow_repeat
            ? alive
            : alive.filter((player) => player.user_id !== meState.guardian_last_target),
        )
      }
      if (role.key === 'cupid') add('pair', 'Bind two lovers', others)
      if (role.key === 'thief') add('swap', 'Exchange fates', others)
      if (role.key === 'alchemist') {
        const healingTonight = state.night.my_actions.some((action) => action.action === 'heal')
        const poisonTonight = state.night.my_actions.some((action) => action.action === 'poison')
        if (!meState.used_heal && !poisonTonight) add('heal', 'Healing draught', alive)
        if (!meState.used_poison && !healingTonight) add('poison', 'Poison vial', others)
      }
    } else if (phase === 'day') {
      if (state.day.stage === 'vote') add('vote', 'Cast ballot', others)
      else if (state.day.stage === 'mayor') add('mayor', 'Mayoral ballot', others)
    } else if (hunterTurn) {
      add('shot', 'Last shot', others)
    }
    return options
  }, [state, userId])

  const canSkipNight = useMemo(() => {
    if (!state?.me || !state.me.is_alive || state.game.phase !== 'night') return false
    if (!state.night.mine) return false
    if (state.night.my_actions.length > 0) return false
    const role = getRole(state.me.role_key)
    if (!role) return false
    return (
      role.faction === 'werewolf' ||
      [
        'seer',
        'guardian',
        'alchemist',
        'white_wolf',
        'assassin',
        'hunter',
        'cupid',
        'thief',
      ].includes(role.key)
    )
  }, [state])

  const optionsKey = actionOptions.map((option) => option.kind).join('|')
  const [chosenAction, setChosenAction] = useState<UiActionKind | null>(null)
  useEffect(() => {
    const next =
      actionOptions.find((option) => option.kind === chosenAction)?.kind ??
      actionOptions[0]?.kind ??
      null
    if (next !== chosenAction) setChosenAction(next)
    // Only the set of available actions matters; targets refresh with the state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optionsKey])

  const activeAction =
    actionOptions.find((option) => option.kind === chosenAction) ?? actionOptions[0] ?? null

  const [picked, setPicked] = useState<{
    kind: UiActionKind
    userId: string
    secondId?: string
  } | null>(null)
  const [pairFirst, setPairFirst] = useState<string | null>(null)
  const [aimedId, setAimedId] = useState<string | null>(null)
  const [actionBusy, setActionBusy] = useState(false)
  const [actionNotice, setActionNotice] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    setPicked(null)
    setPairFirst(null)
    setAimedId(null)
    setActionError(null)
  }, [state?.game.phase, state?.game.night_number, state?.game.day_number])

  useEffect(() => {
    if (!actionNotice) return
    const timer = window.setTimeout(() => setActionNotice(null), 3200)
    return () => window.clearTimeout(timer)
  }, [actionNotice])

  const runAction = useCallback(
    async (kind: UiActionKind, target: string | null, secondTarget?: string | null) => {
      if (!state || actionBusy) return
      setActionBusy(true)
      setActionError(null)
      try {
        if (kind === 'vote') await submitDayVote(state.game.id, target)
        else if (kind === 'mayor') {
          if (!target) throw new Error('invalid_target')
          await submitMayorVote(state.game.id, target)
        } else if (kind === 'shot') await submitHunterShot(state.game.id, target)
        else if (kind === 'pair') {
          if (!target || !secondTarget) throw new Error('invalid_target')
          await submitCupidPair(state.game.id, target, secondTarget)
        } else await submitNightAction(state.game.id, kind, target)
        setPicked(null)
        setPairFirst(null)
        setActionNotice(
          kind === 'vote'
            ? target
              ? 'Your ballot is cast.'
              : 'You abstained from the vote.'
            : kind === 'mayor'
              ? 'Your mayoral ballot is cast.'
            : kind === 'shot'
              ? 'The last shot is fired.'
              : kind === 'pair'
                ? 'The bond is sealed.'
                : kind === 'swap'
                  ? 'Your fates are woven together.'
                  : 'Your decision is sealed.',
        )
        await refresh()
      } catch (err) {
        setActionError(friendlyActionError(err))
      } finally {
        setActionBusy(false)
      }
    },
    [state, actionBusy, refresh],
  )

  const confirmMyRole = useCallback(async () => {
    if (!state || confirming) return
    setConfirming(true)
    setActionError(null)
    try {
      await confirmRole(state.game.id)
      await refresh()
      setRoleOpen(false)
    } catch (err) {
      setActionError(friendlyActionError(err))
    } finally {
      setConfirming(false)
    }
  }, [state, confirming, refresh])

  const markReady = useCallback(async () => {
    if (!state || actionBusy || state.day.my_ready) return
    setActionBusy(true)
    setActionError(null)
    try {
      await readyDayVote(state.game.id)
      setActionNotice('You are ready for the vote.')
      await refresh()
    } catch (err) {
      setActionError(friendlyActionError(err))
    } finally {
      setActionBusy(false)
    }
  }, [state, actionBusy, refresh])

  const handlePick = useCallback(
    (id: string) => {
      if (!activeAction || actionBusy) return
      if (!activeAction.targets.has(id)) return
      setActionError(null)
      if (activeAction.kind === 'pair') {
        if (!pairFirst) {
          setPairFirst(id)
          return
        }
        if (id === pairFirst) {
          setPairFirst(null)
          return
        }
        setPicked({ kind: 'pair', userId: pairFirst, secondId: id })
        return
      }
      setPicked({ kind: activeAction.kind, userId: id })
    },
    [activeAction, actionBusy, pairFirst],
  )

  // A timeout never resolves inside the rejected submission; the first client
  // to reach the deadline asks the server to seal the skipped call.
  useEffect(() => {
    if (!gameId || !state || state.game.phase !== 'night') return
    if ((state.night.timeout ?? 0) <= 0 || !state.night.deadline) return
    const deadline = new Date(state.night.deadline).getTime()
    if (!Number.isFinite(deadline)) return
    let active = true
    const delay = Math.min(Math.max(0, deadline - Date.now()) + 300, 30_000)
    const timer = window.setTimeout(async () => {
      if (Date.now() < deadline) {
        if (active) await refresh()
        return
      }
      try {
        await nightTick(gameId)
      } catch {
        // Another client may have advanced the script first.
      }
      if (active) await refresh()
    }, delay)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [gameId, state, refresh])

  // Day windows are closed by the first client to reach the deadline; the
  // server re-checks the clock and will ignore a call that arrives early.
  useEffect(() => {
    if (!gameId || !state || state.game.phase !== 'day') return
    const raw = state.day.deadline
    if (!raw) return
    const deadline = new Date(raw).getTime()
    if (!Number.isFinite(deadline)) return
    let active = true
    const delay = Math.min(Math.max(0, deadline - Date.now()) + 300, 60_000)
    const timer = window.setTimeout(async () => {
      if (Date.now() < deadline) {
        if (active) await refresh()
        return
      }
      try {
        await dayTick(gameId)
      } catch {
        // Another client may have opened the next stage first.
      }
      if (active) await refresh()
    }, delay)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [gameId, state, refresh])

  // Live vote badges and readiness counts during the day.
  useEffect(() => {
    if (!gameId || !state || state.game.phase !== 'day') return
    const timer = window.setInterval(() => void refresh(), 3000)
    return () => window.clearInterval(timer)
  }, [gameId, state?.game.phase, state?.game.day_number, refresh])

  const scenePositions: VillagePositions = useMemo(() => {
    // While the table is seated, network positions are ignored (and would go
    // stale anyway); after the match they only count if they are recent.
    if (locked) return {}
    const now = Date.now()
    const fresh: VillagePositions = {}
    for (const [id, entry] of Object.entries(positions)) {
      if (now - entry.at < 5000) fresh[id] = entry
    }
    return fresh
  }, [positions, locked])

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
            to={`/rooms/${code}`}
            className="mt-6 inline-flex items-center justify-center rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-midnight transition hover:brightness-110"
          >
            Back to the lobby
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
              ? 'The 3D village is desktop-first. Open the village on a wider screen to take your seat.'
              : 'WebGL is unavailable here, and the village is the only way to play. Try a desktop browser with hardware acceleration.'}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              to={`/rooms/${code}`}
              className="inline-flex items-center justify-center rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-midnight transition hover:brightness-110"
            >
              Back to the lobby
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
  const pickableIds = (() => {
    if (!activeAction) return null
    if (activeAction.kind === 'pair' && pairFirst) {
      const rest = new Set(activeAction.targets)
      rest.delete(pairFirst)
      return rest
    }
    return activeAction.targets
  })()
  // Only the wolf's own client ever sees the beast: transforming is gated on
  // the owner's hunt cinematic, so other clients never learn the role.
  const wolfForm = Boolean(myRole && myRole.faction === 'werewolf' && cinematic?.kind === 'hunt')
  const pickedPlayer = picked
    ? state.players.find((player) => player.user_id === picked.userId)
    : null
  const pickedSecond = picked?.secondId
    ? state.players.find((player) => player.user_id === picked.secondId)
    : null
  const selectedId = picked?.userId ?? pairFirst ?? null
  const aiming = Boolean(!picked && !cinematic && pickableIds && pickableIds.size > 0)
  const aimedPlayer = aimedId
    ? state.players.find((player) => player.user_id === aimedId) ?? null
    : null
  const mayor = state.game.mayor_id
    ? state.players.find((player) => player.user_id === state.game.mayor_id) ?? null
    : null
  const dayStage = state.game.phase === 'day' ? state.day.stage : null
  const dayDeadline = state.day.deadline ? new Date(state.day.deadline).getTime() : null
  const daySecondsLeft =
    dayDeadline && Number.isFinite(dayDeadline)
      ? Math.max(0, Math.ceil((dayDeadline - nowTs) / 1000))
      : null
  const showVotes = state.game.phase === 'day' && state.day.stage === 'vote'
  const voteCounts: Record<string, number> = {}
  for (const tally of state.day.votes) voteCounts[tally.user_id] = tally.votes
  const myMayorTarget = state.day.my_mayor_vote
    ? state.players.find((player) => player.user_id === state.day.my_mayor_vote) ?? null
    : null

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#050811]">
      <div className="absolute inset-0">
        <VillageScene
          phase={state.game.phase as VillagePhase}
          players={scenePlayers}
          effects={effects}
          meId={user?.id ?? null}
          positions={scenePositions}
          cameraSettings={sceneCameraSettings}
          cameraResetAt={cameraResetAt}
          cinematic={cinematic}
          worldFx={worldFx}
          onCinematicDone={finishCinematic}
          onMove={onMove}
          wolfForm={wolfForm}
          locked={locked}
          pickableIds={pickableIds}
          selectedId={selectedId}
          aimedId={aimedId}
          aiming={aiming}
          pointing={Boolean(picked)}
          onPick={handlePick}
          onAim={setAimedId}
          voteCounts={voteCounts}
          showVotes={showVotes}
          mayorId={state.game.mayor_id}
          mapKey={mapKey}
        />
      </div>

      {aiming && (
        <div
          data-village-aim
          className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
        >
          <div className="flex flex-col items-center gap-2">
            <div
              className={`relative h-9 w-9 rounded-full border transition-colors ${
                aimedPlayer ? 'border-gold bg-gold/10' : 'border-white/45'
              }`}
            >
              <span
                className={`absolute top-1/2 left-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full ${
                  aimedPlayer ? 'bg-gold' : 'bg-white/70'
                }`}
              />
            </div>
            {aimedPlayer ? (
              <span className="rounded-full border border-gold/40 bg-black/70 px-3 py-0.5 text-[11px] text-gold backdrop-blur">
                {aimedPlayer.username}
              </span>
            ) : (
              <span className="rounded-full border border-white/10 bg-black/60 px-3 py-1 text-[10px] text-white/45 backdrop-blur">
                Move the mouse to aim · left-click to choose
              </span>
            )}
          </div>
        </div>
      )}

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

      {!cinematic && dayStage && (
        <div
          data-day-stage={dayStage}
          data-day-seconds={daySecondsLeft ?? undefined}
          className="pointer-events-none absolute top-24 left-1/2 z-20 -translate-x-1/2"
        >
          <div className="flex flex-col items-center gap-1 rounded-2xl border border-gold/30 bg-black/75 px-5 py-2 text-center backdrop-blur">
            <div className="flex items-center gap-2 text-[11px]">
              <span className="tracking-[0.2em] text-gold/80 uppercase">
                Day {state.game.day_number}
              </span>
              <span className="text-white/25">·</span>
              <span className="font-display text-sm text-gold">
                {dayStage === 'mayor'
                  ? 'Mayoral election'
                  : dayStage === 'discussion'
                    ? 'Discussion'
                    : 'Exile vote'}
              </span>
              {daySecondsLeft !== null && (
                <span className="font-mono text-[10px] text-white/45">
                  {Math.floor(daySecondsLeft / 60)}:
                  {String(daySecondsLeft % 60).padStart(2, '0')}
                </span>
              )}
            </div>
            <div className="text-[10px] text-white/55">
              {(state.summary.deaths ?? []).length > 0
                ? `${(state.summary.deaths ?? []).map((death) => death.username).join(', ')} ${
                    (state.summary.deaths ?? []).length === 1 ? 'was' : 'were'
                  } found dead`
                : 'No one perished in the night'}
              {' · '}
              {dayStage === 'mayor'
                ? `${state.day.mayor_submitted}/${state.day.mayor_required} ballots`
                : dayStage === 'discussion'
                  ? `${state.day.ready}/${state.day.ready_required} ready`
                  : `${state.day.submitted}/${state.day.required} ballots`}
            </div>
            <div className="text-[10px]">
              {mayor ? (
                <span className="text-gold/80">Mayor · {mayor.username}</span>
              ) : (
                <span className="text-white/35">
                  {dayStage === 'mayor' ? 'The chain is unclaimed' : 'No mayor sits'}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {!cinematic && state.game.phase === 'night' && state.night.call_total > 0 && (
        <div
          data-night-call
          className="pointer-events-none absolute top-24 left-1/2 z-20 -translate-x-1/2"
        >
          <div
            className={`flex flex-col items-center gap-1.5 rounded-2xl border px-5 py-2 backdrop-blur ${
              state.night.mine
                ? 'border-gold/60 bg-gold/[0.14] text-gold'
                : 'border-white/15 bg-black/70 text-white/65'
            }`}
          >
            <div className="flex items-center gap-2 text-[11px]">
              <span className="text-[9px] tracking-[0.22em] uppercase opacity-70">
                {state.night.mine ? 'Your call' : 'Night call'}
              </span>
              <span className="font-display text-sm">
                {state.night.call_label ?? 'The night is quiet'}
              </span>
            </div>
            <div className="flex items-center gap-1">
              {state.night.plan.map((call, index) => (
                <span
                  key={call.key}
                  title={call.label}
                  className={`h-1 w-5 rounded-full ${
                    index < state.night.step
                      ? 'bg-gold/45'
                      : index === state.night.step
                        ? 'bg-gold'
                        : 'bg-white/15'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {!cinematic &&
        (state.game.phase === 'night' || state.game.phase === 'hunter') &&
        Boolean(
          state.day_summary.executed ||
            state.day_summary.tied ||
            (state.day_summary.extra_deaths?.length ?? 0) > 0,
        ) && (
          <div
            className={`pointer-events-none absolute left-1/2 z-20 -translate-x-1/2 ${
              state.game.phase === 'night' ? 'top-[8.75rem]' : 'top-24'
            }`}
          >
            <div className="rounded-full border border-crimson/30 bg-black/70 px-4 py-1.5 text-[11px] text-crimson/90 backdrop-blur">
              {state.day_summary.executed
                ? `${state.day_summary.executed.username} was exiled`
                : state.day_summary.tied
                  ? 'The vote was tied'
                  : 'No clear verdict'}
              {(state.day_summary.extra_deaths?.length ?? 0) > 0 &&
                ` · the last shot took ${(state.day_summary.extra_deaths ?? [])
                  .map((death) => death.username)
                  .join(', ')}`}
            </div>
          </div>
        )}

      {picked && pickedPlayer && (
        <div
          data-village-confirm
          className="absolute bottom-44 left-1/2 z-30 w-[min(20rem,calc(100vw-2rem))] -translate-x-1/2"
        >
          <div className="rounded-2xl border border-gold/40 bg-black/80 p-4 text-center backdrop-blur">
            <p className="text-[10px] tracking-[0.2em] text-white/35 uppercase">
              {PICK_VERBS[picked.kind]}
            </p>
            <p className="mt-1 font-display text-xl text-white">
              {pickedSecond
                ? `${pickedPlayer.username} & ${pickedSecond.username}?`
                : `${pickedPlayer.username}?`}
            </p>
            {actionError && <p className="mt-2 text-[11px] text-crimson">{actionError}</p>}
            <div className="mt-3 flex justify-center gap-2">
              <button
                type="button"
                onClick={() => void runAction(picked.kind, picked.userId, picked.secondId)}
                disabled={actionBusy}
                className="rounded-lg bg-gold px-4 py-2 text-xs font-medium text-midnight transition hover:brightness-110 disabled:opacity-50"
              >
                {actionBusy ? 'Sealing…' : 'Confirm'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPicked(null)
                  setPairFirst(null)
                }}
                className="rounded-lg border border-white/15 px-4 py-2 text-xs text-white/60 transition hover:border-white/35 hover:text-white"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {pairFirst && !picked && (
        <div className="pointer-events-none absolute bottom-44 left-1/2 z-20 -translate-x-1/2">
          <div className="rounded-full border border-gold/40 bg-black/75 px-4 py-1.5 text-[11px] text-gold/90 backdrop-blur">
            First soul chosen — aim at the second lover and left-click
          </div>
        </div>
      )}

      {appearanceOpen && (
        <div
          className="absolute inset-0 z-40 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setAppearanceOpen(false)}
        >
          <div
            className="max-h-[calc(100dvh-2rem)] w-full max-w-sm overflow-y-auto"
            onClick={(event) => event.stopPropagation()}
          >
            <AppearancePicker
              onSaved={(choice) => {
                if (userId) {
                  setCharacters((previous) => ({ ...previous, [userId]: choice }))
                }
              }}
            />
            <button
              type="button"
              onClick={() => setAppearanceOpen(false)}
              className="mt-3 w-full rounded-lg border border-white/15 bg-black/60 px-4 py-2 text-xs text-white/70 backdrop-blur transition hover:border-white/35 hover:text-white"
            >
              Back to the village
            </button>
          </div>
        </div>
      )}

      {roleOpen && state && myRole && (
        <RoleCard
          role={myRole}
          confirmed={state.me?.is_confirmed ?? false}
          inReveal={state.game.phase === 'role_reveal'}
          confirming={confirming}
          onConfirm={() => void confirmMyRole()}
          onClose={() => setRoleOpen(false)}
          pack={state.pack}
          practice={state.game.is_practice}
        />
      )}

      {chatOpen && state && me && myRole && (
        <div
          className="absolute inset-0 z-40 flex justify-center overflow-y-auto bg-black/55 p-4 pt-24 backdrop-blur-sm sm:justify-end sm:p-6"
          onClick={() => setChatOpen(false)}
        >
          <div
            className="h-fit w-full max-w-sm"
            onClick={(event) => event.stopPropagation()}
          >
            <GameChat
              gameId={state.game.id}
              phase={state.game.phase}
              userId={user?.id ?? ''}
              meAlive={me.is_alive && !ended}
              packVisible={state.pack !== null}
              isWolf={myRole.faction === 'werewolf'}
              players={state.players}
            />
            <button
              type="button"
              onClick={() => setChatOpen(false)}
              className="mt-2 w-full rounded-lg border border-white/15 bg-black/60 px-4 py-2 text-xs text-white/70 backdrop-blur transition hover:border-white/35 hover:text-white"
            >
              Close whispers
            </button>
          </div>
        </div>
      )}

      {reportsOpen && state && (
        <div
          className="absolute inset-0 z-40 flex justify-center overflow-y-auto bg-black/55 p-4 pt-24 backdrop-blur-sm sm:justify-end sm:p-6"
          onClick={() => setReportsOpen(false)}
        >
          <section
            className="h-fit w-full max-w-sm rounded-2xl border border-white/10 bg-charcoal/85 p-5 backdrop-blur"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 className="font-display text-lg text-gold">Whispers &amp; visions</h2>
            {state.reports.length === 0 ? (
              <p className="mt-3 text-xs text-white/45">No private readings yet.</p>
            ) : (
              <ul className="mt-3 flex flex-col gap-2">
                {state.reports.slice(0, 8).map((report, index) => (
                  <li
                    key={`${report.night}-${report.kind}-${index}`}
                    className="rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-white/85">{report.title}</p>
                      <span className="text-[9px] tracking-[0.2em] text-white/30 uppercase">
                        Night {report.night}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-white/50">{report.body}</p>
                  </li>
                ))}
              </ul>
            )}
            <button
              type="button"
              onClick={() => setReportsOpen(false)}
              className="mt-3 w-full rounded-lg border border-white/15 px-4 py-2 text-xs text-white/70 transition hover:border-white/35 hover:text-white"
            >
              Back to the village
            </button>
          </section>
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
              <span className="text-white/60">{mapOf(mapKey).label}</span>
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
            <div className="flex flex-wrap items-center justify-end gap-2">
              {state.game.is_practice && (
                <span className="rounded-full border border-moonlight/40 bg-moonlight/10 px-3 py-1 text-[10px] tracking-[0.15em] text-moonlight uppercase">
                  AI practice
                </span>
              )}
              {state.game.is_practice && (
                <button
                  type="button"
                  onClick={() => void leavePractice()}
                  disabled={leaving}
                  className="pointer-events-auto rounded-lg border border-white/15 bg-black/50 px-4 py-2 text-xs text-white/70 backdrop-blur transition hover:border-white/35 hover:text-white disabled:opacity-50"
                >
                  {leaving ? 'Leaving…' : 'Leave practice'}
                </button>
              )}
              <VoiceBar roomCode={state.game.room_code} canSpeak={Boolean(state.me?.is_alive)} />
              {me && myRole && (
                <button
                  type="button"
                  onClick={() => setChatOpen(true)}
                  className="pointer-events-auto rounded-lg border border-white/15 bg-black/50 px-4 py-2 text-xs text-white/75 backdrop-blur transition hover:border-white/35 hover:text-white"
                >
                  Chat
                </button>
              )}
              {me && state.reports.length > 0 && (
                <button
                  type="button"
                  onClick={() => setReportsOpen(true)}
                  className="pointer-events-auto rounded-lg border border-white/15 bg-black/50 px-4 py-2 text-xs text-white/75 backdrop-blur transition hover:border-white/35 hover:text-white"
                >
                  Whispers
                </button>
              )}
              <button
                type="button"
                onClick={() => setAppearanceOpen(true)}
                className="pointer-events-auto rounded-lg border border-white/15 bg-black/50 px-4 py-2 text-xs text-white/75 backdrop-blur transition hover:border-white/35 hover:text-white"
              >
                Appearance
              </button>
              <button
                type="button"
                onClick={() => setCameraOpen((open) => !open)}
                aria-expanded={cameraOpen}
                className="pointer-events-auto rounded-lg border border-white/15 bg-black/50 px-4 py-2 text-xs text-white/75 backdrop-blur transition hover:border-white/35 hover:text-white"
              >
                Camera
              </button>
            </div>
            {cameraOpen && (
              <div className="pointer-events-auto w-64 rounded-xl border border-white/10 bg-black/70 p-4 text-[11px] text-white/65 backdrop-blur">
                <p className="text-[10px] tracking-[0.2em] text-white/35 uppercase">
                  Camera
                </p>
                <div className="mt-2 grid grid-cols-2 gap-1 rounded-lg border border-white/10 bg-black/40 p-1">
                  {(['third', 'first'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() =>
                        setCameraSettings((settings) => ({ ...settings, mode }))
                      }
                      className={`rounded-md px-2 py-1.5 text-[10px] tracking-[0.08em] uppercase transition ${
                        cameraSettings.mode === mode
                          ? 'bg-gold/20 text-gold'
                          : 'text-white/55 hover:text-white'
                      }`}
                    >
                      {mode === 'third' ? 'Third person' : 'First person'}
                    </button>
                  ))}
                </div>
                <label className="mt-3 block">
                  <span className="flex items-center justify-between">
                    <span>Mouse sensitivity</span>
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
                  Seated in a match the view is first-person and follows the mouse — left-click
                  seals the soul under the crosshair. In free roam, drag to orbit, scroll zooms in
                  third person, and V swaps views. The camera pulls in near walls and buildings.
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex max-w-md flex-col gap-2">
            {actionNotice && (
              <div className="rounded-xl border border-emerald-400/35 bg-emerald-400/10 px-4 py-2 text-[11px] text-emerald-200/90 backdrop-blur">
                {actionNotice}
              </div>
            )}
            {actionError && !picked && (
              <div className="pointer-events-auto rounded-xl border border-crimson/40 bg-crimson/10 px-4 py-2 text-[11px] text-crimson backdrop-blur">
                {actionError}
              </div>
            )}
            {state.game.phase === 'day' && dayStage === 'discussion' && (
              <div
                data-day-ready-panel
                className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-black/60 px-2.5 py-2 backdrop-blur"
              >
                <span className="text-[11px] text-white/70">Council discussion</span>
                <span className="text-[10px] text-white/35">
                  {state.day.ready}/{state.day.ready_required} ready
                </span>
                {me?.is_alive ? (
                  <>
                    <button
                      type="button"
                      data-day-ready
                      onClick={() => void markReady()}
                      disabled={actionBusy || state.day.my_ready}
                      className="rounded-md border border-gold/50 bg-gold/10 px-2.5 py-1 text-[10px] text-gold transition hover:brightness-110 disabled:opacity-50"
                    >
                      {state.day.my_ready ? 'Ready — waiting' : 'I am ready'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setChatOpen(true)}
                      className="rounded-md border border-white/12 px-2.5 py-1 text-[10px] text-white/55 transition hover:border-white/30 hover:text-white"
                    >
                      Speak
                    </button>
                  </>
                ) : (
                  <span className="text-[10px] text-white/35">The dead watch in silence.</span>
                )}
              </div>
            )}
            {activeAction && actionOptions.length > 0 && (
              <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-xl border border-white/10 bg-black/60 px-2.5 py-2 backdrop-blur">
                {actionOptions.map((option) => {
                  const active = option.kind === activeAction.kind
                  return (
                    <button
                      key={option.kind}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setChosenAction(option.kind)
                        setPicked(null)
                        setPairFirst(null)
                      }}
                      className={`rounded-md border px-2.5 py-1 text-[10px] transition ${
                        active
                          ? 'border-gold/60 bg-gold/10 text-gold'
                          : 'border-white/12 text-white/55 hover:border-white/30 hover:text-white'
                      }`}
                    >
                      {option.label}
                    </button>
                  )
                })}
                {state.game.phase === 'night' && canSkipNight && (
                  <button
                    type="button"
                    onClick={() => void runAction('skip', null)}
                    disabled={actionBusy}
                    className="rounded-md border border-white/12 px-2.5 py-1 text-[10px] text-white/45 transition hover:border-white/30 hover:text-white disabled:opacity-40"
                  >
                    Abstain
                  </button>
                )}
                {state.game.phase === 'day' &&
                  state.day.stage === 'vote' &&
                  state.settings.allow_abstain && (
                  <button
                    type="button"
                    onClick={() => void runAction('vote', null)}
                    disabled={actionBusy}
                    className="rounded-md border border-white/12 px-2.5 py-1 text-[10px] text-white/45 transition hover:border-white/30 hover:text-white disabled:opacity-40"
                  >
                    Abstain
                  </button>
                )}
                <span className="ml-1 text-[10px] text-white/35">
                  {dayStage === 'mayor'
                    ? 'face a candidate · left-click to elect'
                    : 'move the mouse to aim · left-click to choose'}
                </span>
              </div>
            )}
            <div className="max-w-md rounded-xl border border-white/10 bg-black/50 px-4 py-3 text-[11px] leading-relaxed text-white/55 backdrop-blur">
              {locked ? (
                state.game.phase === 'night' ? (
                  <p>
                    {state.night.mine ? (
                      state.night.my_actions.length > 0 ? (
                        <>
                          <span className="text-gold">Your decision is sealed.</span> The night
                          will resolve once every called role has answered.
                        </>
                      ) : (
                        <>
                          <span className="text-gold">You are called.</span>{' '}
                          {state.night.handler === 'pair_lovers'
                            ? 'Turn the camera toward the first soul and left-click, then the second, to bind them as lovers.'
                            : state.night.handler === 'swap_roles'
                              ? 'Turn the camera toward the soul whose fate you would take, then left-click.'
                              : 'Move the mouse to aim at a glowing figure, then left-click — or abstain.'}
                        </>
                      )
                    ) : (
                      <>
                        <span className="text-white/85">
                          {state.night.call_label ?? 'The night is passing'}
                        </span>{' '}
                        — the roles are called one by one. Wait for your turn.
                      </>
                    )}
                  </p>
                ) : state.game.phase === 'day' ? (
                  <p>
                    <span className="text-white/85">
                      {dayStage === 'mayor'
                        ? 'The chain is contested.'
                        : dayStage === 'discussion'
                          ? 'The council is speaking.'
                          : 'The exile vote is open.'}
                    </span>{' '}
                    {dayStage === 'mayor'
                      ? 'Face a candidate and left-click to cast your mayoral ballot.'
                      : dayStage === 'discussion'
                        ? 'Press I am ready when the table has said its piece; the ballot opens once everyone is ready.'
                        : 'Face a soul and left-click to cast your ballot.'}
                    {myMayorTarget && dayStage === 'mayor'
                      ? ` Your ballot names ${myMayorTarget.username}.`
                      : ''}
                    {state.day.my_ready && dayStage === 'discussion' ? ' You are ready.' : ''}
                  </p>
                ) : (
                  <p>
                    <span className="text-white/85">The last shot is yours.</span> Face a soul
                    and left-click to fire.
                  </p>
                )
              ) : (
                <>
                  <p>
                    <span className="text-white/85">WASD / arrow keys</span> to walk,{' '}
                    <span className="text-white/85">Shift</span> to run,{' '}
                    <span className="text-white/85">Space</span> to jump,{' '}
                    <span className="text-white/85">C</span> to crouch,{' '}
                    <span className="text-white/85">drag</span> to look,{' '}
                    <span className="text-white/85">scroll</span> to zoom,{' '}
                    <span className="text-white/85">V</span> to switch views.
                  </p>
                  <p className="mt-1 text-white/35">
                    Walking is open before the match and after it ends; the village takes its
                    seats while the game is running.
                  </p>
                </>
              )}
              {me && !me.is_alive && (
                <p className="mt-1 text-crimson/80">You have fallen — you wander as a shade.</p>
              )}
            </div>
          </div>

          {me && myRole && (
            <button
              type="button"
              onClick={() => setRoleOpen(true)}
              className="pointer-events-auto w-full max-w-[280px] cursor-pointer rounded-xl border bg-black/60 px-4 py-3 text-left backdrop-blur transition hover:bg-black/70 sm:w-auto"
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
                {myFaction?.label} · click to open the card
              </p>
              {packNames.length > 0 && (
                <p className="mt-1 text-[11px] text-crimson/80">Pack: {packNames.join(', ')}</p>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}