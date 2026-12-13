import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef, type RefObject } from 'react'
import * as THREE from 'three'
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js'
import {
  CHARACTER_MODELS,
  CHARACTER_RIGS,
  RIG_EXTRA_ANIMS,
  clipFor,
  type CharacterAction,
  type CharacterKind,
} from './characterModels'

export type CharacterAnimState = { action: CharacterAction; speed: number; crouch?: number }

// Real cadence targets (seconds per full two-step cycle). Clip durations vary
// wildly between rig families, so playback is derived from these instead of a
// raw speed multiplier.
const WALK_CADENCE = 0.94
const RUN_CADENCE = 0.62
const WALK_REF = 3.4
const RUN_REF = 6.4
// The jump clip carries a crouch anticipation plus landing recovery; the
// controller applies its own vertical physics. Start past the anticipation and
// compress the rest so the landing crouch coincides with touchdown.
const JUMP_CLIP_START = 0.45
const JUMP_PLAYBACK = 1.35
const EXTRA_ACTIONS: CharacterAction[] = [
  'jump',
  'turnLeft',
  'turnRight',
  'sitDown',
  'standUp',
]
const ONE_SHOT: CharacterAction[] = [
  'death',
  'point',
  'jump',
  'turnLeft',
  'turnRight',
  'sitDown',
  'standUp',
]
const isLocomotion = (action: CharacterAction | null) =>
  action === 'walk' || action === 'run'

// The three rig families bend the spine around different local axes.
const STOOP_RIG: Partial<Record<CharacterKind, 'ue' | 'mixamo' | 'wolf'>> = {
  dwarf: 'mixamo',
  sentinel: 'mixamo',
  werewolf: 'wolf',
}
const STOOP = {
  ue: { pattern: /^spine_0[1-5](_\d+)?$/, axis: 'z' as const, step: 0.08 },
  mixamo: { pattern: /^mixamorig:?Spine[012]?(_\d+)?$/, axis: 'x' as const, step: 0.35 },
  wolf: { pattern: /^Spine(0[12])?(_\d+)?$/, axis: 'x' as const, step: 0.4 },
}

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
  maiden: { saturation: 0.52, lightness: 0.66, strength: 0.24 },
  elf_maiden: { saturation: 0.32, lightness: 0.72, strength: 0.14 },
  werewolf: { saturation: 0.35, lightness: 0.78, strength: 0.22 },
}

export function GltfCharacter({ kind, hue, state, hidden }: Props) {
  const model = CHARACTER_MODELS[kind]
  const extraPath = RIG_EXTRA_ANIMS[CHARACTER_RIGS[kind]]
  const { scene, animations } = useGLTF(model.path)
  const extra = useGLTF(extraPath)
  const groupRef = useRef<THREE.Group>(null)
  const current = useRef<CharacterAction | null>(null)
  const crouch = useRef(0)
  const timeScale = useRef(1)
  const stoopScratch = useMemo(() => ({ euler: new THREE.Euler(), quat: new THREE.Quaternion() }), [])

  const { root, mixer, actions, stoopBones, stoopAxis, stoopStep } = useMemo(() => {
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
    // Transitions ship as a separate animation-only GLB; the mixer binds them
    // to this clone by node name.
    for (const clip of extra.animations) {
      const action = clip.name as CharacterAction
      if (EXTRA_ACTIONS.includes(action)) {
        actionMap.set(action, activeMixer.clipAction(clip))
      }
    }
    const stoop = STOOP[STOOP_RIG[kind] ?? 'ue']
    const stoopBones: THREE.Bone[] = []
    cloned.traverse((object) => {
      const bone = object as THREE.Bone
      if (bone.isBone && stoop.pattern.test(bone.name)) stoopBones.push(bone)
    })
    return {
      root: cloned,
      mixer: activeMixer,
      actions: actionMap,
      stoopBones,
      stoopAxis: stoop.axis,
      stoopStep: stoop.step,
    }
  }, [scene, animations, extra.animations, kind, hue, model.height])

  useFrame((_, delta) => {
    if (groupRef.current) groupRef.current.visible = !hidden.current
    if (hidden.current) return
    const wanted = state.current?.action ?? 'idle'
    if (wanted !== current.current) {
      const next = actions.get(wanted)
      const previous = current.current ? actions.get(current.current) : null
      if (next) {
        if (
          previous &&
          previous !== next &&
          isLocomotion(wanted) &&
          isLocomotion(current.current)
        ) {
          // Keep the stride phase when blending walk into run (and back) so
          // the feet never jump to the wrong half of the cycle.
          const previousDuration = previous.getClip().duration
          const phase =
            previousDuration > 0 ? (previous.time % previousDuration) / previousDuration : 0
          next.reset()
          next.time = phase * next.getClip().duration
        } else {
          next.reset()
          if (wanted === 'jump') next.time = JUMP_CLIP_START
        }
        if (ONE_SHOT.includes(wanted)) {
          next.setLoop(THREE.LoopOnce, 1)
          next.clampWhenFinished = true
        } else {
          next.setLoop(THREE.LoopRepeat, Infinity)
          next.clampWhenFinished = false
        }
        next.fadeIn(0.24).play()
        if (previous && previous !== next) previous.fadeOut(0.24)
        current.current = wanted
      }
    }
    const active = current.current ? actions.get(current.current) : null
    if (active) {
      const speed = state.current?.speed ?? 0
      const duration = active.getClip().duration || 1
      let goal = 1
      if (current.current === 'walk') {
        goal =
          (duration / WALK_CADENCE) * THREE.MathUtils.clamp(speed / WALK_REF, 0.72, 1.15)
      } else if (current.current === 'run') {
        goal =
          (duration / RUN_CADENCE) * THREE.MathUtils.clamp(speed / RUN_REF, 0.8, 1.15)
      } else if (current.current === 'jump') {
        goal = JUMP_PLAYBACK
      } else if (current.current === 'standUp') {
        // The reversed clip runs 2.23 s; the controller only holds the
        // stand-up window for 1.3 s, so play it fast enough to finish inside.
        goal = 1.7
      }
      timeScale.current = THREE.MathUtils.damp(timeScale.current, goal, 8, delta)
      active.setEffectiveTimeScale(timeScale.current)
    }
    mixer.update(delta)
    const targetCrouch = state.current?.crouch ?? 0
    crouch.current += (targetCrouch - crouch.current) * (1 - Math.exp(-12 * delta))
    if (crouch.current > 0.01 && stoopBones.length > 0) {
      const angle = stoopStep * crouch.current
      if (stoopAxis === 'x') stoopScratch.euler.set(angle, 0, 0)
      else stoopScratch.euler.set(0, 0, angle)
      stoopScratch.quat.setFromEuler(stoopScratch.euler)
      // The mixer rewrote every bone this frame, so this adds a stoop on top
      // of the current pose instead of drifting.
      for (const bone of stoopBones) bone.quaternion.multiply(stoopScratch.quat)
    }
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
for (const path of Object.values(RIG_EXTRA_ANIMS)) {
  useGLTF.preload(path)
}
