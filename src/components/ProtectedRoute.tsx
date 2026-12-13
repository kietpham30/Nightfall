import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { MoonLoader } from './ui/MoonLoader'
import { useAuthStore } from '../stores/authStore'

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const ready = useAuthStore((s) => s.ready)
  const session = useAuthStore((s) => s.session)

  if (!ready) return <MoonLoader />
  if (!session) return <Navigate to="/login" replace />
  return children
}
