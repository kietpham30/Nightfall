import { useMemo } from 'react'
import * as THREE from 'three'
import type { MapKey } from '../../lib/maps'
import {
  DIVIDER_FENCE,
  GATE_ANGLES,
  GATE_PATH,
  RING_LANE,
  createDistrict,
  districtPolar,
  type DistrictLayout,
  type FenceSpec,
  type ForgeSpec,
  type HutSpec,
  type PondSpec,
} from './district'
import { BOUNDARY_RADIUS, createRandom } from './layout'
import { KitHouse, KitProp, TombstoneField } from './SceneryModels'

const flat = (color: string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.95, metalness: 0, flatShading: true, ...extra })

const WOOD = flat('#6b4d31')
const WOOD_DARK = flat('#3a2b1f')
const STONE = flat('#6f6a61')
const STONE_DARK = flat('#4b4842')
const PLASTER = flat('#b3a086', { side: THREE.DoubleSide })
const TIMBER = flat('#5c422a', { side: THREE.DoubleSide })
const THATCH = flat('#8a6a3f')
const SHINGLE = flat('#4b392a')
const LEAF = flat('#39502f')
const LEAF_DARK = flat('#2b3d24')
const CLOTH = [
  flat('#8f3a33', { side: THREE.DoubleSide, flatShading: false }),
  flat('#3f5d7a', { side: THREE.DoubleSide, flatShading: false }),
  flat('#bfa66c', { side: THREE.DoubleSide, flatShading: false }),
]
const WATER = new THREE.MeshStandardMaterial({
  color: '#203647',
  roughness: 0.18,
  metalness: 0.15,
  transparent: true,
  opacity: 0.92,
})
const ICE = new THREE.MeshStandardMaterial({
  color: '#9fc4d4',
  roughness: 0.34,
  metalness: 0.08,
  transparent: true,
  opacity: 0.94,
})
const BLOOD_WATER = new THREE.MeshStandardMaterial({
  color: '#4a1017',
  roughness: 0.24,
  metalness: 0.1,
  transparent: true,
  opacity: 0.95,
})
const waterFor = (kind: 'water' | 'ice' | 'blood') =>
  kind === 'ice' ? ICE : kind === 'blood' ? BLOOD_WATER : WATER
const SOIL = flat('#5a4a34')
const CROP = flat('#68713d')
const HAY = flat('#8f7a42')
const HILL = flat('#2b382a')
const MOUNTAIN = flat('#434d5d')
const MOUNTAIN_FAR = flat('#4f5a6b')

const DEG = Math.PI / 180

const WILD_ROAD_LANTERNS = GATE_ANGLES.flatMap((gate) => [
  districtPolar(gate - 4, 46),
  districtPolar(gate + 4, 82),
])

const HUT = { w: 4.4, d: 3.4, h: 2.25, rise: 1.35 }
const ROOF_SLOPE = Math.atan2(HUT.rise, HUT.d / 2 + 0.35)
const ROOF_LEN = Math.hypot(HUT.d / 2 + 0.35, HUT.rise) + 0.45

const GABLE_SHAPE = (() => {
  const shape = new THREE.Shape()
  shape.moveTo(-(HUT.d / 2 + 0.05), 0)
  shape.lineTo(HUT.d / 2 + 0.05, 0)
  shape.lineTo(0, HUT.rise)
  shape.closePath()
  return shape
})()

function Hut({ spec, windowMaterial }: { spec: HutSpec; windowMaterial: THREE.Material }) {
  const wall = spec.wall === 'plaster' ? PLASTER : TIMBER
  const roof = spec.roof === 'shingle' ? SHINGLE : THATCH
  return (
    <group position={[spec.x, 0, spec.z]} rotation={[0, spec.yaw, 0]}>
      <mesh position={[0, 0.2, 0]} castShadow receiveShadow material={STONE_DARK}>
        <boxGeometry args={[HUT.w + 0.4, 0.4, HUT.d + 0.4]} />
      </mesh>
      <mesh position={[0, 0.4 + HUT.h / 2, 0]} castShadow receiveShadow material={wall}>
        <boxGeometry args={[HUT.w, HUT.h, HUT.d]} />
      </mesh>
      <mesh position={[-HUT.w / 2 - 0.02, 0.4 + HUT.h, 0]} rotation={[0, Math.PI / 2, 0]} material={wall}>
        <shapeGeometry args={[GABLE_SHAPE]} />
      </mesh>
      <mesh position={[HUT.w / 2 + 0.02, 0.4 + HUT.h, 0]} rotation={[0, Math.PI / 2, 0]} material={wall}>
        <shapeGeometry args={[GABLE_SHAPE]} />
      </mesh>
      <mesh position={[0, 0.4 + HUT.h - 0.16, HUT.d / 2 + 0.06]} castShadow material={WOOD_DARK}>
        <boxGeometry args={[HUT.w, 0.16, 0.12]} />
      </mesh>
      <mesh position={[-HUT.w * 0.26, 0.4 + HUT.h / 2, HUT.d / 2 + 0.06]} castShadow material={WOOD_DARK}>
        <boxGeometry args={[0.14, HUT.h, 0.12]} />
      </mesh>
      <mesh position={[HUT.w * 0.32, 0.4 + HUT.h / 2, HUT.d / 2 + 0.06]} castShadow material={WOOD_DARK}>
        <boxGeometry args={[0.14, HUT.h, 0.12]} />
      </mesh>
      <mesh position={[-HUT.w * 0.1, 0.4 + 0.85, HUT.d / 2 + 0.04]} material={WOOD_DARK}>
        <boxGeometry args={[0.95, 1.7, 0.1]} />
      </mesh>
      <mesh position={[HUT.w * 0.24, 0.4 + HUT.h * 0.62, HUT.d / 2 + 0.05]} material={windowMaterial}>
        <planeGeometry args={[0.72, 0.6]} />
      </mesh>
      <mesh position={[HUT.w / 2 + 0.05, 0.4 + HUT.h * 0.58, 0]} rotation={[0, Math.PI / 2, 0]} material={windowMaterial}>
        <planeGeometry args={[0.62, 0.55]} />
      </mesh>
      <mesh position={[0, 0.1, HUT.d / 2 + 0.34]} receiveShadow material={STONE}>
        <boxGeometry args={[1.25, 0.2, 0.55]} />
      </mesh>
      <mesh position={[0, 0.4 + HUT.h + HUT.rise / 2, HUT.d / 4 + 0.09]} rotation={[ROOF_SLOPE, 0, 0]} castShadow material={roof}>
        <boxGeometry args={[HUT.w + 0.85, 0.13, ROOF_LEN]} />
      </mesh>
      <mesh position={[0, 0.4 + HUT.h + HUT.rise / 2, -HUT.d / 4 - 0.09]} rotation={[-ROOF_SLOPE, 0, 0]} castShadow material={roof}>
        <boxGeometry args={[HUT.w + 0.85, 0.13, ROOF_LEN]} />
      </mesh>
      {spec.chimney && (
        <mesh position={[HUT.w * 0.28, 0.4 + HUT.h + HUT.rise * 0.72, -HUT.d * 0.18]} castShadow material={STONE}>
          <boxGeometry args={[0.5, 1.5, 0.5]} />
        </mesh>
      )}
    </group>
  )
}

