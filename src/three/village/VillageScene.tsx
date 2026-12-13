import { Html, PerformanceMonitor } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing'
import { Suspense, useEffect, useMemo, useState } from 'react'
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
  wolfForm?: boolean
  locked?: boolean
  pickableIds?: Set<string> | null
  selectedId?: string | null
  pointing?: boolean
  onPick?: (userId: string) => void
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
  wolfForm = false,
  locked = false,
  pickableIds = null,
  selectedId = null,
  pointing = false,
  onPick,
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
      camera={{ position: [0, 8.6, 11.4], fov: 52, near: 0.1, far: 220 }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
    >
      <color attach="background" args={[night ? '#050811' : '#b0c2d2']} />
      {/* React 19 drops the first drei Html root mounted inside a Canvas, so the
          first nameplate would render blank; this hidden one takes the hit. */}
      <Html position={[0, -1000, 0]} zIndexRange={[0, 0]} style={{ display: 'none' }}>
        <span />
      </Html>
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
                wolfForm={isSelf ? wolfForm : false}
                locked={locked}
                selectable={Boolean(pickableIds?.has(player.user_id))}
                selected={selectedId === player.user_id}
                pointing={pointing && isSelf}
                onSelect={onPick ? () => onPick(player.user_id) : undefined}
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