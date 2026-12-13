import { useGLTF } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useMemo, useRef, type RefObject } from 'react'
import * as THREE from 'three'
import { mapOf, type MapKey } from '../../lib/maps'
import { LANTERNS, createRandom, seatSpot } from './layout'
import { OuterDistrict } from './OuterDistrict'
import { VillageMap } from './VillageMap'

const STOOL_PATH = '/models/stool.glb'

const DAY = {
  skyTop: '#4f8cc9',
  skyHorizon: '#cfe0ee',
  skyBottom: '#eadcbb',
  fog: '#b0c2d2',
  fogNear: 60,
  fogFar: 310,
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
}

const NIGHT = {
  skyTop: '#02040a',
  skyHorizon: '#0a1424',
  skyBottom: '#0d1522',
  fog: '#060a13',
  fogNear: 30,
  fogFar: 240,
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
}

const MAP_AIR: Record<
  MapKey,
  { nightFogNear: number; nightFogFar: number; stars: number; firefly: number }
> = {
  moonlit_village: { nightFogNear: 32, nightFogFar: 240, stars: 0.85, firefly: 0.85 },
  black_forest: { nightFogNear: 18, nightFogFar: 150, stars: 0.45, firefly: 0.55 },
  frozen_hamlet: { nightFogNear: 50, nightFogFar: 310, stars: 0.95, firefly: 0.2 },
  blood_marsh: { nightFogNear: 24, nightFogFar: 180, stars: 0.7, firefly: 0.75 },
}

const DAY_TOP = new THREE.Color(DAY.skyTop)
const DAY_HORIZON = new THREE.Color(DAY.skyHorizon)
const DAY_BOTTOM = new THREE.Color(DAY.skyBottom)
const DAY_AMBIENT = new THREE.Color(DAY.ambient)
const DAY_HEMI_SKY = new THREE.Color(DAY.hemiSky)
const DAY_HEMI_GROUND = new THREE.Color(DAY.hemiGround)
const DAY_DIR = new THREE.Color(DAY.dir)
const DAY_CLOUD = new THREE.Color(DAY.cloud)
const NIGHT_CLOUD = new THREE.Color(NIGHT.cloud)
const MOON_BASE = new THREE.Color('#f2ead4')

function Ground({
  groundMaterial,
  plazaMaterial,
  ringMaterial,
}: {
  groundMaterial: THREE.MeshStandardMaterial
  plazaMaterial: THREE.MeshStandardMaterial
  ringMaterial: THREE.MeshStandardMaterial
}) {
  return (
    <group>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.03, 0]}
        receiveShadow
        material={groundMaterial}
      >
        <circleGeometry args={[400, 128]} />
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
    </group>
  )
}

function SkyDome({ material }: { material: THREE.ShaderMaterial }) {
  return (
    <mesh material={material} frustumCulled={false} renderOrder={-2}>
      <sphereGeometry args={[640, 32, 24]} />
    </mesh>
  )
}

