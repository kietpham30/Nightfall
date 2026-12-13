import { CINEMATIC_VFX, VfxSprite } from './VfxSprite'
import type { WorldFxEvent } from './types'

/**
 * Short world-space bursts for public game beats (a death at dawn, an exile)
 * and private confirmation for the local player (being called, casting a
 * ballot, shifting). Only ever mounted for events the client is allowed to
 * see, so it can never reveal another seat's role or vote.
 */
export function WorldFx({ event }: { event: WorldFxEvent }) {
  const shared = { active: true, color: event.color } as const

  return (
    <group>
      {event.kind === 'call' && (
        <>
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.glyphRings}
            framesX={2}
            framesY={2}
            fps={1.2}
            scale={2.2}
            position={[0, 0.04, 0]}
            spin={0.4}
            opacity={0.6}
            life={3.4}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.starBurst}
            framesX={2}
            framesY={2}
            fps={6}
            scale={1.5}
            position={[0, 1.45, 0]}
            billboard
            opacity={0.85}
            life={2.8}
          />
          {[
            [0.55, 0.55, 0],
            [-0.5, 0.45, 0.2],
            [0.15, 0.7, -0.5],
            [-0.2, 0.4, -0.35],
          ].map(([x, y, z], index) => (
            <VfxSprite
              key={index}
              {...shared}
              url={CINEMATIC_VFX.motes}
              framesX={4}
              framesY={4}
              frame={index * 3}
              scale={0.34}
              position={[x, y + 0.6, z]}
              billboard
              opacity={0.85}
              flicker={0.35}
              rise={1.4}
              delay={0.1 + index * 0.16}
              life={3}
            />
          ))}
        </>
      )}

      {event.kind === 'soul' && (
        <>
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.lightRays}
            framesX={4}
            framesY={4}
            frame={1}
            scale={[2.2, 3.8]}
            position={[0, 2, 0]}
            billboard
            opacity={0.3}
            flicker={0.12}
            life={4.2}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.smoke}
            framesX={4}
            framesY={4}
            fps={3}
            scale={[2.4, 2.2]}
            position={[0, 0.9, 0]}
            billboard
            opacity={0.18}
            rise={1.1}
            life={4.2}
          />
          {[
            [0.35, 0.7, 0.1],
            [-0.3, 0.9, -0.2],
            [0.05, 1.2, 0.3],
            [-0.45, 0.5, 0.25],
            [0.4, 1.0, -0.3],
          ].map(([x, y, z], index) => (
            <VfxSprite
              key={index}
              {...shared}
              url={CINEMATIC_VFX.motes}
              framesX={4}
              framesY={4}
              frame={index * 2}
              scale={0.3}
              position={[x, y, z]}
              billboard
              opacity={0.8}
              flicker={0.3}
              rise={1.8}
              delay={index * 0.18}
              life={3.8}
            />
          ))}
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.sparkles}
            framesX={4}
            framesY={4}
            fps={7}
            scale={0.9}
            position={[0, 1.1, 0]}
            billboard
            opacity={0.5}
            life={3}
          />
        </>
      )}

      {event.kind === 'judgment' && (
        <>
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.glyphRings}
            framesX={2}
            framesY={2}
            fps={1.4}
            scale={2.6}
            position={[0, 0.05, 0]}
            spin={-0.35}
            opacity={0.65}
            life={3.6}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.lightRays}
            framesX={4}
            framesY={4}
            frame={2}
            scale={[2.6, 4.2]}
            position={[0, 2.1, 0]}
            billboard
            opacity={0.4}
            flicker={0.18}
            life={3.6}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.sparks}
            framesX={4}
            framesY={4}
            fps={10}
            scale={0.7}
            position={[0, 1.2, 0]}
            billboard
            opacity={0.75}
            flicker={0.5}
            life={3}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.smoke}
            framesX={4}
            framesY={4}
            fps={3}
            scale={[2.2, 1.8]}
            position={[0, 0.6, 0]}
            billboard
            opacity={0.16}
            rise={0.8}
            life={3.2}
          />
        </>
      )}

      {event.kind === 'ballot' && (
        <>
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.starBurst}
            framesX={2}
            framesY={2}
            fps={9}
            scale={1.0}
            position={[0, 1.25, 0]}
            billboard
            opacity={0.9}
            life={2}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.sparkles}
            framesX={4}
            framesY={4}
            fps={8}
            scale={0.8}
            position={[0, 1.3, 0]}
            billboard
            opacity={0.65}
            delay={0.12}
            life={1.8}
          />
        </>
      )}

      {event.kind === 'shift' && (
        <>
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.smoke}
            framesX={4}
            framesY={4}
            fps={6}
            scale={[2.8, 2.4]}
            position={[0, 0.8, 0]}
            billboard
            opacity={0.32}
            rise={0.9}
            life={2.6}
          />
          <VfxSprite
            {...shared}
            url={CINEMATIC_VFX.sparks}
            framesX={4}
            framesY={4}
            fps={12}
            scale={0.65}
            position={[0, 1.2, 0]}
            billboard
            opacity={0.85}
            flicker={0.5}
            life={2.4}
          />
          {[
            [0.4, 0.6, 0.2],
            [-0.35, 0.9, -0.15],
            [0.1, 0.5, -0.4],
          ].map(([x, y, z], index) => (
            <VfxSprite
              key={index}
              {...shared}
              url={CINEMATIC_VFX.motes}
              framesX={4}
              framesY={4}
              frame={index * 4}
              scale={0.32}
              position={[x, y + 0.7, z]}
              billboard
              opacity={0.8}
              flicker={0.4}
              rise={1.2}
              delay={index * 0.14}
              life={2.4}
            />
          ))}
        </>
      )}
    </group>
  )
}
