import type { ReactNode } from 'react'
import { LangToggle } from '../ui/LangToggle'

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
}) {
  return (
    <main className="relative flex min-h-full items-center justify-center overflow-hidden px-6 py-16">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-32 h-96 w-96 rounded-full bg-moonlight/10 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-40 right-0 h-80 w-80 rounded-full bg-crimson/10 blur-3xl"
      />

      <div className="absolute right-4 top-4 z-10">
        <LangToggle />
      </div>

      <section className="relative w-full max-w-sm">
        <h1 className="text-center font-display text-4xl font-bold tracking-wide text-white">{title}</h1>
        {subtitle && <p className="mt-2 text-center text-sm text-moonlight/70">{subtitle}</p>}
        <div className="mt-8 rounded-2xl border border-white/8 bg-charcoal/60 p-7 shadow-2xl shadow-black/40 backdrop-blur">
          {children}
        </div>
        {footer && <div className="mt-6 text-center text-sm text-white/50">{footer}</div>}
      </section>
    </main>
  )
}
