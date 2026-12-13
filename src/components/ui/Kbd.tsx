import type { ReactNode } from 'react'

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="ml-1 inline-flex min-w-4 items-center justify-center rounded border border-current px-1 py-0.5 font-mono text-[9px] leading-none opacity-70">
      {children}
    </kbd>
  )
}
