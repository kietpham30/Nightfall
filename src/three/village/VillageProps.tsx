import { useGLTF } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import * as THREE from 'three'
import {
  BUSHES,
  COTTAGES,
  FENCE_POSTS,
  LANTERNS,
  PATHS,
  ROCKS,
  TREES,
  WELL,
  createRandom,
  seatSpot,
} from './layout'

const STOOL_PATH = '/models/stool.glb'

const DAY = {
  skyTop: '#4f8cc9',
  skyHorizon: '#cfe0ee',
  skyBottom: '#eadcbb',
  fog: '#b0c2d2',
  fogNear: 30,
  fogFar: 108,
  ambient: '#ffe4bd',
  ambientI: 0.55,
  hemiSky: '#a7c1e0',
  hemiGround: '#463b2b',
  hemiI: 0.85,
  dir: '#ffd9a0',
  dirI: 2.15,
  dirPos: new THREE.Vector3(-10, 24, 14),
  stars: 0.02,
  cloud: '#f4f1e8',
  cloudI: 0.52,
  lantern: 0,
  bulb: 0.2,
  window: 0.35,
  moon: 0,
  sun: 1,
  firefly: 0,
  ground: '#39473c',
  plaza: '#4d4032',
  ring: '#595243',
  path: '#5c5547',
}

const NIGHT = {
  skyTop: '#02040a',
  skyHorizon: '#0a1424',
  skyBottom: '#0d1522',
  fog: '#060a13',
  fogNear: 18,
  fogFar: 70,
  ambient: '#8fa3d6',
  ambientI: 0.42,
  hemiSky: '#2c3a5e',
  hemiGround: '#0c0f16',
  hemiI: 0.62,
  dir: '#aebfff',
  dirI: 1.55,
  dirPos: new THREE.Vector3(-16, 19, 8),
  stars: 0.85,
  cloud: '#39445e',
  cloudI: 0.18,
  lantern: 2.6,
  bulb: 2.8,
  window: 1.25,
  moon: 1,
  sun: 0,
  firefly: 0.85,
  ground: '#1b2721',
  plaza: '#2a2118',
  ring: '#342e24',
  path: '#3a352c',
}

const DAY_TOP = new THREE.Color(DAY.skyTop)
const DAY_HORIZON = new THREE.Color(DAY.skyHorizon)
const DAY_BOTTOM = new THREE.Color(DAY.skyBottom)
const NIGHT_TOP = new THREE.Color(NIGHT.skyTop)
const NIGHT_HORIZON = new THREE.Color(NIGHT.skyHorizon)
const NIGHT_BOTTOM = new THREE.Color(NIGHT.skyBottom)
const DAY_FOG = new THREE.Color(DAY.fog)
const NIGHT_FOG = new THREE.Color(NIGHT.fog)
const DAY_AMBIENT = new THREE.Color(DAY.ambient)
const NIGHT_AMBIENT = new THREE.Color(NIGHT.ambient)
const DAY_HEMI_SKY = new THREE.Color(DAY.hemiSky)
const NIGHT_HEMI_SKY = new THREE.Color(NIGHT.hemiSky)
const DAY_HEMI_GROUND = new THREE.Color(DAY.hemiGround)
const NIGHT_HEMI_GROUND = new THREE.Color(NIGHT.hemiGround)
const DAY_DIR = new THREE.Color(DAY.dir)
const NIGHT_DIR = new THREE.Color(NIGHT.dir)
const DAY_CLOUD = new THREE.Color(DAY.cloud)
const NIGHT_CLOUD = new THREE.Color(NIGHT.cloud)
const DAY_GROUND = new THREE.Color(DAY.ground)
const NIGHT_GROUND = new THREE.Color(NIGHT.ground)
const DAY_PLAZA = new THREE.Color(DAY.plaza)
const NIGHT_PLAZA = new THREE.Color(NIGHT.plaza)
const DAY_RING = new THREE.Color(DAY.ring)
const NIGHT_RING = new THREE.Color(NIGHT.ring)
const DAY_PATH = new THREE.Color(DAY.path)
const NIGHT_PATH = new THREE.Color(NIGHT.path)

