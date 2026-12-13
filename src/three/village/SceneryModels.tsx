import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { KitHouseSpec, KitPropSpec, TombstoneSpec } from './district'

const KIT_PATH = '/models/village-kit.glb'
const BOO_PATH = '/models/boo.glb'
const TOMB_PATH = '/models/tombstones/scene.gltf'

function useKitNode(name: string) {
  const { scene } = useGLTF(KIT_PATH)
  return useMemo(() => {
    const base = scene.getObjectByName(name)
    if (!base) return null
    const clone = base.clone(true)
    // Export parked every prefab on a 40 m grid; its pivot is already at the
    // footprint centre, so dropping the grid offset lands it where we ask.
    clone.position.set(0, 0, 0)
    clone.rotation.set(0, 0, 0)
    clone.scale.set(1, 1, 1)
    clone.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        child.castShadow = true
        child.receiveShadow = true
      }
    })
    return clone
  }, [scene, name])
}

export function KitHouse({ spec }: { spec: KitHouseSpec }) {
  const node = useKitNode(spec.name)
  if (!node) return null
  return (
    <primitive
      object={node}
      position={[spec.x, 0, spec.z]}
      rotation={[0, spec.yaw, 0]}
      scale={spec.scale}
    />
  )
}

export function KitProp({ spec }: { spec: KitPropSpec }) {
  const node = useKitNode(spec.name)
  if (!node) return null
  return (
    <primitive
      object={node}
      position={[spec.x, 0, spec.z]}
      rotation={[0, spec.yaw, 0]}
      scale={spec.scale}
    />
  )
}

function prepareTombstones(scene: THREE.Object3D) {
  const prepared = new Map<number, { geometry: THREE.BufferGeometry; material: THREE.Material }>()
  scene.updateMatrixWorld(true)
  for (let variant = 1; variant <= 7; variant += 1) {
    const node = scene.getObjectByName(`S_TombStone_0${variant}`)
    if (!node) continue
    const geometries: THREE.BufferGeometry[] = []
    let material: THREE.Material | null = null
    node.traverse((child) => {
      const mesh = child as THREE.Mesh
      if (!mesh.isMesh) return
      const geometry = mesh.geometry.clone()
      geometry.applyMatrix4(mesh.matrixWorld)
      geometries.push(geometry)
      material = mesh.material as THREE.Material
    })
    if (!geometries.length || !material) continue
    const merged = geometries.length > 1 ? mergeGeometries(geometries) : geometries[0]
    if (!merged) continue
    merged.computeBoundingBox()
    const bounds = merged.boundingBox
    if (!bounds) continue
    const height = bounds.max.y - bounds.min.y || 1
    merged.translate(
      -(bounds.min.x + bounds.max.x) / 2,
      -bounds.min.y,
      -(bounds.min.z + bounds.max.z) / 2,
    )
    merged.scale(1 / height, 1 / height, 1 / height)
    prepared.set(variant, { geometry: merged, material })
  }
  return prepared
}

export function TombstoneField({ stones }: { stones: TombstoneSpec[] }) {
  const { scene } = useGLTF(TOMB_PATH)
  const prepared = useMemo(() => prepareTombstones(scene), [scene])
  const groups = useMemo(() => {
    const map = new Map<number, TombstoneSpec[]>()
    for (const stone of stones) {
      const list = map.get(stone.variant) ?? []
      list.push(stone)
      map.set(stone.variant, list)
    }
    return map
  }, [stones])

  return (
    <group>
      {[...groups.entries()].map(([variant, list]) => {
        const asset = prepared.get(variant)
        if (!asset) return null
        return (
          <instancedMesh
            key={variant}
            args={[asset.geometry, asset.material, list.length]}
            ref={(mesh) => {
              if (!mesh) return
              const matrix = new THREE.Matrix4()
              const quaternion = new THREE.Quaternion()
              const position = new THREE.Vector3()
              const scale = new THREE.Vector3()
              const axisY = new THREE.Vector3(0, 1, 0)
              list.forEach((stone, index) => {
                quaternion.setFromAxisAngle(axisY, stone.yaw)
                position.set(stone.x, 0, stone.z)
                scale.setScalar(stone.height)
                matrix.compose(position, quaternion, scale)
                mesh.setMatrixAt(index, matrix)
              })
              mesh.instanceMatrix.needsUpdate = true
              mesh.frustumCulled = false
              mesh.castShadow = true
              mesh.receiveShadow = true
            }}
          />
        )
      })}
    </group>
  )
}

export function GhostBoo({ scale = 0.62 }: { scale?: number }) {
  const { scene } = useGLTF(BOO_PATH)
  const ref = useRef<THREE.Group>(null)
  const model = useMemo(() => {
    const clone = scene.clone(true)
    clone.traverse((child) => {
      const mesh = child as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.castShadow = false
      mesh.receiveShadow = false
      const material = mesh.material as THREE.MeshStandardMaterial
      if (material && 'emissive' in material) {
        material.transparent = true
        material.opacity = 0.92
        material.emissive.set('#26333f')
        material.emissiveIntensity = 0.5
        material.depthWrite = false
      }
    })
    return clone
  }, [scene])

  useFrame((state) => {
    const node = ref.current
    if (!node) return
    const time = state.clock.elapsedTime
    node.position.y = 0.42 + Math.sin(time * 1.6) * 0.09
    node.rotation.y = Math.sin(time * 0.55) * 0.3
  })

  return (
    <group ref={ref}>
      <primitive object={model} scale={scale} />
    </group>
  )
}

useGLTF.preload(KIT_PATH)
useGLTF.preload(BOO_PATH)
useGLTF.preload(TOMB_PATH)
