import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { GameChat } from '../components/game/GameChat'
import { RoleCard } from '../components/game/RoleCard'
import { AppearancePicker } from '../components/lobby/AppearancePicker'
import { LangToggle } from '../components/ui/LangToggle'
import { Kbd } from '../components/ui/Kbd'
import { MoonLoader } from '../components/ui/MoonLoader'
import { VoiceBar } from '../components/voice/VoiceBar'
import { errorMessage } from '../lib/errors'
import {
  confirmRole,
  dayTick,
  getGameState,
  nightTick,
  readyDayVote,
  rematchGame,
  submitCupidPair,
  submitDayVote,
  submitHunterShot,
  submitMayorVote,
  submitNightAction,
  type GameState,
  type NightActionKind,
} from '../lib/games'
import { tr, useLang, useT } from '../lib/lang'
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
  { kind: VillageCinematicKind; color: string; label: [string, string] }
> = {
  inspect: { kind: 'vision', color: '#5f9bff', label: ['Scrying', 'Thấu thị'] },
  protect: { kind: 'ward', color: '#e8c66a', label: ['Golden ward', 'Kết giới vàng'] },
  heal: { kind: 'potion', color: '#7ddc8a', label: ['Healing draught', 'Thuốc hồi sinh'] },
  poison: { kind: 'potion', color: '#b07dff', label: ['Poison vial', 'Lọ độc dược'] },
  kill: { kind: 'hunt', color: '#d85353', label: ['Pack hunt', 'Bầy sói săn đêm'] },
  override: { kind: 'hunt', color: '#d85353', label: ['Alpha command', 'Lệnh Sói đầu đàn'] },
  silent_kill: { kind: 'hunt', color: '#a8456e', label: ['Silent kill', 'Ám sát lặng lẽ'] },
  curse: { kind: 'hunt', color: '#8a5a9e', label: ['Wolven curse', 'Lời nguyền sói'] },
  pair: { kind: 'bond', color: '#e79bd0', label: ['Cupid’s bond', 'Sợi dây Thần tình yêu'] },
  swap: { kind: 'vision', color: '#c9a6ff', label: ['Fates exchanged', 'Hoán đổi số phận'] },
}

type UiActionKind = NightActionKind | 'vote' | 'mayor' | 'shot'

type UiAction = {
  kind: UiActionKind
  label: string
  targets: Set<string>
}

const PICK_VERBS: Record<UiActionKind, [string, string]> = {
  kill: ['Hunt', 'Săn'],
  override: ['Command the pack against', 'Ra lệnh bầy sói nhắm vào'],
  silent_kill: ['Silently kill', 'Ám sát lặng lẽ'],
  curse: ['Curse', 'Nguyền rủa'],
  inspect: ['Inspect', 'Điều tra'],
  protect: ['Raise a ward over', 'Dựng kết giới lên'],
  heal: ['Feed the draught to', 'Trao thuốc cho'],
  poison: ['Poison', 'Đầu độc'],
  swap: ['Exchange fates with', 'Hoán đổi số phận với'],
  pair: ['Bind as lovers', 'Ghép duyên'],
  skip: ['Abstain', 'Bỏ lượt'],
  vote: ['Cast a ballot against', 'Bỏ phiếu chống'],
  mayor: ['Elect as mayor', 'Bầu làm thị trưởng'],
  shot: ['Fire at', 'Nổ súng vào'],
}

const ACTION_ERRORS: Record<string, [string, string]> = {
  action_not_allowed: [
    'That action cannot be used right now.',
    'Hành động này hiện không thể dùng.',
  ],
  target_not_allowed: ['That soul cannot be chosen.', 'Không thể chọn người này.'],
  invalid_target: ['That soul cannot be chosen.', 'Không thể chọn người này.'],
  invalid_action: [
    'That action is not part of the night script.',
    'Hành động này không có trong kịch bản đêm.',
  ],
  already_submitted: [
    'Your decision is already sealed.',
    'Quyết định của bạn đã được niêm phong.',
  ],
  action_already_submitted: [
    'Your decision is already sealed for tonight.',
    'Quyết định đêm nay của bạn đã được niêm phong.',
  ],
  turn_timed_out: [
    'The call has passed. The night moves on without you.',
    'Lượt gọi đã qua. Đêm tiếp tục mà không có bạn.',
  ],
  one_potion_per_night: [
    'Only one potion may be used each night.',
    'Mỗi đêm chỉ dùng được một bình thuốc.',
  ],
  guardian_repeat: [
    'The ward cannot rest on the same soul twice in a row.',
    'Kết giới không thể phủ cùng một người hai đêm liên tiếp.',
  ],
  not_night: ['The night has passed.', 'Đêm đã qua.'],
  not_your_turn: [
    'Not your call yet — the roles are called one by one.',
    'Chưa đến lượt bạn — các vai trò được gọi lần lượt.',
  ],
  not_day: ['The vote is closed.', 'Cuộc bỏ phiếu đã đóng.'],
  not_day_phase: ['The day has passed.', 'Ban ngày đã qua.'],
  vote_not_open: [
    'The ballot opens after the discussion.',
    'Lá phiếu mở sau phần thảo luận.',
  ],
  mayor_not_open: ['The mayoral election is closed.', 'Cuộc bầu thị trưởng đã đóng.'],
  not_hunter: ['The last shot has passed.', 'Phát súng cuối đã qua.'],
  dead_cannot: ['The dead cannot act.', 'Người đã chết không thể hành động.'],
  dead_players_cannot_act: [
    'The dead cannot act.',
    'Người đã chết không thể hành động.',
  ],
  not_a_player: [
    'Only the players of this match may act.',
    'Chỉ người chơi trong ván này mới có thể hành động.',
  ],
}

function friendlyActionError(error: unknown): string {
  const message = errorMessage(error)
  for (const [key, friendly] of Object.entries(ACTION_ERRORS)) {
    if (message.includes(key)) return tr(friendly[0], friendly[1])
  }
  return message
}

const NIGHT_CALLS_VI: Record<string, string> = {
  thief: 'Kẻ trộm thức giấc',
  cupid: 'Thần tình yêu giương cung',
  lovers: 'Đôi tình nhân thức giấc',
  wild_child: 'Đứa trẻ hoang dã chọn lựa',
  twin_brothers: 'Cặp sinh đôi thức giấc',
  three_brothers: 'Ba anh em thức giấc',
  pack: 'Bầy sói được gọi',
  white_wolf: 'Sói trắng được gọi',
  seer: 'Tiên tri được gọi',
  guardian: 'Hộ vệ được gọi',
  alchemist: 'Giả kim được gọi',
  hunter: 'Thợ săn được gọi',
  assassin: 'Một lưỡi dao đơn độc được gọi',
}

function nightCallLabel(key: string | null | undefined, fallback: string): string {
  return tr(fallback, (key ? NIGHT_CALLS_VI[key] : null) ?? fallback)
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
  if (phase === 'role_reveal') return tr('Role reveal', 'Chia vai')
  if (phase === 'night') return tr(`Night ${state.game.night_number}`, `Đêm ${state.game.night_number}`)
  if (phase === 'day') return tr(`Day ${state.game.day_number}`, `Ngày ${state.game.day_number}`)
  if (phase === 'hunter') return tr('Hunter’s shot', 'Phát súng của Thợ săn')
  return tr('Ended', 'Kết thúc')
}

