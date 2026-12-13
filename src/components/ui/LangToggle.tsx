import { Languages } from 'lucide-react'
import { setLang, useLang } from '../../lib/lang'

export function LangToggle({
  compact = false,
  className = '',
}: {
  compact?: boolean
  className?: string
}) {
  const lang = useLang()
  const vi = lang === 'vi'

  return (
    <button
      type="button"
      onClick={() => setLang(vi ? 'en' : 'vi')}
      aria-label={vi ? 'Switch to English' : 'Chuyển sang tiếng Việt'}
      aria-pressed={vi}
      title={vi ? 'Switch to English' : 'Chuyển sang tiếng Việt'}
      className={
        compact
          ? `flex h-9 items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.03] px-2.5 text-[11px] tracking-wide text-white/75 transition hover:border-white/30 hover:text-white ${className}`
          : `flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.03] px-3 py-2 text-sm text-white/80 transition hover:border-white/30 hover:bg-white/[0.06] ${className}`
      }
    >
      <Languages aria-hidden className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
      {vi ? 'English' : 'Tiếng Việt'}
    </button>
  )
}