function Ground({
  groundMaterial,
  plazaMaterial,
  ringMaterial,
  pathMaterial,
}: {
  groundMaterial: THREE.MeshStandardMaterial
  plazaMaterial: THREE.MeshStandardMaterial
  ringMaterial: THREE.MeshStandardMaterial
  pathMaterial: THREE.MeshStandardMaterial
}) {
  return (
    <group>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.03, 0]}
        receiveShadow
        material={groundMaterial}
      >
        <circleGeometry args={[90, 72]} />
      </mesh>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.004, 0]}
        receiveShadow
        material={plazaMaterial}
      >
        <circleGeometry args={[7.2, 48]} />
      </mesh>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.008, 0]}
        receiveShadow
        material={ringMaterial}
      >
        <ringGeometry args={[7.2, 8.7, 48]} />
      </mesh>
      {PATHS.map((path, index) => {
        const middle = (path.from + path.to) / 2
        return (
          <group key={index} rotation={[0, path.angle, 0]}>
            <mesh
              rotation={[-Math.PI / 2, 0, 0]}
              position={[0, 0.012, middle]}
              receiveShadow
              material={pathMaterial}
            >
              <planeGeometry args={[2.1, path.to - path.from]} />
            </mesh>
          </group>
        )
      })}
    </group>
  )
}

function SkyDome({ material }: { material: THREE.ShaderMaterial }) {
  return (
    <mesh material={material} frustumCulled={false} renderOrder={-2}>
      <sphereGeometry args={[118, 32, 24]} />
    </mesh>
  )
}

function Stars({ materialRef }: { materialRef: RefObject<THREE.PointsMaterial | null> }) {
  const positions = useMemo(() => {
    const random = createRandom(42)
    const data = new Float32Array(700 * 3)
    for (let index = 0; index < 700; index += 1) {
      const theta = random() * Math.PI * 2
      const phi = Math.acos(0.12 + random() * 0.88)
      const radius = 86 + random() * 18
      data[index * 3] = Math.sin(phi) * Math.cos(theta) * radius
      data[index * 3 + 1] = Math.cos(phi) * radius
      data[index * 3 + 2] = Math.sin(phi) * Math.sin(theta) * radius
    }
    return data
  }, [])

  return (
    <points>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        ref={materialRef}
        size={0.16}
        color="#cfd8ff"
        transparent
        opacity={0.85}
        depthWrite={false}
        sizeAttenuation
        fog={false}
      />
    </points>
  )
}