function friendlyError(error: unknown): string {
  const message = errorMessage(error)
  if (message.includes('not_a_player'))
    return tr(
      'Only the players of this match may walk its village.',
      'Chỉ người chơi trong ván này mới có thể dạo trong làng.',
    )
  if (message.includes('game_not_found'))
    return tr('This hunt no longer exists.', 'Ván săn này không còn tồn tại.')
  if (message.includes('not_authenticated'))
    return tr('Please sign in again.', 'Vui lòng đăng nhập lại.')
  return message
}

export default function VillagePage() {
  const { code = '' } = useParams()
  const navigate = useNavigate()
  const user = useAuthStore((state) => state.user)
  const profileCharacter = useAuthStore((state) => state.profile?.character)
  const lang = useLang()
  const t = useT()
  const [state, setState] = useState<GameState | null>(null)
  const [mapKey, setMapKey] = useState<MapKey>('moonlit_village')
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [positions, setPositions] = useState<Record<string, StoredPosition>>({})
  const [characters, setCharacters] = useState<Record<string, CharacterChoice>>({})
  const [desktop, setDesktop] = useState(true)
  const [tryAnyway, setTryAnyway] = useState(false)
  const [cameraSettings, setCameraSettings] = useState<CameraSettings>(loadCameraSettings)
  const [escOpen, setEscOpen] = useState(false)
  const [pointerLocked, setPointerLocked] = useState(false)
  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null)
  const [appearanceOpen, setAppearanceOpen] = useState(false)
  const [roleOpen, setRoleOpen] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)
  const [reportsOpen, setReportsOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [endDismissed, setEndDismissed] = useState(false)
  const [rematchBusy, setRematchBusy] = useState(false)
  const [rematchError, setRematchError] = useState<string | null>(null)
  const [nowTs, setNowTs] = useState(() => Date.now())
  const [cameraResetAt, setCameraResetAt] = useState(0)
  const revealShown = useRef<string | null>(null)
  const sendRef = useRef<((x: number, z: number, yaw: number) => void) | null>(null)
  const lockEver = useRef(false)
  const skipAutoPause = useRef(false)
  const autoOpenedAt = useRef(0)
  const escOpenRef = useRef(false)
  const uiPausedRef = useRef(false)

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
      if (locked || escOpen) return
      const target = event.target as HTMLElement | null
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
      setCameraSettings((settings) => ({
        ...settings,
        mode: settings.mode === 'first' ? 'third' : 'first',
      }))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [locked, escOpen])

  const requestPointer = useCallback(() => {
    const canvas = canvasEl
    if (!canvas) return
    try {
      const result = canvas.requestPointerLock()
      if (result && typeof (result as Promise<void>).catch === 'function') {
        void (result as Promise<void>).catch(() => {})
      }
    } catch {
      // Outside a user gesture the browser refuses; clicking the village retries.
    }
  }, [canvasEl])

  const releasePointer = useCallback(() => {
    skipAutoPause.current = true
    if (document.pointerLockElement) document.exitPointerLock()
  }, [])

  const resumePlay = useCallback(() => {
    setEscOpen(false)
    if (!locked) return
    requestPointer()
    // Chrome refuses a re-lock for ~1.25s after Escape releases it; retry once
    // the cooldown has passed, while the keypress activation is still valid.
    window.setTimeout(() => {
      if (!document.pointerLockElement && !uiPausedRef.current) requestPointer()
    }, 1300)
  }, [locked, requestPointer])

  useEffect(() => {
    escOpenRef.current = escOpen
  }, [escOpen])

  useEffect(() => {
    uiPausedRef.current = escOpen || roleOpen || chatOpen || reportsOpen || appearanceOpen
  }, [escOpen, roleOpen, chatOpen, reportsOpen, appearanceOpen])

  useEffect(() => {
    if (!canvasEl) return
    const onChange = () => {
      const now = document.pointerLockElement === canvasEl
      setPointerLocked(now)
      if (now) {
        lockEver.current = true
        return
      }
      if (skipAutoPause.current) {
        skipAutoPause.current = false
        return
      }
      if (lockEver.current && locked && !escOpenRef.current) {
        autoOpenedAt.current = performance.now()
        setEscOpen(true)
      }
    }
    document.addEventListener('pointerlockchange', onChange)
    return () => document.removeEventListener('pointerlockchange', onChange)
  }, [canvasEl, locked])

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
        setError(tr('This hunt no longer exists.', 'Ván săn này không còn tồn tại.'))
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
  const roomId = state?.game.room_id

  useEffect(() => {
    if (!roomId) return
    const sb = supabase
    if (!sb) return
    const channel = sb
      .channel(`village-room:${roomId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'game_sessions', filter: `room_id=eq.${roomId}` },
        () => void refresh(),
      )
      .subscribe()
    const timer = window.setInterval(() => void refresh(), 9000)
    return () => {
      window.clearInterval(timer)
      void sb.removeChannel(channel)
    }
  }, [roomId, refresh])

  useEffect(() => {
    if (!state?.me || state.game.phase !== 'role_reveal') return
    if (revealShown.current === state.game.id) return
    revealShown.current = state.game.id
    setRoleOpen(true)
  }, [state])

  // A fresh deal starts with a fresh end-of-match banner.
  useEffect(() => {
    setEndDismissed(false)
    setRematchError(null)
  }, [gameId])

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

  const handleRematch = useCallback(async () => {
    if (!state || rematchBusy) return
    setRematchBusy(true)
    setRematchError(null)
    try {
      await rematchGame(state.game.id)
      await refresh()
    } catch (err) {
      setRematchError(errorMessage(err))
    } finally {
      setRematchBusy(false)
    }
  }, [state, rematchBusy, refresh])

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
          label: lang === 'vi' ? role.nameVi : role.name,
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
            label: lang === 'vi' ? role.nameVi : role.name,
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
          label: role ? (lang === 'vi' ? role.nameVi : role.name) : tr('Wolf', 'Sói'),
        }
      }
    }
    return map
  }, [state, userId, lang])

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
        title: lang === 'vi' ? own.nameVi : own.name,
        subtitle: tr(fx.label[0], fx.label[1]),
      }
    }
    if (state.game.phase === 'hunter' && state.pending_hunter === userId) {
      return {
        key: `${state.game.id}:hunter`,
        kind: 'shot',
        color: '#ffd98a',
        title: lang === 'vi' ? own.nameVi : own.name,
        subtitle: tr('Last shot', 'Phát súng cuối'),
      }
    }
    return null
  }, [state, userId, lang])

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
      if (isWolf) add('kill', t('Pack vote', 'Bỏ phiếu bầy sói'), wolfTargets)
      if (role.key === 'white_wolf' || role.key === 'assassin')
        add('kill', t('Night kill', 'Giết trong đêm'), others)
      if (role.key === 'hunter') add('kill', t('Nightly shot', 'Phát súng đêm'), others)
      if (role.key === 'alpha_wolf' && !meState.used_override) {
        add('override', t('Alpha override', 'Lệnh Sói đầu đàn'), wolfTargets)
      }
      if (role.key === 'wolf_assassin' && !meState.used_silent_kill) {
        add('silent_kill', t('Silent kill', 'Ám sát lặng lẽ'), wolfTargets)
      }
      if (role.key === 'corrupted_wolf') add('curse', t('Curse', 'Nguyền rủa'), others)
      if (role.key === 'seer') add('inspect', t('Inspect', 'Điều tra'), others)
      if (role.key === 'guardian') {
        add(
          'protect',
          t('Raise a ward', 'Dựng kết giới'),
          rules?.guardian_allow_repeat
            ? alive
            : alive.filter((player) => player.user_id !== meState.guardian_last_target),
        )
      }
      if (role.key === 'cupid') add('pair', t('Bind two lovers', 'Ghép hai người yêu'), others)
      if (role.key === 'thief') add('swap', t('Exchange fates', 'Hoán đổi số phận'), others)
      if (role.key === 'alchemist') {
        const healingTonight = state.night.my_actions.some((action) => action.action === 'heal')
        const poisonTonight = state.night.my_actions.some((action) => action.action === 'poison')
        if (!meState.used_heal && !poisonTonight)
          add('heal', t('Healing draught', 'Thuốc hồi sinh'), alive)
        if (!meState.used_poison && !healingTonight)
          add('poison', t('Poison vial', 'Lọ độc dược'), others)
      }
    } else if (phase === 'day') {
      if (state.day.stage === 'vote') add('vote', t('Cast ballot', 'Bỏ phiếu'), others)
      else if (state.day.stage === 'mayor')
        add('mayor', t('Mayoral ballot', 'Phiếu bầu thị trưởng'), others)
    } else if (hunterTurn) {
      add('shot', t('Last shot', 'Phát súng cuối'), others)
    }
    return options
  }, [state, userId, lang])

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
              ? tr('Your ballot is cast.', 'Lá phiếu của bạn đã được bỏ.')
              : tr('You abstained from the vote.', 'Bạn đã bỏ phiếu trắng.')
            : kind === 'mayor'
              ? tr('Your mayoral ballot is cast.', 'Phiếu bầu thị trưởng của bạn đã được bỏ.')
              : kind === 'shot'
                ? tr('The last shot is fired.', 'Phát súng cuối đã nổ.')
                : kind === 'pair'
                  ? tr('The bond is sealed.', 'Sợi dây đã được se lại.')
                  : kind === 'swap'
                    ? tr('Your fates are woven together.', 'Số phận của các người đã đan vào nhau.')
                    : tr('Your decision is sealed.', 'Quyết định của bạn đã được niêm phong.'),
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
      setActionNotice(tr('You are ready for the vote.', 'Bạn đã sẵn sàng bỏ phiếu.'))
      await refresh()
    } catch (err) {
      setActionError(friendlyActionError(err))
    } finally {
      setActionBusy(false)
    }
  }, [state, actionBusy, refresh])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (
        target &&
        (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)
      ) {
        return
      }
      const key = event.key

      if (key === 'Escape') {
        if (cinematic) return
        event.preventDefault()
        if (escOpen) {
          // The same Escape that drops pointer lock must not instantly close
          // the menu it just opened.
          if (performance.now() - autoOpenedAt.current < 350) return
          resumePlay()
        } else if (roleOpen) {
          setRoleOpen(false)
        } else if (chatOpen) {
          setChatOpen(false)
        } else if (reportsOpen) {
          setReportsOpen(false)
        } else if (appearanceOpen) {
          setAppearanceOpen(false)
        } else {
          setPicked(null)
          setPairFirst(null)
          releasePointer()
          setEscOpen(true)
        }
        return
      }

      if (escOpen) return

      if (key === 'Enter') {
        if (picked) {
          event.preventDefault()
          void runAction(picked.kind, picked.userId, picked.secondId)
          return
        }
        if (state?.game.phase === 'role_reveal' && !state.me?.is_confirmed) {
          event.preventDefault()
          if (roleOpen) void confirmMyRole()
          else setRoleOpen(true)
        }
        return
      }

      if (key === 'Backspace' && picked) {
        event.preventDefault()
        setPicked(null)
        setPairFirst(null)
        return
      }

      if (key === 'r' || key === 'R') {
        if (
          state?.game.phase === 'day' &&
          state.day.stage === 'discussion' &&
          state.me?.is_alive &&
          !state.day.my_ready
        ) {
          event.preventDefault()
          void markReady()
        }
        return
      }

      if (key === 't' || key === 'T') {
        if (state?.me) {
          event.preventDefault()
          releasePointer()
          setChatOpen(true)
        }
        return
      }

      if (key === 'y' || key === 'Y') {
        if (state?.me && state.reports.length > 0) {
          event.preventDefault()
          releasePointer()
          setReportsOpen(true)
        }
        return
      }

      if (key === 'v' || key === 'V') {
        if (locked && state?.me) {
          event.preventDefault()
          releasePointer()
          setRoleOpen(true)
        }
        return
      }

      if (/^[1-9]$/.test(key)) {
        const option = actionOptions[Number(key) - 1]
        if (!option) return
        event.preventDefault()
        setChosenAction(option.kind)
        setPicked(null)
        setPairFirst(null)
        return
      }

      if (key === '0' && state) {
        if (state.game.phase === 'night' && canSkipNight) {
          event.preventDefault()
          void runAction('skip', null)
        } else if (
          state.game.phase === 'day' &&
          state.day.stage === 'vote' &&
          state.settings.allow_abstain
        ) {
          event.preventDefault()
          void runAction('vote', null)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    escOpen,
    locked,
    cinematic,
    roleOpen,
    chatOpen,
    reportsOpen,
    appearanceOpen,
    picked,
    actionOptions,
    canSkipNight,
    state,
    runAction,
    markReady,
    confirmMyRole,
    requestPointer,
    releasePointer,
    resumePlay,
  ])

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
        <MoonLoader label={t('Walking into the village…', 'Bước vào ngôi làng…')} />
      </div>
    )
  }

  if (status === 'error' || !state) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-midnight px-6">
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-charcoal/70 p-8 text-center backdrop-blur">
          <p className="font-display text-2xl text-white">
            {t('The village is out of reach', 'Không thể chạm tới ngôi làng')}
          </p>
          <p className="mt-3 text-sm text-crimson">
            {error ?? t('Could not open this village.', 'Không thể mở ngôi làng này.')}
          </p>
          <Link
            to={`/rooms/${code}`}
            className="mt-6 inline-flex items-center justify-center rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-midnight transition hover:brightness-110"
          >
            {t('Back to the lobby', 'Về phòng chờ')}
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
            {webglOk
              ? t('The village needs a larger window', 'Ngôi làng cần một cửa sổ lớn hơn')
              : t('This device cannot render the village', 'Thiết bị này không thể hiển thị ngôi làng')}
          </p>
          <p className="mt-3 text-sm text-white/50">
            {webglOk
              ? t(
                  'The 3D village is desktop-first. Open the village on a wider screen to take your seat.',
                  'Ngôi làng 3D được thiết kế cho máy tính. Hãy mở trên màn hình rộng hơn để vào chỗ ngồi.',
                )
              : t(
                  'WebGL is unavailable here, and the village is the only way to play. Try a desktop browser with hardware acceleration.',
                  'WebGL không khả dụng ở đây, và ngôi làng là cách duy nhất để chơi. Hãy thử trình duyệt trên máy tính có tăng tốc phần cứng.',
                )}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              to={`/rooms/${code}`}
              className="inline-flex items-center justify-center rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-midnight transition hover:brightness-110"
            >
              {t('Back to the lobby', 'Về phòng chờ')}
            </Link>
            {webglOk && (
              <button
                type="button"
                onClick={() => setTryAnyway(true)}
                className="rounded-lg border border-white/15 px-5 py-2.5 text-sm text-white/70 transition hover:border-white/30 hover:text-white"
              >
                {t('Try the village anyway', 'Vẫn thử vào làng')}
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
  const winnerFaction =
    ended && state.game.winner_faction
      ? FACTIONS[state.game.winner_faction as Faction]
      : null
  const winner =
    ended && state.game.winner_faction
      ? winnerFaction
        ? lang === 'vi'
          ? winnerFaction.labelVi
          : winnerFaction.label
        : state.game.winner_faction
      : null
  const winnerColor = winnerFaction?.color ?? '#8f96a3'
  const winnerText =
    ended && state.game.winner_faction === 'none'
      ? t('No faction survives', 'Không phe nào sống sót')
      : winner
        ? `${winner} ${t('wins the night', 'giành chiến thắng')}`
        : null
  const iWon = Boolean(
    ended &&
      myRole &&
      state.game.winner_faction &&
      myRole.faction === state.game.winner_faction,
  )
  const isHost = state.players.some((player) => player.user_id === userId && player.is_host)
  const rematchErrorText = rematchError
    ? rematchError.includes('need_more_players')
      ? t('Not enough players left in the room.', 'Phòng không còn đủ người.')
      : rematchError.includes('not_host')
        ? t('Only the host can deal a new round.', 'Chỉ chủ phòng mới chia được ván mới.')
        : t('Could not start a new round.', 'Không mở được ván mới.')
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
  const nightNow = state.game.phase === 'night' || state.game.phase === 'hunter'
  // Only wolf eyes ever see the beast: the pack is shown in wolf form to itself
  // during the night, while every other client keeps the ordinary models.
  const isWolfViewer = Boolean(myRole && myRole.faction === 'werewolf')
  const wolfIds =
    isWolfViewer && nightNow && me
      ? new Set<string>([
          ...(userId ? [userId] : []),
          ...(state.pack ?? []).map((member) => member.user_id),
        ])
      : null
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
  const packHunt = state.game.phase === 'night' && state.night.call === 'pack'
  const showVotes =
    (state.game.phase === 'day' && state.day.stage === 'vote') || (isWolfViewer && packHunt)
  const voteCounts: Record<string, number> = {}
  for (const tally of state.day.votes) voteCounts[tally.user_id] = tally.votes
  if (isWolfViewer && packHunt) {
    for (const ballot of state.night.pack_votes ?? []) {
      if (ballot.target_user_id) {
        voteCounts[ballot.target_user_id] = (voteCounts[ballot.target_user_id] ?? 0) + 1
      }
    }
  }
  const packBallots = state.night.pack_votes ?? []
  const packVoterIds = [
    ...(me?.is_alive && userId ? [userId] : []),
    ...(state.pack ?? []).filter((member) => member.is_alive).map((member) => member.user_id),
  ]
  const packChoiceOf = (id: string) =>
    packBallots.find((ballot) => ballot.user_id === id)?.target_user_id ?? null
  const playerNameOf = (id: string | null) =>
    id ? state.players.find((player) => player.user_id === id)?.username ?? '?' : null
  const packChosen = packVoterIds.filter((id) => packChoiceOf(id)).length
  const packTargets = new Set(
    packVoterIds.map((id) => packChoiceOf(id)).filter((id): id is string => Boolean(id)),
  )
  const packUnited =
    packVoterIds.length > 0 && packChosen === packVoterIds.length && packTargets.size === 1
  const myMayorTarget = state.day.my_mayor_vote
    ? state.players.find((player) => player.user_id === state.day.my_mayor_vote) ?? null
    : null

  const uiPaused = escOpen || roleOpen || chatOpen || reportsOpen || appearanceOpen

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#050811]">
      <div
        className="absolute inset-0"
        onContextMenu={(event) => event.preventDefault()}
        onPointerDown={(event) => {
          if (event.button === 2 && picked) {
            setPicked(null)
            setPairFirst(null)
            return
          }
          if (event.button !== 0) return
          if (!locked || !desktop || uiPaused || pointerLocked) return
          requestPointer()
        }}
      >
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
          wolfIds={wolfIds}
          locked={locked}
          paused={uiPaused}
          onCanvasReady={setCanvasEl}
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
                {t('Move the mouse to aim · left-click to choose', 'Di chuột để nhắm · nhấn chuột trái để chọn')}
              </span>
            )}
          </div>
        </div>
      )}

      {locked && desktop && !pointerLocked && !uiPaused && (
        <div className="pointer-events-none absolute bottom-32 left-1/2 z-20 -translate-x-1/2">
          <span className="rounded-full border border-white/15 bg-black/70 px-4 py-1.5 text-[11px] text-white/60 backdrop-blur">
            {t(
              'Click the village to capture the mouse · ESC opens the menu',
              'Nhấp vào làng để khóa chuột · ESC mở menu',
            )}
          </span>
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
              {t('Skip · Esc', 'Bỏ qua · Esc')}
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
                {t('Day', 'Ngày')} {state.game.day_number}
              </span>
              <span className="text-white/25">·</span>
              <span className="font-display text-sm text-gold">
                {dayStage === 'mayor'
                  ? t('Mayoral election', 'Bầu thị trưởng')
                  : dayStage === 'discussion'
                    ? t('Discussion', 'Thảo luận')
                    : t('Exile vote', 'Bỏ phiếu lưu đày')}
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
                ? lang === 'vi'
                  ? `${(state.summary.deaths ?? []).map((death) => death.username).join(', ')} được phát hiện đã chết`
                  : `${(state.summary.deaths ?? []).map((death) => death.username).join(', ')} ${
                      (state.summary.deaths ?? []).length === 1 ? 'was' : 'were'
                    } found dead`
                : t('No one perished in the night', 'Không ai bỏ mạng trong đêm')}
              {' · '}
              {dayStage === 'mayor'
                ? lang === 'vi'
                  ? `${state.day.mayor_submitted}/${state.day.mayor_required} phiếu`
                  : `${state.day.mayor_submitted}/${state.day.mayor_required} ballots`
                : dayStage === 'discussion'
                  ? lang === 'vi'
                    ? `${state.day.ready}/${state.day.ready_required} đã sẵn sàng`
                    : `${state.day.ready}/${state.day.ready_required} ready`
                  : lang === 'vi'
                    ? `${state.day.submitted}/${state.day.required} phiếu`
                    : `${state.day.submitted}/${state.day.required} ballots`}
            </div>
            <div className="text-[10px]">
              {mayor ? (
                <span className="text-gold/80">
                  {t('Mayor', 'Thị trưởng')} · {mayor.username}
                </span>
              ) : (
                <span className="text-white/35">
                  {dayStage === 'mayor'
                    ? t('The chain is unclaimed', 'Dây chuyền chưa có chủ')
                    : t('No mayor sits', 'Chưa có thị trưởng')}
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
                {state.night.mine ? t('Your call', 'Lượt của bạn') : t('Night call', 'Gọi đêm')}
              </span>
              <span className="font-display text-sm">
                {nightCallLabel(
                  state.night.call,
                  state.night.call_label ?? t('The night is quiet', 'Đêm yên tĩnh'),
                )}
              </span>
            </div>
            <div className="flex items-center gap-1">
              {state.night.plan.map((call, index) => (
                <span
                  key={call.key}
                  title={nightCallLabel(call.key, call.label)}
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
                ? lang === 'vi'
                  ? `${state.day_summary.executed.username} bị lưu đày`
                  : `${state.day_summary.executed.username} was exiled`
                : state.day_summary.tied
                  ? t('The vote was tied', 'Bỏ phiếu hòa')
                  : t('No clear verdict', 'Không có phán quyết rõ ràng')}
              {(state.day_summary.extra_deaths?.length ?? 0) > 0 &&
                (lang === 'vi'
                  ? ` · phát súng cuối đã hạ ${(state.day_summary.extra_deaths ?? [])
                      .map((death) => death.username)
                      .join(', ')}`
                  : ` · the last shot took ${(state.day_summary.extra_deaths ?? [])
                      .map((death) => death.username)
                      .join(', ')}`)}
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
              {tr(PICK_VERBS[picked.kind][0], PICK_VERBS[picked.kind][1])}
            </p>
            <p className="mt-1 font-display text-xl text-white">
              {pickedSecond
                ? `${pickedPlayer.username} & ${pickedSecond.username}?`
                : `${pickedPlayer.username}?`}
            </p>
            {picked.kind === 'kill' && isWolfViewer && (
              <p className="mt-1 text-[10px] leading-relaxed text-crimson/75">
                {t(
                  'Every wolf must mark the same soul, or no one is hunted tonight.',
                  'Cả bầy phải chọn cùng một người, nếu chia rẽ đêm nay sẽ không ai bị săn.',
                )}
              </p>
            )}
            {actionError && <p className="mt-2 text-[11px] text-crimson">{actionError}</p>}
            <div className="mt-3 flex justify-center gap-2">
              <button
                type="button"
                onClick={() => void runAction(picked.kind, picked.userId, picked.secondId)}
                disabled={actionBusy}
                className="rounded-lg bg-gold px-4 py-2 text-xs font-medium text-midnight transition hover:brightness-110 disabled:opacity-50"
              >
                {actionBusy ? t('Sealing…', 'Đang niêm phong…') : t('Confirm', 'Xác nhận')}
                <Kbd>Enter</Kbd>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPicked(null)
                  setPairFirst(null)
                }}
                className="rounded-lg border border-white/15 px-4 py-2 text-xs text-white/60 transition hover:border-white/35 hover:text-white"
              >
                {t('Cancel', 'Huỷ')}
                <Kbd>⌫</Kbd>
              </button>
            </div>
          </div>
        </div>
      )}

      {pairFirst && !picked && (
        <div className="pointer-events-none absolute bottom-44 left-1/2 z-20 -translate-x-1/2">
          <div className="rounded-full border border-gold/40 bg-black/75 px-4 py-1.5 text-[11px] text-gold/90 backdrop-blur">
            {t(
              'First soul chosen — aim at the second lover and left-click',
              'Đã chọn người đầu tiên — nhắm vào người yêu thứ hai và nhấn chuột trái',
            )}
          </div>
        </div>
      )}

      {ended && !endDismissed && (
        <motion.div
          initial={{ y: -160, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 110, damping: 14 }}
          className="absolute inset-x-0 top-0 z-30 flex justify-center px-3 pt-3"
        >
          <section
            className="pointer-events-auto w-full max-w-2xl overflow-hidden rounded-2xl border bg-charcoal/95 shadow-[0_18px_60px_rgba(0,0,0,0.55)] backdrop-blur"
            style={{ borderColor: `${winnerColor}66` }}
          >
            <div className="h-1.5 w-full" style={{ backgroundColor: winnerColor }} />
            <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-[10px] tracking-[0.3em] text-white/40 uppercase">
                  {t('The match is over', 'Ván đấu kết thúc')}
                </p>
                <h2 className="mt-1 font-display text-2xl" style={{ color: winnerColor }}>
                  {winnerText ?? t('The village falls silent', 'Làng chìm vào im lặng')}
                </h2>
                <p className="mt-1 text-xs text-white/55">
                  {state.game.is_practice
                    ? t('The practice table has settled.', 'Bàn luyện tập đã ngã ngũ.')
                    : iWon
                      ? t('Your faction takes the night.', 'Phe của bạn thắng đêm nay.')
                      : isHost
                        ? t(
                            'Deal a fresh round for everyone, or head out for a run.',
                            'Chia ván mới cho cả bàn, hoặc ra ngoài chạy nhảy.',
                          )
                        : t(
                            'Wait for the host to deal a new round, or head out for a run.',
                            'Chờ chủ phòng chia ván mới, hoặc ra ngoài chạy nhảy.',
                          )}
                </p>
                {rematchErrorText && (
                  <p className="mt-1 text-[11px] text-crimson">{rematchErrorText}</p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {state.game.is_practice ? (
                  <button
                    type="button"
                    onClick={() => void leavePractice()}
                    disabled={leaving}
                    className="rounded-lg border border-crimson/40 bg-crimson/10 px-4 py-2 text-xs text-crimson transition hover:brightness-110 disabled:opacity-50"
                  >
                    {leaving ? t('Leaving…', 'Đang rời…') : t('Leave practice', 'Rời luyện tập')}
                  </button>
                ) : isHost ? (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.currentTarget.blur()
                      void handleRematch()
                    }}
                    disabled={rematchBusy}
                    className="rounded-lg bg-gold px-5 py-2 text-sm font-medium text-midnight transition hover:brightness-110 disabled:opacity-60"
                  >
                    {rematchBusy ? t('Dealing…', 'Đang chia bài…') : t('Play again', 'Chơi lại')}
                  </button>
                ) : (
                  <Link
                    to={`/rooms/${code}`}
                    className="rounded-lg border border-white/15 px-4 py-2 text-xs text-white/70 transition hover:border-white/35 hover:text-white"
                  >
                    {t('Back to the lobby', 'Về phòng chờ')}
                  </Link>
                )}
                <button
                  type="button"
                  onClick={(event) => {
                    event.currentTarget.blur()
                    setEndDismissed(true)
                  }}
                  className="rounded-lg border border-white/15 px-4 py-2 text-xs text-white/70 transition hover:border-white/35 hover:text-white"
                >
                  {t('Run around the village', 'Chạy nhảy khắp làng')}
                </button>
              </div>
            </div>
          </section>
        </motion.div>
      )}

      {ended && endDismissed && (
        <div className="pointer-events-none absolute inset-x-0 top-3 z-30 flex justify-center px-3">
          <button
            type="button"
            onClick={() => setEndDismissed(false)}
            className="pointer-events-auto flex items-center gap-2 rounded-full border border-white/15 bg-black/70 px-4 py-1.5 text-[11px] text-white/70 backdrop-blur transition hover:border-white/35 hover:text-white"
          >
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: winnerColor }} />
            {winnerText ?? t('Match ended', 'Ván đã kết thúc')}
            <span className="text-white/30">·</span>
            <span className="text-white/45">{t('Result', 'Kết quả')}</span>
          </button>
        </div>
      )}

      {escOpen && (
        <div
          className="absolute inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={resumePlay}
        >
          <div
            className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-white/12 bg-charcoal/95 p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg tracking-[0.2em] text-gold uppercase">
                {t('Paused', 'Tạm dừng')}
              </h2>
              <span className="font-mono text-[10px] tracking-[0.25em] text-white/35">
                {state.game.room_code}
              </span>
            </div>
            <button
              type="button"
              onClick={resumePlay}
              className="mt-3 w-full rounded-lg bg-gold px-4 py-2.5 text-xs font-medium text-midnight transition hover:brightness-110"
            >
              {t('Continue', 'Tiếp tục')}
              <Kbd>ESC</Kbd>
            </button>

            <div className="mt-3 grid grid-cols-2 gap-2">
              {me && myRole && (
                <button
                  type="button"
                  onClick={() => {
                    setEscOpen(false)
                    setRoleOpen(true)
                  }}
                  className="rounded-lg border border-white/12 px-3 py-2 text-left text-xs text-white/75 transition hover:border-white/30 hover:text-white"
                >
                  {t('Your role', 'Vai trò của bạn')}
                  <Kbd>V</Kbd>
                </button>
              )}
              {me && (
                <button
                  type="button"
                  onClick={() => {
                    setEscOpen(false)
                    setChatOpen(true)
                  }}
                  className="rounded-lg border border-white/12 px-3 py-2 text-left text-xs text-white/75 transition hover:border-white/30 hover:text-white"
                >
                  {t('Chat', 'Trò chuyện')}
                  <Kbd>T</Kbd>
                </button>
              )}
              {me && state.reports.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setEscOpen(false)
                    setReportsOpen(true)
                  }}
                  className="rounded-lg border border-white/12 px-3 py-2 text-left text-xs text-white/75 transition hover:border-white/30 hover:text-white"
                >
                  {t('Whispers', 'Thì thầm')}
                  <Kbd>Y</Kbd>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setEscOpen(false)
                  setAppearanceOpen(true)
                }}
                className="rounded-lg border border-white/12 px-3 py-2 text-left text-xs text-white/75 transition hover:border-white/30 hover:text-white"
              >
                {t('Appearance', 'Ngoại hình')}
              </button>
            </div>

            <div className="mt-4 flex items-center justify-between rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-[11px] text-white/65">
              <span>{t('Language', 'Ngôn ngữ')}</span>
              <LangToggle compact />
            </div>

            <div className="mt-4 rounded-xl border border-white/10 bg-black/40 p-3 text-[11px] text-white/65">
              <p className="text-[10px] tracking-[0.2em] text-white/35 uppercase">
                {t('Camera', 'Góc nhìn')}
              </p>
              {locked ? (
                <p className="mt-2 text-[10px] leading-relaxed text-white/35">
                  {t(
                    'Seated in a match the view is always first-person and follows the captured mouse.',
                    'Trong ván, góc nhìn luôn là người thứ nhất và đi theo chuột đã khóa.',
                  )}
                </p>
              ) : (
                <div className="mt-2 grid grid-cols-2 gap-1 rounded-lg border border-white/10 bg-black/40 p-1">
                  {(['third', 'first'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setCameraSettings((settings) => ({ ...settings, mode }))}
                      className={`rounded-md px-2 py-1.5 text-[10px] tracking-[0.08em] uppercase transition ${
                        cameraSettings.mode === mode
                          ? 'bg-gold/20 text-gold'
                          : 'text-white/55 hover:text-white'
                      }`}
                    >
                      {mode === 'third'
                        ? t('Third person', 'Người thứ ba')
                        : t('First person', 'Người thứ nhất')}
                    </button>
                  ))}
                </div>
              )}
              <label className="mt-3 block">
                <span className="flex items-center justify-between">
                  <span>{t('Mouse sensitivity', 'Độ nhạy chuột')}</span>
                  <span className="text-white/40">{cameraSettings.sensitivity.toFixed(1)}×</span>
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
                <span>{t('Invert vertical look', 'Đảo chiều nhìn dọc')}</span>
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
                {t('Reset view', 'Đặt lại góc nhìn')}
              </button>
            </div>

            <div className="mt-4 rounded-xl border border-white/10 bg-black/40 p-3 text-[10px] leading-relaxed text-white/45">
              <p className="text-[10px] tracking-[0.2em] text-white/35 uppercase">
                {t('Controls', 'Điều khiển')}
              </p>
              <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
                <li>
                  <span className="text-white/70">WASD</span> {t('move', 'di chuyển')}
                </li>
                <li>
                  <span className="text-white/70">Enter</span> {t('confirm', 'xác nhận')}
                </li>
                <li>
                  <span className="text-white/70">⌫</span> {t('cancel', 'huỷ chọn')}
                </li>
                <li>
                  <span className="text-white/70">R</span> {t('ready', 'sẵn sàng')}
                </li>
                <li>
                  <span className="text-white/70">T / Y</span> {t('chat / whispers', 'chat / thì thầm')}
                </li>
                <li>
                  <span className="text-white/70">V</span> {t('role card', 'thẻ vai trò')}
                </li>
                <li>
                  <span className="text-white/70">1–9</span> {t('pick an action', 'chọn hành động')}
                </li>
                <li>
                  <span className="text-white/70">0</span> {t('abstain', 'bỏ lượt')}
                </li>
              </ul>
              <p className="mt-2 text-white/30">
                {t(
                  'Right-click backs out of a target. The mouse stays captured while you play; ESC always returns it.',
                  'Nhấn chuột phải để bỏ mục tiêu. Chuột được khóa trong lúc chơi; ESC luôn trả chuột về.',
                )}
              </p>
            </div>

            {state.game.is_practice && (
              <button
                type="button"
                onClick={() => void leavePractice()}
                disabled={leaving}
                className="mt-4 w-full rounded-lg border border-crimson/40 bg-crimson/10 px-4 py-2 text-xs text-crimson transition hover:brightness-110 disabled:opacity-50"
              >
                {leaving ? t('Leaving…', 'Đang rời…') : t('Leave practice', 'Rời luyện tập')}
              </button>
            )}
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
              {t('Back to the village', 'Về làng')}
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
              {t('Close whispers', 'Đóng lời thì thầm')}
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
            <h2 className="font-display text-lg text-gold">
              {t('Whispers & visions', 'Lời thì thầm & thị kiến')}
            </h2>
            {state.reports.length === 0 ? (
              <p className="mt-3 text-xs text-white/45">
                {t('No private readings yet.', 'Chưa có thông tin riêng nào.')}
              </p>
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
                        {t('Night', 'Đêm')} {report.night}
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
              {t('Back to the village', 'Về làng')}
            </button>
          </section>
        </div>
      )}

      <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between gap-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="rounded-xl border border-white/[0.08] bg-black/55 px-4 py-2.5 shadow-[0_18px_44px_-28px_rgba(0,0,0,0.9)] backdrop-blur-md">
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
                {aliveCount}/{state.players.length} {t('standing', 'còn sống')}
              </span>
              {winner && (
                <>
                  <span className="text-white/20">·</span>
                  <span className="text-emerald-300">
                    {winner} {t('prevailed', 'giành chiến thắng')}
                  </span>
                </>
              )}
            </div>
          </div>
          <div className="flex flex-col items-end gap-2">
            <div className="flex flex-wrap items-center justify-end gap-2">
              {state.game.is_practice && (
                <span className="rounded-full border border-moonlight/40 bg-moonlight/10 px-3 py-1 text-[10px] tracking-[0.15em] text-moonlight uppercase">
                  {t('AI practice', 'Luyện tập AI')}
                </span>
              )}
              {state.game.is_practice && (
                <button
                  type="button"
                  onClick={() => void leavePractice()}
                  disabled={leaving}
                  className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-black/55 px-3.5 py-2 text-xs text-white/75 backdrop-blur-md transition hover:border-white/30 hover:text-white disabled:opacity-50"
                >
                  {leaving ? t('Leaving…', 'Đang rời…') : t('Leave practice', 'Rời luyện tập')}
                </button>
              )}
              <VoiceBar roomCode={state.game.room_code} canSpeak={Boolean(state.me?.is_alive)} />
              <button
                type="button"
                onClick={() => {
                  releasePointer()
                  setEscOpen(true)
                }}
                className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-black/55 px-3.5 py-2 text-xs text-white/75 backdrop-blur-md transition hover:border-white/30 hover:text-white"
              >
                {t('Menu', 'Menu')}
                <Kbd>ESC</Kbd>
              </button>
              {me && myRole && (
                <button
                  type="button"
                  onClick={() => {
                    releasePointer()
                    setChatOpen(true)
                  }}
                  className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-black/55 px-3.5 py-2 text-xs text-white/75 backdrop-blur-md transition hover:border-white/30 hover:text-white"
                >
                  {t('Chat', 'Trò chuyện')}
                  <Kbd>T</Kbd>
                </button>
              )}
              {me && state.reports.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    releasePointer()
                    setReportsOpen(true)
                  }}
                  className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-black/55 px-3.5 py-2 text-xs text-white/75 backdrop-blur-md transition hover:border-white/30 hover:text-white"
                >
                  {t('Whispers', 'Thì thầm')}
                  <Kbd>Y</Kbd>
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex max-w-md flex-col gap-2">
            {actionNotice && (
              <div className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-3.5 py-2.5 text-[11px] text-emerald-200/90 backdrop-blur-md">
                {actionNotice}
              </div>
            )}
            {actionError && !picked && (
              <div className="pointer-events-auto rounded-xl border border-crimson/35 bg-crimson/10 px-3.5 py-2.5 text-[11px] text-crimson backdrop-blur-md">
                {actionError}
              </div>
            )}
            {state.game.phase === 'day' && dayStage === 'discussion' && (
              <div
                data-day-ready-panel
                className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.08] bg-black/55 px-3 py-2 backdrop-blur-md"
              >
                <span className="text-[11px] text-white/70">
                  {t('Council discussion', 'Hội đồng thảo luận')}
                </span>
                <span className="text-[10px] text-white/35">
                  {state.day.ready}/{state.day.ready_required} {t('ready', 'đã sẵn sàng')}
                </span>
                {me?.is_alive ? (
                  <>
                    <button
                      type="button"
                      data-day-ready
                      onClick={() => void markReady()}
                      disabled={actionBusy || state.day.my_ready}
                      className="rounded-md bg-gold/[0.12] px-2.5 py-1 text-[10px] text-gold transition hover:bg-gold/[0.18] disabled:opacity-50"
                    >
                      {state.day.my_ready
                        ? t('Ready — waiting', 'Sẵn sàng — đang chờ')
                        : t('I am ready', 'Tôi đã sẵn sàng')}
                      {!state.day.my_ready && <Kbd>R</Kbd>}
                    </button>
                    <button
                      type="button"
                      onClick={() => setChatOpen(true)}
                      className="rounded-md bg-white/[0.04] px-2.5 py-1 text-[10px] text-white/55 transition hover:bg-white/[0.08] hover:text-white"
                    >
                      {t('Speak', 'Nói chuyện')}
                      <Kbd>T</Kbd>
                    </button>
                  </>
                ) : (
                  <span className="text-[10px] text-white/35">
                    {t('The dead watch in silence.', 'Người đã khuất lặng lẽ dõi theo.')}
                  </span>
                )}
              </div>
            )}
            {activeAction && actionOptions.length > 0 && (
              <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-xl border border-white/[0.08] bg-black/55 px-3 py-2 backdrop-blur-md">
                {actionOptions.map((option, index) => {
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
                      className={`rounded-md px-2.5 py-1 text-[10px] transition ${
                        active
                          ? 'bg-gold/[0.12] text-gold'
                          : 'bg-white/[0.04] text-white/55 hover:bg-white/[0.08] hover:text-white'
                      }`}
                    >
                      {option.label}
                      <Kbd>{index + 1}</Kbd>
                    </button>
                  )
                })}
                {state.game.phase === 'night' && canSkipNight && (
                  <button
                    type="button"
                    onClick={() => void runAction('skip', null)}
                    disabled={actionBusy}
                    className="rounded-md bg-white/[0.03] px-2.5 py-1 text-[10px] text-white/40 transition hover:bg-white/[0.07] hover:text-white disabled:opacity-40"
                  >
                    {t('Abstain', 'Bỏ lượt')}
                    <Kbd>0</Kbd>
                  </button>
                )}
                {state.game.phase === 'day' &&
                  state.day.stage === 'vote' &&
                  state.settings.allow_abstain && (
                  <button
                    type="button"
                    onClick={() => void runAction('vote', null)}
                    disabled={actionBusy}
                    className="rounded-md bg-white/[0.03] px-2.5 py-1 text-[10px] text-white/40 transition hover:bg-white/[0.07] hover:text-white disabled:opacity-40"
                  >
                    {t('Abstain', 'Bỏ phiếu trắng')}
                    <Kbd>0</Kbd>
                  </button>
                )}
                <span className="ml-1 text-[10px] text-white/30">
                  {dayStage === 'mayor'
                    ? t('face a candidate · left-click to elect', 'nhìn về ứng viên · nhấn chuột trái để bầu')
                    : t('move the mouse to aim · left-click to choose', 'di chuột để nhắm · nhấn chuột trái để chọn')}
                </span>
              </div>
            )}
            <div className="max-w-md rounded-xl border border-white/[0.08] bg-black/55 px-3.5 py-2.5 text-[11px] leading-relaxed text-white/55 backdrop-blur-md">
              {locked ? (
                state.game.phase === 'night' ? (
                  <p>
                    {state.night.mine ? (
                      state.night.my_actions.length > 0 ? (
                        <>
                          <span className="text-gold">
                            {t('Your decision is sealed.', 'Quyết định của bạn đã được niêm phong.')}
                          </span>{' '}
                          {t(
                            'The night will resolve once every called role has answered.',
                            'Đêm sẽ kết thúc khi mọi vai trò được gọi đã trả lời.',
                          )}
                        </>
                      ) : (
                        <>
                          <span className="text-gold">{t('You are called.', 'Bạn được gọi.')}</span>{' '}
                          {state.night.handler === 'pair_lovers'
                            ? t(
                                'Turn the camera toward the first soul and left-click, then the second, to bind them as lovers.',
                                'Xoay góc nhìn về linh hồn đầu tiên và nhấn chuột trái, rồi đến người thứ hai, để ghép họ thành đôi.',
                              )
                            : state.night.handler === 'swap_roles'
                              ? t(
                                  'Turn the camera toward the soul whose fate you would take, then left-click.',
                                  'Xoay góc nhìn về linh hồn mà bạn muốn đổi số phận, rồi nhấn chuột trái.',
                                )
                              : t(
                                  'Move the mouse to aim at a glowing figure, then left-click — or abstain.',
                                  'Di chuột để nhắm vào một bóng người phát sáng, rồi nhấn chuột trái — hoặc bỏ lượt.',
                                )}
                        </>
                      )
                    ) : (
                      <>
                        <span className="text-white/85">
                          {nightCallLabel(
                            state.night.call,
                            state.night.call_label ?? t('The night is passing', 'Đêm đang trôi qua'),
                          )}
                        </span>{' '}
                        {t(
                          '— the roles are called one by one. Wait for your turn.',
                          '— các vai trò được gọi lần lượt. Hãy chờ đến lượt bạn.',
                        )}
                      </>
                    )}
                  </p>
                ) : state.game.phase === 'day' ? (
                  <p>
                    <span className="text-white/85">
                      {dayStage === 'mayor'
                        ? t('The chain is contested.', 'Dây chuyền đang được tranh đoạt.')
                        : dayStage === 'discussion'
                          ? t('The council is speaking.', 'Hội đồng đang bàn luận.')
                          : t('The exile vote is open.', 'Cuộc bỏ phiếu lưu đày đã mở.')}
                    </span>{' '}
                    {dayStage === 'mayor'
                      ? t(
                          'Face a candidate and left-click to cast your mayoral ballot.',
                          'Nhìn về một ứng viên và nhấn chuột trái để bỏ phiếu bầu thị trưởng.',
                        )
                      : dayStage === 'discussion'
                        ? t(
                            'Press R (I am ready) when the table has said its piece; the ballot opens once everyone is ready.',
                            'Nhấn R (Tôi đã sẵn sàng) khi bàn đã nói xong; lá phiếu sẽ mở khi mọi người sẵn sàng.',
                          )
                        : t(
                            'Face a soul and left-click to cast your ballot.',
                            'Nhìn về một linh hồn và nhấn chuột trái để bỏ phiếu.',
                          )}
                    {myMayorTarget && dayStage === 'mayor'
                      ? lang === 'vi'
                        ? ` Lá phiếu của bạn ghi tên ${myMayorTarget.username}.`
                        : ` Your ballot names ${myMayorTarget.username}.`
                      : ''}
                    {state.day.my_ready && dayStage === 'discussion'
                      ? t(' You are ready.', ' Bạn đã sẵn sàng.')
                      : ''}
                  </p>
                ) : (
                  <p>
                    <span className="text-white/85">
                      {t('The last shot is yours.', 'Phát súng cuối thuộc về bạn.')}
                    </span>{' '}
                    {t(
                      'Face a soul and left-click to fire.',
                      'Nhìn về một linh hồn và nhấn chuột trái để nổ súng.',
                    )}
                  </p>
                )
              ) : (
                <>
                  {lang === 'vi' ? (
                    <p>
                      <span className="text-white/85">WASD / phím mũi tên</span> để đi,{' '}
                      <span className="text-white/85">Shift</span> để chạy,{' '}
                      <span className="text-white/85">Space</span> để nhảy,{' '}
                      <span className="text-white/85">C</span> để ngồi,{' '}
                      <span className="text-white/85">kéo chuột</span> để nhìn,{' '}
                      <span className="text-white/85">cuộn</span> để thu phóng,{' '}
                      <span className="text-white/85">V</span> để đổi góc nhìn,{' '}
                      <span className="text-white/85">ESC</span> để mở menu tuỳ chỉnh.
                    </p>
                  ) : (
                    <p>
                      <span className="text-white/85">WASD / arrow keys</span> to walk,{' '}
                      <span className="text-white/85">Shift</span> to run,{' '}
                      <span className="text-white/85">Space</span> to jump,{' '}
                      <span className="text-white/85">C</span> to crouch,{' '}
                      <span className="text-white/85">drag</span> to look,{' '}
                      <span className="text-white/85">scroll</span> to zoom,{' '}
                      <span className="text-white/85">V</span> to switch views,{' '}
                      <span className="text-white/85">ESC</span> for the settings menu.
                    </p>
                  )}
                  <p className="mt-1 text-white/35">
                    {t(
                      'Walking is open before the match and after it ends; the village takes its seats while the game is running.',
                      'Bạn có thể đi lại trước khi ván bắt đầu và sau khi kết thúc; ngôi làng giữ chỗ khi ván đang diễn ra.',
                    )}
                  </p>
                </>
              )}
              {me && !me.is_alive && (
                <p className="mt-1 text-crimson/80">
                  {t('You have fallen — you wander as a shade.', 'Bạn đã ngã xuống — bạn phiêu bạt như một bóng ma.')}
                </p>
              )}
            </div>
            {isWolfViewer && state.game.phase === 'night' && packVoterIds.length > 0 && (
              <div
                data-pack-consensus
                className="pointer-events-auto max-w-md rounded-xl border border-crimson/25 bg-black/55 px-3.5 py-2.5 text-[11px] text-white/60 backdrop-blur-md"
              >
                <p className="text-[10px] tracking-[0.2em] text-crimson/80 uppercase">
                  {t('Pack hunt', 'Bầy sói săn đêm')}
                </p>
                <ul className="mt-2 flex flex-col gap-1">
                  {packVoterIds.map((id) => (
                    <li key={id} className="flex items-center justify-between gap-3">
                      <span className={id === userId ? 'text-gold' : 'text-white/75'}>
                        {id === userId ? t('You', 'Bạn') : playerNameOf(id)}
                      </span>
                      <span className={packChoiceOf(id) ? 'text-white/60' : 'text-white/25'}>
                        {playerNameOf(packChoiceOf(id)) ?? t('not chosen', 'chưa chọn')}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className={`mt-2 ${packUnited ? 'text-emerald-300' : 'text-gold/80'}`}>
                  {packUnited
                    ? t(
                        `The pack is united on ${playerNameOf([...packTargets][0])}.`,
                        `Cả bầy đã thống nhất: ${playerNameOf([...packTargets][0])}.`,
                      )
                    : t(
                        `All wolves must mark the same soul (${packChosen}/${packVoterIds.length} chosen).`,
                        `Cả bầy phải chọn cùng một người (${packChosen}/${packVoterIds.length} đã chọn).`,
                      )}
                </p>
              </div>
            )}
          </div>

          {me && myRole && (
            <button
              type="button"
              onClick={() => {
                releasePointer()
                setRoleOpen(true)
              }}
              className="pointer-events-auto w-full max-w-[280px] cursor-pointer rounded-xl border bg-black/55 px-3.5 py-2.5 text-left shadow-[0_18px_44px_-28px_rgba(0,0,0,0.9)] backdrop-blur-md transition hover:bg-black/70 sm:w-auto"
              style={{ borderColor: `${myFaction?.color ?? '#d8b36a'}55` }}
            >
              <p className="text-[10px] tracking-[0.2em] text-white/35 uppercase">
                {t('Your role · sealed', 'Vai trò của bạn · niêm phong')}
              </p>
              <p
                className="mt-1 font-display text-lg"
                style={{ color: myFaction?.color ?? '#d8b36a' }}
              >
                {lang === 'vi' ? myRole.nameVi : myRole.name}
              </p>
              <p className="text-[11px] text-white/45">
                {lang === 'vi' ? myFaction?.labelVi : myFaction?.label} ·{' '}
                {t('press', 'nhấn')}
                <Kbd>V</Kbd>{' '}
                {t('to open the card', 'để mở thẻ')}
              </p>
              {packNames.length > 0 && (
                <p className="mt-1 text-[11px] text-crimson/80">
                  {t('Pack', 'Bầy sói')}: {packNames.join(', ')}
                </p>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}