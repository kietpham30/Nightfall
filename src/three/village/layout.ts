import type { MapKey } from '../../lib/maps'
import { createDistrict } from './district'

export const BOUNDARY_RADIUS = 120
export const FIRE_CLEAR = 2.4
export const SEAT_RADIUS = 3.5

export type VillageBuilding = {
  x: number
  z: number
  yaw: number
  halfX: number
  halfZ: number
  radius: number
}

const BUILDING_SPECS = [
  // Cubby hut: front (local +X) faces the plaza.
  { angle: 30, distance: 18.4, yawOffset: Math.PI / 2, halfX: 4.49, halfZ: 3.675 },
  // Open market shed: front (local -Y) faces the plaza.
  { angle: 90, distance: 18.5, yawOffset: Math.PI, halfX: 5.57, halfZ: 4.03 },
  // Log tower: front (local +X) faces the plaza.
  { angle: 150, distance: 18.6, yawOffset: Math.PI / 2, halfX: 4.06, halfZ: 4.4 },
  // Administrative hall (scaled 0.8): front (local -Y) faces the plaza.
  { angle: 210, distance: 18.0, yawOffset: Math.PI, halfX: 8.256, halfZ: 4.764 },
  // Modular longhouse (scaled 0.7): entrance on local -Y faces the plaza.
  { angle: 270, distance: 18.7, yawOffset: Math.PI, halfX: 7.035, halfZ: 3.955 },
  // Second cubby hut (scaled 0.9): front (local +X) faces the plaza.
  { angle: 330, distance: 18.4, yawOffset: Math.PI / 2, halfX: 4.041, halfZ: 3.307 },
]

export const BUILDINGS: VillageBuilding[] = BUILDING_SPECS.map((spec) => {
  const angle = (spec.angle * Math.PI) / 180
  return {
    x: Math.sin(angle) * spec.distance,
    z: Math.cos(angle) * spec.distance,
    yaw: angle + spec.yawOffset,
    halfX: spec.halfX,
    halfZ: spec.halfZ,
    radius: Math.max(spec.halfX, spec.halfZ) + 0.6,
  }
})

export const WELL = { x: 7.5, z: 6.5, radius: 2.6 }

