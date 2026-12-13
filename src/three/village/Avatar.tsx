import { Html } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import {
  CHARACTER_MODELS,
  characterLookFor,
  type CharacterAction,
  type CharacterKind,
} from './characterModels'
import { GltfCharacter, type CharacterAnimState } from './GltfCharacter'
import { CAMERA_LIMITS, clipCameraBoom, resolvePosition } from './layout'
import { CINEMATIC_DURATION, RoleCinematicFx } from './RoleCinematicFx'
import { GhostBoo } from './SceneryModels'
import { useLang } from '../../lib/lang'
import type { MapKey } from '../../lib/maps'
import { WorldFx } from './WorldFx'
import type {
  CameraSettings,
  VillageCinematic,
  VillageEffect,
  VillagePlayer,
  VillagePosition,
  WorldFxEvent,
} from './types'

const WALK_SPEED = 3.4
const RUN_SPEED = 6.4
const CROUCH_SPEED = 2.2
const JUMP_SPEED = 4.6
// The retargeted sit clip reaches the seated loop pose 70% in; the controller
// crossfades there so the last stretch is never seen.
const SIT_DOWN_TIME = 1.56
const SIT_UP_TIME = 1.3
const STAND_LOCK = 0.55
const TURN_TIME = 0.8
const TURN_MIN_ANGLE = 2.0
const GRAVITY = 12
const CROUCH_EYE = 0.3
const BROADCAST_INTERVAL = 0.16
const SIT_AFTER = 3
const STOOL_RANGE = 1.05
const FIRST_PITCH_MIN = -1.05
const FIRST_PITCH_MAX = 1.05
const STAND_EYE = 0.92
const SEAT_EYE = 0.7
// Aiming needs a level camera so distant souls can reach the center reticle;
// the default third-person floor keeps the boom above seat height.
const AIM_PITCH_MIN = -0.12

// Each rig parks the pelvis at a different height in its Sit clip; sink the
// model so the hips meet the stool seat (~0.51 m) and feet stay near the floor.
const SEAT_LIFT: Record<CharacterKind, number> = {
  dwarf: -0.05,
  knight: -0.02,
  wanderer: -0.09,
  elf: -0.09,
  sentinel: -0.02,
  maiden: -0.09,
  elf_maiden: -0.09,
  werewolf: 0,
}

function dampAngle(current: number, target: number, lambda: number, delta: number) {
  const difference = Math.atan2(Math.sin(target - current), Math.cos(target - current))
  return current + difference * (1 - Math.exp(-lambda * delta))
}

function smoothstep(value: number) {
  const x = THREE.MathUtils.clamp(value, 0, 1)
  return x * x * (3 - 2 * x)
}

type AvatarProps = {
  player: VillagePlayer
  effect: VillageEffect | null
  isSelf: boolean
  isLocal: boolean
  spawn: VillagePosition
  position: VillagePosition
  cameraSettings: CameraSettings
  cameraResetAt: number
  cinematic: VillageCinematic | null
  worldFx?: WorldFxEvent | null
  onCinematicDone?: () => void
  onMove?: (x: number, z: number, yaw: number) => void
  wolfForm?: boolean
  locked?: boolean
  paused?: boolean
  selectable?: boolean
  selected?: boolean
  aimed?: boolean
  aiming?: boolean
  pointing?: boolean
  votes?: number
  showVotes?: boolean
  isMayor?: boolean
  revived?: boolean
  mapKey?: MapKey
}

