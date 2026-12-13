import { Html, PerformanceMonitor } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { MapKey } from '../../lib/maps'
import { Avatar } from './Avatar'
import { VillageEnvironment } from './VillageProps'
import { seatSpot } from './layout'
import { preloadCinematicVfx } from './VfxSprite'
import type {
  CameraSettings,
  VillageCinematic,
  VillageEffect,
  VillagePhase,
  VillagePlayer,
  VillagePositions,
  WorldFxEvent,
} from './types'

type VillageSceneProps = {
  phase: VillagePhase
  players: VillagePlayer[]
  effects: Record<string, VillageEffect | undefined>
  meId: string | null
  positions: VillagePositions
  cameraSettings: CameraSettings
  cameraResetAt: number
  cinematic: VillageCinematic | null
  worldFx?: WorldFxEvent[]
  onCinematicDone?: () => void
  onMove?: (x: number, z: number, yaw: number) => void
  wolfIds?: Set<string> | null
  locked?: boolean
  paused?: boolean
  onCanvasReady?: (element: HTMLCanvasElement) => void
  pickableIds?: Set<string> | null
  selectedId?: string | null
  aimedId?: string | null
  aiming?: boolean
  pointing?: boolean
  onPick?: (userId: string) => void
  onAim?: (userId: string | null) => void
  voteCounts?: Record<string, number>
  showVotes?: boolean
  mayorId?: string | null
  mapKey?: MapKey
}

/**
 * Center-screen targeting: the crosshair raycasts from the middle of the
 * camera every frame, and a left click seals whatever soul it finds there.
 */
function AimPicker({
  enabled,
  pickableIds,
  onAim,
  onPick,
}: {
  enabled: boolean
  pickableIds: Set<string> | null
  onAim?: (userId: string | null) => void
  onPick?: (userId: string) => void
}) {
  const { camera, gl, scene } = useThree()
  const raycaster = useMemo(() => new THREE.Raycaster(), [])
  const center = useMemo(() => new THREE.Vector2(0, 0), [])
  const current = useRef<string | null>(null)

  useFrame(() => {
    if (!enabled || !pickableIds) {
      if (current.current !== null) {
        current.current = null
        onAim?.(null)
      }
      if (import.meta.env.DEV) {
        ;(window as unknown as Record<string, unknown>).__aimDebug = {
          enabled: false,
        }
      }
      return
    }
    raycaster.setFromCamera(center, camera)
    const hits = raycaster.intersectObjects(scene.children, true)
    let found: string | null = null
    for (const hit of hits) {
      let node: THREE.Object3D | null = hit.object
      while (node && !node.userData.aimTarget) node = node.parent
      const id = node?.userData.aimTarget as string | undefined
      if (id && pickableIds.has(id)) {
        found = id
        break
      }
    }
    if (import.meta.env.DEV) {
      ;(window as unknown as Record<string, unknown>).__aimDebug = {
        enabled: true,
        hits: hits.length,
        found: found?.slice(0, 8) ?? null,
        want: pickableIds.size,
      }
    }
    if (found !== current.current) {
      current.current = found
      onAim?.(found)
    }
  })

  useEffect(() => {
    if (!enabled) return
    const element = gl.domElement
    const down = (event: PointerEvent) => {
      if (event.button !== 0) return
      if (current.current) onPick?.(current.current)
    }
    element.addEventListener('pointerdown', down)
    return () => element.removeEventListener('pointerdown', down)
  }, [enabled, gl, onPick])

  return null
}

export function VillageScene({
  phase,
  players,
  effects,
  meId,
  positions,
  cameraSettings,
  cameraResetAt,
  cinematic,
  worldFx = [],
  onCinematicDone,
  onMove,
  wolfIds = null,
  locked = false,
  paused = false,
  onCanvasReady,
  pickableIds = null,
  selectedId = null,
  aimedId = null,
  aiming = false,
  pointing = false,
  onPick,
  onAim,
  voteCounts = {},
  showVotes = false,
  mayorId = null,
  mapKey = 'moonlit_village',
}: VillageSceneProps) {
  const night = phase !== 'day'
  const [highQuality, setHighQuality] = useState(true)
  useEffect(() => {
    preloadCinematicVfx()
  }, [])
  const seats = useMemo(() => {
    const map: Record<string, { x: number; z: number; yaw: number }> = {}
    for (const player of players) {
      map[player.user_id] = seatSpot(player.seat, players.length)
    }
    return map
  }, [players])

  const fxByUser = useMemo(() => {
    const map: Record<string, WorldFxEvent | undefined> = {}
    for (const event of worldFx) map[event.userId] = event
    return map
  }, [worldFx])

  return (
    <Canvas
      shadows
      dpr={highQuality ? [1, 1.75] : [0.85, 1.15]}
      camera={{ position: [0, 8.6, 11.4], fov: 52, near: 0.1, far: 800 }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => onCanvasReady?.(gl.domElement)}
    >
      <color attach="background" args={[night ? '#050811' : '#b0c2d2']} />
      {/* React 19 drops the first drei Html root mounted inside a Canvas, so the
          first nameplate would render blank; this hidden one takes the hit. */}
      <Html position={[0, -1000, 0]} zIndexRange={[0, 0]} style={{ display: 'none' }}>
        <span />
      </Html>
      <AimPicker
        enabled={Boolean(!paused && aiming && pickableIds && pickableIds.size > 0)}
        pickableIds={pickableIds}
        onAim={onAim}
        onPick={onPick}
      />
      <Suspense fallback={null}>
        <PerformanceMonitor
          flipflops={3}
          onDecline={() => setHighQuality(false)}
          onIncline={() => setHighQuality(true)}
        >
          <VillageEnvironment
            night={night}
            highQuality={highQuality}
            seatCount={players.length}
            mapKey={mapKey}
          />
          {players.map((player) => {
            const spawn = seats[player.user_id] ?? { x: 0, z: 4, yaw: Math.PI }
            const isSelf = player.user_id === meId
            const live = positions[player.user_id] ?? spawn
            return (
              <Avatar
                key={player.user_id}
                player={player}
                effect={effects[player.user_id] ?? null}
                isSelf={isSelf}
                isLocal={isSelf}
                spawn={spawn}
                position={live}
                cameraSettings={cameraSettings}
                cameraResetAt={cameraResetAt}
                cinematic={isSelf ? cinematic : null}
                worldFx={fxByUser[player.user_id] ?? null}
                onCinematicDone={isSelf ? onCinematicDone : undefined}
                onMove={isSelf ? onMove : undefined}
                wolfForm={Boolean(wolfIds?.has(player.user_id))}
                locked={locked}
                paused={paused}
                selectable={Boolean(pickableIds?.has(player.user_id))}
                selected={selectedId === player.user_id}
                aimed={aimedId === player.user_id}
                aiming={aiming}
                pointing={pointing && isSelf}
                votes={voteCounts[player.user_id] ?? 0}
                showVotes={showVotes}
                isMayor={mayorId === player.user_id}
                revived={phase === 'ended'}
                mapKey={mapKey}
              />
            )
          })}
        </PerformanceMonitor>
        {highQuality && (
          <EffectComposer multisampling={0}>
            <Bloom
              intensity={night ? 0.5 : 0.32}
              luminanceThreshold={night ? 0.78 : 0.95}
              luminanceSmoothing={0.22}
              mipmapBlur
            />
            <Vignette eskil={false} offset={0.18} darkness={0.42} />
          </EffectComposer>
        )}
      </Suspense>
    </Canvas>
  )
}