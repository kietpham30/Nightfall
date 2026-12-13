import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import * as THREE from 'three'
import type { VillageCinematicKind } from './types'
import { CINEMATIC_VFX, VfxSprite } from './VfxSprite'

export const CINEMATIC_DURATION = 2.5

type Props = {
  active: boolean
  kind: VillageCinematicKind | null
  color: string
}

const SMOOTH = (value: number) => {
  const x = THREE.MathUtils.clamp(value, 0, 1)
  return x * x * (3 - 2 * x)
}

function OrbRing({
  color,
  count,
  radius,
  height,
  size,
}: {
  color: string
  count: number
  radius: number
  height: number
  size: number
}) {
  return (
    <group>
      {Array.from({ length: count }, (_, index) => {
        const angle = (index / count) * Math.PI * 2
        const lift = height + Math.sin(index * 2.1) * 0.32
        return (
          <mesh
            key={index}
            position={[Math.cos(angle) * radius, lift, Math.sin(angle) * radius]}
          >
            <sphereGeometry args={[size, 7, 6]} />
            <meshBasicMaterial
              color={color}
              transparent
              opacity={0.68}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        )
      })}
    </group>
  )
}

function CinematicSprites({
  active,
  kind,
  color,
}: {
  active: boolean
  kind: VillageCinematicKind
  color: string
}) {
  const shared = { active, color } as const
  return (
    <group>
      {(kind === 'vision' || kind === 'bond') && (
        <>
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.glyphRings}
            framesX={2}
            framesY={2}
            fps={1.1}
            scale={2.5}
            position={[0, 0.05, 0]}
            spin={0.32}
            opacity={0.55}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.starBurst}
            framesX={2}
            framesY={2}
            fps={8}
            scale={2}
            position={[0, 2.1, 0]}
            billboard
            opacity={0.85}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.motes}
            framesX={4}
            framesY={4}
            frame={0}
            scale={0.4}
            position={[0.75, 1.15, 0.35]}
            billboard
            opacity={0.9}
            flicker={0.35}
            rise={0.5}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.motes}
            framesX={4}
            framesY={4}
            frame={5}
            scale={0.32}
            position={[-0.7, 1.5, -0.3]}
            billboard
            opacity={0.8}
            flicker={0.3}
            rise={0.45}
            delay={0.15}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.motes}
            framesX={4}
            framesY={4}
            frame={12}
            scale={0.28}
            position={[0.2, 0.9, -0.7]}
            billboard
            opacity={0.75}
            flicker={0.3}
            rise={0.55}
            delay={0.3}
          />
        </>
      )}

      {kind === 'ward' && (
        <>
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.halos}
            framesX={2}
            framesY={2}
            frame={0}
            scale={3.1}
            position={[0, 0.05, 0]}
            spin={-0.25}
            opacity={0.5}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.halos}
            framesX={2}
            framesY={2}
            frame={3}
            scale={2.4}
            position={[0, 0.06, 0]}
            spin={0.35}
            opacity={0.4}
            delay={0.2}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.lightRays}
            framesX={4}
            framesY={4}
            frame={1}
            scale={[3.2, 4.8]}
            position={[0, 2.6, 0]}
            billboard
            opacity={0.55}
            flicker={0.12}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.starBurst}
            framesX={2}
            framesY={2}
            fps={5}
            scale={1.3}
            position={[0, 1.1, 0]}
            billboard
            opacity={0.45}
            delay={0.1}
          />
        </>
      )}

      {kind === 'potion' && (
        <>
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.magicCircle}
            scale={2.7}
            position={[0, 0.05, 0]}
            spin={0.45}
            opacity={0.7}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.levelBurst}
            framesX={2}
            framesY={2}
            fps={9}
            scale={1.7}
            position={[0, 1.25, 0]}
            billboard
            opacity={0.8}
            rise={0.4}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.healGlyphs}
            framesX={4}
            framesY={4}
            frame={0}
            scale={0.45}
            position={[0.55, 1.5, 0.3]}
            billboard
            opacity={0.85}
            rise={1.2}
            delay={0.12}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.healGlyphs}
            framesX={4}
            framesY={4}
            frame={9}
            scale={0.4}
            position={[-0.5, 1.8, -0.2]}
            billboard
            opacity={0.7}
            rise={1.2}
            delay={0.3}
          />
        </>
      )}

      {kind === 'hunt' && (
        <>
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.flames}
            framesX={4}
            framesY={4}
            fps={12}
            scale={[1, 1.4]}
            position={[0.6, 0.65, 0.35]}
            billboard
            opacity={0.85}
            flicker={0.25}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.flames}
            framesX={4}
            framesY={4}
            fps={12}
            scale={[0.9, 1.25]}
            position={[-0.55, 0.55, -0.25]}
            billboard
            opacity={0.8}
            flicker={0.25}
            delay={0.1}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.flames}
            framesX={4}
            framesY={4}
            fps={12}
            scale={[0.75, 1.05]}
            position={[0.1, 0.7, -0.65]}
            billboard
            opacity={0.7}
            flicker={0.25}
            delay={0.2}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.smoke}
            framesX={4}
            framesY={4}
            fps={4}
            scale={[2.6, 2]}
            position={[0, 1.35, 0]}
            billboard
            opacity={0.14}
            rise={0.9}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.sparks}
            framesX={4}
            framesY={4}
            frame={4}
            scale={0.55}
            position={[0, 1.4, 0.7]}
            billboard
            opacity={0.8}
            flicker={0.4}
          />
        </>
      )}

      {kind === 'shot' && (
        <>
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.lightningFlash}
            scale={3.2}
            position={[0, 2.5, 0.5]}
            billboard
            opacity={0.95}
            flicker={0.5}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.boltStrip}
            scale={[3.2, 0.8]}
            position={[0.6, 2.2, 1.1]}
            billboard
            roll={-0.25}
            opacity={0.9}
            flicker={0.3}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.sparks}
            framesX={4}
            framesY={4}
            frame={4}
            scale={0.7}
            position={[0, 1.5, 0.9]}
            billboard
            opacity={0.9}
            flicker={0.4}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.sparkles}
            framesX={4}
            framesY={4}
            frame={0}
            scale={0.5}
            position={[0, 1.35, 0.7]}
            billboard
            opacity={0.6}
          />
        </>
      )}

      {kind === 'bond' && (
        <>
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.sparkles}
            framesX={4}
            framesY={4}
            fps={8}
            scale={1.5}
            position={[0, 1.7, 0]}
            billboard
            opacity={0.8}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.starBurst}
            framesX={2}
            framesY={2}
            fps={6}
            scale={1.2}
            position={[0, 1.7, 0]}
            billboard
            opacity={0.6}
            delay={0.1}
          />
        </>
      )}
    </group>
  )
}

