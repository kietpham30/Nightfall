export type CharacterKind = 'dwarf' | 'knight' | 'wanderer' | 'werewolf'
export type CharacterChoice = 'dwarf' | 'knight' | 'wanderer'
export type CharacterAction = 'idle' | 'walk' | 'run' | 'sit' | 'sitTalk' | 'point' | 'death'

export const CHARACTER_CHOICES: CharacterChoice[] = ['dwarf', 'knight', 'wanderer']

export function isCharacterChoice(value: unknown): value is CharacterChoice {
  return value === 'dwarf' || value === 'knight' || value === 'wanderer'
}

export const CHARACTER_MODELS: Record<
  CharacterKind,
  { path: string; label: string; height: number; nameY: number; focusY: number }
> = {
  dwarf: {
    path: '/models/dwarf.glb',
    label: 'Dwarf',
    height: 1.5,
    nameY: 1.85,
    focusY: 1.0,
  },
  knight: {
    path: '/models/knight.glb',
    label: 'Knight',
    height: 1.88,
    nameY: 2.22,
    focusY: 1.3,
  },
  wanderer: {
    path: '/models/wanderer.glb',
    label: 'Wanderer',
    height: 1.8,
    nameY: 2.14,
    focusY: 1.25,
  },
  werewolf: {
    path: '/models/werewolf.glb',
    label: 'Wolfkin',
    height: 1.98,
    nameY: 2.38,
    focusY: 1.45,
  },
}

const CLIP_NAMES: Record<CharacterAction, string> = {
  idle: 'Idle',
  walk: 'Walk',
  run: 'Run',
  sit: 'Sit',
  sitTalk: 'SitTalk',
  point: 'Point',
  death: 'Death',
}

export function clipFor(action: CharacterAction) {
  return CLIP_NAMES[action]
}

function hashOf(value: string) {
  let hash = 0
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0
  }
  return hash
}

export type CharacterLook = {
  kind: CharacterChoice
  hue: number
  dot: string
}

export function characterLookFor(
  userId: string,
  chosen?: CharacterChoice | null,
): CharacterLook {
  const hash = hashOf(userId)
  const roll = hash % 3
  const kind: CharacterChoice =
    chosen ?? (roll === 0 ? 'dwarf' : roll === 1 ? 'knight' : 'wanderer')
  const hue = ((hash >>> 5) % 12) / 12
  return {
    kind,
    hue,
    dot: `hsl(${Math.round(hue * 360)} 42% 62%)`,
  }
}