export function Avatar({
  player,
  effect,
  isSelf,
  isLocal,
  spawn,
  position,
  cameraSettings,
  cameraResetAt,
  cinematic,
  worldFx = null,
  onCinematicDone,
  onMove,
  wolfForm = false,
  locked = false,
  paused = false,
  selectable = false,
  selected = false,
  aimed = false,
  aiming = false,
  pointing = false,
  votes = 0,
  showVotes = false,
  isMayor = false,
  revived = false,
  mapKey = 'moonlit_village',
}: AvatarProps) {
  const lang = useLang()
  const aliveNow = player.is_alive || revived
  const group = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null)
  const label = useRef<THREE.Group>(null)
  const ghost = useRef<THREE.Group>(null)
  const aura = useRef<THREE.Mesh>(null)
  const auraMaterial = useRef<THREE.MeshBasicMaterial>(null)
  const keys = useRef<Record<string, boolean>>({})
  const jump = useRef({ vy: 0, y: 0, ready: true })
  const idleTime = useRef(0)
  const deathAt = useRef(0)
  const animState = useRef<CharacterAnimState>({ action: 'idle', speed: 0 })
  const modelHidden = useRef(false)
  const sendClock = useRef(0)
  const lastSentYaw = useRef(0)
  const wasLocked = useRef(false)
  const forceSend = useRef(false)
  const firstFrame = useRef(true)
  const target = useRef(new THREE.Vector3(position.x, 0, position.z))
  const targetYaw = useRef(position.yaw)
  const moveSpeed = useRef(0)
  const remoteSpeed = useRef(0)
  const moveDir = useRef({ x: 0, z: 1 })
  const sitPhase = useRef<'stand' | 'down' | 'seated' | 'up'>('stand')
  const sitPhaseUntil = useRef(0)
  const seatBlend = useRef(0)
  const turnUntil = useRef(0)
  const turnDir = useRef<'turnLeft' | 'turnRight'>('turnLeft')
  const focusPoint = useMemo(() => new THREE.Vector3(), [])
  const cameraGoal = useMemo(() => new THREE.Vector3(), [])
  const cameraRig = useRef({
    yaw: spawn.yaw + Math.PI,
    pitch: 0.6,
    firstPitch: 0.06,
    eyeY: 1.7,
    distance: 10.5,
    effective: 10.5,
    drag: false,
    lastX: 0,
    lastY: 0,
  })
  const cine = useRef({
    active: false,
    key: '',
    startedAt: 0,
    fromPos: new THREE.Vector3(),
    fromFocus: new THREE.Vector3(),
  })
  const cinePos = useMemo(() => new THREE.Vector3(), [])
  const cineFocus = useMemo(() => new THREE.Vector3(), [])
  const cineLook = useMemo(() => new THREE.Vector3(), [])
  const { gl, camera, clock, scene } = useThree()

  useEffect(() => {
    if (!isLocal) return
    const element = gl.domElement
    // First-person and picking are mouse-look modes: the OS cursor would only
    // fight the crosshair, so it hides over the 3D view and returns over the HUD.
    const hide = !paused && (aiming || (cameraSettings.mode === 'first' && aliveNow))
    element.style.cursor = hide ? 'none' : ''
    return () => {
      element.style.cursor = ''
    }
  }, [isLocal, aiming, paused, cameraSettings.mode, gl, aliveNow])

  const character = useMemo(
    () => characterLookFor(player.user_id, player.character),
    [player.user_id, player.character],
  )
  const kind: CharacterKind = wolfForm ? 'werewolf' : character.kind
  const model = CHARACTER_MODELS[kind]

  useLayoutEffect(() => {
    const node = group.current
    if (!node) return
    const start = isLocal ? spawn : position
    node.position.set(start.x, 0, start.z)
    node.rotation.y = isLocal ? spawn.yaw : position.yaw
    // Only the first placement matters; movement is driven every frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!isLocal) return
    const down = (event: KeyboardEvent) => {
      if (paused) return
      const key = event.key.toLowerCase()
      if (
        key === 'w' ||
        key === 'a' ||
        key === 's' ||
        key === 'd' ||
        key === 'c' ||
        key === ' ' ||
        key === 'shift' ||
        key.startsWith('arrow')
      ) {
        keys.current[key] = true
        const target = event.target as HTMLElement | null
        if (!target || !/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) {
          event.preventDefault()
        }
      }
    }
    const up = (event: KeyboardEvent) => {
      keys.current[event.key.toLowerCase()] = false
    }
    const blur = () => {
      keys.current = {}
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  }, [isLocal, paused])

  useEffect(() => {
    if (paused) keys.current = {}
  }, [paused])

  useEffect(() => {
    if (!isLocal) return
    const element = gl.domElement
    const rig = cameraRig.current
    const applyLook = (dx: number, dy: number) => {
      // First-person look runs a little hotter so the crosshair keeps up with
      // quick flicks; the slider still scales both modes.
      const sensitivity =
        cameraSettings.sensitivity * (cameraSettings.mode === 'first' ? 1.35 : 1)
      rig.yaw -= dx * 0.0042 * sensitivity
      const vertical = cameraSettings.invertY ? -dy : dy
      if (cameraSettings.mode === 'first') {
        rig.firstPitch = THREE.MathUtils.clamp(
          rig.firstPitch + vertical * 0.003 * sensitivity,
          FIRST_PITCH_MIN,
          FIRST_PITCH_MAX,
        )
      } else {
        rig.pitch = THREE.MathUtils.clamp(
          rig.pitch + vertical * 0.003 * sensitivity,
          aiming ? AIM_PITCH_MIN : CAMERA_LIMITS.minPitch,
          CAMERA_LIMITS.maxPitch,
        )
      }
    }
    const mouseLook = aiming || (cameraSettings.mode === 'first' && aliveNow)
    const down = (event: PointerEvent) => {
      if (event.button !== 0) return
      if (mouseLook) return
      rig.drag = true
      rig.lastX = event.clientX
      rig.lastY = event.clientY
      element.setPointerCapture?.(event.pointerId)
    }
    if (mouseLook) {
      // Seed the mouse-look origin on the next move so stale drag coordinates
      // never fling the camera when look mode starts.
      rig.lastX = Number.NaN
      rig.lastY = Number.NaN
    }
    const move = (event: PointerEvent) => {
      if (paused) return
      // In look mode the camera tracks the mouse without holding a button, so
      // the left click stays free to seal the target under the crosshair.
      if (mouseLook) {
        if (document.pointerLockElement !== element && event.target !== element) return
        if (!Number.isFinite(rig.lastX)) {
          rig.lastX = event.clientX
          rig.lastY = event.clientY
          if (event.movementX === 0 && event.movementY === 0) return
          applyLook(event.movementX, event.movementY)
          return
        }
        const dx = event.movementX !== 0 ? event.movementX : event.clientX - rig.lastX
        const dy = event.movementY !== 0 ? event.movementY : event.clientY - rig.lastY
        rig.lastX = event.clientX
        rig.lastY = event.clientY
        if (dx === 0 && dy === 0) return
        applyLook(dx, dy)
        return
      }
      if (!rig.drag) return
      const dx = event.clientX - rig.lastX
      const dy = event.clientY - rig.lastY
      rig.lastX = event.clientX
      rig.lastY = event.clientY
      applyLook(dx, dy)
    }
    const up = () => {
      rig.drag = false
    }
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      if (cameraSettings.mode === 'first') return
      rig.distance = THREE.MathUtils.clamp(
        rig.distance + event.deltaY * 0.012,
        CAMERA_LIMITS.minDistance,
        CAMERA_LIMITS.maxDistance,
      )
    }
    element.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    element.addEventListener('wheel', wheel, { passive: false })
    return () => {
      element.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      element.removeEventListener('wheel', wheel)
    }
  }, [
    isLocal,
    gl,
    aiming,
    paused,
    cameraSettings.sensitivity,
    cameraSettings.invertY,
    cameraSettings.mode,
    aliveNow,
  ])

  useEffect(() => {
    if (!isLocal) return
    const rig = cameraRig.current
    if (cameraSettings.mode === 'first') {
      rig.yaw = (group.current?.rotation.y ?? spawn.yaw) + Math.PI
      rig.firstPitch = 0.06
      rig.eyeY = model.height * STAND_EYE
    } else {
      rig.pitch = THREE.MathUtils.clamp(
        rig.pitch,
        CAMERA_LIMITS.minPitch,
        CAMERA_LIMITS.maxPitch,
      )
    }
  }, [cameraSettings.mode, isLocal, spawn.yaw, model.height])

  useEffect(() => {
    if (!isLocal || cameraResetAt === 0) return
    const rig = cameraRig.current
    const node = group.current
    rig.yaw = (node?.rotation.y ?? spawn.yaw) + Math.PI
    rig.pitch = 0.6
    rig.firstPitch = 0.06
    rig.eyeY = model.height * STAND_EYE
    rig.distance = 10.5
  }, [cameraResetAt, isLocal, spawn.yaw, model.height])

  // When a live match begins, sit the player down facing the fire so seated
  // play always starts in a sensible first-person view.
  useEffect(() => {
    if (!isLocal) return
    if (locked && !wasLocked.current) {
      const rig = cameraRig.current
      rig.yaw = spawn.yaw + Math.PI
      rig.firstPitch = 0.06
      forceSend.current = true
    }
    wasLocked.current = locked
  }, [locked, isLocal, spawn.yaw])

  useEffect(() => {
    if (!isLocal) return
    const node = group.current
    if (!cinematic) {
      if (cine.current.active) {
        cine.current.active = false
        const persp = camera as THREE.PerspectiveCamera
        persp.fov = 52
        persp.updateProjectionMatrix()
      }
      return
    }
    if (!node || cinematic.key === cine.current.key) return
    cine.current.key = cinematic.key
    cine.current.active = true
    cine.current.startedAt = clock.elapsedTime
    cine.current.fromPos.copy(camera.position)
    cine.current.fromFocus.set(node.position.x, model.focusY, node.position.z)
  }, [cinematic, isLocal, camera, clock, model.focusY])

  useEffect(() => {
    if (isLocal) return
    target.current.set(position.x, 0, position.z)
    targetYaw.current = position.yaw
  }, [isLocal, position.x, position.z, position.yaw])

  useFrame((state, delta) => {
    const node = group.current
    if (!node) return
    const elapsed = state.clock.elapsedTime
    // Seated play runs first-person; look direction drives the body as well.
    const lookFirst =
      cameraSettings.mode === 'first' && aliveNow && !cine.current.active
    let moving = false
    let running = false
    let crouching = false
    let turning = false
    let airborne = false

    if (isLocal) {
      const pressed: Record<string, boolean> =
        cine.current.active || locked || paused ? {} : keys.current
      const inputX =
        (pressed.d || pressed.arrowright ? 1 : 0) - (pressed.a || pressed.arrowleft ? 1 : 0)
      const inputZ =
        (pressed.s || pressed.arrowdown ? 1 : 0) - (pressed.w || pressed.arrowup ? 1 : 0)
      moving = inputX !== 0 || inputZ !== 0
      crouching = Boolean(pressed.c)
      running = moving && Boolean(pressed.shift) && !crouching

      if (moving) {
        const forwardX = -Math.sin(cameraRig.current.yaw)
        const forwardZ = -Math.cos(cameraRig.current.yaw)
        const rightX = -forwardZ
        const rightZ = forwardX
        let dx = forwardX * -inputZ + rightX * inputX
        let dz = forwardZ * -inputZ + rightZ * inputX
        const length = Math.hypot(dx, dz) || 1
        dx /= length
        dz /= length
        moveDir.current.x = dx
        moveDir.current.z = dz
        const face = Math.atan2(dx, dz)
        const offAxis = Math.atan2(
          Math.sin(face - node.rotation.y),
          Math.cos(face - node.rotation.y),
        )
        // A sharp change from a near standstill pivots in place first, using
        // the turn clips instead of skating through a 180° at walk speed.
        if (
          moveSpeed.current < 0.6 &&
          Math.abs(offAxis) > TURN_MIN_ANGLE &&
          elapsed >= turnUntil.current &&
          jump.current.y <= 0 &&
          !crouching
        ) {
          turnDir.current = offAxis > 0 ? 'turnLeft' : 'turnRight'
          turnUntil.current = elapsed + TURN_TIME
        }
        turning = elapsed < turnUntil.current
        node.rotation.y = dampAngle(node.rotation.y, face, turning ? 7 : 9, delta)
        // Sharp direction changes pivot first, then build speed, so the legs
        // never skate sideways at full pace. Standing up from a stool holds the
        // first steps until the body has cleared the seat.
        const align = Math.max(0, Math.cos(offAxis))
        const speed = crouching ? CROUCH_SPEED : running ? RUN_SPEED : WALK_SPEED
        const standLock =
          sitPhase.current === 'up' &&
          elapsed < sitPhaseUntil.current - SIT_UP_TIME + STAND_LOCK
        const goal = turning || standLock ? 0 : speed * (0.3 + 0.7 * align * align)
        moveSpeed.current = THREE.MathUtils.damp(
          moveSpeed.current,
          goal,
          turning ? 14 : 9,
          delta,
        )
      } else {
        moveSpeed.current = THREE.MathUtils.damp(moveSpeed.current, 0, 14, delta)
      }
      if (moveSpeed.current > 0.03) {
        const next = resolvePosition(
          node.position.x + moveDir.current.x * moveSpeed.current * delta,
          node.position.z + moveDir.current.z * moveSpeed.current * delta,
          mapKey,
        )
        node.position.set(next.x, 0, next.z)
      }

      if (locked) {
        const settle = 1 - Math.pow(0.002, delta)
        node.position.x += (spawn.x - node.position.x) * settle
        node.position.z += (spawn.z - node.position.z) * settle
        const face = lookFirst ? cameraRig.current.yaw + Math.PI : spawn.yaw
        node.rotation.y = dampAngle(node.rotation.y, face, 10, delta)
      }

      const air = jump.current
      if (locked || cine.current.active) {
        air.vy = 0
        air.y = 0
      } else {
        if (pressed[' '] && air.ready && air.y <= 0) {
          // Hopping out of the seat would leave the sit pose hovering over the
          // stool, so a jump always starts from standing.
          idleTime.current = 0
          sitPhase.current = 'stand'
          air.vy = JUMP_SPEED
          air.ready = false
        }
        if (!pressed[' ']) air.ready = true
        if (air.y > 0 || air.vy !== 0) {
          air.vy -= GRAVITY * delta
          air.y = Math.max(0, air.y + air.vy * delta)
          if (air.y === 0) air.vy = 0
        }
        airborne = air.y > 0 || air.vy > 0
      }
      node.position.y = air.y

      const cameraTarget = state.camera
      const rigState = cameraRig.current
      const horizontal = Math.cos(rigState.pitch) * rigState.distance
      const dirX = Math.sin(rigState.yaw)
      const dirZ = Math.cos(rigState.yaw)
      const allowed = clipCameraBoom(
        node.position.x,
        node.position.z,
        dirX,
        dirZ,
        horizontal,
        mapKey,
      )
      const shrink = horizontal > 0.001 ? allowed / horizontal : 1
      const distance = rigState.distance * shrink
      rigState.effective = distance
      focusPoint.set(node.position.x, model.focusY, node.position.z)
      cameraGoal.set(
        focusPoint.x + dirX * Math.cos(rigState.pitch) * distance,
        focusPoint.y + Math.sin(rigState.pitch) * distance,
        focusPoint.z + dirZ * Math.cos(rigState.pitch) * distance,
      )
      cameraGoal.y = Math.max(0.55, cameraGoal.y)
      const take = cine.current
      const firstPerson =
        cameraSettings.mode === 'first' && !take.active && aliveNow
      if (body.current) body.current.visible = !firstPerson
      const persp = cameraTarget as THREE.PerspectiveCamera
      if (take.active) {
        const t = elapsed - take.startedAt
        if (t >= CINEMATIC_DURATION) {
          take.active = false
          persp.fov = 52
          persp.updateProjectionMatrix()
          cameraTarget.position.copy(cameraGoal)
          cameraTarget.lookAt(focusPoint)
          onCinematicDone?.()
        } else {
          const drift = Math.sin(t * 1.3) * 0.4
          const frontX = Math.sin(node.rotation.y + drift)
          const frontZ = Math.cos(node.rotation.y + drift)
          const shake =
            cinematic && (cinematic.kind === 'hunt' || cinematic.kind === 'shot') ? 0.022 : 0
          cinePos.set(
            node.position.x + frontX * 3.5 + Math.sin(t * 37) * shake,
            model.focusY + 0.55 + Math.cos(t * 29) * shake,
            node.position.z + frontZ * 3.5 + Math.sin(t * 31) * shake,
          )
          cineFocus.set(node.position.x, model.focusY * 0.78, node.position.z)
          const enter = smoothstep(t / 0.55)
          const leave = smoothstep((t - 1.9) / 0.6)
          if (t < 0.55) {
            cameraTarget.position.lerpVectors(take.fromPos, cinePos, enter)
            cineLook.lerpVectors(take.fromFocus, cineFocus, enter)
          } else if (t < 1.9) {
            cameraTarget.position.copy(cinePos)
            cineLook.copy(cineFocus)
          } else {
            cameraTarget.position.lerpVectors(cinePos, cameraGoal, leave)
            cineLook.lerpVectors(cineFocus, focusPoint, leave)
          }
          const fovOut = 1 - smoothstep((t - 1.85) / 0.55)
          persp.fov = 52 - 3 * smoothstep(t / 0.45) * fovOut
          persp.updateProjectionMatrix()
          cameraTarget.lookAt(cineLook)
        }
      } else if (firstPerson) {
        const seatedNow =
          locked || (!moving && !crouching && idleTime.current >= SIT_AFTER)
        const targetEye =
          model.height * (seatedNow ? SEAT_EYE : STAND_EYE) - (crouching ? CROUCH_EYE : 0)
        rigState.eyeY += (targetEye - rigState.eyeY) * (1 - Math.exp(-8 * delta))
        const cosPitch = Math.cos(rigState.firstPitch)
        cameraTarget.position.set(node.position.x, rigState.eyeY + node.position.y, node.position.z)
        focusPoint.set(
          node.position.x - Math.sin(rigState.yaw) * cosPitch * 8,
          rigState.eyeY + node.position.y - Math.sin(rigState.firstPitch) * 8,
          node.position.z - Math.cos(rigState.yaw) * cosPitch * 8,
        )
        rigState.effective = 0
      } else if (firstFrame.current) {
        cameraTarget.position.copy(cameraGoal)
        firstFrame.current = false
      } else {
        cameraTarget.position.lerp(cameraGoal, 1 - Math.pow(0.0018, delta))
      }
      if (!take.active) cameraTarget.lookAt(focusPoint)

      if (onMove) {
        sendClock.current += delta
        const interval = moving || moveSpeed.current > 0.1 ? BROADCAST_INTERVAL : lookFirst ? 0.5 : 1.2
        if (sendClock.current >= interval) {
          sendClock.current = 0
          const yaw = node.rotation.y
          const turned =
            Math.abs(Math.atan2(Math.sin(yaw - lastSentYaw.current), Math.cos(yaw - lastSentYaw.current))) >
            0.1
          // Seated turning is worth sharing so others see where you look, but
          // idle positions are not rebroadcast during a sealed phase.
          if (!locked || turned || forceSend.current) {
            forceSend.current = false
            lastSentYaw.current = yaw
            onMove(node.position.x, node.position.z, yaw)
          }
        }
      }
    } else if (locked) {
      const settle = 1 - Math.pow(0.002, delta)
      node.position.x += (spawn.x - node.position.x) * settle
      node.position.z += (spawn.z - node.position.z) * settle
      // Others turn their seats with them; follow their broadcast heading.
      node.rotation.y = dampAngle(node.rotation.y, targetYaw.current, 8, delta)
    } else {
      const dx = target.current.x - node.position.x
      const dz = target.current.z - node.position.z
      const step = Math.hypot(dx, dz)
      moving = step > 0.01
      const smoothing = 1 - Math.pow(0.001, delta)
      node.position.x += dx * smoothing
      node.position.z += dz * smoothing
      node.rotation.y = dampAngle(node.rotation.y, targetYaw.current, 8, delta)
      remoteSpeed.current = moving
        ? Math.min(RUN_SPEED, (step * smoothing) / Math.max(delta, 1 / 240))
        : 0
      running = remoteSpeed.current > (WALK_SPEED + RUN_SPEED) / 2
    }

    const alive = aliveNow
    idleTime.current = moving ? 0 : idleTime.current + delta
    if (!alive && deathAt.current === 0) deathAt.current = elapsed
    if (alive) deathAt.current = 0
    const deadFor = !alive && deathAt.current ? elapsed - deathAt.current : 0
    const wantsSeat =
      alive &&
      !cine.current.active &&
      (locked || (!moving && !crouching && !airborne && idleTime.current > SIT_AFTER))
    const nearSeat =
      Math.hypot(node.position.x - spawn.x, node.position.z - spawn.z) < STOOL_RANGE
    const canSeat = wantsSeat && !wolfForm && (locked || nearSeat)
    if (!alive) {
      sitPhase.current = 'stand'
      sitPhaseUntil.current = 0
    } else if (sitPhase.current === 'stand') {
      if (canSeat) {
        sitPhase.current = 'down'
        sitPhaseUntil.current = elapsed + SIT_DOWN_TIME
      }
    } else if (sitPhase.current === 'down') {
      // Standing up mid-descent would replay the seated-to-standing clip from
      // the wrong pose; drop back to standing and let the fade cover it.
      if (!canSeat) {
        sitPhase.current = 'stand'
        sitPhaseUntil.current = 0
      } else if (elapsed >= sitPhaseUntil.current) {
        sitPhase.current = 'seated'
        sitPhaseUntil.current = 0
      }
    } else if (sitPhase.current === 'seated') {
      // Walking away or losing the stool stands the character up through the
      // reversed clip instead of snapping out of the seated pose.
      if (!canSeat) {
        sitPhase.current = 'up'
        sitPhaseUntil.current = elapsed + SIT_UP_TIME
      }
    } else if (canSeat && !moving) {
      sitPhase.current = 'down'
      sitPhaseUntil.current = elapsed + SIT_DOWN_TIME
    } else if (elapsed >= sitPhaseUntil.current) {
      sitPhase.current = 'stand'
      sitPhaseUntil.current = 0
    }
    const seated = sitPhase.current === 'down' || sitPhase.current === 'seated'
    if (seated && !lookFirst) node.rotation.y = dampAngle(node.rotation.y, spawn.yaw, 6, delta)
    if (lookFirst && !moving) {
      node.rotation.y = dampAngle(node.rotation.y, cameraRig.current.yaw + Math.PI, 10, delta)
    }
    // The seat lift rides along with the transition clips so the hips meet the
    // stool exactly when the seated loop takes over.
    const seatTarget = sitPhase.current === 'down' || sitPhase.current === 'seated' ? 1 : 0
    const seatRate = sitPhase.current === 'down' ? 2.4 : sitPhase.current === 'up' ? 2.2 : 10
    seatBlend.current += (seatTarget - seatBlend.current) * (1 - Math.exp(-seatRate * delta))
    if (body.current) body.current.position.y = seatBlend.current * SEAT_LIFT[kind]
    if (label.current) label.current.position.y = body.current?.position.y ?? 0
    // Keep the walk cycle while momentum bleeds off so a stop does not snap to
    // an idle pose in the middle of a stride.
    const locomotion = moving || moveSpeed.current > 0.3
    const action: CharacterAction = !alive
      ? 'death'
      : airborne
        ? 'jump'
        : sitPhase.current === 'down'
          ? 'sitDown'
          : sitPhase.current === 'up'
            ? 'standUp'
            : sitPhase.current === 'seated'
              ? pointing
                ? 'point'
                : 'sit'
              : turning
                ? turnDir.current
                : locomotion
                  ? running
                    ? 'run'
                    : 'walk'
                  : 'idle'
    animState.current.action = action
    animState.current.speed = isLocal ? moveSpeed.current : remoteSpeed.current
    animState.current.crouch = crouching ? 1 : 0
    modelHidden.current = !alive && deadFor > 2.3
    if (ghost.current) ghost.current.visible = !alive && deadFor > 1.3

    if (aura.current && auraMaterial.current) {
      aura.current.rotation.z += delta * 0.55
      auraMaterial.current.opacity = 0.42 + Math.sin(elapsed * 2.1) * 0.14
    }

    if (import.meta.env.DEV) {
      const debug = window as unknown as Record<string, unknown>
      debug.__villageScene = scene
      const avatars = (debug.__villageAvatars ??= {}) as Record<
        string,
        { x: number; z: number; sx: number; sy: number }
      >
      const projected = new THREE.Vector3(
        node.position.x,
        node.position.y + 1,
        node.position.z,
      ).project(state.camera)
      avatars[player.user_id] = {
        x: Number(node.position.x.toFixed(2)),
        z: Number(node.position.z.toFixed(2)),
        sx: Math.round((projected.x * 0.5 + 0.5) * window.innerWidth),
        sy: Math.round((-projected.y * 0.5 + 0.5) * window.innerHeight),
      }
      if (isLocal) {
        debug.__villagePos = {
          x: node.position.x,
          z: node.position.z,
          yaw: node.rotation.y,
        }
        debug.__villageCam = {
          yaw: cameraRig.current.yaw,
          pitch: cameraRig.current.pitch,
          firstPitch: cameraRig.current.firstPitch,
          eyeY: cameraRig.current.eyeY,
          mode: cameraSettings.mode,
          distance: cameraRig.current.distance,
          effective: cameraRig.current.effective,
        }
        debug.__villageAnim = {
          speed: Number(moveSpeed.current.toFixed(2)),
          running,
          crouching,
          sitting: seated,
          sitPhase: sitPhase.current,
          stool: sitPhase.current === 'seated',
          stoolY: Number((body.current?.position.y ?? 0).toFixed(3)),
          air: Number(node.position.y.toFixed(2)),
          vy: Number(jump.current.vy.toFixed(2)),
          turning,
          dead: !alive,
          action,
          model: kind,
          locked,
          pickable: selectable,
          pointing,
        }
        debug.__villageCine = {
          active: cine.current.active,
          kind: cinematic?.kind ?? null,
          key: cine.current.key,
          t: cine.current.active ? elapsed - cine.current.startedAt : 0,
        }
      }
    }
  })

  const alive = aliveNow

  return (
    <group ref={group}>
      <group ref={body}>
        <GltfCharacter
          kind={kind}
          hue={character.hue}
          state={animState}
          hidden={modelHidden}
        />
        {effect && alive && (
          <mesh position={[0, model.focusY * 0.85, 0.22]}>
            <sphereGeometry args={[0.07, 10, 10]} />
            <meshStandardMaterial
              color={effect.color}
              emissive={effect.color}
              emissiveIntensity={1.8}
            />
          </mesh>
        )}

        <group ref={ghost} visible={false}>
          <GhostBoo scale={0.52} />
        </group>

        {!alive && (
          <group position={[0.5, 0, 0.1]}>
            <mesh position={[0, 0.06, 0]} scale={[0.5, 0.16, 0.38]}>
              <sphereGeometry args={[0.5, 8, 6]} />
              <meshStandardMaterial color="#211c16" flatShading />
            </mesh>
            <mesh position={[0, 0.34, 0]}>
              <boxGeometry args={[0.36, 0.56, 0.1]} />
              <meshStandardMaterial color="#586069" flatShading />
            </mesh>
            <mesh position={[0, 0.7, 0]} rotation={[0, 0, Math.PI / 4]}>
              <boxGeometry args={[0.12, 0.12, 0.04]} />
              <meshStandardMaterial color="#7d8792" flatShading />
            </mesh>
          </group>
        )}
      </group>

      {effect && alive && (
        <mesh ref={aura} position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.5, 0.64, 32]} />
          <meshBasicMaterial
            ref={auraMaterial}
            color={effect.color}
            transparent
            opacity={0.5}
            side={THREE.DoubleSide}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      )}

      {selectable && (
        <>
          <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.62, 0.7, 40]} />
            <meshBasicMaterial
              color={selected || aimed ? '#ffd98a' : '#e9e1cf'}
              transparent
              opacity={selected || aimed ? 0.95 : 0.32}
              depthWrite={false}
            />
          </mesh>
          <mesh
            position={[0, 1, 0]}
            userData={{ aimTarget: player.user_id }}
          >
            <cylinderGeometry args={[0.45, 0.45, 2, 10]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        </>
      )}

      {isLocal && cinematic && (
        <RoleCinematicFx active kind={cinematic.kind} color={cinematic.color} />
      )}

      {worldFx && <WorldFx key={worldFx.key} event={worldFx} />}

      <group ref={label}>
        {!(isLocal && cameraSettings.mode === 'first' && aliveNow) && (
        <Html
          position={[0, model.nameY, 0]}
          center
          distanceFactor={11}
          zIndexRange={[5, 0]}
          style={{ pointerEvents: 'none' }}
        >
        <div className="flex select-none flex-col items-center gap-1 whitespace-nowrap">
          <div
            className={`flex items-center gap-1.5 rounded-full border bg-black/70 px-2.5 py-0.5 text-[11px] backdrop-blur ${
              isSelf || isMayor ? 'border-gold/45 text-gold' : 'border-white/15 text-white/85'
            }`}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: character.dot }}
            />
            <span className="max-w-[9rem] truncate">{player.username}</span>
            {isSelf && (
              <span className="text-[8px] tracking-[0.16em] text-gold/80 uppercase">
                {lang === 'vi' ? 'Bạn' : 'You'}
              </span>
            )}
            {isMayor && (
              <span className="text-[8px] tracking-[0.16em] text-gold/90 uppercase">
                {lang === 'vi' ? 'Thị trưởng' : 'Mayor'}
              </span>
            )}
            {player.is_bot && (
              <span className="text-[8px] tracking-[0.16em] text-moonlight/70 uppercase">AI</span>
            )}
            {!alive && (
              <span className="text-[8px] tracking-[0.16em] text-white/35 uppercase">
                {lang === 'vi' ? 'Tử trận' : 'Fell'}
              </span>
            )}
          </div>
          {showVotes && votes > 0 && (
            <div
              data-vote-count={votes}
              className="flex items-center gap-1 rounded-full border border-gold/50 bg-gold/15 px-2 py-0.5 text-[10px] font-medium text-gold backdrop-blur"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-gold" />
              {votes} {lang === 'vi' ? 'phiếu' : votes === 1 ? 'vote' : 'votes'}
            </div>
          )}
          {effect && (
            <div
              className="rounded-full border bg-black/60 px-2 py-0.5 text-[9px] tracking-[0.16em] uppercase backdrop-blur"
              style={{
                borderColor: `${effect.color}66`,
                color: effect.color,
              }}
            >
              {effect.kind === 'pack' ? (lang === 'vi' ? 'Bầy sói · ' : 'Pack · ') : ''}
              {effect.label}
            </div>
          )}
        </div>
        </Html>
        )}
      </group>
    </group>
  )
}