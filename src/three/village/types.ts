import type { CharacterChoice } from './characterModels'

export type VillagePlayer = {
  user_id: string
  username: string
  is_bot: boolean
  seat: number
  is_alive: boolean
  character?: CharacterChoice
}

export type VillageEffect = {
  color: string
  kind: 'self' | 'pack' | 'reveal'
  label: string
}

export type VillagePosition = {
  x: number
  z: number
  yaw: number
}

export type VillagePositions = Record<string, VillagePosition>

export type VillagePhase = 'role_reveal' | 'night' | 'day' | 'hunter' | 'ended'

export type CameraMode = 'third' | 'first'

export type CameraSettings = {
  sensitivity: number
  invertY: boolean
  mode: CameraMode
}

export type VillageCinematicKind = 'vision' | 'ward' | 'potion' | 'hunt' | 'shot' | 'bond'

export type VillageCinematic = {
  key: string
  kind: VillageCinematicKind
  color: string
  title: string
  subtitle: string
}

export type WorldFxKind = 'call' | 'soul' | 'judgment' | 'ballot' | 'shift'

export type WorldFxEvent = {
  key: string
  kind: WorldFxKind
  color: string
  userId: string
}