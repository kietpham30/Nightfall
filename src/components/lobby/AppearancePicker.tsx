import { Canvas, useFrame } from '@react-three/fiber'
import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import type * as THREE from 'three'
import { mapProgressError, setCharacter } from '../../lib/progress'
import { useAuthStore } from '../../stores/authStore'
import {
  CHARACTER_CHOICES,
  CHARACTER_MODELS,
  characterLookFor,
  isCharacterChoice,
  type CharacterChoice,
} from '../../three/village/characterModels'
import { GltfCharacter, type CharacterAnimState } from '../../three/village/GltfCharacter'

const BLURBS: Record<CharacterChoice, string> = {
  dwarf: 'Broad-shouldered, built for the forge.',
  knight: 'Tall and armored, sworn to the watch.',
  wanderer: 'A road-worn drifter in leather.',
  elf: 'Fleet and quiet, draped in dark hides.',
  sentinel: 'A faceless guardian in weathered steel.',
  maiden: 'Homespun dress, a warm hearth at her back.',
  elf_maiden: 'Golden-haired, light as the forest air.',
}

function Turntable({ children }: { children: ReactNode }) {
  const group = useRef<THREE.Group>(null)
  useFrame((_, delta) => {
    if (group.current) group.current.rotation.y += delta * 0.32
  })
  return <group ref={group}>{children}</group>
}

export function AppearancePicker({ onSaved }: { onSaved?: (choice: CharacterChoice) => void }) {
  const user = useAuthStore((state) => state.user)
  const profile = useAuthStore((state) => state.profile)
  const loadProfile = useAuthStore((state) => state.loadProfile)
  const saved: CharacterChoice = isCharacterChoice(profile?.character)
    ? profile.character
    : 'dwarf'
  const [selected, setSelected] = useState<CharacterChoice>(saved)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const idle = useRef<CharacterAnimState>({ action: 'idle', speed: 0 })
  const hidden = useRef(false)
  const hue = characterLookFor(user?.id ?? 'nightfall', selected).hue

  useEffect(() => {
    setSelected(saved)
  }, [saved])

  async function choose(kind: CharacterChoice) {
    if (busy || kind === selected) return
    const previous = selected
    setSelected(kind)
    setError(null)
    if (kind === saved) return
    setBusy(true)
    try {
      await setCharacter(kind)
      await loadProfile()
      onSaved?.(kind)
    } catch (err) {
      setSelected(previous)
      setError(mapProgressError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded-2xl border border-white/8 bg-charcoal/60 p-6 backdrop-blur">
      <h2 className="font-display text-lg text-gold">Your appearance</h2>
      <p className="mt-1 text-[11px] leading-relaxed text-white/40">
        The body you wear in the village. Everyone sees this shape — never your role.
      </p>

      <div className="relative mt-4 h-40 overflow-hidden rounded-xl border border-white/8 bg-[radial-gradient(circle_at_50%_28%,rgba(216,179,106,0.16),rgba(5,8,17,0.92))]">
        <Canvas
          dpr={[1, 1.5]}
          camera={{ position: [0, 0.05, 3.6], fov: 34 }}
          gl={{ antialias: true, alpha: true }}
        >
          <ambientLight intensity={1.15} />
          <directionalLight position={[2.4, 4, 3.2]} intensity={2.2} />
          <Suspense fallback={null}>
            <group position={[0, -0.92, 0]}>
              <Turntable>
                <GltfCharacter kind={selected} hue={hue} state={idle} hidden={hidden} />
              </Turntable>
            </group>
          </Suspense>
        </Canvas>
        {busy && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/45 text-xs tracking-[0.2em] text-gold uppercase backdrop-blur-sm">
            Saving…
          </div>
        )}
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {CHARACTER_CHOICES.map((kind) => {
          const active = kind === selected
          return (
            <button
              key={kind}
              type="button"
              aria-pressed={active}
              disabled={busy}
              onClick={() => void choose(kind)}
              className={`rounded-lg border px-2 py-2 text-center transition disabled:cursor-wait ${
                active
                  ? 'border-gold/55 bg-gold/[0.09] text-gold'
                  : 'border-white/10 bg-white/[0.03] text-white/70 hover:border-white/25 hover:text-white'
              }`}
            >
              <span className="font-display text-sm">{CHARACTER_MODELS[kind].label}</span>
              <span className="mt-0.5 block text-[10px] leading-snug text-white/40">
                {BLURBS[kind]}
              </span>
            </button>
          )
        })}
      </div>

      {error && (
        <p
          role="alert"
          className="mt-3 rounded-lg border border-crimson/40 bg-crimson/10 px-3 py-2 text-xs text-crimson"
        >
          {error}
        </p>
      )}

      <p className="mt-3 text-[10px] leading-relaxed text-white/30">
        Should the beast within answer the night’s call, only its own eyes will ever see it.
      </p>
    </section>
  )
}