function Fence({ spec }: { spec: FenceSpec }) {
  const posts = Math.max(2, Math.round(spec.length / 2.6) + 1)
  return (
    <group position={[spec.x, 0, spec.z]} rotation={[0, spec.yaw, 0]}>
      {Array.from({ length: posts }, (_, index) => (
        <mesh
          key={index}
          position={[-spec.length / 2 + (spec.length * index) / (posts - 1), 0.55, 0]}
          castShadow
          material={WOOD}
        >
          <boxGeometry args={[0.14, 1.1, 0.14]} />
        </mesh>
      ))}
      {[0.42, 0.82].map((height) => (
        <mesh key={height} position={[0, height, 0]} castShadow material={WOOD_DARK}>
          <boxGeometry args={[spec.length + 0.1, 0.1, 0.08]} />
        </mesh>
      ))}
    </group>
  )
}

function LeanTo({ x, z, yaw }: { x: number; z: number; yaw: number }) {
  return (
    <group position={[x, 0, z]} rotation={[0, yaw, 0]}>
      {[
        [-1.7, 1.1, 2.0],
        [1.7, 1.1, 2.0],
        [-1.7, -1.1, 2.55],
        [1.7, -1.1, 2.55],
      ].map(([px, pz, height], index) => (
        <mesh key={index} position={[px, height / 2, pz]} castShadow material={WOOD_DARK}>
          <boxGeometry args={[0.15, height, 0.15]} />
        </mesh>
      ))}
      <mesh position={[0, 2.42, -1.1]} castShadow material={WOOD}>
        <boxGeometry args={[3.7, 0.16, 0.16]} />
      </mesh>
      <mesh position={[0, 2.33, 0]} rotation={[0.21, 0, 0]} castShadow material={SHINGLE}>
        <boxGeometry args={[4.1, 0.12, 2.9]} />
      </mesh>
    </group>
  )
}

function Stall({ x, z, yaw, cloth }: { x: number; z: number; yaw: number; cloth: number }) {
  const fabric = CLOTH[cloth % CLOTH.length]
  return (
    <group position={[x, 0, z]} rotation={[0, yaw, 0]}>
      {[
        [-0.95, -0.55],
        [0.95, -0.55],
        [-0.95, 0.55],
        [0.95, 0.55],
      ].map(([px, pz], index) => (
        <mesh key={index} position={[px, 1.05, pz]} castShadow material={WOOD_DARK}>
          <boxGeometry args={[0.1, 2.1, 0.1]} />
        </mesh>
      ))}
      <mesh position={[0, 0.85, 0]} castShadow material={WOOD}>
        <boxGeometry args={[2.0, 0.08, 0.95]} />
      </mesh>
      <mesh position={[0, 2.12, 0]} rotation={[0.24, 0, 0]} castShadow material={fabric}>
        <boxGeometry args={[2.35, 0.06, 1.35]} />
      </mesh>
      <mesh position={[0, 1.83, 0.63]} material={fabric}>
        <boxGeometry args={[2.35, 0.24, 0.05]} />
      </mesh>
      <mesh position={[-0.35, 1.0, 0]} castShadow material={WOOD_DARK}>
        <boxGeometry args={[0.42, 0.28, 0.42]} />
      </mesh>
      <mesh position={[0.42, 1.0, 0.08]} castShadow material={WOOD_DARK}>
        <boxGeometry args={[0.34, 0.24, 0.34]} />
      </mesh>
    </group>
  )
}

function Crate({ x, z }: { x: number; z: number }) {
  return (
    <mesh position={[x, 0.3, z]} rotation={[0, (x + z) * 0.7, 0]} castShadow material={WOOD}>
      <boxGeometry args={[0.6, 0.6, 0.6]} />
    </mesh>
  )
}

function Barrel({ x, z }: { x: number; z: number }) {
  return (
    <mesh position={[x, 0.38, z]} castShadow material={WOOD}>
      <cylinderGeometry args={[0.3, 0.34, 0.76, 9]} />
    </mesh>
  )
}

function DeadTree({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 1.2, 0]} castShadow material={WOOD_DARK}>
        <cylinderGeometry args={[0.1, 0.17, 2.4, 6]} />
      </mesh>
      <mesh position={[0.32, 2.15, 0]} rotation={[0, 0, -0.75]} castShadow material={WOOD_DARK}>
        <cylinderGeometry args={[0.045, 0.07, 1.0, 5]} />
      </mesh>
      <mesh position={[-0.28, 2.35, 0.05]} rotation={[0.2, 0, 0.7]} castShadow material={WOOD_DARK}>
        <cylinderGeometry args={[0.04, 0.06, 0.85, 5]} />
      </mesh>
    </group>
  )
}

function LogPile({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0, z]}>
      {[
        [0, 0.3, -0.56],
        [0, 0.3, 0],
        [0, 0.3, 0.56],
        [0, 0.73, -0.28],
        [0, 0.73, 0.28],
      ].map(([px, py, pz], index) => (
        <mesh key={index} position={[px, py, pz]} rotation={[0, 0, Math.PI / 2]} castShadow material={WOOD}>
          <cylinderGeometry args={[0.29, 0.29, 2.4, 7]} />
        </mesh>
      ))}
    </group>
  )
}

