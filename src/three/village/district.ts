const DEG = Math.PI / 180

export type DistrictObb = { x: number; z: number; yaw: number; halfX: number; halfZ: number }
export type DistrictCircle = { x: number; z: number; radius: number }

export function districtPolar(angleDeg: number, radius: number) {
  const angle = angleDeg * DEG
  return { x: Math.sin(angle) * radius, z: Math.cos(angle) * radius }
}

// The six radial roads and gates sit every 60 degrees; the six kit buildings
// sit halfway between them, so the outer courtyards slot into the same grid.
export const GATE_ANGLES = [0, 60, 120, 180, 240, 300]
export const GATE_RAD = GATE_ANGLES.map((angle) => angle * DEG)

export const PALISADE = { radius: 23.7, gateHalfAngle: 4.5 * DEG, thickness: 0.6 }

export const RING_LANE = { inner: 26.2, outer: 29.0 }
export const GATE_PATH = { inner: 23.9, outer: 29.3, width: 2.5 }
export const HUT_RADIUS = 30.3
export const BACK_FENCE_RADIUS = 32.2
export const DIVIDER_FENCE = { radius: 30.8, length: 3.4 }
export const OUTER_LANTERN_RADIUS = 28.6

export const SECTORS = [
  { angle: 30, theme: 'market' },
  { angle: 90, theme: 'graveyard' },
  { angle: 150, theme: 'lumber' },
  { angle: 210, theme: 'shrine' },
  { angle: 270, theme: 'pond' },
  { angle: 330, theme: 'smithy' },
] as const

export type SectorTheme = (typeof SECTORS)[number]['theme']

// Three straight chords approximate each palisade arc between two gates so
// movement slides along the wall instead of sticking on a radial clamp.
export const PALISADE_WALLS: DistrictObb[] = SECTORS.flatMap((sector) =>
  [-17, 0, 17].map((offset) => {
    const angle = sector.angle + offset
    const halfSpan = 8.7 * DEG
    const point = districtPolar(angle, PALISADE.radius * Math.cos(halfSpan))
    return {
      ...point,
      yaw: angle * DEG,
      halfX: PALISADE.radius * Math.sin(halfSpan) + 0.5,
      halfZ: 0.35,
    }
  }),
)

export type HutSpec = {
  x: number
  z: number
  yaw: number
  wall: 'plaster' | 'timber'
  roof: 'thatch' | 'shingle'
  chimney: boolean
}

export const HUTS: HutSpec[] = SECTORS.map((sector, index) => {
  const angle = sector.angle + (sector.theme === 'pond' ? 16 : 13)
  const point = districtPolar(angle, HUT_RADIUS)
  return {
    ...point,
    yaw: angle * DEG + Math.PI,
    wall: index % 2 === 0 ? 'timber' : 'plaster',
    roof: index % 3 === 0 ? 'shingle' : 'thatch',
    chimney: index % 2 === 1,
  }
})

export type FenceSpec = { x: number; z: number; yaw: number; length: number }

export const BACK_FENCES: FenceSpec[] = SECTORS.map((sector) => ({
  ...districtPolar(sector.angle, BACK_FENCE_RADIUS),
  yaw: sector.angle * DEG,
  length: 11.6,
}))

// Two divider fences are broken in the middle, leaving a body-width squeeze
// between adjacent courtyards that the ring lane does not advertise.
export const SECRET_PASSAGES = [
  { gate: 60, width: 1.2 },
  { gate: 240, width: 1.2 },
]

export const DIVIDER_FENCES: FenceSpec[] = GATE_ANGLES.flatMap((gate) => {
  const passage = SECRET_PASSAGES.find((entry) => entry.gate === gate)
  if (!passage) {
    return [
      {
        ...districtPolar(gate, DIVIDER_FENCE.radius),
        yaw: gate * DEG - Math.PI / 2,
        length: DIVIDER_FENCE.length,
      },
    ]
  }
  const segment = (DIVIDER_FENCE.length - passage.width) / 2
  const offset = passage.width / 2 + segment / 2
  return [-1, 1].map((side) => ({
    ...districtPolar(gate, DIVIDER_FENCE.radius + side * offset),
    yaw: gate * DEG - Math.PI / 2,
    length: segment,
  }))
})

