export type MapKey = 'moonlit_village' | 'black_forest' | 'frozen_hamlet' | 'blood_marsh'

export type MapPreset = {
  key: MapKey
  label: string
  tagline: string
  /** [haze, mid, deep] gradient stops for the ambience backdrop. */
  sky: [string, string, string]
  moon: string
  glow: string
  fog: string
  ground: string
  swatch: string
}

export const MAP_PRESETS: MapPreset[] = [
  {
    key: 'moonlit_village',
    label: 'Moonlit Village',
    tagline: 'Thatched roofs under a patient moon.',
    sky: ['#2a3b5e', '#1a2438', '#0b1120'],
    moon: '#e8eefc',
    glow: 'rgba(169,195,232,0.55)',
    fog: 'rgba(169,195,232,0.14)',
    ground: '#080d17',
    swatch: 'bg-[#a9c3e8]',
  },
  {
    key: 'black_forest',
    label: 'Black Forest',
    tagline: 'The pines swallow every sound.',
    sky: ['#19301f', '#0e1c14', '#050b08'],
    moon: '#cfead2',
    glow: 'rgba(124,185,138,0.4)',
    fog: 'rgba(124,185,138,0.12)',
    ground: '#040806',
    swatch: 'bg-[#7cb98a]',
  },
  {
    key: 'frozen_hamlet',
    label: 'Frozen Hamlet',
    tagline: 'Snow keeps the footprints of the dead.',
    sky: ['#24455e', '#152c3d', '#08131c'],
    moon: '#eef8ff',
    glow: 'rgba(191,227,255,0.5)',
    fog: 'rgba(191,227,255,0.16)',
    ground: '#050c13',
    swatch: 'bg-[#bfe3ff]',
  },
  {
    key: 'blood_marsh',
    label: 'Blood Marsh',
    tagline: 'The water remembers every bite.',
    sky: ['#3a1b26', '#220f18', '#0b0509'],
    moon: '#f2cbc8',
    glow: 'rgba(224,82,99,0.4)',
    fog: 'rgba(224,82,99,0.14)',
    ground: '#080407',
    swatch: 'bg-[#e05263]',
  },
]

export const MAPS_BY_KEY = Object.fromEntries(MAP_PRESETS.map((entry) => [entry.key, entry])) as Record<
  MapKey,
  MapPreset
>

export function mapOf(key: string | null | undefined): MapPreset {
  return MAPS_BY_KEY[key as MapKey] ?? MAPS_BY_KEY.moonlit_village
}

export function isMapKey(key: string | null | undefined): key is MapKey {
  return typeof key === 'string' && key in MAPS_BY_KEY
}