function Sawhorse({ x, z, yaw }: { x: number; z: number; yaw: number }) {
  return (
    <group position={[x, 0, z]} rotation={[0, yaw, 0]}>
      <mesh position={[0, 0.5, 0]} rotation={[0, 0, 0.5]} castShadow material={WOOD}>
        <boxGeometry args={[0.1, 1.05, 0.7]} />
      </mesh>
      <mesh position={[0, 0.5, 0]} rotation={[0, 0, -0.5]} castShadow material={WOOD}>
        <boxGeometry args={[0.1, 1.05, 0.7]} />
      </mesh>
      <mesh position={[0, 0.92, 0]} castShadow material={WOOD_DARK}>
        <boxGeometry args={[0.14, 0.12, 1.3]} />
      </mesh>
    </group>
  )
}

function Shrine({ x, z, yaw, windowMaterial }: { x: number; z: number; yaw: number; windowMaterial: THREE.Material }) {
  return (
    <group position={[x, 0, z]} rotation={[0, yaw, 0]}>
      <mesh position={[0, 0.13, 0]} receiveShadow material={STONE_DARK}>
        <boxGeometry args={[1.7, 0.26, 1.25]} />
      </mesh>
      <mesh position={[0, 0.62, 0]} castShadow material={STONE}>
        <boxGeometry args={[1.2, 0.7, 0.9]} />
      </mesh>
      {[-0.44, 0.44].map((px) => (
        <mesh key={px} position={[px, 1.6, 0]} castShadow material={STONE}>
          <boxGeometry args={[0.16, 1.4, 0.16]} />
        </mesh>
      ))}
      <mesh position={[0, 2.36, 0]} castShadow material={STONE}>
        <boxGeometry args={[1.5, 0.14, 1.05]} />
      </mesh>
      {[-0.3, 0, 0.3].map((px) => (
        <mesh key={px} position={[px, 1.05, 0.3]} material={windowMaterial}>
          <sphereGeometry args={[0.06, 8, 6]} />
        </mesh>
      ))}
    </group>
  )
}

function Bench({ x, z, yaw }: { x: number; z: number; yaw: number }) {
  return (
    <group position={[x, 0, z]} rotation={[0, yaw, 0]}>
      {[-0.55, 0.55].map((px) => (
        <mesh key={px} position={[px, 0.22, 0]} castShadow material={WOOD_DARK}>
          <boxGeometry args={[0.12, 0.44, 0.4]} />
        </mesh>
      ))}
      <mesh position={[0, 0.47, 0]} castShadow material={WOOD}>
        <boxGeometry args={[1.45, 0.09, 0.42]} />
      </mesh>
    </group>
  )
}

function Pond({ pond, waterMaterial }: { pond: PondSpec; waterMaterial: THREE.Material }) {
  const stones = useMemo(
    () =>
      Array.from({ length: 9 }, (_, index) => {
        const angle = (index / 9) * Math.PI * 2 + 0.25
        return {
          x: pond.x + Math.sin(angle) * (pond.radius + 0.12),
          z: pond.z + Math.cos(angle) * (pond.radius + 0.12),
          scale: 0.8 + ((index * 37) % 5) * 0.09,
        }
      }),
    [pond],
  )
  const reeds = useMemo(
    () =>
      Array.from({ length: 6 }, (_, index) => {
        const angle = 0.6 + (index / 6) * Math.PI * 1.3
        return {
          x: pond.x + Math.sin(angle) * (pond.radius - 0.35),
          z: pond.z + Math.cos(angle) * (pond.radius - 0.35),
          height: 0.75 + ((index * 23) % 4) * 0.14,
        }
      }),
    [pond],
  )
  return (
    <group>
      <mesh position={[pond.x, 0.02, pond.z]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow material={waterMaterial}>
        <circleGeometry args={[pond.radius, 32]} />
      </mesh>
      {stones.map((stone, index) => (
        <mesh key={index} position={[stone.x, 0.16, stone.z]} scale={stone.scale} castShadow material={STONE_DARK}>
          <dodecahedronGeometry args={[0.26, 0]} />
        </mesh>
      ))}
      {reeds.map((reed, index) => (
        <mesh key={index} position={[reed.x, reed.height / 2, reed.z]} castShadow material={LEAF_DARK}>
          <cylinderGeometry args={[0.025, 0.035, reed.height, 5]} />
        </mesh>
      ))}
      <group position={[pond.jetty.x, 0, pond.jetty.z]} rotation={[0, pond.jetty.yaw, 0]}>
        {[-0.34, 0, 0.34].map((px) => (
          <mesh key={px} position={[px, 0.18, 0]} receiveShadow castShadow material={WOOD}>
            <boxGeometry args={[0.32, 0.08, 2.0]} />
          </mesh>
        ))}
        {[-0.34, 0.34].map((px) => (
          <mesh key={px} position={[px, 0.32, 0.75]} castShadow material={WOOD_DARK}>
            <boxGeometry args={[0.1, 0.75, 0.1]} />
          </mesh>
        ))}
      </group>
      <group position={[pond.boat.x, 0, pond.boat.z]} rotation={[0, pond.boat.yaw, 0]}>
        <mesh position={[0, 0.22, 0]} castShadow material={WOOD}>
          <boxGeometry args={[0.85, 0.34, 2.0]} />
        </mesh>
        <mesh position={[0, 0.38, 0]} material={WOOD_DARK}>
          <boxGeometry args={[0.62, 0.1, 1.7]} />
        </mesh>
        <mesh position={[0, 0.42, -0.25]} castShadow material={WOOD}>
          <boxGeometry args={[0.66, 0.08, 0.3]} />
        </mesh>
      </group>
    </group>
  )
}

function Forge({ spec, windowMaterial }: { spec: ForgeSpec; windowMaterial: THREE.Material }) {
  return (
    <group>
      <LeanTo x={spec.shed.x} z={spec.shed.z} yaw={spec.shed.yaw} />
      <group position={[spec.fire.x, 0, spec.fire.z]}>
        <mesh position={[0, 0.35, 0]} castShadow material={STONE_DARK}>
          <boxGeometry args={[1.5, 0.7, 1.1]} />
        </mesh>
        <mesh position={[0, 0.82, 0]} material={windowMaterial}>
          <boxGeometry args={[0.9, 0.32, 0.7]} />
        </mesh>
      </group>
      <group position={[spec.anvil.x, 0, spec.anvil.z]}>
        <mesh position={[0, 0.28, 0]} castShadow material={WOOD}>
          <cylinderGeometry args={[0.22, 0.28, 0.56, 7]} />
        </mesh>
        <mesh position={[0, 0.63, 0]} castShadow material={STONE_DARK}>
          <boxGeometry args={[0.85, 0.22, 0.3]} />
        </mesh>
        <mesh position={[0.53, 0.63, 0]} rotation={[0, 0, -Math.PI / 2]} castShadow material={STONE_DARK}>
          <coneGeometry args={[0.13, 0.34, 6]} />
        </mesh>
      </group>
      <group position={[spec.cart.x, 0, spec.cart.z]} rotation={[0, spec.cart.yaw, 0]}>
        <mesh position={[0, 0.62, 0]} castShadow material={WOOD}>
          <boxGeometry args={[2.0, 0.12, 1.0]} />
        </mesh>
        {[-0.52, 0.52].map((pz) => (
          <mesh key={pz} position={[-0.25, 0.42, pz]} rotation={[Math.PI / 2, 0, 0]} castShadow material={WOOD_DARK}>
            <cylinderGeometry args={[0.42, 0.42, 0.1, 10]} />
          </mesh>
        ))}
        {[-0.28, 0.28].map((pz) => (
          <mesh key={pz} position={[1.25, 0.55, pz]} castShadow material={WOOD_DARK}>
            <boxGeometry args={[1.1, 0.08, 0.1]} />
          </mesh>
        ))}
      </group>
      {spec.barrels.map((barrel, index) => (
        <Barrel key={index} x={barrel.x} z={barrel.z} />
      ))}
    </group>
  )
}

function Lantern({
  x,
  z,
  bulbMaterial,
  glow = true,
}: {
  x: number
  z: number
  bulbMaterial: THREE.Material
  glow?: boolean
}) {
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 1.15, 0]} castShadow material={WOOD_DARK}>
        <cylinderGeometry args={[0.055, 0.08, 2.3, 6]} />
      </mesh>
      <mesh position={[0, 2.36, 0]} material={bulbMaterial}>
        <sphereGeometry args={[0.15, 10, 8]} />
      </mesh>
      <mesh position={[0, 2.54, 0]} material={WOOD_DARK}>
        <coneGeometry args={[0.17, 0.16, 6]} />
      </mesh>
      {glow && (
        <pointLight
          position={[0, 2.2, 0]}
          color="#ffb066"
          intensity={14}
          distance={19}
          decay={1.8}
          castShadow={false}
        />
      )}
    </group>
  )
}

