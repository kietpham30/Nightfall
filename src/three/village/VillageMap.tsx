import { useGLTF } from '@react-three/drei'
import { useMemo } from 'react'
import * as THREE from 'three'

const MAP_PATH = '/models/village-map.glb'

useGLTF.setDecoderPath('/draco/')

export function VillageMap({ windowMaterial }: { windowMaterial: THREE.Material }) {
  const { scene } = useGLTF(MAP_PATH, true)
  const model = useMemo(() => {
    const clone = scene.clone(true)
    clone.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh) return
      if (mesh.name === 'MapWindows') {
        mesh.material = windowMaterial
        mesh.castShadow = false
        mesh.receiveShadow = false
        return
      }
      if (mesh.name === 'MapRoads') {
        mesh.castShadow = false
        mesh.receiveShadow = true
        return
      }
      mesh.castShadow = true
      mesh.receiveShadow = true
    })
    return clone
  }, [scene, windowMaterial])

  return <primitive object={model} />
}

useGLTF.preload(MAP_PATH, true)