export type AlleySpec = { angle: number }

export const ALLEYS: AlleySpec[] = [{ angle: 35.2 }, { angle: 215.0 }]

const ALLEY_SPREAD = 1.9
const ALLEY_INNER = 29.2
const ALLEY_OUTER = 31.5

// Dead-end service alleys pinched between two radial fences and the back
// fence, entered only from the ring lane.
export const ALLEY_FENCES: FenceSpec[] = ALLEYS.flatMap((alley) => {
  const midRadius = (ALLEY_INNER + ALLEY_OUTER) / 2
  const sides = [-1, 1].map((side) => {
    const angle = alley.angle + side * ALLEY_SPREAD
    return {
      ...districtPolar(angle, midRadius),
      yaw: angle * DEG - Math.PI / 2,
      length: ALLEY_OUTER - ALLEY_INNER,
    }
  })
  const chord = 2 * ALLEY_OUTER * Math.sin(ALLEY_SPREAD * DEG)
  return [
    ...sides,
    {
      ...districtPolar(alley.angle, ALLEY_OUTER + 0.05),
      yaw: alley.angle * DEG,
      length: chord + 0.4,
    },
  ]
})

export const ALLEY_CRATES = ALLEYS.map((alley) => districtPolar(alley.angle + 0.8, 30.95))
export const ALLEY_BARRELS = ALLEYS.map((alley) => districtPolar(alley.angle - 0.9, 29.95))

export const OUTER_LANTERNS = SECTORS.map((sector) => districtPolar(sector.angle, OUTER_LANTERN_RADIUS))

export const STALLS = [
  { ...districtPolar(18, 30.5), yaw: 18 * DEG + Math.PI, cloth: 0 },
  { ...districtPolar(24, 31.4), yaw: 24 * DEG + Math.PI, cloth: 1 },
]
export const MARKET_CRATES = [districtPolar(21, 31.9), districtPolar(15.5, 30.9), districtPolar(26.5, 30.8)]
export const MARKET_BARRELS = [districtPolar(19.5, 29.9), districtPolar(26, 31.9)]

export const GRAVES = [
  ...[-17, -13, -9, -5].map((offset, index) => ({
    ...districtPolar(90 + offset, 31.7),
    yaw: (90 + offset) * DEG + (index % 3) * 0.12 - 0.12,
  })),
  ...[-15, -11, -7].map((offset, index) => ({
    ...districtPolar(90 + offset, 30.6),
    yaw: (90 + offset) * DEG + 0.1 - (index % 2) * 0.16,
  })),
]
export const DEAD_TREE = districtPolar(69, 30.8)

export const LUMBER = {
  shed: { ...districtPolar(136, 30.9), yaw: 136 * DEG + Math.PI },
  logs: districtPolar(142, 31.3),
  sawhorse: districtPolar(147.5, 30.2),
}

export const SHRINE = { ...districtPolar(201, 31.0), yaw: 201 * DEG + Math.PI }
export const SHRINE_BENCH = { ...districtPolar(194, 29.9), yaw: 194 * DEG + Math.PI / 2 }
export const SHRINE_BUSHES = [districtPolar(205, 30.3), districtPolar(198, 30.7)]

export const POND = { ...districtPolar(262, 30.7), radius: 2.6 }
export const POND_JETTY = { ...districtPolar(262, 29.15), yaw: 262 * DEG }
export const POND_BOAT = { ...districtPolar(263.6, 30.35), yaw: 262 * DEG + 1.15 }

export const FORGE = {
  shed: { ...districtPolar(316, 30.9), yaw: 316 * DEG + Math.PI },
  fire: districtPolar(316, 30.45),
  anvil: districtPolar(323.5, 30.2),
  cart: { ...districtPolar(312.5, 31.4), yaw: 312.5 * DEG + Math.PI / 2 + 0.3 },
  barrels: [districtPolar(320, 31.6), districtPolar(321.5, 31.1)],
}