function Conifer({ x, z, scale }: { x: number; z: number; scale: number }) {
  return (
    <group position={[x, 0, z]} scale={scale}>
      <mesh position={[0, 0.9, 0]} castShadow material={WOOD_DARK}>
        <cylinderGeometry args={[0.16, 0.24, 1.8, 6]} />
      </mesh>
      <mesh position={[0, 2.6, 0]} castShadow material={LEAF_DARK}>
        <coneGeometry args={[1.5, 3.1, 7]} />
      </mesh>
      <mesh position={[0, 4.2, 0]} castShadow material={LEAF}>
        <coneGeometry args={[0.95, 2.4, 7]} />
      </mesh>
    </group>
  )
}

function Cottage({
  x,
  z,
  yaw,
  windowMaterial,
  scale = 1,
}: {
  x: number
  z: number
  yaw: number
  windowMaterial: THREE.Material
  scale?: number
}) {
  return (
    <group position={[x, 0, z]} rotation={[0, yaw, 0]} scale={scale}>
      <mesh position={[0, 0.22, 0]} castShadow receiveShadow material={STONE_DARK}>
        <boxGeometry args={[3.5, 0.44, 2.9]} />
      </mesh>
      <mesh position={[0, 1.3, 0]} castShadow receiveShadow material={PLASTER}>
        <boxGeometry args={[3.2, 2.2, 2.6]} />
      </mesh>
      {[-1.48, 1.48].flatMap((px) =>
        [-1.18, 1.18].map((pz) => (
          <mesh key={`${px}:${pz}`} position={[px, 1.3, pz]} material={WOOD_DARK}>
            <boxGeometry args={[0.14, 2.2, 0.14]} />
          </mesh>
        )),
      )}
      <mesh position={[0, 2.55, 0.72]} rotation={[0.62, 0, 0]} castShadow material={THATCH}>
        <boxGeometry args={[3.6, 0.12, 2.2]} />
      </mesh>
      <mesh position={[0, 2.55, -0.72]} rotation={[-0.62, 0, 0]} castShadow material={THATCH}>
        <boxGeometry args={[3.6, 0.12, 2.2]} />
      </mesh>
      <mesh position={[0, 3.22, 0]} material={WOOD_DARK}>
        <boxGeometry args={[3.7, 0.1, 0.14]} />
      </mesh>
      <mesh position={[-1.02, 3.1, -0.55]} castShadow material={STONE}>
        <boxGeometry args={[0.44, 1.5, 0.44]} />
      </mesh>
      <mesh position={[0.92, 1.35, 1.33]} material={windowMaterial}>
        <planeGeometry args={[0.5, 0.5]} />
      </mesh>
      {[-1.31, 1.31].map((px) => (
        <mesh key={`shutter-${px}`} position={[px, 1.35, 1.34]} material={WOOD_DARK}>
          <boxGeometry args={[0.18, 0.54, 0.06]} />
        </mesh>
      ))}
      <mesh position={[-1.65, 1.35, 0]} rotation={[0, Math.PI / 2, 0]} material={windowMaterial}>
        <planeGeometry args={[0.46, 0.44]} />
      </mesh>
      <mesh position={[-0.35, 0.88, 1.32]} material={WOOD_DARK}>
        <boxGeometry args={[0.85, 1.34, 0.09]} />
      </mesh>
      <mesh position={[-0.35, 1.62, 1.32]} material={WOOD}>
        <boxGeometry args={[1.0, 0.14, 0.1]} />
      </mesh>
      <mesh position={[-0.78, 1.95, 1.55]} material={WOOD_DARK}>
        <boxGeometry args={[0.09, 0.66, 0.09]} />
      </mesh>
      <mesh position={[0.08, 1.95, 1.55]} material={WOOD_DARK}>
        <boxGeometry args={[0.09, 0.66, 0.09]} />
      </mesh>
      <mesh position={[-0.35, 2.26, 1.58]} rotation={[0.18, 0, 0]} castShadow material={THATCH}>
        <boxGeometry args={[1.35, 0.09, 0.68]} />
      </mesh>
      <mesh position={[0.95, 1.03, 1.4]} material={WOOD}>
        <boxGeometry args={[0.7, 0.16, 0.2]} />
      </mesh>
      {[-0.2, 0, 0.2].map((offset) => (
        <mesh key={`flower-${offset}`} position={[0.95 + offset, 1.15, 1.42]} material={LEAF}>
          <dodecahedronGeometry args={[0.1, 0]} />
        </mesh>
      ))}
      {[0.22, 0.42, 0.62].map((height, index) => (
        <mesh
          key={`log-${height}`}
          position={[-2.0, height, 0.55 + index * 0.02]}
          rotation={[0, 0.12, Math.PI / 2]}
          castShadow
          material={WOOD_DARK}
        >
          <cylinderGeometry args={[0.13, 0.13, 0.9, 6]} />
        </mesh>
      ))}
    </group>
  )
}

