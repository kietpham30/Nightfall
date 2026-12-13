import type { MapKey } from '../../lib/maps'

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

export type SectorTheme = 'market' | 'graveyard' | 'lumber' | 'shrine' | 'pond' | 'smithy'
export type SectorSpec = { angle: number; theme: SectorTheme }

// The palisade arc is shared by every map; it is built from three straight
// chords per sector so movement slides along the wall.
export const PALISADE_WALLS: DistrictObb[] = [30, 90, 150, 210, 270, 330].flatMap((sector) =>
  [-17, 0, 17].map((offset) => {
    const angle = sector + offset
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

export type FenceSpec = { x: number; z: number; yaw: number; length: number }
export type AlleySpec = { angle: number }
export type PointSpec = { x: number; z: number }
export type YawPointSpec = { x: number; z: number; yaw: number }
export type ScaledPointSpec = { x: number; z: number; scale: number }
export type StallSpec = { x: number; z: number; yaw: number; cloth: number }
export type CottageSpec = { x: number; z: number; yaw: number; scale?: number }

export type KitHouseName =
  | 'SM_BLD_body_v01_01'
  | 'SM_BLD_body_v02_01'
  | 'SM_BLD_body_v03_01'
  | 'SM_BLD_body_v04_01'
  | 'SM_BLD_body_v05_01'
  | 'SM_BLD_body_v06_01'
  | 'SM_BLD_body_v07_01'

export type KitPropName =
  | 'SM_PROP_well'
  | 'SM_PROP_market_v01_01'
  | 'SM_PROP_bridge_wood_01'
  | 'SM_PROP_cart_01'
  | 'SM_PROP_hay_01'
  | 'SM_PROP_barrel_01'
  | 'SM_PROP_streetlamp_v01_01'
  | 'SM_PROP_firepit'
  | 'SM_PROP_bench_01'
  | 'SM_PROP_coffin'
  | 'SM_PROP_gallows'
  | 'SM_PROP_guillotine'
  | 'SM_PROP_signpost_01'

export type KitHouseSpec = { name: KitHouseName; x: number; z: number; yaw: number; scale: number }
export type KitPropSpec = { name: KitPropName; x: number; z: number; yaw: number; scale: number }
export type TombstoneSpec = { variant: number; x: number; z: number; yaw: number; height: number }
export type FieldSpec = { x: number; z: number; yaw: number; width: number; depth: number }
export type PondSpec = {
  x: number
  z: number
  radius: number
  kind: 'water' | 'ice' | 'blood'
  jetty: YawPointSpec
  boat: YawPointSpec
}
export type LumberSpec = { shed: YawPointSpec; logs: PointSpec; sawhorse: PointSpec }
export type ShrineSpec = { x: number; z: number; yaw: number; bench: YawPointSpec; bushes: PointSpec[] }
export type ForgeSpec = {
  shed: YawPointSpec
  fire: PointSpec
  anvil: PointSpec
  cart: YawPointSpec
  barrels: PointSpec[]
}
export type ScatterBand = { inner: number; outer: number; count: number; min: number; max: number; corridor: boolean }
export type ScatterSpec = {
  seed: number
  broadleaf: number
  rocks: number
  hedge: number
  hedgeRadius: number
  coniferBands: ScatterBand[]
}

export type DistrictLayout = {
  mapKey: MapKey
  sectors: SectorSpec[]
  huts: HutSpec[]
  backFences: FenceSpec[]
  dividerFences: FenceSpec[]
  alleyFences: FenceSpec[]
  alleys: AlleySpec[]
  secretPassages: { gate: number; width: number }[]
  outeLanterns: PointSpec[]
  stalls: StallSpec[]
  marketCrates: PointSpec[]
  marketBarrels: PointSpec[]
  alleyCrates: PointSpec[]
  alleyBarrels: PointSpec[]
  cottages: CottageSpec[]
  bushes: PointSpec[]
  lumber: LumberSpec
  shrine: ShrineSpec
  pond: PondSpec
  forge: ForgeSpec
  trees: ScaledPointSpec[]
  wildRoadEnd: number
  farms: CottageSpec[]
  wildHouses: CottageSpec[]
  wildFences: FenceSpec[]
  wildWells: ScaledPointSpec[]
  haystacks: ScaledPointSpec[]
  wildSheds: YawPointSpec[]
  fields: FieldSpec[]
  lake: (PointSpec & { radius: number; kind: 'water' | 'ice' | 'blood' }) | null
  stoneCircle: (PointSpec & { radius: number; fallen: boolean }) | null
  stones: { x: number; z: number; height: number; tilt: number; yaw: number }[]
  deadTrees: PointSpec[]
  kitHouses: KitHouseSpec[]
  kitProps: KitPropSpec[]
  tombstones: TombstoneSpec[]
  scatter: ScatterSpec
  obb: DistrictObb[]
  circles: DistrictCircle[]
  cameraObstacles: DistrictCircle[]
}

const THEME_ORDER: Record<MapKey, SectorTheme[]> = {
  moonlit_village: ['market', 'graveyard', 'lumber', 'shrine', 'pond', 'smithy'],
  black_forest: ['graveyard', 'lumber', 'smithy', 'market', 'shrine', 'pond'],
  frozen_hamlet: ['pond', 'market', 'graveyard', 'smithy', 'lumber', 'shrine'],
  blood_marsh: ['graveyard', 'shrine', 'smithy', 'pond', 'market', 'lumber'],
}

const HUT_TUNING: Record<
  MapKey,
  { offsets: number[]; radii: number[]; shift: number }
> = {
  moonlit_village: { offsets: [13, 13, 13, 13, 16, 13], radii: [30.3, 30.3, 30.3, 30.3, 30.3, 30.3], shift: 0 },
  black_forest: { offsets: [13, 18, 12, 17, 14, 15], radii: [30.1, 30.5, 29.9, 30.4, 30.2, 30.0], shift: 1 },
  frozen_hamlet: { offsets: [17, 10, 15, 12, 18, 13], radii: [30.5, 30.0, 30.4, 30.1, 30.5, 30.2], shift: 2 },
  blood_marsh: { offsets: [15, 19, 10, 16, 12, 18], radii: [30.2, 30.5, 30.0, 30.4, 30.1, 30.3], shift: 3 },
}

const ALLEYS_BY_MAP: Record<MapKey, number[]> = {
  moonlit_village: [35.2, 215.0],
  black_forest: [35.2, 275.0],
  frozen_hamlet: [65.2, 335.2],
  blood_marsh: [65.2, 275.2],
}

const PASSAGES_BY_MAP: Record<MapKey, number[]> = {
  moonlit_village: [60, 240],
  black_forest: [120, 300],
  frozen_hamlet: [0, 180],
  blood_marsh: [60, 300],
}

const COTTAGE_ANGLES: Record<MapKey, number[]> = {
  moonlit_village: [45, 135, 225, 315],
  black_forest: [39, 129, 219, 309],
  frozen_hamlet: [51, 141, 231, 321],
  blood_marsh: [27, 117, 207, 297],
}

const TREE_ANGLES: Record<MapKey, number[]> = {
  moonlit_village: [8, 40, 72, 104, 136, 168, 200, 232, 264, 296, 328],
  black_forest: [4, 34, 64, 94, 124, 154, 184, 214, 244, 274, 304, 334],
  frozen_hamlet: [14, 50, 86, 122, 158, 194, 230, 266, 302, 338],
  blood_marsh: [18, 48, 78, 108, 138, 168, 198, 228, 258, 288, 318, 348],
}

const BUSH_ANGLES: Record<MapKey, number[]> = {
  moonlit_village: [12, 72, 132, 192, 252, 312],
  black_forest: [8, 68, 128, 188, 248, 308],
  frozen_hamlet: [18, 78, 138, 198, 258, 318],
  blood_marsh: [24, 84, 144, 204, 264, 324],
}

type WildConfig = {
  farms: [number, number][]
  houses: [number, number, number?][]
  fences: [number, number, number][]
  wells: [number, number, number][]
  haystacks: [number, number, number][]
  sheds: [number, number][]
  fieldAngles: number[]
  fieldRadius: number
  fieldWidth: number
  fieldDepth: number
  fieldStagger: number
  lake: { angle: number; radius: number; size: number; kind: 'water' | 'ice' | 'blood' } | null
  stoneCircle: { angle: number; radius: number; size: number; fallen: boolean } | null
  deadTrees: [number, number][]
  scatter: Omit<ScatterSpec, 'cottages' | 'bushes'>
}

const WILD: Record<MapKey, WildConfig> = {
  moonlit_village: {
    farms: [
      [46, 47],
      [106, 50],
      [226, 48],
    ],
    houses: [
      [352, 68, 1.05], [8, 68, 1.0], [4, 88, 1.25],
      [50, 70, 1.1], [68, 68, 1.0], [64, 88, 1.2],
      [110, 74, 1.0], [128, 72, 1.1],
      [172, 66, 1.0], [188, 70, 1.05], [176, 86, 1.25],
      [232, 70, 1.0], [248, 68, 1.1], [244, 86, 1.2],
      [292, 64, 1.0], [304, 78, 1.05],
    ],
    fences: [
      [2, 72, 9], [58, 74, 9], [118, 77, 8],
      [180, 74, 9], [240, 74, 9], [298, 70, 8],
    ],
    wells: [[350, 64.5, 1], [238, 64.5, 0.9]],
    haystacks: [[38, 61, 1.1], [52, 63, 0.9], [98, 63, 1.0], [112, 60, 1.2], [220, 62, 1.0], [232, 59, 0.85], [2, 80, 1.15], [178, 80, 1.05]],
    sheds: [[44, 61], [104, 64], [208, 58], [4, 81]],
    fieldAngles: [42, 102, 162, 222, 282, 342],
    fieldRadius: 54,
    fieldWidth: 18,
    fieldDepth: 11,
    fieldStagger: 2.4,
    lake: { angle: 318, radius: 68, size: 13.5, kind: 'water' },
    stoneCircle: { angle: 150, radius: 78, size: 6.6, fallen: false },
    deadTrees: [[108, 72], [246, 82]],
    scatter: {
      seed: 913,
      broadleaf: 92,
      rocks: 58,
      hedge: 178,
      hedgeRadius: 1.1,
      coniferBands: [
        { inner: 124, outer: 137, count: 170, min: 1.4, max: 2.2, corridor: true },
        { inner: 139, outer: 154, count: 120, min: 1.9, max: 2.9, corridor: true },
        { inner: 157, outer: 186, count: 90, min: 2.4, max: 3.6, corridor: false },
        { inner: 190, outer: 218, count: 70, min: 2.6, max: 4.0, corridor: false },
      ],
    },
  },
  black_forest: {
    farms: [
      [22, 54],
      [112, 58],
      [172, 52],
      [262, 56],
    ],
    houses: [
      [356, 64, 1.1], [6, 72, 1.0], [52, 66, 1.2], [62, 78, 1.0],
      [108, 68, 1.05], [118, 80, 1.15],
      [176, 64, 1.0], [186, 76, 1.2],
      [236, 68, 1.1], [246, 78, 1.0],
      [306, 68, 1.05], [316, 80, 1.15],
    ],
    fences: [[10, 70, 10], [56, 78, 9], [182, 72, 9], [242, 76, 10], [312, 74, 9]],
    wells: [[196, 62, 0.95]],
    haystacks: [[28, 60, 1.0], [122, 63, 0.9], [252, 60, 1.1], [318, 64, 0.9]],
    sheds: [[44, 64], [166, 60], [296, 62]],
    fieldAngles: [42, 132, 282],
    fieldRadius: 56,
    fieldWidth: 14,
    fieldDepth: 10,
    fieldStagger: 0,
    lake: null,
    stoneCircle: { angle: 298, radius: 74, size: 7.2, fallen: false },
    deadTrees: [[116, 84], [300, 88], [160, 90]],
    scatter: {
      seed: 77,
      broadleaf: 60,
      rocks: 46,
      hedge: 210,
      hedgeRadius: 1.15,
      coniferBands: [
        { inner: 112, outer: 130, count: 260, min: 1.4, max: 2.3, corridor: true },
        { inner: 132, outer: 152, count: 190, min: 1.9, max: 3.0, corridor: true },
        { inner: 156, outer: 188, count: 130, min: 2.4, max: 3.8, corridor: false },
        { inner: 192, outer: 220, count: 80, min: 2.6, max: 4.2, corridor: false },
      ],
    },
  },
  frozen_hamlet: {
    farms: [
      [58, 44],
      [118, 46],
      [238, 45],
      [298, 43],
    ],
    houses: [
      [350, 58, 1.1], [10, 64, 1.0], [4, 78, 1.2],
      [48, 70, 1.1], [62, 82, 1.0],
      [104, 62, 1.0], [118, 76, 1.15],
      [164, 58, 1.0], [176, 70, 1.1], [184, 84, 1.2],
      [224, 60, 1.0], [236, 74, 1.1],
      [284, 64, 1.05], [296, 78, 1.2], [312, 64, 1.0],
    ],
    fences: [[8, 74, 10], [56, 78, 9], [118, 70, 10], [180, 76, 9], [244, 80, 9], [306, 72, 9]],
    wells: [[250, 62, 0.9]],
    haystacks: [[40, 52, 1.0], [110, 54, 0.9], [170, 52, 1.1], [242, 54, 0.95], [300, 52, 1.0], [10, 84, 1.1]],
    sheds: [[70, 60], [150, 64], [260, 58], [330, 62]],
    fieldAngles: [30, 144, 264],
    fieldRadius: 54,
    fieldWidth: 15,
    fieldDepth: 9,
    fieldStagger: 0,
    lake: { angle: 318, radius: 68, size: 16, kind: 'ice' },
    stoneCircle: { angle: 205, radius: 80, size: 6.6, fallen: true },
    deadTrees: [[96, 88], [332, 88]],
    scatter: {
      seed: 401,
      broadleaf: 46,
      rocks: 36,
      hedge: 150,
      hedgeRadius: 1.0,
      coniferBands: [
        { inner: 124, outer: 142, count: 140, min: 1.3, max: 2.0, corridor: true },
        { inner: 146, outer: 164, count: 90, min: 1.8, max: 2.7, corridor: true },
        { inner: 168, outer: 196, count: 60, min: 2.2, max: 3.3, corridor: false },
      ],
    },
  },
  blood_marsh: {
    farms: [
      [44, 48],
      [252, 50],
      [284, 46],
    ],
    houses: [
      [352, 66, 1.05], [8, 74, 1.0],
      [48, 70, 1.1], [62, 82, 1.0],
      [110, 72, 1.0],
      [172, 64, 1.0], [188, 78, 1.15],
      [252, 68, 1.05],
      [302, 80, 1.0], [324, 74, 1.1],
    ],
    fences: [[2, 74, 9], [56, 76, 9], [184, 72, 9], [310, 86, 9]],
    wells: [[200, 62, 0.9], [342, 62, 0.95]],
    haystacks: [[36, 58, 1.0], [260, 58, 0.9], [120, 62, 1.0]],
    sheds: [[72, 62], [176, 60], [288, 58]],
    fieldAngles: [108, 228, 348],
    fieldRadius: 50,
    fieldWidth: 12,
    fieldDepth: 9,
    fieldStagger: 0,
    lake: { angle: 300, radius: 62, size: 11, kind: 'blood' },
    stoneCircle: { angle: 142, radius: 76, size: 6.4, fallen: false },
    deadTrees: [[66, 86], [192, 86], [318, 92]],
    scatter: {
      seed: 1313,
      broadleaf: 68,
      rocks: 70,
      hedge: 160,
      hedgeRadius: 1.1,
      coniferBands: [
        { inner: 120, outer: 136, count: 170, min: 1.4, max: 2.1, corridor: true },
        { inner: 140, outer: 158, count: 100, min: 1.8, max: 2.8, corridor: true },
        { inner: 162, outer: 190, count: 70, min: 2.2, max: 3.4, corridor: false },
      ],
    },
  },
}

const KIT_HOUSES: Record<MapKey, [KitHouseName, number, number, number][]> = {
  moonlit_village: [
    ['SM_BLD_body_v01_01', 24, 64, 0.8],
    ['SM_BLD_body_v03_01', 96, 72, 0.74],
    ['SM_BLD_body_v02_01', 204, 66, 0.7],
  ],
  black_forest: [
    ['SM_BLD_body_v05_01', 148, 66, 0.85],
    ['SM_BLD_body_v06_01', 292, 72, 0.78],
    ['SM_BLD_body_v03_01', 62, 60, 0.72],
  ],
  frozen_hamlet: [
    ['SM_BLD_body_v02_01', 32, 58, 0.75],
    ['SM_BLD_body_v03_01', 94, 64, 0.7],
    ['SM_BLD_body_v04_01', 154, 72, 0.74],
    ['SM_BLD_body_v06_01', 288, 68, 0.7],
  ],
  blood_marsh: [
    ['SM_BLD_body_v07_01', 150, 64, 0.8],
    ['SM_BLD_body_v04_01', 234, 74, 0.72],
    ['SM_BLD_body_v01_01', 342, 70, 0.7],
  ],
}

// [name, angle, radius, yawDegreesFromCenter, scale]
type KitPropSeed = [KitPropName, number, number, number | null, number]

const KIT_PROPS: Record<MapKey, KitPropSeed[]> = {
  moonlit_village: [
    ['SM_PROP_well', 342, 34.2, null, 1],
    ['SM_PROP_market_v01_01', 18, 34.5, 180, 1],
    ['SM_PROP_cart_01', 42, 34, 90, 1],
    ['SM_PROP_bridge_wood_01', 307, 55, 90, 1],
    ['SM_PROP_bench_01', 196, 33.2, 90, 1],
    ['SM_PROP_coffin', 78, 33.4, 180, 1],
    ['SM_PROP_streetlamp_v01_01', 3, 34.5, 180, 1],
    ['SM_PROP_signpost_01', 54, 58, 180, 1],
  ],
  black_forest: [
    ['SM_PROP_gallows', 36, 36, 210, 1],
    ['SM_PROP_guillotine', 44, 33.5, 230, 1],
    ['SM_PROP_coffin', 22, 33, 180, 1],
    ['SM_PROP_well', 150, 35, null, 1],
    ['SM_PROP_market_v01_01', 214, 34.5, 180, 1],
    ['SM_PROP_cart_01', 88, 33.5, 90, 1],
    ['SM_PROP_firepit', 146, 32.7, null, 1],
    ['SM_PROP_streetlamp_v01_01', 3, 34.5, 180, 1],
    ['SM_PROP_signpost_01', 30, 61, 180, 1],
  ],
  frozen_hamlet: [
    ['SM_PROP_well', 66, 34, null, 1],
    ['SM_PROP_market_v01_01', 96, 34.5, 180, 1],
    ['SM_PROP_bridge_wood_01', 310, 54, 90, 1],
    ['SM_PROP_bench_01', 332, 33, 90, 1],
    ['SM_PROP_coffin', 166, 33.5, 180, 1],
    ['SM_PROP_hay_01', 39, 50, 30, 1],
    ['SM_PROP_cart_01', 214, 33.5, 90, 1],
    ['SM_PROP_streetlamp_v01_01', 57, 34, 180, 1],
    ['SM_PROP_signpost_01', 33, 60, 180, 1],
  ],
  blood_marsh: [
    ['SM_PROP_gallows', 34, 36, 210, 1],
    ['SM_PROP_guillotine', 27, 33, 230, 1],
    ['SM_PROP_coffin', 88, 33, 180, 1],
    ['SM_PROP_well', 276, 34, null, 1],
    ['SM_PROP_market_v01_01', 264, 34.5, 180, 1],
    ['SM_PROP_cart_01', 328, 33, 90, 1],
    ['SM_PROP_firepit', 148, 32.5, null, 1],
    ['SM_PROP_bridge_wood_01', 292, 54, 90, 1],
    ['SM_PROP_streetlamp_v01_01', 57, 34, 180, 1],
    ['SM_PROP_signpost_01', 333, 60, 180, 1],
  ],
}

const KIT_HOUSE_DIMS: Record<KitHouseName, { w: number; d: number }> = {
  SM_BLD_body_v01_01: { w: 8.2, d: 7.1 },
  SM_BLD_body_v02_01: { w: 7.9, d: 7.9 },
  SM_BLD_body_v03_01: { w: 7.2, d: 6.9 },
  SM_BLD_body_v04_01: { w: 7.6, d: 12.9 },
  SM_BLD_body_v05_01: { w: 10.2, d: 12.9 },
  SM_BLD_body_v06_01: { w: 10.2, d: 10.2 },
  SM_BLD_body_v07_01: { w: 12.9, d: 12.9 },
}

const KIT_PROP_OBB: Partial<Record<KitPropName, { halfX: number; halfZ: number }>> = {
  SM_PROP_market_v01_01: { halfX: 2.1, halfZ: 1.8 },
  SM_PROP_gallows: { halfX: 2.0, halfZ: 1.6 },
  SM_PROP_guillotine: { halfX: 1.0, halfZ: 1.5 },
}

const KIT_PROP_CIRCLE: Partial<Record<KitPropName, { radius: number; camera: number }>> = {
  SM_PROP_well: { radius: 1.35, camera: 1.9 },
  SM_PROP_cart_01: { radius: 1.05, camera: 1.5 },
  SM_PROP_hay_01: { radius: 0.8, camera: 1.2 },
  SM_PROP_barrel_01: { radius: 0.35, camera: 0 },
  SM_PROP_bench_01: { radius: 0.6, camera: 0 },
  SM_PROP_coffin: { radius: 0.8, camera: 0 },
  SM_PROP_firepit: { radius: 0.8, camera: 1.2 },
  SM_PROP_streetlamp_v01_01: { radius: 0.3, camera: 0 },
  SM_PROP_signpost_01: { radius: 0.5, camera: 0 },
}

function themeCenter(sectors: SectorSpec[], theme: SectorTheme) {
  return sectors.find((sector) => sector.theme === theme)?.angle ?? 30
}

function buildThemeProps(sectors: SectorSpec[], mapKey: MapKey) {
  const market = themeCenter(sectors, 'market')
  const graveyard = themeCenter(sectors, 'graveyard')
  const lumber = themeCenter(sectors, 'lumber')
  const shrine = themeCenter(sectors, 'shrine')
  const pond = themeCenter(sectors, 'pond')
  const smithy = themeCenter(sectors, 'smithy')
  const point = (angle: number, radius: number) => districtPolar(angle, radius)

  const pondRadius = mapKey === 'frozen_hamlet' ? 3.1 : mapKey === 'blood_marsh' ? 2.9 : 2.6
  const pondKind: PondSpec['kind'] =
    mapKey === 'frozen_hamlet' ? 'ice' : mapKey === 'blood_marsh' ? 'blood' : 'water'

  const stalls: StallSpec[] = [
    { ...point(market - 12, 30.5), yaw: (market - 12) * DEG + Math.PI, cloth: 0 },
    { ...point(market - 6, 31.4), yaw: (market - 6) * DEG + Math.PI, cloth: 1 },
  ]

  return {
    marketCrates: [point(market - 9, 31.9), point(market - 14.5, 30.9), point(market - 3.5, 30.8)],
    marketBarrels: [point(market - 10.5, 29.9), point(market - 4, 31.9)],
    stalls,
    graveyard,
    lumber: {
      shed: { ...point(lumber - 14, 30.9), yaw: (lumber - 14) * DEG + Math.PI },
      logs: point(lumber - 8, 31.3),
      sawhorse: point(lumber - 2.5, 30.2),
    },
    shrine: {
      ...point(shrine - 9, 31.0),
      yaw: (shrine - 9) * DEG + Math.PI,
      bench: { ...point(shrine - 16, 29.9), yaw: (shrine - 16) * DEG + Math.PI / 2 },
      bushes: [point(shrine - 5, 30.3), point(shrine - 12, 30.7)],
    },
    pond: {
      ...point(pond + 2, 30.7),
      radius: pondRadius,
      kind: pondKind,
      jetty: { ...point(pond, 29.15), yaw: pond * DEG },
      boat: { ...point(pond + 3.6, 30.35), yaw: pond * DEG + 1.15 },
    },
    forge: {
      shed: { ...point(smithy - 14, 30.9), yaw: (smithy - 14) * DEG + Math.PI },
      fire: point(smithy - 14, 30.45),
      anvil: point(smithy - 6.5, 30.2),
      cart: { ...point(smithy - 17.5, 31.4), yaw: (smithy - 17.5) * DEG + Math.PI / 2 + 0.3 },
      barrels: [point(smithy - 10, 31.6), point(smithy - 8.5, 31.1)],
    },
  }
}

function buildTombstones(graveyard: number, mapKey: MapKey): TombstoneSpec[] {
  const offsets: [number, number][] =
    mapKey === 'frozen_hamlet'
      ? [[-17, 31.6], [-12.5, 31.6], [-8, 31.6], [-14.5, 30.4], [-10, 30.4]]
      : [[-18, 31.6], [-14.5, 31.6], [-11, 31.6], [-7.5, 31.6], [-4, 31.6], [-16, 30.4], [-12, 30.4], [-8, 30.4]]
  const stones: TombstoneSpec[] = offsets.map(([offset, radius], index) => {
    const angle = graveyard + offset
    return {
      variant: ((index + (mapKey === 'blood_marsh' ? 2 : 0)) % 7) + 1,
      ...districtPolar(angle, radius),
      yaw: angle * DEG + Math.PI + (index % 3) * 0.08 - 0.08,
      height: 1.0 + ((index * 5) % 4) * 0.1,
    }
  })

  const extra = (angles: number[], radius: number, base: number, flip = false) =>
    angles.map((angle, index) => ({
      variant: ((index + base) % 7) + 1,
      ...districtPolar(angle, radius + ((index % 3) - 1) * 1.2),
      yaw: angle * DEG + (flip ? Math.PI : 0) + (index % 2) * 0.12,
      height: 1.05 + ((index * 3) % 3) * 0.12,
    }))

  if (mapKey === 'blood_marsh') {
    stones.push(...extra([292, 296, 300, 304, 308], 49, 3, true))
    stones.push(...extra([310, 314], 53, 1))
  } else if (mapKey === 'black_forest') {
    stones.push(...extra([290, 296, 302], 66, 2))
  } else if (mapKey === 'frozen_hamlet') {
    stones.push(...extra([326, 332, 338], 52, 4))
  }
  return stones
}

function buildStones(circle: WildConfig['stoneCircle']) {
  if (!circle) return []
  return Array.from({ length: 7 }, (_, index) => {
    const angle = (index / 7) * Math.PI * 2
    return {
      x: Math.sin(angle) * circle.size + districtPolar(circle.angle, circle.radius).x,
      z: Math.cos(angle) * circle.size + districtPolar(circle.angle, circle.radius).z,
      height: 3.6 + ((index * 37) % 5) * 0.32,
      tilt: (((index % 3) - 1) * 0.07) * (circle.fallen ? 4.5 : 1),
      yaw: angle * 2.1,
    }
  })
}

const layoutCache = new Map<MapKey, DistrictLayout>()

export function createDistrict(mapKey: MapKey): DistrictLayout {
  const cached = layoutCache.get(mapKey)
  if (cached) return cached

  const sectors: SectorSpec[] = THEME_ORDER[mapKey].map((theme, index) => ({
    angle: 30 + index * 60,
    theme,
  }))
  const hutsTuning = HUT_TUNING[mapKey]
  const huts: HutSpec[] = sectors.map((sector, index) => {
    const offset = hutsTuning.offsets[index]
    const angle = sector.angle + offset
    const point = districtPolar(angle, hutsTuning.radii[index])
    const style = index + hutsTuning.shift
    return {
      ...point,
      yaw: angle * DEG + Math.PI + (((index * 7) % 5) - 2) * 0.02,
      wall: style % 2 === 0 ? 'timber' : 'plaster',
      roof: style % 3 === 0 ? 'shingle' : 'thatch',
      chimney: style % 2 === 1,
    }
  })

  const backFences: FenceSpec[] = sectors.map((sector) => ({
    ...districtPolar(sector.angle, BACK_FENCE_RADIUS),
    yaw: sector.angle * DEG,
    length: 11.6,
  }))

  const secretPassages = PASSAGES_BY_MAP[mapKey].map((gate) => ({ gate, width: 1.2 }))
  const dividerFences: FenceSpec[] = GATE_ANGLES.flatMap((gate) => {
    const passage = secretPassages.find((entry) => entry.gate === gate)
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

  const alleys = ALLEYS_BY_MAP[mapKey].map((angle) => ({ angle }))
  const ALLEY_SPREAD = 1.9
  const ALLEY_INNER = 29.2
  const ALLEY_OUTER = 31.5
  const alleyFences: FenceSpec[] = alleys.flatMap((alley) => {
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

  const theme = buildThemeProps(sectors, mapKey)
  const wild = WILD[mapKey]
  const cottages: CottageSpec[] = COTTAGE_ANGLES[mapKey].map((angle) => ({
    ...districtPolar(angle, 38.5),
    yaw: angle * DEG + Math.PI,
  }))
  const bushes: PointSpec[] = BUSH_ANGLES[mapKey].map((angle, index) =>
    districtPolar(angle + (index % 2) * 4, 33.9 + (index % 3) * 0.6),
  )
  const alleyDressingSpots = alleyDressing(mapKey)
  const trees = TREE_ANGLES[mapKey].map((angle, index) => ({
    ...districtPolar(angle, 37 + (index % 3) * 2.4),
    scale: 0.92 + (index % 4) * 0.14,
  }))

  const fields: FieldSpec[] = wild.fieldAngles.map((angle, index) => ({
    ...districtPolar(angle, wild.fieldRadius + (index % 2) * wild.fieldStagger),
    yaw: angle * DEG,
    width: wild.fieldWidth,
    depth: wild.fieldDepth,
  }))

  const farms: CottageSpec[] = wild.farms.map(([angle, radius]) => ({
    ...districtPolar(angle, radius),
    yaw: angle * DEG + Math.PI,
  }))
  const wildHouses: CottageSpec[] = wild.houses.map(([angle, radius, scale]) => ({
    ...districtPolar(angle, radius),
    yaw: angle * DEG + Math.PI,
    scale: scale ?? 1,
  }))
  const wildFences: FenceSpec[] = wild.fences.map(([angle, radius, length]) => ({
    ...districtPolar(angle, radius),
    yaw: angle * DEG,
    length,
  }))
  const wildWells = wild.wells.map(([angle, radius, scale]) => ({
    ...districtPolar(angle, radius),
    scale,
  }))
  const haystacks = wild.haystacks.map(([angle, radius, scale]) => ({
    ...districtPolar(angle, radius),
    scale,
  }))
  const wildSheds = wild.sheds.map(([angle, radius]) => ({
    ...districtPolar(angle, radius),
    yaw: angle * DEG + Math.PI,
  }))

  const lake = wild.lake
    ? {
        ...districtPolar(wild.lake.angle, wild.lake.radius),
        radius: wild.lake.size,
        kind: wild.lake.kind,
      }
    : null
  const stoneCircle = wild.stoneCircle
    ? {
        ...districtPolar(wild.stoneCircle.angle, wild.stoneCircle.radius),
        radius: wild.stoneCircle.size,
        fallen: wild.stoneCircle.fallen,
      }
    : null
  const stones = buildStones(wild.stoneCircle)

  const kitHouses: KitHouseSpec[] = KIT_HOUSES[mapKey].map(([name, angle, radius, scale]) => ({
    name,
    ...districtPolar(angle, radius),
    yaw: angle * DEG + Math.PI,
    scale,
  }))

  const kitProps: KitPropSpec[] = KIT_PROPS[mapKey].map(([name, angle, radius, yawOffset, scale]) => ({
    name,
    ...districtPolar(angle, radius),
    yaw: yawOffset === null ? angle * DEG + Math.PI : (angle + yawOffset) * DEG,
    scale,
  }))

  const tombstones = buildTombstones(theme.graveyard, mapKey)
  const deadTrees: PointSpec[] = [
    districtPolar(theme.graveyard - 21, 30.8),
    ...wild.deadTrees.map(([angle, radius]) => districtPolar(angle, radius)),
    ...(stoneCircle ? [districtPolar(wild.stoneCircle!.angle + 12, wild.stoneCircle!.radius + 2)] : []),
  ]

  const obb: DistrictObb[] = [
    ...PALISADE_WALLS,
    ...huts.map((hut) => ({ x: hut.x, z: hut.z, yaw: hut.yaw, halfX: 2.55, halfZ: 2.05 })),
    ...backFences.map((fence) => ({
      x: fence.x,
      z: fence.z,
      yaw: fence.yaw,
      halfX: fence.length / 2 + 0.15,
      halfZ: 0.22,
    })),
    ...dividerFences.map((fence) => ({
      x: fence.x,
      z: fence.z,
      yaw: fence.yaw,
      halfX: fence.length / 2 + 0.15,
      halfZ: 0.22,
    })),
    ...alleyFences.map((fence) => ({
      x: fence.x,
      z: fence.z,
      yaw: fence.yaw,
      halfX: fence.length / 2 + 0.15,
      halfZ: 0.22,
    })),
    { x: theme.lumber.shed.x, z: theme.lumber.shed.z, yaw: theme.lumber.shed.yaw, halfX: 2.15, halfZ: 1.45 },
    { x: theme.forge.shed.x, z: theme.forge.shed.z, yaw: theme.forge.shed.yaw, halfX: 2.15, halfZ: 1.45 },
    ...cottages.map((cottage) => ({
      x: cottage.x,
      z: cottage.z,
      yaw: cottage.yaw,
      halfX: 1.75,
      halfZ: 1.45,
    })),
    ...farms.map((farm) => ({
      x: farm.x,
      z: farm.z,
      yaw: farm.yaw,
      halfX: 1.75,
      halfZ: 1.45,
    })),
    ...wildHouses.map((house) => {
      const scale = house.scale ?? 1
      return {
        x: house.x,
        z: house.z,
        yaw: house.yaw,
        halfX: 1.75 * scale,
        halfZ: 1.45 * scale,
      }
    }),
    ...wildFences.map((fence) => ({
      x: fence.x,
      z: fence.z,
      yaw: fence.yaw,
      halfX: fence.length / 2 + 0.15,
      halfZ: 0.22,
    })),
    ...wildSheds.map((shed) => ({
      x: shed.x,
      z: shed.z,
      yaw: shed.yaw,
      halfX: 2.15,
      halfZ: 1.45,
    })),
    ...kitHouses.map((house) => {
      const dims = KIT_HOUSE_DIMS[house.name]
      return {
        x: house.x,
        z: house.z,
        yaw: house.yaw,
        halfX: (dims.w / 2) * house.scale + 0.3,
        halfZ: (dims.d / 2) * house.scale + 0.3,
      }
    }),
    ...kitProps.flatMap((prop) => {
      const box = KIT_PROP_OBB[prop.name]
      if (!box) return []
      return [
        {
          x: prop.x,
          z: prop.z,
          yaw: prop.yaw,
          halfX: box.halfX * prop.scale + 0.1,
          halfZ: box.halfZ * prop.scale + 0.1,
        },
      ]
    }),
  ]

  const circles: DistrictCircle[] = [
    { x: theme.pond.x, z: theme.pond.z, radius: theme.pond.radius + 0.15 },
    ...theme.stalls.map((stall) => ({ x: stall.x, z: stall.z, radius: 1.35 })),
    ...theme.marketCrates.map((crate) => ({ x: crate.x, z: crate.z, radius: 0.5 })),
    ...theme.marketBarrels.map((barrel) => ({ x: barrel.x, z: barrel.z, radius: 0.4 })),
    ...alleyDressingSpots.crates.map((crate) => ({ x: crate.x, z: crate.z, radius: 0.5 })),
    ...alleyDressingSpots.barrels.map((barrel) => ({ x: barrel.x, z: barrel.z, radius: 0.4 })),
    ...tombstones.map((stone) => ({ x: stone.x, z: stone.z, radius: 0.32 })),
    ...deadTrees.map((tree) => ({ x: tree.x, z: tree.z, radius: 0.45 })),
    { x: theme.lumber.logs.x, z: theme.lumber.logs.z, radius: 1.5 },
    { x: theme.lumber.sawhorse.x, z: theme.lumber.sawhorse.z, radius: 0.55 },
    { x: theme.shrine.x, z: theme.shrine.z, radius: 1.0 },
    { x: theme.shrine.bench.x, z: theme.shrine.bench.z, radius: 0.75 },
    { x: theme.forge.fire.x, z: theme.forge.fire.z, radius: 1.15 },
    { x: theme.forge.anvil.x, z: theme.forge.anvil.z, radius: 0.55 },
    { x: theme.forge.cart.x, z: theme.forge.cart.z, radius: 1.05 },
    ...theme.forge.barrels.map((barrel) => ({ x: barrel.x, z: barrel.z, radius: 0.4 })),
    ...trees.map((tree) => ({ x: tree.x, z: tree.z, radius: 0.45 })),
    ...stones.map((stone) => ({ x: stone.x, z: stone.z, radius: 0.8 })),
    ...wildWells.map((well) => ({ x: well.x, z: well.z, radius: 1.35 * well.scale })),
    ...haystacks.map((stack) => ({ x: stack.x, z: stack.z, radius: 1.15 * stack.scale })),
    ...kitProps.flatMap((prop) => {
      const circle = KIT_PROP_CIRCLE[prop.name]
      if (!circle) return []
      return [{ x: prop.x, z: prop.z, radius: circle.radius * prop.scale }]
    }),
    ...(lake ? [{ x: lake.x, z: lake.z, radius: lake.radius + 0.5 }] : []),
  ]

  const cameraObstacles: DistrictCircle[] = [
    ...huts.map((hut) => ({ x: hut.x, z: hut.z, radius: 3.9 })),
    ...theme.stalls.map((stall) => ({ x: stall.x, z: stall.z, radius: 1.9 })),
    { x: theme.pond.x, z: theme.pond.z, radius: theme.pond.radius + 0.7 },
    { x: theme.lumber.shed.x, z: theme.lumber.shed.z, radius: 2.5 },
    { x: theme.lumber.logs.x, z: theme.lumber.logs.z, radius: 1.9 },
    { x: theme.forge.shed.x, z: theme.forge.shed.z, radius: 2.5 },
    { x: theme.forge.fire.x, z: theme.forge.fire.z, radius: 1.5 },
    { x: theme.forge.cart.x, z: theme.forge.cart.z, radius: 1.4 },
    { x: theme.shrine.x, z: theme.shrine.z, radius: 1.3 },
    ...cottages.map((cottage) => ({ x: cottage.x, z: cottage.z, radius: 2.4 })),
    ...farms.map((farm) => ({ x: farm.x, z: farm.z, radius: 2.4 })),
    ...wildHouses.map((house) => ({
      x: house.x,
      z: house.z,
      radius: 2.4 * (house.scale ?? 1),
    })),
    ...wildWells.map((well) => ({ x: well.x, z: well.z, radius: 1.9 * well.scale })),
    ...haystacks.map((stack) => ({ x: stack.x, z: stack.z, radius: 1.6 * stack.scale })),
    ...wildSheds.map((shed) => ({ x: shed.x, z: shed.z, radius: 2.5 })),
    ...kitHouses.map((house) => {
      const dims = KIT_HOUSE_DIMS[house.name]
      return {
        x: house.x,
        z: house.z,
        radius: Math.hypot(dims.w, dims.d) * 0.5 * house.scale + 1.1,
      }
    }),
    ...kitProps.flatMap((prop) => {
      const circle = KIT_PROP_CIRCLE[prop.name]
      if (!circle || circle.camera <= 0) return []
      return [{ x: prop.x, z: prop.z, radius: circle.camera * prop.scale }]
    }),
    ...(lake ? [{ x: lake.x, z: lake.z, radius: lake.radius + 1.2 }] : []),
  ]

  const layout: DistrictLayout = {
    mapKey,
    sectors,
    huts,
    backFences,
    dividerFences,
    alleyFences,
    alleys,
    secretPassages,
    outeLanterns: sectors.map((sector) => districtPolar(sector.angle, OUTER_LANTERN_RADIUS)),
    stalls: theme.stalls,
    marketCrates: theme.marketCrates,
    marketBarrels: theme.marketBarrels,
    alleyCrates: alleyDressingSpots.crates,
    alleyBarrels: alleyDressingSpots.barrels,
    cottages,
    bushes,
    lumber: theme.lumber,
    shrine: theme.shrine,
    pond: theme.pond,
    forge: theme.forge,
    trees,
    wildRoadEnd: 152,
    farms,
    wildHouses,
    wildFences,
    wildWells,
    haystacks,
    wildSheds,
    fields,
    lake,
    stoneCircle,
    stones,
    deadTrees,
    kitHouses,
    kitProps,
    tombstones,
    scatter: wild.scatter,
    obb,
    circles,
    cameraObstacles,
  }

  layoutCache.set(mapKey, layout)
  return layout
}

function alleyDressingPoints(alleys: AlleySpec[]) {
  const crates = alleys.map((alley) => districtPolar(alley.angle + 0.8, 30.95))
  const barrels = alleys.map((alley) => districtPolar(alley.angle - 0.9, 29.95))
  return { crates, barrels }
}

export function alleyDressing(mapKey: MapKey) {
  return alleyDressingPoints(ALLEYS_BY_MAP[mapKey].map((angle) => ({ angle })))
}

export function secretPassageGates(mapKey: MapKey) {
  return PASSAGES_BY_MAP[mapKey].map((gate) => ({ gate, width: 1.2 }))
}
