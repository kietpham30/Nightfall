import { useFrame } from '@react-three/fiber'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'

export const CINEMATIC_VFX = {
  glyphRings: '/vfx/T_CVX_P_GlyphRings_2x2.png',
  halos: '/vfx/T_CVX_P_Halos_2x2.png',
  lightRays: '/vfx/T_CVX_P_LightRays_4x4.png',
  starBurst: '/vfx/T_CVX_P_StarBurst_2x2.png',
  motes: '/vfx/T_CVX_P_Motes_4x4.png',
  magicCircle: '/vfx/T_CVX_P_MagicCircle_Alchemy.png',
  levelBurst: '/vfx/T_CVX_P_LevelBurst_2x2.png',
  healGlyphs: '/vfx/T_CVX_P_HealGlyphs_4x4.png',
  flames: '/vfx/T_CVX_P_Flames_4x4.png',
  smoke: '/vfx/T_CVX_P_Smoke_4x4.png',
  lightningFlash: '/vfx/T_CVX_P_LightningFlash.png',
  boltStrip: '/vfx/T_CVX_P_BoltStrip.png',
  sparks: '/vfx/T_CVX_P_Sparks_4x4.png',
  sparkles: '/vfx/T_CVX_P_Sparkles_4x4.png',
} as const

const loader = new THREE.TextureLoader()
const bases = new Map<string, Promise<THREE.Texture>>()

function baseTexture(url: string) {
  let promise = bases.get(url)
  if (!promise) {
    promise = loader.loadAsync(url).then((texture) => {
      texture.colorSpace = THREE.SRGBColorSpace
      texture.wrapS = THREE.ClampToEdgeWrapping
      texture.wrapT = THREE.ClampToEdgeWrapping
      // Atlas cells are packed edge to edge; mipmaps bleed neighbouring frames.
      texture.minFilter = THREE.LinearFilter
      texture.magFilter = THREE.LinearFilter
      texture.generateMipmaps = false
      return texture
    })
    promise.catch(() => bases.delete(url))
    bases.set(url, promise)
  }
  return promise
}

export function preloadCinematicVfx() {
  for (const url of Object.values(CINEMATIC_VFX)) void baseTexture(url).catch(() => {})
}

const smooth = (value: number) => {
  const x = THREE.MathUtils.clamp(value, 0, 1)
  return x * x * (3 - 2 * x)
}

type VfxSpriteProps = {
  url: string
  active: boolean
  color?: string
  opacity?: number
  scale: number | [number, number]
  position?: [number, number, number]
  rotation?: [number, number, number]
  billboard?: boolean
  framesX?: number
  framesY?: number
  fps?: number
  frame?: number
  spin?: number
  roll?: number
  rise?: number
  grow?: number
  delay?: number
  life?: number
  flicker?: number
}

export function VfxSprite({
  url,
  active,
  color = '#ffffff',
  opacity = 0.8,
  scale,
  position = [0, 0, 0],
  rotation,
  billboard = false,
  framesX = 1,
  framesY = 1,
  fps = 0,
  frame = 0,
  spin = 0,
  roll = 0,
  rise = 0,
  grow = 0,
  delay = 0,
  life = 2.5,
  flicker = 0,
}: VfxSpriteProps) {
  const [map, setMap] = useState<THREE.Texture | null>(null)
  const sprite = useRef<THREE.Sprite>(null)
  const spriteMaterial = useRef<THREE.SpriteMaterial>(null)
  const plane = useRef<THREE.Mesh>(null)
  const planeMaterial = useRef<THREE.MeshBasicMaterial>(null)
  const startedAt = useRef(0)
  const baseY = useRef(position[1])
  const [width, height] = typeof scale === 'number' ? [scale, scale] : scale
  const phase = position[0] * 3.1 + position[2] * 7.7 + delay * 5

  useEffect(() => {
    let disposed = false
    let owned: THREE.Texture | null = null
    baseTexture(url)
      .then((base) => {
        if (disposed) return
        owned = base.clone()
        owned.needsUpdate = true
        setMap(owned)
      })
      .catch(() => {})
    return () => {
      disposed = true
      owned?.dispose()
    }
  }, [url])

  useFrame((state) => {
    const object: THREE.Object3D | null = billboard ? sprite.current : plane.current
    const material: THREE.SpriteMaterial | THREE.MeshBasicMaterial | null = billboard
      ? spriteMaterial.current
      : planeMaterial.current
    if (!object || !material) return
    if (!map || !active) {
      object.visible = false
      startedAt.current = 0
      return
    }
    if (!startedAt.current) startedAt.current = state.clock.elapsedTime
    const local = state.clock.elapsedTime - startedAt.current - delay
    if (local < 0 || local > life) {
      object.visible = false
      return
    }
    object.visible = true

    const fade =
      Math.min(smooth(local / 0.25), 1 - smooth((local - (life - 0.55)) / 0.55))
    const factor = 1 + grow * smooth(local / (life * 0.8))
    object.scale.set(width * factor, height * factor, 1)
    object.position.y = baseY.current + rise * smooth(local / (life * 0.75))
    const angle = roll + spin * local
    const flickerFactor = flicker ? 1 - flicker * 0.5 + Math.sin(local * 26 + phase) * flicker * 0.5 : 1
    if (billboard) {
      if (!spriteMaterial.current) return
      spriteMaterial.current.rotation = angle
      spriteMaterial.current.opacity = opacity * fade * flickerFactor
    } else {
      object.rotation.z = angle
      if (!planeMaterial.current) return
      planeMaterial.current.opacity = opacity * fade * flickerFactor
    }

    const total = framesX * framesY
    const index = fps > 0 ? (frame + Math.floor(local * fps)) % total : Math.min(frame, total - 1)
    const column = index % framesX
    const row = Math.floor(index / framesX)
    map.offset.set(column / framesX, 1 - (row + 1) / framesY)
  })

  if (billboard) {
    return (
      <sprite ref={sprite} visible={false} position={position}>
        <spriteMaterial
          ref={spriteMaterial}
          map={map ?? undefined}
          color={color}
          transparent
          opacity={0}
          depthWrite={false}
          fog={false}
          toneMapped={false}
          blending={THREE.AdditiveBlending}
        />
      </sprite>
    )
  }

  return (
    <mesh ref={plane} visible={false} rotation={rotation ?? [-Math.PI / 2, 0, 0]} position={position}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial
        ref={planeMaterial}
        map={map ?? undefined}
        color={color}
        transparent
        opacity={0}
        side={THREE.DoubleSide}
        depthWrite={false}
        fog={false}
        toneMapped={false}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  )
}