function Haystack({ x, z, scale = 1 }: { x: number; z: number; scale?: number }) {
  return (
    <group position={[x, 0, z]} scale={scale}>
      <mesh position={[0, 0.5, 0]} castShadow receiveShadow material={HAY}>
        <cylinderGeometry args={[1.05, 1.15, 1.0, 9]} />
      </mesh>
      <mesh position={[0, 1.55, 0]} castShadow material={HAY}>
        <coneGeometry args={[1.08, 1.3, 9]} />
      </mesh>
      <mesh position={[0, 2.25, 0]} material={WOOD_DARK}>
        <cylinderGeometry args={[0.04, 0.05, 0.5, 4]} />
      </mesh>
    </group>
  )
}

function WildWell({ x, z, scale = 1 }: { x: number; z: number; scale?: number }) {
  return (
    <group position={[x, 0, z]} scale={scale}>
      <mesh position={[0, 0.42, 0]} castShadow receiveShadow material={STONE}>
        <cylinderGeometry args={[1.15, 1.25, 0.85, 12]} />
      </mesh>
      <mesh position={[0, 0.86, 0]} rotation={[-Math.PI / 2, 0, 0]} material={WATER}>
        <circleGeometry args={[0.92, 16]} />
      </mesh>
      {[-0.92, 0.92].map((px) => (
        <mesh key={px} position={[px, 1.45, 0]} castShadow material={WOOD_DARK}>
          <boxGeometry args={[0.14, 2.0, 0.14]} />
        </mesh>
      ))}
      <mesh position={[0, 2.45, 0]} rotation={[0.62, 0, 0]} castShadow material={THATCH}>
        <boxGeometry args={[2.4, 0.1, 1.15]} />
      </mesh>
      <mesh position={[0, 2.45, 0]} rotation={[-0.62, 0, 0]} castShadow material={THATCH}>
        <boxGeometry args={[2.4, 0.1, 1.15]} />
      </mesh>
      <mesh position={[0, 1.9, 0]} material={WOOD}>
        <cylinderGeometry args={[0.06, 0.06, 1.8, 6]} />
      </mesh>
      <mesh position={[0.15, 1.3, 0]} material={WOOD}>
        <boxGeometry args={[0.26, 0.22, 0.22]} />
      </mesh>
    </group>
  )
}

type Placement = {
  x: number
  z: number
  rotY: number
  scale: number
  squash?: number
  shade?: number
}

function instances(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  placements: Placement[],
) {
  const mesh = new THREE.InstancedMesh(geometry, material, placements.length)
  const matrix = new THREE.Matrix4()
  const quaternion = new THREE.Quaternion()
  const position = new THREE.Vector3()
  const scale = new THREE.Vector3()
  const axisY = new THREE.Vector3(0, 1, 0)
  const color = new THREE.Color()
  placements.forEach((placement, index) => {
    quaternion.setFromAxisAngle(axisY, placement.rotY)
    matrix.compose(
      position.set(placement.x, 0, placement.z),
      quaternion,
      scale.set(placement.scale, placement.scale * (placement.squash ?? 1), placement.scale),
    )
    mesh.setMatrixAt(index, matrix)
    color.setScalar(placement.shade ?? 1)
    mesh.setColorAt(index, color)
  })
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  mesh.frustumCulled = false
  return mesh
}