function Clouds({ material }: { material: THREE.MeshBasicMaterial }) {
  const group = useRef<THREE.Group>(null)
  const clusters = useMemo(() => {
    const random = createRandom(88)
    return Array.from({ length: 7 }, () => {
      const angle = random() * Math.PI * 2
      const radius = 46 + random() * 26
      return {
        position: [
          Math.sin(angle) * radius,
          27 + random() * 9,
          Math.cos(angle) * radius,
        ] as [number, number, number],
        scale: 0.8 + random() * 0.9,
        puffs: Array.from({ length: 4 }, () => ({
          offset: [
            (random() - 0.5) * 7,
            (random() - 0.5) * 1.2,
            (random() - 0.5) * 3.6,
          ] as [number, number, number],
          scale: 0.7 + random() * 0.8,
        })),
      }
    })
  }, [])

  useFrame((_, delta) => {
    if (group.current) group.current.rotation.y += delta * 0.006
  })

  return (
    <group ref={group}>
      {clusters.map((cluster, index) => (
        <group key={index} position={cluster.position} scale={cluster.scale}>
          {cluster.puffs.map((puff, puffIndex) => (
            <mesh key={puffIndex} position={puff.offset} material={material} scale={puff.scale}>
              <sphereGeometry args={[1.6, 10, 8]} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  )
}

function Sun({ materialRef, glowRef }: {
  materialRef: RefObject<THREE.MeshBasicMaterial | null>
  glowRef: RefObject<THREE.MeshBasicMaterial | null>
}) {
  return (
    <group position={[34, 40, -58]}>
      <mesh>
        <sphereGeometry args={[3.4, 18, 14]} />
        <meshBasicMaterial
          ref={materialRef}
          color="#fff3cf"
          toneMapped={false}
          transparent
          opacity={1}
          fog={false}
        />
      </mesh>
      <mesh>
        <sphereGeometry args={[5.6, 16, 12]} />
        <meshBasicMaterial
          ref={glowRef}
          color="#ffd9a0"
          transparent
          opacity={0.3}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
          fog={false}
        />
      </mesh>
    </group>
  )
}

function Moon({ materialRef, glowRef }: {
  materialRef: RefObject<THREE.MeshBasicMaterial | null>
  glowRef: RefObject<THREE.MeshBasicMaterial | null>
}) {
  return (
    <group position={[-30, 32, -56]}>
      <mesh>
        <sphereGeometry args={[2.6, 20, 16]} />
        <meshBasicMaterial
          ref={materialRef}
          color="#f2ead4"
          toneMapped={false}
          transparent
          opacity={1}
          fog={false}
        />
      </mesh>
      <mesh>
        <sphereGeometry args={[4.4, 16, 12]} />
        <meshBasicMaterial
          ref={glowRef}
          color="#c9d6ff"
          transparent
          opacity={0.16}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
          fog={false}
        />
      </mesh>
    </group>
  )
}

function Fireflies({ materialRef }: { materialRef: RefObject<THREE.PointsMaterial | null> }) {
  const positions = useMemo(() => {
    const random = createRandom(512)
    const data = new Float32Array(90 * 3)
    for (let index = 0; index < 90; index += 1) {
      const angle = random() * Math.PI * 2
      const radius = 4 + random() * 16
      data[index * 3] = Math.sin(angle) * radius
      data[index * 3 + 1] = 0.5 + random() * 2.1
      data[index * 3 + 2] = Math.cos(angle) * radius
    }
    return data
  }, [])

  return (
    <points>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        ref={materialRef}
        size={0.11}
        color="#ffe9a8"
        transparent
        opacity={0}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        sizeAttenuation
      />
    </points>
  )
}

function Campfire() {
  const light = useRef<THREE.PointLight>(null)
  const flame = useRef<THREE.Group>(null)
  const stones = useMemo(
    () =>
      Array.from({ length: 9 }, (_, index) => {
        const angle = (index / 9) * Math.PI * 2
        return { x: Math.sin(angle) * 0.95, z: Math.cos(angle) * 0.95 }
      }),
    [],
  )

  useFrame((state) => {
    const time = state.clock.elapsedTime
    if (light.current) {
      light.current.intensity =
        2.6 + Math.sin(time * 9) * 0.34 + Math.sin(time * 23) * 0.15
    }
    if (flame.current) {
      flame.current.rotation.y = time * 1.5
      const sway = 1 + Math.sin(time * 11) * 0.12
      flame.current.scale.set(sway, 1 + Math.sin(time * 7) * 0.16, sway)
    }
  })

  return (
    <group>
      {stones.map((stone, index) => (
        <mesh key={index} position={[stone.x, 0.09, stone.z]} castShadow>
          <dodecahedronGeometry args={[0.17, 0]} />
          <meshStandardMaterial color="#4d5157" flatShading roughness={1} />
        </mesh>
      ))}
      {[0, 1, 2].map((index) => (
        <mesh
          key={index}
          position={[0, 0.13, 0]}
          rotation={[Math.PI / 2, (index / 3) * Math.PI, 0]}
          castShadow
        >
          <cylinderGeometry args={[0.11, 0.13, 1.1, 6]} />
          <meshStandardMaterial color="#2a1c12" flatShading />
        </mesh>
      ))}
      <group ref={flame}>
        <mesh position={[0, 0.55, 0]}>
          <coneGeometry args={[0.32, 0.95, 7]} />
          <meshStandardMaterial
            color="#ff7a2f"
            emissive="#ff6a1f"
            emissiveIntensity={2.6}
            transparent
            opacity={0.85}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
        <mesh position={[0, 0.45, 0]}>
          <coneGeometry args={[0.18, 0.6, 6]} />
          <meshStandardMaterial
            color="#ffe08a"
            emissive="#ffd166"
            emissiveIntensity={3}
            transparent
            opacity={0.9}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      </group>
      <pointLight
        ref={light}
        position={[0, 1.2, 0]}
        color="#ff9b4d"
        distance={17}
        decay={1.7}
        castShadow={false}
      />
    </group>
  )
}

function Cottage({
  x,
  z,
  yaw,
  windowMaterial,
}: {
  x: number
  z: number
  yaw: number
  windowMaterial: THREE.MeshStandardMaterial
}) {
  return (
    <group position={[x, 0, z]} rotation={[0, yaw, 0]}>
      <mesh position={[0, 1.2, 0]} castShadow receiveShadow>
        <boxGeometry args={[4, 2.4, 3.4]} />
        <meshStandardMaterial color="#2b2620" flatShading roughness={1} />
      </mesh>
      <mesh position={[0, 3.15, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
        <coneGeometry args={[3.1, 1.6, 4]} />
        <meshStandardMaterial color="#3b2d24" flatShading roughness={1} />
      </mesh>
      <mesh position={[1.15, 3.35, -0.7]} castShadow>
        <boxGeometry args={[0.5, 1.3, 0.5]} />
        <meshStandardMaterial color="#3a322a" flatShading roughness={1} />
      </mesh>
      <mesh position={[0, 0.78, 1.72]}>
        <planeGeometry args={[0.95, 1.56]} />
        <meshStandardMaterial color="#120f0c" roughness={1} />
      </mesh>
      {[-1.15, 1.15].map((offset) => (
        <mesh key={offset} position={[offset, 1.62, 1.72]} material={windowMaterial}>
          <planeGeometry args={[0.56, 0.56]} />
        </mesh>
      ))}
      <mesh position={[0, 0.06, 1.82]} receiveShadow>
        <boxGeometry args={[1.4, 0.12, 0.5]} />
        <meshStandardMaterial color="#3b352c" roughness={1} />
      </mesh>
    </group>
  )
}

function Lanterns({ bulbMaterial, lightA, lightB }: {
  bulbMaterial: THREE.MeshStandardMaterial
  lightA: RefObject<THREE.PointLight | null>
  lightB: RefObject<THREE.PointLight | null>
}) {
  return (
    <group>
      {LANTERNS.map((lantern, index) => (
        <group key={index} position={[lantern.x, 0, lantern.z]}>
          <mesh position={[0, 1.05, 0]} castShadow>
            <cylinderGeometry args={[0.055, 0.075, 2.1, 6]} />
            <meshStandardMaterial color="#2c241c" flatShading roughness={1} />
          </mesh>
          <mesh position={[0, 2.16, 0]} material={bulbMaterial}>
            <sphereGeometry args={[0.15, 10, 8]} />
          </mesh>
          <mesh position={[0, 2.34, 0]}>
            <coneGeometry args={[0.17, 0.16, 6]} />
            <meshStandardMaterial color="#241d17" flatShading roughness={1} />
          </mesh>
          {index === 1 && (
            <pointLight
              ref={lightA}
              position={[0, 2.15, 0]}
              color="#ffc27a"
              intensity={0}
              distance={14}
              decay={1.9}
            />
          )}
          {index === 4 && (
            <pointLight
              ref={lightB}
              position={[0, 2.15, 0]}
              color="#ffc27a"
              intensity={0}
              distance={14}
              decay={1.9}
            />
          )}
        </group>
      ))}
    </group>
  )
}

function Well() {
  return (
    <group position={[WELL.x, 0, WELL.z]}>
      <mesh position={[0, 0.45, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[1, 1.08, 0.9, 12]} />
        <meshStandardMaterial color="#4b5158" flatShading roughness={1} />
      </mesh>
      <mesh position={[0, 0.91, 0]}>
        <cylinderGeometry args={[0.72, 0.72, 0.08, 12]} />
        <meshStandardMaterial color="#06080b" />
      </mesh>
      {[-0.85, 0.85].map((offset) => (
        <mesh key={offset} position={[offset, 1.4, 0]} castShadow>
          <boxGeometry args={[0.14, 1.2, 0.14]} />
          <meshStandardMaterial color="#33281f" flatShading />
        </mesh>
      ))}
      <mesh position={[0, 2.1, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
        <coneGeometry args={[1.3, 0.7, 4]} />
        <meshStandardMaterial color="#3b2d24" flatShading />
      </mesh>
    </group>
  )
}

function Stools({ count }: { count: number }) {
  const { scene } = useGLTF(STOOL_PATH)
  const stools = useMemo(() => {
    const total = Math.max(count, 4)
    return Array.from({ length: total }, (_, index) => {
      const clone = scene.clone()
      clone.traverse((object) => {
        const mesh = object as THREE.Mesh
        if (!mesh.isMesh) return
        mesh.castShadow = true
        mesh.receiveShadow = true
      })
      return { clone, spot: seatSpot(index + 1, total) }
    })
  }, [scene, count])

  return (
    <group>
      {stools.map((stool, index) => (
        <primitive
          key={index}
          object={stool.clone}
          position={[stool.spot.x, 0, stool.spot.z]}
          rotation={[0, stool.spot.yaw, 0]}
        />
      ))}
    </group>
  )
}

function Forest() {
  const trunks = useRef<THREE.InstancedMesh>(null)
  const crownsLow = useRef<THREE.InstancedMesh>(null)
  const crownsHigh = useRef<THREE.InstancedMesh>(null)

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D()
    TREES.forEach((tree, index) => {
      dummy.position.set(tree.x, 0.6 * tree.scale, tree.z)
      dummy.rotation.set(0, tree.rotation, 0)
      dummy.scale.setScalar(tree.scale)
      dummy.updateMatrix()
      trunks.current?.setMatrixAt(index, dummy.matrix)

      dummy.position.set(tree.x, 1.9 * tree.scale, tree.z)
      dummy.updateMatrix()
      crownsLow.current?.setMatrixAt(index, dummy.matrix)

      dummy.position.set(tree.x, 2.75 * tree.scale, tree.z)
      dummy.scale.setScalar(tree.scale * 0.92)
      dummy.updateMatrix()
      crownsHigh.current?.setMatrixAt(index, dummy.matrix)
    })
    for (const mesh of [trunks.current, crownsLow.current, crownsHigh.current]) {
      if (!mesh) continue
      mesh.instanceMatrix.needsUpdate = true
      mesh.computeBoundingSphere()
    }
  }, [])

  return (
    <group>
      <instancedMesh ref={trunks} args={[undefined, undefined, TREES.length]} castShadow receiveShadow>
        <cylinderGeometry args={[0.18, 0.26, 1.2, 6]} />
        <meshStandardMaterial color="#241a12" flatShading />
      </instancedMesh>
      <instancedMesh ref={crownsLow} args={[undefined, undefined, TREES.length]} castShadow>
        <coneGeometry args={[1.08, 1.8, 7]} />
        <meshStandardMaterial color="#16281d" flatShading roughness={1} />
      </instancedMesh>
      <instancedMesh ref={crownsHigh} args={[undefined, undefined, TREES.length]} castShadow>
        <coneGeometry args={[0.74, 1.25, 7]} />
        <meshStandardMaterial color="#1b3124" flatShading roughness={1} />
      </instancedMesh>
    </group>
  )
}

function Fence() {
  const posts = useRef<THREE.InstancedMesh>(null)
  const rails = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    const dummy = new THREE.Object3D()
    FENCE_POSTS.forEach((post, index) => {
      dummy.position.set(post.x, post.height / 2, post.z)
      dummy.rotation.set(0, post.yaw, 0)
      dummy.scale.set(1, post.height, 1)
      dummy.updateMatrix()
      posts.current?.setMatrixAt(index, dummy.matrix)

      const next = FENCE_POSTS[(index + 1) % FENCE_POSTS.length]
      const dx = next.x - post.x
      const dz = next.z - post.z
      const length = Math.hypot(dx, dz)
      dummy.position.set(post.x + dx / 2, 0.62, post.z + dz / 2)
      dummy.rotation.set(0, Math.atan2(dx, dz), 0)
      dummy.scale.set(1, 1, length / 1.2)
      dummy.updateMatrix()
      rails.current?.setMatrixAt(index, dummy.matrix)
    })
    if (posts.current) {
      posts.current.instanceMatrix.needsUpdate = true
      posts.current.computeBoundingSphere()
    }
    if (rails.current) {
      rails.current.instanceMatrix.needsUpdate = true
      rails.current.computeBoundingSphere()
    }
  }, [])
  return (
    <group>
      <instancedMesh ref={posts} args={[undefined, undefined, FENCE_POSTS.length]} castShadow>
        <boxGeometry args={[0.13, 1, 0.13]} />
        <meshStandardMaterial color="#332a20" flatShading roughness={1} />
      </instancedMesh>
      <instancedMesh ref={rails} args={[undefined, undefined, FENCE_POSTS.length]} castShadow>
        <boxGeometry args={[0.07, 0.09, 1.2]} />
        <meshStandardMaterial color="#2e251c" flatShading roughness={1} />
      </instancedMesh>
    </group>
  )
}

function Undergrowth() {
  const bushes = useRef<THREE.InstancedMesh>(null)
  const rocks = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    const dummy = new THREE.Object3D()
    BUSHES.forEach((bush, index) => {
      dummy.position.set(bush.x, 0.22 * bush.scale, bush.z)
      dummy.rotation.set(0, bush.rotation, 0)
      dummy.scale.setScalar(bush.scale)
      dummy.updateMatrix()
      bushes.current?.setMatrixAt(index, dummy.matrix)
    })
    ROCKS.forEach((rock, index) => {
      dummy.position.set(rock.x, 0.16 * rock.scale, rock.z)
      dummy.rotation.set(0, rock.rotation, 0)
      dummy.scale.setScalar(rock.scale)
      dummy.updateMatrix()
      rocks.current?.setMatrixAt(index, dummy.matrix)
    })
    if (bushes.current) {
      bushes.current.instanceMatrix.needsUpdate = true
      bushes.current.computeBoundingSphere()
    }
    if (rocks.current) {
      rocks.current.instanceMatrix.needsUpdate = true
      rocks.current.computeBoundingSphere()
    }
  }, [])
  return (
    <group>
      <instancedMesh ref={bushes} args={[undefined, undefined, BUSHES.length]} castShadow>
        <dodecahedronGeometry args={[0.55, 0]} />
        <meshStandardMaterial color="#1d2f22" flatShading roughness={1} />
      </instancedMesh>
      <instancedMesh ref={rocks} args={[undefined, undefined, ROCKS.length]} castShadow receiveShadow>
        <dodecahedronGeometry args={[0.42, 0]} />
        <meshStandardMaterial color="#3b3f42" flatShading roughness={1} />
      </instancedMesh>
    </group>
  )
}

function Props() {
  const barrels = useMemo(
    () =>
      COTTAGES.flatMap((cottage) => {
        const base = Math.atan2(cottage.x, cottage.z)
        return [-0.2, 0.2].map((offset) => {
          const angle = base + offset
          return {
            x: Math.sin(angle) * 15.6,
            z: Math.cos(angle) * 15.6,
            rotation: angle,
          }
        })
      }),
    [],
  )

  return (
    <group>
      {barrels.map((barrel, index) => (
        <group
          key={index}
          position={[barrel.x, 0, barrel.z]}
          rotation={[0, barrel.rotation, 0]}
        >
          <mesh position={[0, 0.36, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.3, 0.34, 0.72, 9]} />
            <meshStandardMaterial color="#4a3523" flatShading roughness={1} />
          </mesh>
          {[0.2, 0.52].map((height) => (
            <mesh key={height} position={[0, height, 0]}>
              <cylinderGeometry args={[0.325, 0.325, 0.05, 9]} />
              <meshStandardMaterial color="#2b2b2d" flatShading metalness={0.4} roughness={0.7} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  )
}

export function VillageEnvironment({
  night,
  highQuality,
  seatCount,
}: {
  night: boolean
  highQuality: boolean
  seatCount: number
}) {
  const { scene } = useThree()
  const mix = useRef(night ? 1 : 0)
  const target = night ? 1 : 0

  const ambient = useRef<THREE.AmbientLight>(null)
  const hemi = useRef<THREE.HemisphereLight>(null)
  const dir = useRef<THREE.DirectionalLight>(null)
  const stars = useRef<THREE.PointsMaterial>(null)
  const fireflies = useRef<THREE.PointsMaterial>(null)
  const sunCore = useRef<THREE.MeshBasicMaterial>(null)
  const sunGlow = useRef<THREE.MeshBasicMaterial>(null)
  const moonCore = useRef<THREE.MeshBasicMaterial>(null)
  const moonGlow = useRef<THREE.MeshBasicMaterial>(null)
  const lanternA = useRef<THREE.PointLight>(null)
  const lanternB = useRef<THREE.PointLight>(null)

  const skyMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uTop: { value: DAY_TOP.clone() },
          uHorizon: { value: DAY_HORIZON.clone() },
          uBottom: { value: DAY_BOTTOM.clone() },
        },
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          varying vec3 vDir;
          uniform vec3 uTop;
          uniform vec3 uHorizon;
          uniform vec3 uBottom;
          void main() {
            float h = vDir.y;
            vec3 col = mix(uHorizon, uTop, smoothstep(0.0, 0.6, h));
            col = mix(uBottom, col, smoothstep(-0.35, 0.02, h));
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    [],
  )

  const cloudMaterial = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: DAY_CLOUD.clone(),
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        fog: false,
      }),
    [],
  )

  const bulbMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#7a4f24',
        emissive: '#ffc27a',
        emissiveIntensity: 0.2,
        toneMapped: false,
      }),
    [],
  )

  const terrainMaterials = useMemo(() => {
    const make = (color: string) =>
      new THREE.MeshStandardMaterial({ color, roughness: 1 })
    return {
      ground: make(DAY.ground),
      plaza: make(DAY.plaza),
      ring: make(DAY.ring),
      path: make(DAY.path),
    }
  }, [])

  const windowMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#3a2412',
        emissive: '#ffb45c',
        emissiveIntensity: 0.35,
        toneMapped: false,
      }),
    [],
  )

  const torch = useRef(new THREE.Vector3())

  useFrame((state, delta) => {
    const step = Math.min(1, delta * 0.9)
    mix.current += (target - mix.current) * step
    const m = mix.current
    const time = state.clock.elapsedTime

    if (scene.fog) {
      const fog = scene.fog as THREE.Fog
      fog.color.lerpColors(DAY_FOG, NIGHT_FOG, m)
      fog.near = THREE.MathUtils.lerp(DAY.fogNear, NIGHT.fogNear, m)
      fog.far = THREE.MathUtils.lerp(DAY.fogFar, NIGHT.fogFar, m)
    }
    if (scene.background instanceof THREE.Color) {
      scene.background.lerpColors(DAY_FOG, NIGHT_FOG, m)
    }
    skyMaterial.uniforms.uTop.value.lerpColors(DAY_TOP, NIGHT_TOP, m)
    skyMaterial.uniforms.uHorizon.value.lerpColors(DAY_HORIZON, NIGHT_HORIZON, m)
    skyMaterial.uniforms.uBottom.value.lerpColors(DAY_BOTTOM, NIGHT_BOTTOM, m)

    if (ambient.current) {
      ambient.current.intensity = THREE.MathUtils.lerp(DAY.ambientI, NIGHT.ambientI, m)
      ambient.current.color.lerpColors(DAY_AMBIENT, NIGHT_AMBIENT, m)
    }
    if (hemi.current) {
      hemi.current.intensity = THREE.MathUtils.lerp(DAY.hemiI, NIGHT.hemiI, m)
      hemi.current.color.lerpColors(DAY_HEMI_SKY, NIGHT_HEMI_SKY, m)
      hemi.current.groundColor.lerpColors(DAY_HEMI_GROUND, NIGHT_HEMI_GROUND, m)
    }
    if (dir.current) {
      dir.current.intensity = THREE.MathUtils.lerp(DAY.dirI, NIGHT.dirI, m)
      dir.current.color.lerpColors(DAY_DIR, NIGHT_DIR, m)
      torch.current.lerpVectors(DAY.dirPos, NIGHT.dirPos, m)
      dir.current.position.copy(torch.current)
    }
    if (stars.current) stars.current.opacity = THREE.MathUtils.lerp(DAY.stars, NIGHT.stars, m)
    if (fireflies.current) {
      fireflies.current.opacity =
        THREE.MathUtils.lerp(DAY.firefly, NIGHT.firefly, m) * (0.8 + Math.sin(time * 1.7) * 0.2)
    }
    if (sunCore.current) sunCore.current.opacity = 1 - m
    if (sunGlow.current) sunGlow.current.opacity = (1 - m) * 0.35
    if (moonCore.current) moonCore.current.opacity = m
    if (moonGlow.current) moonGlow.current.opacity = m * 0.18
    if (lanternA.current) lanternA.current.intensity = THREE.MathUtils.lerp(DAY.lantern, NIGHT.lantern, m)
    if (lanternB.current) lanternB.current.intensity = THREE.MathUtils.lerp(DAY.lantern, NIGHT.lantern, m)
    bulbMaterial.emissiveIntensity = THREE.MathUtils.lerp(DAY.bulb, NIGHT.bulb, m)
    windowMaterial.emissiveIntensity = THREE.MathUtils.lerp(DAY.window, NIGHT.window, m)
    cloudMaterial.color.lerpColors(DAY_CLOUD, NIGHT_CLOUD, m)
    cloudMaterial.opacity = THREE.MathUtils.lerp(DAY.cloudI, NIGHT.cloudI, m)
    terrainMaterials.ground.color.lerpColors(DAY_GROUND, NIGHT_GROUND, m)
    terrainMaterials.plaza.color.lerpColors(DAY_PLAZA, NIGHT_PLAZA, m)
    terrainMaterials.ring.color.lerpColors(DAY_RING, NIGHT_RING, m)
    terrainMaterials.path.color.lerpColors(DAY_PATH, NIGHT_PATH, m)

    if (import.meta.env.DEV) {
      ;(window as unknown as { __villageMix?: number }).__villageMix = m
    }
  })

  return (
    <>
      <fog attach="fog" args={[DAY.fog, DAY.fogNear, DAY.fogFar]} />
      <SkyDome material={skyMaterial} />
      <Stars materialRef={stars} />
      <Clouds material={cloudMaterial} />
      <Sun materialRef={sunCore} glowRef={sunGlow} />
      <Moon materialRef={moonCore} glowRef={moonGlow} />
      <Fireflies materialRef={fireflies} />

      <ambientLight ref={ambient} intensity={DAY.ambientI} color={DAY.ambient} />
      <hemisphereLight
        ref={hemi}
        args={[DAY.hemiSky, DAY.hemiGround, DAY.hemiI]}
      />
      <directionalLight
        ref={dir}
        position={[DAY.dirPos.x, DAY.dirPos.y, DAY.dirPos.z]}
        intensity={DAY.dirI}
        color={DAY.dir}
        castShadow
        shadow-mapSize-width={highQuality ? 2048 : 1024}
        shadow-mapSize-height={highQuality ? 2048 : 1024}
        shadow-camera-near={1}
        shadow-camera-far={80}
        shadow-camera-left={-34}
        shadow-camera-right={34}
        shadow-camera-top={34}
        shadow-camera-bottom={-34}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      />

      <Ground
        groundMaterial={terrainMaterials.ground}
        plazaMaterial={terrainMaterials.plaza}
        ringMaterial={terrainMaterials.ring}
        pathMaterial={terrainMaterials.path}
      />
      <Campfire />
      {COTTAGES.map((cottage, index) => (
        <Cottage key={index} {...cottage} windowMaterial={windowMaterial} />
      ))}
      <Lanterns bulbMaterial={bulbMaterial} lightA={lanternA} lightB={lanternB} />
      <Stools count={seatCount} />
      <Well />
      <Forest />
      <Fence />
      <Undergrowth />
      <Props />
    </>
  )
}

useGLTF.preload(STOOL_PATH)