import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef, type RefObject } from 'react'
import * as THREE from 'three'
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js'
import {
  CHARACTER_MODELS,
  clipFor,
  type CharacterAction,
  type CharacterKind,
} from './characterModels'

export type CharacterAnimState = { action: CharacterAction; speed: number }

type Props = {
  kind: CharacterKind
  hue: number
  state: RefObject<CharacterAnimState>
  hidden: RefObject<boolean>
}

const TINT: Record<CharacterKind, { saturation: number; lightness: number; strength: number }> = {
  dwarf: { saturation: 0.5, lightness: 0.72, strength: 0.42 },
  knight: { saturation: 0.3, lightness: 0.84, strength: 0.28 },
  wanderer: { saturation: 0.35, lightness: 0.82, strength: 0.16 },
  elf: { saturation: 0.3, lightness: 0.86, strength: 0.1 },
  sentinel: { saturation: 0.28, lightness: 0.85, strength: 0.22 },
  werewolf: { saturation: 0.35, lightness: 0.78, strength: 0.22 },
}

export function GltfCharacter({ kind, hue, state, hidden }: Props) {
  const model = CHARACTER_MODELS[kind]
  const { scene, animations } = useGLTF(model.path)
  const groupRef = useRef<THREE.Group>(null)
  const current = useRef<CharacterAction | null>(null)

  const { root, mixer, actions } = useMemo(() => {
    const cloned = cloneSkeleton(scene)
    // Skinned bounds from Box3 disagree with the rendered skeleton on rigs with
    // baked armature scale (FBX cm units), so normalize against the bones.
    cloned.updateMatrixWorld(true)
    const point = new THREE.Vector3()
    const min = new THREE.Vector3(Infinity, Infinity, Infinity)
    const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity)
    cloned.traverse((object) => {
      const bone = object as THREE.Bone
      if (!bone.isBone) return
      bone.getWorldPosition(point)
      min.min(point)
      max.max(point)
    })
    let nativeHeight = max.y - min.y
    let nativeMinY = min.y
    if (!Number.isFinite(nativeHeight) || nativeHeight < 1e-6) {
      const box = new THREE.Box3().setFromObject(cloned)
      nativeHeight = Math.max(0.001, box.max.y - box.min.y)
      nativeMinY = box.min.y
    }
    const scale = model.height / nativeHeight
    cloned.scale.setScalar(scale)
    cloned.position.y = -nativeMinY * scale

    const tint = new THREE.Color().setHSL(
      hue,
      TINT[kind].saturation,
      TINT[kind].lightness,
      THREE.SRGBColorSpace,
    )
    tint.lerp(new THREE.Color(1, 1, 1), 1 - TINT[kind].strength)

    cloned.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      const apply = (material: THREE.Material) => {
        const next = material.clone() as THREE.MeshStandardMaterial
        // Multiply, don't replace: authored base colors stay in their palette.
        if (next.color) next.color.multiply(tint)
        if (next.metalness !== undefined) next.metalness = Math.min(next.metalness, 0.25)
        if (next.roughness !== undefined) next.roughness = Math.max(next.roughness, 0.55)
        const palette = next.map
        // The wanderer's skin colors live in a tiny palette atlas; smooth
        // filtering bleeds cells together, so sample it with nearest neighbors.
        if (palette && /palette/i.test(palette.name ?? '')) {
          palette.magFilter = THREE.NearestFilter
          palette.minFilter = THREE.NearestFilter
          palette.generateMipmaps = false
          palette.needsUpdate = true
        }
        return next
      }
      mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map(apply)
        : apply(mesh.material)
    })

    const activeMixer = new THREE.AnimationMixer(cloned)
    const clipMap = new Map<string, THREE.AnimationClip>()
    for (const clip of animations) clipMap.set(clip.name, clip)
    const actionMap = new Map<CharacterAction, THREE.AnimationAction>()
    const wanted: CharacterAction[] = ['idle', 'walk', 'run', 'sit', 'sitTalk', 'point', 'death']
    for (const action of wanted) {
      const clip = clipMap.get(clipFor(action))
      if (clip) actionMap.set(action, activeMixer.clipAction(clip))
    }
    return { root: cloned, mixer: activeMixer, actions: actionMap }
  }, [scene, animations, kind, hue, model.height])

  useFrame((_, delta) => {
    if (groupRef.current) groupRef.current.visible = !hidden.current
    if (hidden.current) return
    const wanted = state.current?.action ?? 'idle'
    if (wanted !== current.current) {
      const next = actions.get(wanted)
      const previous = current.current ? actions.get(current.current) : null
      if (next) {
        next.reset()
        if (wanted === 'death' || wanted === 'point') {
          next.setLoop(THREE.LoopOnce, 1)
          next.clampWhenFinished = true
        } else {
          next.setLoop(THREE.LoopRepeat, Infinity)
          next.clampWhenFinished = false
        }
        next.fadeIn(0.22).play()
        if (previous && previous !== next) previous.fadeOut(0.22)
        current.current = wanted
      }
    }
    const active = current.current ? actions.get(current.current) : null
    if (active) {
      const speed = state.current?.speed ?? 0
      const timeScale =
        current.current === 'walk'
          ? THREE.MathUtils.clamp(speed / 2, 1.15, 2.6)
          : current.current === 'run'
            ? THREE.MathUtils.clamp(speed / 3.2, 1.15, 2.5)
            : 1
      active.setEffectiveTimeScale(timeScale)
    }
    mixer.update(delta)
  })

  return (
    <group ref={groupRef}>
      <primitive object={root} />
    </group>
  )
}

for (const config of Object.values(CHARACTER_MODELS)) {
  useGLTF.preload(config.path)
}
