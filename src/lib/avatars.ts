export const AVATAR_PRESETS = [
  { key: 'moon', label: 'Moon', ring: 'border-moonlight/35', disc: 'bg-moonlight/15 text-moonlight' },
  { key: 'gold', label: 'Gold', ring: 'border-gold/35', disc: 'bg-gold/15 text-gold' },
  { key: 'ember', label: 'Ember', ring: 'border-crimson/35', disc: 'bg-crimson/15 text-crimson' },
  { key: 'frost', label: 'Frost', ring: 'border-sky-400/35', disc: 'bg-sky-400/15 text-sky-300' },
  { key: 'moss', label: 'Moss', ring: 'border-emerald-400/35', disc: 'bg-emerald-400/15 text-emerald-300' },
  { key: 'rose', label: 'Rose', ring: 'border-rose-400/35', disc: 'bg-rose-400/15 text-rose-300' },
] as const

export type AvatarKey = (typeof AVATAR_PRESETS)[number]['key']

const fallback = AVATAR_PRESETS[0]

export function avatarOf(key: string | null | undefined) {
  return AVATAR_PRESETS.find((preset) => preset.key === key) ?? fallback
}

export function isAvatarKey(key: string): key is AvatarKey {
  return AVATAR_PRESETS.some((preset) => preset.key === key)
}