export const TREES = [8, 40, 72, 104, 136, 168, 200, 232, 264, 296, 328].map((angle, index) => ({
  ...districtPolar(angle, 37 + (index % 3) * 2.4),
  scale: 0.92 + (index % 4) * 0.14,
}))
export const COTTAGES = [45, 135, 225, 315].map((angle) => ({
  ...districtPolar(angle, 38.5),
  yaw: angle * DEG + Math.PI,
}))
export const BUSHES = [12, 72, 132, 192, 252, 312].map((angle, index) =>
  districtPolar(angle + (index % 2) * 4, 33.9 + (index % 3) * 0.6),
)

// --- The wilds beyond the palisade (playable ring out to ~120m) ------------

export type CottageSpec = { x: number; z: number; yaw: number; scale?: number }

export const FARMS = [
  { ...districtPolar(46, 47), yaw: 46 * DEG + Math.PI },
  { ...districtPolar(106, 50), yaw: 106 * DEG + Math.PI },
  { ...districtPolar(226, 48), yaw: 226 * DEG + Math.PI },
]

// Outlying hamlets gathered along the six wild roads. Bigger farmsteads sit
// further out so the empty ring between village and forest feels inhabited.
export const WILD_HOUSES: CottageSpec[] = [
  // north road
  { ...districtPolar(352, 68), yaw: 352 * DEG + Math.PI, scale: 1.05 },
  { ...districtPolar(8, 68), yaw: 8 * DEG + Math.PI, scale: 1.0 },
  { ...districtPolar(4, 88), yaw: 4 * DEG + Math.PI, scale: 1.25 },
  // north-east road
  { ...districtPolar(50, 70), yaw: 50 * DEG + Math.PI, scale: 1.1 },
  { ...districtPolar(68, 68), yaw: 68 * DEG + Math.PI, scale: 1.0 },
  { ...districtPolar(64, 88), yaw: 64 * DEG + Math.PI, scale: 1.2 },
  // south-east road
  { ...districtPolar(110, 74), yaw: 110 * DEG + Math.PI, scale: 1.0 },
  { ...districtPolar(128, 72), yaw: 128 * DEG + Math.PI, scale: 1.1 },
  // south road
  { ...districtPolar(172, 66), yaw: 172 * DEG + Math.PI, scale: 1.0 },
  { ...districtPolar(188, 70), yaw: 188 * DEG + Math.PI, scale: 1.05 },
  { ...districtPolar(176, 86), yaw: 176 * DEG + Math.PI, scale: 1.25 },
  // south-west road
  { ...districtPolar(232, 70), yaw: 232 * DEG + Math.PI, scale: 1.0 },
  { ...districtPolar(248, 68), yaw: 248 * DEG + Math.PI, scale: 1.1 },
  { ...districtPolar(244, 86), yaw: 244 * DEG + Math.PI, scale: 1.2 },
  // west road
  { ...districtPolar(292, 64), yaw: 292 * DEG + Math.PI, scale: 1.0 },
  { ...districtPolar(304, 78), yaw: 304 * DEG + Math.PI, scale: 1.05 },
]

// Backyard fences close each hamlet pair without blocking the road side.
export const WILD_FENCES: FenceSpec[] = [
  { ...districtPolar(2, 72), yaw: 2 * DEG, length: 9 },
  { ...districtPolar(58, 74), yaw: 58 * DEG, length: 9 },
  { ...districtPolar(118, 77), yaw: 118 * DEG, length: 8 },
  { ...districtPolar(180, 74), yaw: 180 * DEG, length: 9 },
  { ...districtPolar(240, 74), yaw: 240 * DEG, length: 9 },
  { ...districtPolar(298, 70), yaw: 298 * DEG, length: 8 },
]

export const WILD_WELLS = [
  { ...districtPolar(350, 64.5), scale: 1 },
  { ...districtPolar(238, 64.5), scale: 0.9 },
]

