export type CharacterKind =
  | 'dwarf'
  | 'knight'
  | 'wanderer'
  | 'elf'
  | 'sentinel'
  | 'maiden'
  | 'elf_maiden'
  | 'werewolf'
export type CharacterChoice =
  | 'dwarf'
  | 'knight'
  | 'wanderer'
  | 'elf'
  | 'sentinel'
  | 'maiden'
  | 'elf_maiden'
export type CharacterAction =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sit'
  | 'sitTalk'
  | 'point'
  | 'death'
  | 'jump'
  | 'turnLeft'
  | 'turnRight'
  | 'sitDown'
  | 'standUp'

export type CharacterRig = 'mixamo' | 'wolf' | 'ue'

export const CHARACTER_RIGS: Record<CharacterKind, CharacterRig> = {
  dwarf: 'mixamo',
  knight: 'ue',
  wanderer: 'ue',
  elf: 'ue',
  sentinel: 'mixamo',
  maiden: 'ue',
  elf_maiden: 'ue',
  werewolf: 'wolf',
}

// Jump / turn / sit transitions for the four supplied clips, retargeted per rig.
export const RIG_EXTRA_ANIMS: Record<CharacterRig, string> = {
  mixamo: '/models/anim/mixamo-extra.glb',
  wolf: '/models/anim/wolf-extra.glb',
  ue: '/models/anim/ue-extra.glb',
}

export const CHARACTER_CHOICES: CharacterChoice[] = [
  'dwarf',
  'knight',
  'wanderer',
  'elf',
  'sentinel',
  'maiden',
  'elf_maiden',
]

export function isCharacterChoice(value: unknown): value is CharacterChoice {
  return CHARACTER_CHOICES.includes(value as CharacterChoice)
}

export const CHARACTER_MODELS: Record<
  CharacterKind,
  { path: string; label: string; labelVi: string; height: number; nameY: number; focusY: number }
> = {
  dwarf: {
    path: '/models/dwarf.glb',
    label: 'Dwarf',
    labelVi: 'Người lùn',
    height: 1.5,
    nameY: 1.85,
    focusY: 1.0,
  },
  knight: {
    path: '/models/knight.glb',
    label: 'Knight',
    labelVi: 'Hiệp sĩ',
    height: 1.88,
    nameY: 2.22,
    focusY: 1.3,
  },
  wanderer: {
    path: '/models/wanderer.glb',
    label: 'Wanderer',
    labelVi: 'Kẻ lang thang',
    height: 1.8,
    nameY: 2.14,
    focusY: 1.25,
  },
  elf: {
    path: '/models/elf.glb',
    label: 'Elf',
    labelVi: 'Tiên tộc',
    height: 1.82,
    nameY: 2.16,
    focusY: 1.27,
  },
  sentinel: {
    path: '/models/sentinel.glb',
    label: 'Sentinel',
    labelVi: 'Vệ binh',
    height: 1.95,
    nameY: 2.3,
    focusY: 1.35,
  },
  maiden: {
    path: '/models/maiden.glb',
    label: 'Maiden',
    labelVi: 'Thiếu nữ',
    height: 1.78,
    nameY: 2.12,
    focusY: 1.24,
  },
  elf_maiden: {
    path: '/models/elf_maiden.glb',
    label: 'Elf Maiden',
    labelVi: 'Tiên nữ',
    height: 1.78,
    nameY: 2.12,
    focusY: 1.24,
  },
  werewolf: {
    path: '/models/werewolf.glb',
    label: 'Wolfkin',
    labelVi: 'Người sói',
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
  jump: 'Jump',
  turnLeft: 'TurnLeft',
  turnRight: 'TurnRight',
  sitDown: 'SitDown',
  standUp: 'StandUp',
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
  const fallbacks: CharacterChoice[] = [
    'dwarf',
    'knight',
    'wanderer',
    'elf',
    'sentinel',
    'maiden',
    'elf_maiden',
  ]
  const kind: CharacterChoice = chosen ?? fallbacks[hash % fallbacks.length]
  const hue = ((hash >>> 5) % 12) / 12
  return {
    kind,
    hue,
    dot: `hsl(${Math.round(hue * 360)} 42% 62%)`,
  }
}
