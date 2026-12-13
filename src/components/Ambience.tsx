import { mapOf } from '../lib/maps'

type AmbienceProps = {
  mapKey: string | null | undefined
  className?: string
}

/** Decorative, CSS-only room backdrop. Always aria-hidden and pointer-events-none. */
export function Ambience({ mapKey, className = '' }: AmbienceProps) {
  const preset = mapOf(mapKey)
  return (
    <div aria-hidden="true" className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      <div
        className="absolute inset-0"
        style={{
          background: `linear-gradient(180deg, ${preset.sky[0]}, ${preset.sky[1]} 55%, ${preset.sky[2]})`,
        }}
      />
      <div
        className="ambience-moon absolute right-[10%] top-[12%] h-16 w-16 rounded-full sm:h-24 sm:w-24"
        style={{ background: preset.moon, boxShadow: `0 0 90px 12px ${preset.glow}` }}
      />
      <div
        className="ambience-fog absolute -left-1/4 top-1/4 h-56 w-[150%] rounded-full"
        style={{ background: `radial-gradient(closest-side, ${preset.fog}, transparent)` }}
      />
      <div
        className="ambience-fog ambience-fog-slow absolute -right-1/4 bottom-4 h-48 w-[140%] rounded-full"
        style={{ background: `radial-gradient(closest-side, ${preset.fog}, transparent)` }}
      />
      <div
        className="absolute inset-x-0 bottom-0 h-24"
        style={{ background: `linear-gradient(180deg, transparent, ${preset.ground})` }}
      />
    </div>
  )
}