export const BOUNDARY_RADIUS = 23.5
export const FIRE_CLEAR = 2.4
export const COTTAGE_CLEAR = 3.8
export const SEAT_RADIUS = 3.5

export const COTTAGES = Array.from({ length: 6 }, (_, index) => {
  const angle = (index / 6) * Math.PI * 2 + Math.PI / 6
  return {
    x: Math.sin(angle) * 19,
    z: Math.cos(angle) * 19,
    yaw: angle + Math.PI,
  }
})

export const WELL = { x: 7.5, z: 6.5, radius: 2.1 }

export function seatSpot(seat: number, total: number) {
  const count = Math.max(total, 4)
  const angle = ((Math.max(seat, 1) - 1) / count) * Math.PI * 2 - Math.PI / 2
  return {
    x: Math.sin(angle) * SEAT_RADIUS,
    z: Math.cos(angle) * SEAT_RADIUS,
    yaw: angle + Math.PI,
  }
}

export function createRandom(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

export const TREES = (() => {
  const random = createRandom(137)
  return Array.from({ length: 86 }, () => {
    const angle = random() * Math.PI * 2
    const radius = 26 + random() * 13
    return {
      x: Math.sin(angle) * radius,
      z: Math.cos(angle) * radius,
      scale: 0.7 + random() * 0.85,
      rotation: random() * Math.PI,
    }
  })
})()

export const LANTERNS = Array.from({ length: 6 }, (_, index) => {
  const angle = (index / 6) * Math.PI * 2 + Math.PI / 12
  return {
    x: Math.sin(angle) * 10.8,
    z: Math.cos(angle) * 10.8,
    angle,
  }
})

export const PATHS = COTTAGES.map((cottage) => ({
  angle: Math.atan2(cottage.x, cottage.z),
  from: 8.6,
  to: 15.2,
}))

export const FENCE_POSTS = Array.from({ length: 64 }, (_, index) => {
  const angle = (index / 64) * Math.PI * 2
  const random = createRandom(900 + index)
  return {
    x: Math.sin(angle) * (BOUNDARY_RADIUS + 0.1),
    z: Math.cos(angle) * (BOUNDARY_RADIUS + 0.1),
    yaw: angle + (random() - 0.5) * 0.16,
    height: 0.8 + random() * 0.25,
  }
})

export const BUSHES = (() => {
  const random = createRandom(4242)
  return Array.from({ length: 58 }, () => {
    const angle = random() * Math.PI * 2
    const radius = 13 + random() * 10
    return {
      x: Math.sin(angle) * radius,
      z: Math.cos(angle) * radius,
      scale: 0.35 + random() * 0.55,
      rotation: random() * Math.PI,
    }
  })
})()

export const ROCKS = (() => {
  const random = createRandom(777)
  return Array.from({ length: 26 }, () => {
    const angle = random() * Math.PI * 2
    const radius = 16 + random() * 7
    return {
      x: Math.sin(angle) * radius,
      z: Math.cos(angle) * radius,
      scale: 0.22 + random() * 0.5,
      rotation: random() * Math.PI,
    }
  })
})()

export const CAMERA_LIMITS = {
  minDistance: 5,
  maxDistance: 17,
  minPitch: 0.16,
  maxPitch: 1.22,
}

export function clipCameraBoom(
  originX: number,
  originZ: number,
  dirX: number,
  dirZ: number,
  maxDistance: number,
) {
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
    ...COTTAGES.map((cottage) => ({ x: cottage.x, z: cottage.z, radius: COTTAGE_CLEAR + 0.4 })),
    { x: WELL.x, z: WELL.z, radius: WELL.radius + 0.4 },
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

export function resolvePosition(x: number, z: number) {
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

  for (const cottage of COTTAGES) {
    const dx = nextX - cottage.x
    const dz = nextZ - cottage.z
    const distance = Math.hypot(dx, dz)
    if (distance > 0.001 && distance < COTTAGE_CLEAR) {
      nextX = cottage.x + (dx / distance) * COTTAGE_CLEAR
      nextZ = cottage.z + (dz / distance) * COTTAGE_CLEAR
    }
  }

  const wellDx = nextX - WELL.x
  const wellDz = nextZ - WELL.z
  const wellDistance = Math.hypot(wellDx, wellDz)
  if (wellDistance > 0.001 && wellDistance < WELL.radius) {
    nextX = WELL.x + (wellDx / wellDistance) * WELL.radius
    nextZ = WELL.z + (wellDz / wellDistance) * WELL.radius
  }

  return { x: nextX, z: nextZ }
}