export const HAYSTACKS = [
  { ...districtPolar(38, 61), scale: 1.1 },
  { ...districtPolar(52, 63), scale: 0.9 },
  { ...districtPolar(98, 63), scale: 1.0 },
  { ...districtPolar(112, 60), scale: 1.2 },
  { ...districtPolar(220, 62), scale: 1.0 },
  { ...districtPolar(232, 59), scale: 0.85 },
  { ...districtPolar(2, 80), scale: 1.15 },
  { ...districtPolar(178, 80), scale: 1.05 },
]

export const WILD_SHEDS = [
  { ...districtPolar(44, 61), yaw: 44 * DEG + Math.PI },
  { ...districtPolar(104, 64), yaw: 104 * DEG + Math.PI },
  { ...districtPolar(208, 58), yaw: 208 * DEG + Math.PI },
  { ...districtPolar(4, 81), yaw: 4 * DEG + Math.PI },
]

export const WILD_LAKE = { ...districtPolar(318, 68), radius: 13.5 }

export const STONE_CIRCLE = { ...districtPolar(150, 78), radius: 6.6 }
export const STONES = Array.from({ length: 7 }, (_, index) => {
  const angle = (index / 7) * Math.PI * 2
  return {
    x: STONE_CIRCLE.x + Math.sin(angle) * STONE_CIRCLE.radius,
    z: STONE_CIRCLE.z + Math.cos(angle) * STONE_CIRCLE.radius,
    height: 3.6 + ((index * 37) % 5) * 0.32,
    tilt: ((index % 3) - 1) * 0.07,
    yaw: angle * 2.1,
  }
})

export const DISTRICT_OBB: DistrictObb[] = [
  ...PALISADE_WALLS,
  ...HUTS.map((hut) => ({ x: hut.x, z: hut.z, yaw: hut.yaw, halfX: 2.55, halfZ: 2.05 })),
  ...BACK_FENCES.map((fence) => ({
    x: fence.x,
    z: fence.z,
    yaw: fence.yaw,
    halfX: fence.length / 2 + 0.15,
    halfZ: 0.22,
  })),
  ...DIVIDER_FENCES.map((fence) => ({
    x: fence.x,
    z: fence.z,
    yaw: fence.yaw,
    halfX: fence.length / 2 + 0.15,
    halfZ: 0.22,
  })),
  ...ALLEY_FENCES.map((fence) => ({
    x: fence.x,
    z: fence.z,
    yaw: fence.yaw,
    halfX: fence.length / 2 + 0.15,
    halfZ: 0.22,
  })),
  { x: LUMBER.shed.x, z: LUMBER.shed.z, yaw: LUMBER.shed.yaw, halfX: 2.15, halfZ: 1.45 },
  { x: FORGE.shed.x, z: FORGE.shed.z, yaw: FORGE.shed.yaw, halfX: 2.15, halfZ: 1.45 },
  ...COTTAGES.map((cottage) => ({
    x: cottage.x,
    z: cottage.z,
    yaw: cottage.yaw,
    halfX: 1.75,
    halfZ: 1.45,
  })),
  ...FARMS.map((farm) => ({
    x: farm.x,
    z: farm.z,
    yaw: farm.yaw,
    halfX: 1.75,
    halfZ: 1.45,
  })),
  ...WILD_HOUSES.map((house) => {
    const scale = house.scale ?? 1
    return {
      x: house.x,
      z: house.z,
      yaw: house.yaw,
      halfX: 1.75 * scale,
      halfZ: 1.45 * scale,
    }
  }),
  ...WILD_FENCES.map((fence) => ({
    x: fence.x,
    z: fence.z,
    yaw: fence.yaw,
    halfX: fence.length / 2 + 0.15,
    halfZ: 0.22,
  })),
  ...WILD_SHEDS.map((shed) => ({
    x: shed.x,
    z: shed.z,
    yaw: shed.yaw,
    halfX: 2.15,
    halfZ: 1.45,
  })),
]

