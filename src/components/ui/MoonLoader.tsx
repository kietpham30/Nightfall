import { useT } from '../../lib/lang'

export function MoonLoader({ label }: { label?: string }) {
  const t = useT()
  const text = label ?? t('Entering the village…', 'Đang vào làng…')
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-4">
      <span
        aria-hidden
        className="h-10 w-10 animate-pulse rounded-full bg-moonlight/80 shadow-[0_0_40px_6px_rgba(169,195,232,0.35)]"
      />
      <p className="text-xs tracking-[0.3em] text-white/40 uppercase">{text}</p>
    </div>
  )
}