export function RoleCinematicFx({ active, kind, color }: Props) {
  const startedAt = useRef(0)
  const spin = useRef<THREE.Group>(null)
  const pulse = useRef<THREE.Group>(null)
  const beam = useRef<THREE.Mesh>(null)
  const beamMaterial = useRef<THREE.MeshBasicMaterial>(null)
  const shield = useRef<THREE.Mesh>(null)
  const shieldMaterial = useRef<THREE.MeshBasicMaterial>(null)
  const ringMaterial = useRef<THREE.MeshBasicMaterial>(null)
  const arrow = useRef<THREE.Group>(null)
  const arrowMaterial = useRef<THREE.MeshBasicMaterial>(null)
  const eye = useRef<THREE.Mesh>(null)
  const eyeMaterial = useRef<THREE.MeshBasicMaterial>(null)

  useFrame((state) => {
    const root = spin.current?.parent
    if (!root) return
    if (!active || !kind) {
      startedAt.current = 0
      root.visible = false
      return
    }
    if (!startedAt.current) startedAt.current = state.clock.elapsedTime
    const t = state.clock.elapsedTime - startedAt.current
    if (t < 0 || t > CINEMATIC_DURATION) {
      root.visible = false
      return
    }
    root.visible = true
    if (import.meta.env.DEV) {
      const debug = window as unknown as Record<string, unknown>
      debug.__villageFx = {
        t,
        visible: root.visible,
        beam: beamMaterial.current?.opacity ?? null,
      }
    }
    const fade = Math.min(SMOOTH(t / 0.28), 1 - SMOOTH((t - (CINEMATIC_DURATION - 0.45)) / 0.45))

    if (spin.current) {
      spin.current.rotation.y = t * (kind === 'hunt' ? 3.2 : 2.1)
      const swell = 0.9 + Math.sin(t * 3.4) * 0.08
      spin.current.scale.setScalar(swell)
    }
    if (pulse.current) {
      const breathe = 1 + SMOOTH(t / 0.9) * 0.5
      pulse.current.scale.setScalar(breathe)
      pulse.current.position.y = Math.sin(t * 2.4) * 0.06
    }
    if (beamMaterial.current) beamMaterial.current.opacity = 0.055 * fade
    if (beam.current) beam.current.scale.y = 1 + SMOOTH(t / 0.7) * 0.15
    if (shield.current) {
      shield.current.scale.setScalar(0.95 + SMOOTH(t / 0.8) * 0.15)
      shield.current.rotation.y = t * 1.1
    }
    if (shieldMaterial.current) shieldMaterial.current.opacity = 0.55 * fade
    if (ringMaterial.current) ringMaterial.current.opacity = 0.6 * fade
    if (arrow.current) {
      const travel = SMOOTH((t - 0.7) / 1.3)
      arrow.current.position.z = 0.7 + travel * 9
      arrow.current.position.y = 1.35 + travel * 0.5
    }
    if (arrowMaterial.current) arrowMaterial.current.opacity = 0.95 * fade
    if (eye.current) {
      eye.current.position.y = 2.25 + Math.sin(t * 2.2) * 0.08
      eye.current.scale.setScalar(1 + Math.sin(t * 4) * 0.08)
    }
    if (eyeMaterial.current) eyeMaterial.current.opacity = 0.9 * fade
  })

  return (
    <group visible={false}>
      <group ref={spin}>
        {(kind === 'vision' || kind === 'bond') && (
          <OrbRing color={color} count={10} radius={0.75} height={1.1} size={0.03} />
        )}
        {kind === 'ward' && (
          <OrbRing color={color} count={8} radius={0.85} height={1.0} size={0.028} />
        )}
        {kind === 'potion' && (
          <OrbRing color={color} count={12} radius={0.72} height={1.15} size={0.038} />
        )}
        {kind === 'hunt' && (
          <OrbRing color={color} count={12} radius={0.9} height={0.9} size={0.04} />
        )}
        {kind === 'shot' && (
          <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.5, 0.62, 32]} />
            <meshBasicMaterial
              ref={ringMaterial}
              color={color}
              transparent
              opacity={0.6}
              side={THREE.DoubleSide}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        )}
      </group>

      <group ref={pulse}>
        {kind === 'vision' && (
          <>
            {[0.35, 0.95, 1.55].map((y) => (
              <mesh key={y} position={[0, y, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <torusGeometry args={[0.62, 0.014, 6, 40]} />
                <meshBasicMaterial
                  color={color}
                  transparent
                  opacity={0.45}
                  depthWrite={false}
                  blending={THREE.AdditiveBlending}
                />
              </mesh>
            ))}
            <mesh ref={eye} position={[0, 2.25, 0]}>
              <sphereGeometry args={[0.2, 12, 10]} />
              <meshBasicMaterial
                ref={eyeMaterial}
                color={color}
                transparent
                opacity={0.9}
                depthWrite={false}
                toneMapped={false}
                blending={THREE.AdditiveBlending}
              />
            </mesh>
          </>
        )}

        {kind === 'ward' && (
          <>
            <mesh ref={shield} position={[0, 0.9, 0]}>
              <icosahedronGeometry args={[0.82, 1]} />
              <meshBasicMaterial
                ref={shieldMaterial}
                color={color}
                wireframe
                transparent
                opacity={0.42}
                depthWrite={false}
                blending={THREE.AdditiveBlending}
              />
            </mesh>
            <mesh position={[0, 3, 0]}>
              <cylinderGeometry args={[0.24, 0.3, 5, 14, 1, true]} />
              <meshBasicMaterial
                ref={beamMaterial}
                color={color}
                transparent
                opacity={0.055}
                side={THREE.DoubleSide}
                depthWrite={false}
                blending={THREE.AdditiveBlending}
              />
            </mesh>
          </>
        )}

        {kind === 'potion' && (
          <>
            <mesh position={[0, 1.42, 0.45]}>
              <sphereGeometry args={[0.1, 10, 8]} />
              <meshBasicMaterial
                color={color}
                transparent
                opacity={0.8}
                depthWrite={false}
                blending={THREE.AdditiveBlending}
              />
            </mesh>
            <OrbRing color={color} count={5} radius={0.3} height={1.05} size={0.028} />
          </>
        )}

        {(kind === 'hunt' || kind === 'shot') && (
          <mesh ref={beam} position={[0, 3, 0]}>
            <cylinderGeometry args={[kind === 'hunt' ? 0.22 : 0.16, kind === 'hunt' ? 0.34 : 0.22, 5.5, 14, 1, true]} />
            <meshBasicMaterial
              ref={beamMaterial}
              color={color}
              transparent
              opacity={0.06}
              side={THREE.DoubleSide}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        )}

        {kind === 'hunt' && (
          <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.6, 0.8, 40]} />
            <meshBasicMaterial
              ref={ringMaterial}
              color={color}
              transparent
              opacity={0.6}
              side={THREE.DoubleSide}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        )}
      </group>

      {kind === 'shot' && (
        <group ref={arrow} position={[0, 1.35, 0.7]}>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.025, 0.025, 0.9, 6]} />
            <meshBasicMaterial
              ref={arrowMaterial}
              color={color}
              transparent
              opacity={0.95}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
          <mesh position={[0, 0, 0.53]} rotation={[Math.PI / 2, 0, 0]}>
            <coneGeometry args={[0.07, 0.22, 6]} />
            <meshBasicMaterial
              color={color}
              transparent
              opacity={0.95}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        </group>
      )}

      {kind && <CinematicSprites active={active} kind={kind} color={color} />}
    </group>
  )
}