export const DISTRICT_CIRCLES: DistrictCircle[] = [
  { x: POND.x, z: POND.z, radius: POND.radius + 0.15 },
  ...STALLS.map((stall) => ({ x: stall.x, z: stall.z, radius: 1.35 })),
  ...MARKET_CRATES.map((crate) => ({ x: crate.x, z: crate.z, radius: 0.5 })),
  ...MARKET_BARRELS.map((barrel) => ({ x: barrel.x, z: barrel.z, radius: 0.4 })),
  ...ALLEY_CRATES.map((crate) => ({ x: crate.x, z: crate.z, radius: 0.5 })),
  ...ALLEY_BARRELS.map((barrel) => ({ x: barrel.x, z: barrel.z, radius: 0.4 })),
  ...GRAVES.map((grave) => ({ x: grave.x, z: grave.z, radius: 0.32 })),
  { x: DEAD_TREE.x, z: DEAD_TREE.z, radius: 0.45 },
  { x: LUMBER.logs.x, z: LUMBER.logs.z, radius: 1.5 },
  { x: LUMBER.sawhorse.x, z: LUMBER.sawhorse.z, radius: 0.55 },
  { x: SHRINE.x, z: SHRINE.z, radius: 1.0 },
  { x: SHRINE_BENCH.x, z: SHRINE_BENCH.z, radius: 0.75 },
  { x: FORGE.fire.x, z: FORGE.fire.z, radius: 1.15 },
  { x: FORGE.anvil.x, z: FORGE.anvil.z, radius: 0.55 },
  { x: FORGE.cart.x, z: FORGE.cart.z, radius: 1.05 },
  ...FORGE.barrels.map((barrel) => ({ x: barrel.x, z: barrel.z, radius: 0.4 })),
  ...TREES.map((tree) => ({ x: tree.x, z: tree.z, radius: 0.45 })),
  { x: WILD_LAKE.x, z: WILD_LAKE.z, radius: WILD_LAKE.radius + 0.5 },
  ...STONES.map((stone) => ({ x: stone.x, z: stone.z, radius: 0.8 })),
  ...WILD_WELLS.map((well) => ({ x: well.x, z: well.z, radius: 1.35 * well.scale })),
  ...HAYSTACKS.map((stack) => ({ x: stack.x, z: stack.z, radius: 1.15 * stack.scale })),
]

export const CAMERA_OBSTACLES: DistrictCircle[] = [
  ...HUTS.map((hut) => ({ x: hut.x, z: hut.z, radius: 3.9 })),
  ...STALLS.map((stall) => ({ x: stall.x, z: stall.z, radius: 1.9 })),
  { x: POND.x, z: POND.z, radius: POND.radius + 0.7 },
  { x: LUMBER.shed.x, z: LUMBER.shed.z, radius: 2.5 },
  { x: LUMBER.logs.x, z: LUMBER.logs.z, radius: 1.9 },
  { x: FORGE.shed.x, z: FORGE.shed.z, radius: 2.5 },
  { x: FORGE.fire.x, z: FORGE.fire.z, radius: 1.5 },
  { x: FORGE.cart.x, z: FORGE.cart.z, radius: 1.4 },
  { x: SHRINE.x, z: SHRINE.z, radius: 1.3 },
  ...COTTAGES.map((cottage) => ({ x: cottage.x, z: cottage.z, radius: 2.4 })),
  ...FARMS.map((farm) => ({ x: farm.x, z: farm.z, radius: 2.4 })),
  ...WILD_HOUSES.map((house) => ({
    x: house.x,
    z: house.z,
    radius: 2.4 * (house.scale ?? 1),
  })),
  ...WILD_WELLS.map((well) => ({ x: well.x, z: well.z, radius: 1.9 * well.scale })),
  ...HAYSTACKS.map((stack) => ({ x: stack.x, z: stack.z, radius: 1.6 * stack.scale })),
  ...WILD_SHEDS.map((shed) => ({ x: shed.x, z: shed.z, radius: 2.5 })),
  { x: WILD_LAKE.x, z: WILD_LAKE.z, radius: WILD_LAKE.radius + 1.2 },
]