// Farmland, roads, wildwoods and landmarks fill the ring between the
// palisade and the forest edge that closes the map at BOUNDARY_RADIUS.
function OuterWilds({
  layout,
  pathMaterial,
  windowMaterial,
}: {
  layout: DistrictLayout
  pathMaterial: THREE.Material
  windowMaterial: THREE.Material
}) {
  const scenery = useMemo(() => {
    const random = createRandom(layout.scatter.seed)
    const fields = layout.fields
    const lake = layout.lake
    const stoneCircle = layout.stoneCircle
    const angleDeg = (x: number, z: number) => {
      const deg = (Math.atan2(x, z) * 180) / Math.PI
      return (deg + 360) % 360
    }
    const nearGate = (x: number, z: number, margin: number, minRadius: number) => {
      if (Math.hypot(x, z) < minRadius) return false
      const deg = angleDeg(x, z)
      return GATE_ANGLES.some((gate) => Math.abs(((deg - gate + 540) % 360) - 180) < margin)
    }
    const nearField = (x: number, z: number, margin: number) =>
      fields.some((field) => {
        const dx = x - field.x
        const dz = z - field.z
        const cos = Math.cos(field.yaw)
        const sin = Math.sin(field.yaw)
        const localX = dx * cos - dz * sin
        const localZ = dx * sin + dz * cos
        return (
          Math.abs(localX) < field.width / 2 + margin &&
          Math.abs(localZ) < field.depth / 2 + margin
        )
      })
    const nearLandmark = (x: number, z: number, margin: number) =>
      (lake ? Math.hypot(x - lake.x, z - lake.z) < lake.radius + margin : false) ||
      (stoneCircle
        ? Math.hypot(x - stoneCircle.x, z - stoneCircle.z) < stoneCircle.radius + margin
        : false) ||
      layout.farms.some((farm) => Math.hypot(x - farm.x, z - farm.z) < 7 + margin) ||
      layout.wildHouses.some(
        (house) => Math.hypot(x - house.x, z - house.z) < 4.6 * (house.scale ?? 1) + margin,
      ) ||
      layout.wildSheds.some((shed) => Math.hypot(x - shed.x, z - shed.z) < 4 + margin) ||
      layout.wildWells.some((well) => Math.hypot(x - well.x, z - well.z) < 2.4 + margin) ||
      layout.haystacks.some((stack) => Math.hypot(x - stack.x, z - stack.z) < 2 + margin) ||
      layout.kitHouses.some((house) => Math.hypot(x - house.x, z - house.z) < 8 * house.scale + margin) ||
      layout.kitProps.some((prop) => Math.hypot(x - prop.x, z - prop.z) < 3 + margin) ||
      layout.tombstones.some((stone) => Math.hypot(x - stone.x, z - stone.z) < 1.5 + margin)
    const scatter = (
      count: number,
      inner: number,
      outer: number,
      accept: (x: number, z: number) => boolean,
      scaleMin: number,
      scaleMax: number,
    ) => {
      const placements: Placement[] = []
      let guard = 0
      while (placements.length < count && guard < count * 40) {
        guard += 1
        const angle = random() * Math.PI * 2
        const radius = inner + random() * (outer - inner)
        const x = Math.sin(angle) * radius
        const z = Math.cos(angle) * radius
        if (!accept(x, z)) continue
        placements.push({
          x,
          z,
          rotY: random() * Math.PI * 2,
          scale: scaleMin + random() * (scaleMax - scaleMin),
          shade: 0.86 + random() * 0.2,
        })
      }
      return placements
    }

    const broadleaf = scatter(
      layout.scatter.broadleaf,
      42,
      106,
      (x, z) => !nearGate(x, z, 6, 40) && !nearField(x, z, 1.6) && !nearLandmark(x, z, 2),
      0.9,
      1.8,
    )
    const rocks = scatter(
      layout.scatter.rocks,
      40,
      110,
      (x, z) => !nearGate(x, z, 4, 40) && !nearField(x, z, 1) && !nearLandmark(x, z, 1),
      0.45,
      1.6,
    )
    const shore: Placement[] = lake
      ? Array.from({ length: 10 }, (_, index) => {
          const angle = (index / 10) * Math.PI * 2 + 0.3
          return {
            x: lake.x + Math.sin(angle) * (lake.radius + 0.5),
            z: lake.z + Math.cos(angle) * (lake.radius + 0.5),
            rotY: random() * Math.PI * 2,
            scale: 0.5 + random() * 0.8,
            shade: 0.85 + random() * 0.2,
          }
        })
      : []

    const hedge: Placement[] = []
    for (let index = 0; index < layout.scatter.hedge; index += 1) {
      const angle = (index / layout.scatter.hedge) * Math.PI * 2 + (random() - 0.5) * 0.02
      const deg = ((angle * 180) / Math.PI) % 360
      const blocked = GATE_ANGLES.some(
        (gate) => Math.abs(((deg - gate + 540) % 360) - 180) < 4.2,
      )
      if (blocked) continue
      const radius = BOUNDARY_RADIUS + layout.scatter.hedgeRadius + (random() - 0.5) * 1.0
      hedge.push({
        x: Math.sin(angle) * radius,
        z: Math.cos(angle) * radius,
        rotY: random() * Math.PI * 2,
        scale: 0.8 + random() * 0.5,
        squash: 0.55,
        shade: 0.8 + random() * 0.25,
      })
    }

    const conifers: Placement[] = []
    for (const band of layout.scatter.coniferBands) {
      for (let index = 0; index < band.count; index += 1) {
        const angle = random() * Math.PI * 2
        const radius = band.inner + random() * (band.outer - band.inner)
        const x = Math.sin(angle) * radius
        const z = Math.cos(angle) * radius
        if (band.corridor && nearGate(x, z, 2.4, 122)) continue
        conifers.push({
          x,
          z,
          rotY: random() * Math.PI * 2,
          scale: band.min + random() * (band.max - band.min),
          shade: 0.82 + random() * 0.26,
        })
      }
    }

    const crops: Placement[] = []
    for (const field of fields) {
      for (let row = 0; row < 9; row += 1) {
        const localX = -4.8 + row * 1.2
        crops.push({
          x: field.x + Math.cos(field.yaw) * localX,
          z: field.z - Math.sin(field.yaw) * localX,
          rotY: field.yaw,
          scale: 1,
          shade: 0.9 + random() * 0.18,
        })
      }
    }

    const coniferParts = {
      trunk: new THREE.CylinderGeometry(0.16, 0.26, 2.2, 5),
      lower: new THREE.ConeGeometry(1.75, 3.6, 7),
      upper: new THREE.ConeGeometry(1.05, 2.9, 7),
    }
    coniferParts.trunk.translate(0, 1.1, 0)
    coniferParts.lower.translate(0, 3.4, 0)
    coniferParts.upper.translate(0, 5.5, 0)

    const broadleafParts = {
      trunk: new THREE.CylinderGeometry(0.18, 0.3, 3.2, 6),
      crown: new THREE.IcosahedronGeometry(1, 1),
      crownTop: new THREE.IcosahedronGeometry(1, 1),
    }
    broadleafParts.trunk.translate(0, 1.6, 0)
    broadleafParts.crown.scale(2.2, 1.7, 2.2).translate(0, 4.6, 0)
    broadleafParts.crownTop.scale(1.4, 1.1, 1.4).translate(0.8, 5.7, 0.2)

    const rockGeometry = new THREE.DodecahedronGeometry(1, 0)
    rockGeometry.translate(0, 0.55, 0)
    const hedgeGeometry = new THREE.DodecahedronGeometry(1, 0)
    hedgeGeometry.translate(0, 0.6, 0)
    const cropGeometry = new THREE.BoxGeometry(0.5, 0.18, 9.2)
    cropGeometry.translate(0, 0.09, 0)

    return {
      coniferTrunks: instances(coniferParts.trunk, WOOD_DARK, conifers),
      coniferLower: instances(coniferParts.lower, LEAF_DARK, conifers),
      coniferUpper: instances(coniferParts.upper, LEAF, conifers),
      broadleafTrunks: instances(broadleafParts.trunk, WOOD, broadleaf),
      broadleafCrowns: instances(broadleafParts.crown, LEAF_DARK, broadleaf),
      broadleafTops: instances(broadleafParts.crownTop, LEAF, broadleaf),
      rocks: instances(rockGeometry, STONE_DARK, [...rocks, ...shore]),
      hedge: instances(hedgeGeometry, LEAF_DARK, hedge),
      crops: instances(cropGeometry, CROP, crops),
    }
  }, [layout])

  return (
    <group>
      {GATE_ANGLES.map((gate) => (
        <group key={`wild-road-${gate}`} rotation={[0, gate * DEG, 0]}>
          <mesh
            position={[0, 0.01, (GATE_PATH.outer + layout.wildRoadEnd) / 2]}
            rotation={[-Math.PI / 2, 0, 0]}
            receiveShadow
            material={pathMaterial}
          >
            <planeGeometry args={[2.8, layout.wildRoadEnd - GATE_PATH.outer]} />
          </mesh>
        </group>
      ))}
      <mesh
        position={[0, 0.016, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        material={pathMaterial}
      >
        <ringGeometry args={[60.6, 63.4, 128]} />
      </mesh>

      {layout.fields.map((field, index) => (
        <group
          key={`field-${index}`}
          position={[field.x, 0.008, field.z]}
          rotation={[0, field.yaw, 0]}
        >
          <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow material={SOIL}>
            <planeGeometry args={[field.width, field.depth]} />
          </mesh>
        </group>
      ))}
      <primitive object={scenery.crops} />
      {layout.farms.map((farm, index) => (
        <Cottage
          key={`farm-${index}`}
          x={farm.x}
          z={farm.z}
          yaw={farm.yaw}
          windowMaterial={windowMaterial}
        />
      ))}
      {layout.wildHouses.map((house, index) => (
        <Cottage
          key={`wild-house-${index}`}
          x={house.x}
          z={house.z}
          yaw={house.yaw}
          scale={house.scale}
          windowMaterial={windowMaterial}
        />
      ))}
      {layout.wildFences.map((fence, index) => (
        <Fence key={`wild-fence-${index}`} spec={fence} />
      ))}
      {layout.wildSheds.map((shed, index) => (
        <LeanTo key={`wild-shed-${index}`} x={shed.x} z={shed.z} yaw={shed.yaw} />
      ))}
      {layout.haystacks.map((stack, index) => (
        <Haystack key={`hay-${index}`} x={stack.x} z={stack.z} scale={stack.scale} />
      ))}
      {layout.wildWells.map((well, index) => (
        <WildWell key={`wild-well-${index}`} x={well.x} z={well.z} scale={well.scale} />
      ))}
      {layout.kitHouses.map((house, index) => (
        <KitHouse key={`kit-house-${index}`} spec={house} />
      ))}
      {layout.kitProps.map((prop, index) => (
        <KitProp key={`kit-prop-${index}`} spec={prop} />
      ))}

      {layout.lake && (
        <mesh
          position={[layout.lake.x, 0.03, layout.lake.z]}
          rotation={[-Math.PI / 2, 0, 0]}
          receiveShadow
          material={waterFor(layout.lake.kind)}
        >
          <circleGeometry args={[layout.lake.radius, 40]} />
        </mesh>
      )}
      {layout.stones.map((stone, index) => (
        <mesh
          key={`stone-${index}`}
          position={[stone.x, stone.height / 2 - 0.2, stone.z]}
          rotation={[stone.tilt, stone.yaw, stone.tilt * 0.6]}
          castShadow
          material={index % 2 === 0 ? STONE : STONE_DARK}
        >
          <boxGeometry args={[1.0, stone.height, 0.8]} />
        </mesh>
      ))}

      <primitive object={scenery.broadleafTrunks} />
      <primitive object={scenery.broadleafCrowns} />
      <primitive object={scenery.broadleafTops} />
      <primitive object={scenery.rocks} />
      <primitive object={scenery.hedge} />
      <primitive object={scenery.coniferTrunks} />
      <primitive object={scenery.coniferLower} />
      <primitive object={scenery.coniferUpper} />
    </group>
  )
}


const HILL_GEO = new THREE.SphereGeometry(1, 14, 9)
const MOUNTAIN_GEO = new THREE.ConeGeometry(1, 1, 6, 1)

// Distant hills and peaks keep the horizon closed: with the fog they fade
// into the sky instead of showing an empty plane edge.
function Backdrop() {
  const { hills, mountains } = useMemo(() => {
    const random = createRandom(417)
    const hills = Array.from({ length: 14 }, (_, index) => {
      const angle = (index / 14) * Math.PI * 2 + (random() - 0.5) * 0.16
      const radius = 200 + random() * 50
      const sx = 50 + random() * 40
      const sy = 16 + random() * 17
      const sz = sx * (0.72 + random() * 0.5)
      return {
        x: Math.sin(angle) * radius,
        z: Math.cos(angle) * radius,
        sx,
        sy,
        sz,
        y: -sy * 0.34,
        rotY: random() * Math.PI,
      }
    })
    const mountains = Array.from({ length: 16 }, (_, index) => {
      const angle = (index / 16) * Math.PI * 2 + (random() - 0.5) * 0.12
      const radius = 300 + random() * 50
      const height = 85 + random() * 50
      const width = 65 + random() * 35
      return {
        x: Math.sin(angle) * radius,
        z: Math.cos(angle) * radius,
        height,
        width,
        rotY: random() * Math.PI * 2,
        far: index % 3 === 0,
      }
    })
    return { hills, mountains }
  }, [])

  return (
    <group>
      {hills.map((hill, index) => (
        <mesh
          key={`hill-${index}`}
          geometry={HILL_GEO}
          material={HILL}
          position={[hill.x, hill.y, hill.z]}
          rotation={[0, hill.rotY, 0]}
          scale={[hill.sx, hill.sy, hill.sz]}
        />
      ))}
      {mountains.map((mountain, index) => (
        <mesh
          key={`peak-${index}`}
          geometry={MOUNTAIN_GEO}
          material={mountain.far ? MOUNTAIN_FAR : MOUNTAIN}
          position={[mountain.x, mountain.height / 2 - 10, mountain.z]}
          rotation={[0, mountain.rotY, 0]}
          scale={[mountain.width, mountain.height, mountain.width]}
        />
      ))}
    </group>
  )
}

export function OuterDistrict({
  pathMaterial,
  bulbMaterial,
  windowMaterial,
  mapKey,
}: {
  pathMaterial: THREE.Material
  bulbMaterial: THREE.Material
  windowMaterial: THREE.Material
  mapKey: MapKey
}) {
  const layout = useMemo(() => createDistrict(mapKey), [mapKey])

  return (
    <group>
      <mesh position={[0, 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow material={pathMaterial}>
        <ringGeometry args={[RING_LANE.inner, RING_LANE.outer, 96]} />
      </mesh>
      {GATE_ANGLES.map((gate) => (
        <group key={gate} rotation={[0, (gate * Math.PI) / 180, 0]}>
          <mesh
            position={[0, 0.015, (GATE_PATH.inner + GATE_PATH.outer) / 2]}
            rotation={[-Math.PI / 2, 0, 0]}
            receiveShadow
            material={pathMaterial}
          >
            <planeGeometry args={[GATE_PATH.width, GATE_PATH.outer - GATE_PATH.inner]} />
          </mesh>
        </group>
      ))}

      {layout.huts.map((hut, index) => (
        <Hut key={`hut-${index}`} spec={hut} windowMaterial={windowMaterial} />
      ))}
      {layout.backFences.map((fence, index) => (
        <Fence key={`back-${index}`} spec={fence} />
      ))}
      {layout.dividerFences.map((fence, index) => (
        <Fence key={`divider-${index}`} spec={fence} />
      ))}
      {layout.alleyFences.map((fence, index) => (
        <Fence key={`alley-fence-${index}`} spec={fence} />
      ))}
      {layout.alleyCrates.map((crate, index) => (
        <Crate key={`alley-crate-${index}`} x={crate.x} z={crate.z} />
      ))}
      {layout.alleyBarrels.map((barrel, index) => (
        <Barrel key={`alley-barrel-${index}`} x={barrel.x} z={barrel.z} />
      ))}
      {layout.alleys.map((alley, index) => {
        const angle = (alley.angle * Math.PI) / 180
        const point = districtPolar(alley.angle, 30.05)
        return (
          <group
            key={`alley-dressing-${index}`}
            position={[point.x, 0, point.z]}
            rotation={[0, angle, 0]}
          >
            <mesh position={[0, 1.68, 0]} rotation={[0, 0, Math.PI / 2]} material={WOOD_DARK}>
              <cylinderGeometry args={[0.02, 0.02, 1.7, 5]} />
            </mesh>
            <mesh position={[-0.28, 1.42, 0]} material={CLOTH[2]}>
              <planeGeometry args={[0.5, 0.55]} />
            </mesh>
            <mesh position={[0.32, 1.47, 0]} material={CLOTH[0]}>
              <planeGeometry args={[0.36, 0.4]} />
            </mesh>
          </group>
        )
      })}
      {layout.secretPassages.map((passage) => {
        const point = districtPolar(passage.gate, DIVIDER_FENCE.radius)
        const angle = (passage.gate * Math.PI) / 180
        return (
          <group
            key={`secret-${passage.gate}`}
            position={[point.x, 0, point.z]}
            rotation={[0, angle, 0]}
          >
            <mesh position={[-0.4, 0.09, 0.16]} rotation={[0.08, 0.6, 0.32]} material={WOOD_DARK}>
              <boxGeometry args={[1.05, 0.06, 0.18]} />
            </mesh>
            <mesh position={[0.3, 0.06, -0.22]} rotation={[0.05, -0.75, 0.18]} material={WOOD}>
              <boxGeometry args={[0.85, 0.05, 0.15]} />
            </mesh>
          </group>
        )
      })}

      {layout.stalls.map((stall, index) => (
        <Stall key={`stall-${index}`} x={stall.x} z={stall.z} yaw={stall.yaw} cloth={stall.cloth} />
      ))}
      {layout.marketCrates.map((crate, index) => (
        <Crate key={`crate-${index}`} x={crate.x} z={crate.z} />
      ))}
      {layout.marketBarrels.map((barrel, index) => (
        <Barrel key={`market-barrel-${index}`} x={barrel.x} z={barrel.z} />
      ))}

      <TombstoneField stones={layout.tombstones} />
      {layout.deadTrees.map((tree, index) => (
        <DeadTree key={`dead-tree-${index}`} x={tree.x} z={tree.z} />
      ))}

      <LeanTo x={layout.lumber.shed.x} z={layout.lumber.shed.z} yaw={layout.lumber.shed.yaw} />
      <LogPile x={layout.lumber.logs.x} z={layout.lumber.logs.z} />
      <Sawhorse
        x={layout.lumber.sawhorse.x}
        z={layout.lumber.sawhorse.z}
        yaw={Math.atan2(layout.lumber.sawhorse.x, layout.lumber.sawhorse.z)}
      />

      <Shrine
        x={layout.shrine.x}
        z={layout.shrine.z}
        yaw={layout.shrine.yaw}
        windowMaterial={windowMaterial}
      />
      <Bench x={layout.shrine.bench.x} z={layout.shrine.bench.z} yaw={layout.shrine.bench.yaw} />
      {layout.shrine.bushes.map((bush, index) => (
        <mesh key={`shrine-bush-${index}`} position={[bush.x, 0.42, bush.z]} castShadow material={LEAF}>
          <dodecahedronGeometry args={[0.55 + index * 0.12, 0]} />
        </mesh>
      ))}

      <Pond pond={layout.pond} waterMaterial={waterFor(layout.pond.kind)} />
      <Forge spec={layout.forge} windowMaterial={windowMaterial} />

      {layout.outeLanterns.map((lantern, index) => (
        <Lantern key={`lantern-${index}`} x={lantern.x} z={lantern.z} bulbMaterial={bulbMaterial} />
      ))}
      {WILD_ROAD_LANTERNS.map((lantern, index) => (
        <Lantern
          key={`wild-lantern-${index}`}
          x={lantern.x}
          z={lantern.z}
          bulbMaterial={bulbMaterial}
          glow={index % 3 === 1}
        />
      ))}
      {layout.trees.map((tree, index) => (
        <Conifer key={`tree-${index}`} x={tree.x} z={tree.z} scale={tree.scale} />
      ))}
      {layout.cottages.map((cottage, index) => (
        <Cottage
          key={`cottage-${index}`}
          x={cottage.x}
          z={cottage.z}
          yaw={cottage.yaw}
          windowMaterial={windowMaterial}
        />
      ))}
      {layout.bushes.map((bush, index) => (
        <mesh key={`bush-${index}`} position={[bush.x, 0.4, bush.z]} scale={0.9 + (index % 3) * 0.2} castShadow material={LEAF}>
          <dodecahedronGeometry args={[0.6, 0]} />
        </mesh>
      ))}

      <OuterWilds layout={layout} pathMaterial={pathMaterial} windowMaterial={windowMaterial} />
      <Backdrop />
    </group>
  )
}