function Stars({ materialRef }: { materialRef: RefObject<THREE.PointsMaterial | null> }) {
  const positions = useMemo(() => {
    const random = createRandom(42)
    const data = new Float32Array(900 * 3)
    for (let index = 0; index < 900; index += 1) {
      const theta = random() * Math.PI * 2
      const phi = Math.acos(0.12 + random() * 0.88)
      const radius = 520 + random() * 80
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
        size={0.9}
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
    return Array.from({ length: 9 }, () => {
      const angle = random() * Math.PI * 2
      const radius = 130 + random() * 90
      return {
        position: [
          Math.sin(angle) * radius,
          55 + random() * 26,
          Math.cos(angle) * radius,
        ] as [number, number, number],
        scale: 1.7 + random() * 1.6,
        puffs: Array.from({ length: 4 }, () => ({
          offset: [
            (random() - 0.5) * 16,
            (random() - 0.5) * 2.8,
            (random() - 0.5) * 8,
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
    <group position={[146, 172, -249]}>
      <mesh>
        <sphereGeometry args={[14.6, 18, 14]} />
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
        <sphereGeometry args={[24, 16, 12]} />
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
    <group position={[-129, 138, -241]}>
      <mesh>
        <sphereGeometry args={[11.2, 20, 16]} />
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
        <sphereGeometry args={[19, 16, 12]} />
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
    const data = new Float32Array(900 * 3)
    for (let index = 0; index < 900; index += 1) {
      const angle = random() * Math.PI * 2
      const radius = 4 + random() * 90
      data[index * 3] = Math.sin(angle) * radius
      data[index * 3 + 1] = 0.55 + random() * 2.4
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

export function VillageEnvironment({
  night,
  highQuality,
  seatCount,
  mapKey,
}: {
  night: boolean
  highQuality: boolean
  seatCount: number
  mapKey: MapKey
}) {
  const { scene } = useThree()
  const mix = useRef(night ? 1 : 0)
  const target = night ? 1 : 0

  const mood = useMemo(() => {
    const preset = mapOf(mapKey)
    const air = MAP_AIR[mapKey]
    const tint = (base: string, toward: string, amount: number) =>
      new THREE.Color(base).lerp(new THREE.Color(toward), amount)
    return {
      dayTop: tint(DAY.skyTop, preset.sky[0], 0.16),
      dayHorizon: tint(DAY.skyHorizon, preset.sky[1], 0.09),
      dayBottom: tint(DAY.skyBottom, preset.sky[0], 0.08),
      nightTop: tint(NIGHT.skyTop, preset.sky[2], 0.75),
      nightHorizon: tint(NIGHT.skyHorizon, preset.sky[1], 0.6),
      nightBottom: tint(NIGHT.skyBottom, preset.sky[0], 0.45),
      fogDay: tint(DAY.fog, preset.sky[0], 0.12),
      fogNight: tint(NIGHT.fog, preset.sky[0], 0.28),
      fogNear: air.nightFogNear,
      fogFar: air.nightFogFar,
      dayGround: tint(DAY.ground, preset.sky[0], 0.22),
      nightGround: tint(NIGHT.ground, preset.sky[0], 0.5),
      dayPlaza: tint(DAY.plaza, preset.sky[0], 0.15),
      nightPlaza: tint(NIGHT.plaza, preset.sky[0], 0.35),
      dayRing: tint(DAY.ring, preset.sky[0], 0.12),
      nightRing: tint(NIGHT.ring, preset.sky[0], 0.3),
      nightAmbient: tint(NIGHT.ambient, preset.sky[0], 0.35),
      nightHemiSky: tint(NIGHT.hemiSky, preset.sky[1], 0.4),
      nightHemiGround: tint(NIGHT.hemiGround, preset.ground, 0.3),
      nightDir: tint(NIGHT.dir, preset.moon, 0.3),
      moon: new THREE.Color(preset.moon),
      stars: air.stars,
      firefly: air.firefly,
    }
  }, [mapKey])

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
  // The shadow frustum is small (it only covers the play area around the
  // viewer), so it slides along with the camera instead of covering the
  // whole enlarged map at once.
  const shadowTarget = useMemo(() => new THREE.Object3D(), [])

  useFrame((state, delta) => {
    const step = Math.min(1, delta * 0.9)
    mix.current += (target - mix.current) * step
    const m = mix.current
    const time = state.clock.elapsedTime

    if (scene.fog) {
      const fog = scene.fog as THREE.Fog
      fog.color.lerpColors(mood.fogDay, mood.fogNight, m)
      fog.near = THREE.MathUtils.lerp(DAY.fogNear, mood.fogNear, m)
      fog.far = THREE.MathUtils.lerp(DAY.fogFar, mood.fogFar, m)
    }
    if (scene.background instanceof THREE.Color) {
      scene.background.lerpColors(mood.fogDay, mood.fogNight, m)
    }
    skyMaterial.uniforms.uTop.value.lerpColors(mood.dayTop, mood.nightTop, m)
    skyMaterial.uniforms.uHorizon.value.lerpColors(mood.dayHorizon, mood.nightHorizon, m)
    skyMaterial.uniforms.uBottom.value.lerpColors(mood.dayBottom, mood.nightBottom, m)

    if (ambient.current) {
      ambient.current.intensity = THREE.MathUtils.lerp(DAY.ambientI, NIGHT.ambientI, m)
      ambient.current.color.lerpColors(DAY_AMBIENT, mood.nightAmbient, m)
    }
    if (hemi.current) {
      hemi.current.intensity = THREE.MathUtils.lerp(DAY.hemiI, NIGHT.hemiI, m)
      hemi.current.color.lerpColors(DAY_HEMI_SKY, mood.nightHemiSky, m)
      hemi.current.groundColor.lerpColors(DAY_HEMI_GROUND, mood.nightHemiGround, m)
    }
    if (dir.current) {
      dir.current.intensity = THREE.MathUtils.lerp(DAY.dirI, NIGHT.dirI, m)
      dir.current.color.lerpColors(DAY_DIR, mood.nightDir, m)
      torch.current.lerpVectors(DAY.dirPos, NIGHT.dirPos, m)
      const focus = state.camera.position
      if (dir.current.target !== shadowTarget) dir.current.target = shadowTarget
      dir.current.position.set(
        torch.current.x + focus.x,
        torch.current.y,
        torch.current.z + focus.z,
      )
      shadowTarget.position.set(focus.x, 0, focus.z)
    }
    if (stars.current) stars.current.opacity = THREE.MathUtils.lerp(DAY.stars, mood.stars, m)
    if (fireflies.current) {
      fireflies.current.opacity =
        THREE.MathUtils.lerp(DAY.firefly, mood.firefly, m) * (0.8 + Math.sin(time * 1.7) * 0.2)
    }
    if (sunCore.current) sunCore.current.opacity = 1 - m
    if (sunGlow.current) sunGlow.current.opacity = (1 - m) * 0.35
    if (moonCore.current) {
      moonCore.current.opacity = m
      moonCore.current.color.lerpColors(MOON_BASE, mood.moon, m)
    }
    if (moonGlow.current) {
      moonGlow.current.opacity = m * 0.18
      moonGlow.current.color.lerpColors(MOON_BASE, mood.moon, m)
    }
    if (lanternA.current) lanternA.current.intensity = THREE.MathUtils.lerp(DAY.lantern, NIGHT.lantern, m)
    if (lanternB.current) lanternB.current.intensity = THREE.MathUtils.lerp(DAY.lantern, NIGHT.lantern, m)
    bulbMaterial.emissiveIntensity = THREE.MathUtils.lerp(DAY.bulb, NIGHT.bulb, m)
    windowMaterial.emissiveIntensity = THREE.MathUtils.lerp(DAY.window, NIGHT.window, m)
    cloudMaterial.color.lerpColors(DAY_CLOUD, NIGHT_CLOUD, m)
    cloudMaterial.opacity = THREE.MathUtils.lerp(DAY.cloudI, NIGHT.cloudI, m)
    terrainMaterials.ground.color.lerpColors(mood.dayGround, mood.nightGround, m)
    terrainMaterials.plaza.color.lerpColors(mood.dayPlaza, mood.nightPlaza, m)
    terrainMaterials.ring.color.lerpColors(mood.dayRing, mood.nightRing, m)

    if (import.meta.env.DEV) {
      ;(window as unknown as { __villageMix?: number }).__villageMix = m
      ;(window as unknown as { __villageMap?: string }).__villageMap = mapKey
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
        shadow-camera-far={160}
        shadow-camera-left={-52}
        shadow-camera-right={52}
        shadow-camera-top={52}
        shadow-camera-bottom={-52}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      />
      <primitive object={shadowTarget} />

      <Ground
        groundMaterial={terrainMaterials.ground}
        plazaMaterial={terrainMaterials.plaza}
        ringMaterial={terrainMaterials.ring}
      />
      <Campfire />
      <VillageMap windowMaterial={windowMaterial} />
      <OuterDistrict
        pathMaterial={terrainMaterials.ring}
        bulbMaterial={bulbMaterial}
        windowMaterial={windowMaterial}
        mapKey={mapKey}
      />
      <Lanterns bulbMaterial={bulbMaterial} lightA={lanternA} lightB={lanternB} />
      <Stools count={seatCount} />
    </>
  )
}

useGLTF.preload(STOOL_PATH)