export function createRandom(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function seatSpot(seat: number, total: number) {
  const count = Math.max(total, 4)
  const angle = ((Math.max(seat, 1) - 1) / count) * Math.PI * 2 - Math.PI / 2
  return {
    x: Math.sin(angle) * SEAT_RADIUS,
    z: Math.cos(angle) * SEAT_RADIUS,
    yaw: angle + Math.PI,
  }
}

export const LANTERNS = Array.from({ length: 6 }, (_, index) => {
  const angle = (index / 6) * Math.PI * 2 + Math.PI / 12
  return {
    x: Math.sin(angle) * 10.8,
    z: Math.cos(angle) * 10.8,
    angle,
  }
})

export const CAMERA_LIMITS = {
  minDistance: 5,
  maxDistance: 19,
  minPitch: 0.16,
  maxPitch: 1.22,
}

function pushOutOfBox(
  x: number,
  z: number,
  box: { x: number; z: number; yaw: number; halfX: number; halfZ: number },
) {
  const dx = x - box.x
  const dz = z - box.z
  const cos = Math.cos(box.yaw)
  const sin = Math.sin(box.yaw)
  const localX = dx * cos - dz * sin
  const localZ = dx * sin + dz * cos
  if (Math.abs(localX) >= box.halfX || Math.abs(localZ) >= box.halfZ) return null
  let outX = localX
  let outZ = localZ
  if (box.halfX - Math.abs(localX) < box.halfZ - Math.abs(localZ)) {
    outX = localX >= 0 ? box.halfX : -box.halfX
  } else {
    outZ = localZ >= 0 ? box.halfZ : -box.halfZ
  }
  return {
    x: box.x + outX * cos + outZ * sin,
    z: box.z - outX * sin + outZ * cos,
  }
}

function pushOutOfCircle(
  x: number,
  z: number,
  circle: { x: number; z: number; radius: number },
) {
  const dx = x - circle.x
  const dz = z - circle.z
  const distance = Math.hypot(dx, dz)
  if (distance > circle.radius) return null
  if (distance <= 0.001) return { x: circle.x + circle.radius, z: circle.z }
  return {
    x: circle.x + (dx / distance) * circle.radius,
    z: circle.z + (dz / distance) * circle.radius,
  }
}

export function clipCameraBoom(
  originX: number,
  originZ: number,
  dirX: number,
  dirZ: number,
  maxDistance: number,
  mapKey: MapKey = 'moonlit_village',
) {
  const district = createDistrict(mapKey)
  let allowed = maxDistance
  const boundary = BOUNDARY_RADIUS - 0.6
  const outside = originX * originX + originZ * originZ - boundary * boundary
  if (outside > 0) return 1.2
  const boundaryB = originX * dirX + originZ * dirZ
  const boundaryDisc = boundaryB * boundaryB - outside
  if (boundaryDisc > 0) {
    const hit = -boundaryB + Math.sqrt(boundaryDisc)
    if (hit > 0) allowed = Math.min(allowed, hit - 0.4)
  }

  const circles: Array<{ x: number; z: number; radius: number }> = [
    ...BUILDINGS.map((building) => ({
      x: building.x,
      z: building.z,
      radius: building.radius,
    })),
    { x: WELL.x, z: WELL.z, radius: WELL.radius + 0.4 },
    ...district.cameraObstacles,
  ]
  for (const circle of circles) {
    const offsetX = originX - circle.x
    const offsetZ = originZ - circle.z
    const c = offsetX * offsetX + offsetZ * offsetZ - circle.radius * circle.radius
    if (c <= 0) {
      allowed = Math.min(allowed, 1.4)
      continue
    }
    const b = offsetX * dirX + offsetZ * dirZ
    const disc = b * b - c
    if (disc <= 0) continue
    const hit = -b - Math.sqrt(disc)
    if (hit > 0) allowed = Math.min(allowed, hit - 0.35)
  }

  return Math.max(1.6, allowed)
}

export function resolvePosition(x: number, z: number, mapKey: MapKey = 'moonlit_village') {
  const district = createDistrict(mapKey)
  let nextX = x
  let nextZ = z

  const radius = Math.hypot(nextX, nextZ)
  if (radius > BOUNDARY_RADIUS) {
    nextX = (nextX / radius) * BOUNDARY_RADIUS
    nextZ = (nextZ / radius) * BOUNDARY_RADIUS
  } else if (radius > 0.001 && radius < FIRE_CLEAR) {
    nextX = (nextX / radius) * FIRE_CLEAR
    nextZ = (nextZ / radius) * FIRE_CLEAR
  }

  // The palisade arc is built from chord colliders in DISTRICT_OBB, so the
  // six gates stay open and movement slides along the wall.

  for (const building of BUILDINGS) {
    const pushed = pushOutOfBox(nextX, nextZ, {
      x: building.x,
      z: building.z,
      yaw: building.yaw,
      halfX: building.halfX + 0.35,
      halfZ: building.halfZ + 0.35,
    })
    if (!pushed) continue
    nextX = pushed.x
    nextZ = pushed.z
  }

  for (const box of district.obb) {
    const pushed = pushOutOfBox(nextX, nextZ, box)
    if (!pushed) continue
    nextX = pushed.x
    nextZ = pushed.z
  }

  const well = pushOutOfCircle(nextX, nextZ, { x: WELL.x, z: WELL.z, radius: WELL.radius })
  if (well) {
    nextX = well.x
    nextZ = well.z
  }

  for (const circle of district.circles) {
    const pushed = pushOutOfCircle(nextX, nextZ, circle)
    if (!pushed) continue
    nextX = pushed.x
    nextZ = pushed.z
  }

  return { x: nextX, z: nextZ }
}
