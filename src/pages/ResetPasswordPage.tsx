import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AuthLayout } from '../components/layout/AuthLayout'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { mapAuthError } from '../lib/authErrors'
import { useT } from '../lib/lang'
import { supabase } from '../lib/supabase'

type Phase = 'checking' | 'ready' | 'invalid' | 'done'

export function ResetPasswordPage() {
  const t = useT()
  const [phase, setPhase] = useState<Phase>('checking')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const sb = supabase
    if (!sb) {
      setPhase('invalid')
      return
    }

    const params = new URL(window.location.href)
    const hash = new URLSearchParams(params.hash.replace(/^#/, ''))
    const linkError =
      hash.get('error_description') ??
      params.searchParams.get('error_description') ??
      hash.get('error') ??
      params.searchParams.get('error')
    if (linkError) {
      setPhase('invalid')
      return
    }

    let active = true
    const { data } = sb.auth.onAuthStateChange((event, session) => {
      if (!active) return
      if (event === 'PASSWORD_RECOVERY' || (event === 'SIGNED_IN' && session)) {
        setPhase('ready')
      }
    })

    void sb.auth.getSession().then(({ data: sessionData }) => {
      if (!active) return
      if (sessionData.session) {
        setPhase('ready')
        return
      }
      // The client parses recovery tokens on load; give it a moment before
      // declaring the link stale.
      window.setTimeout(() => {
        if (active) setPhase((current) => (current === 'checking' ? 'invalid' : current))
      }, 2500)
    })

    return () => {
      active = false
      data.subscription.unsubscribe()
    }
  }, [])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError(null)
    const errors: Record<string, string> = {}
    if (password.length < 8) {
      errors.password = t('Password must be at least 8 characters.', 'Mật khẩu phải có ít nhất 8 ký tự.')
    }
    if (confirm !== password) {
      errors.confirm = t('Passwords do not match.', 'Mật khẩu không khớp.')
    }
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return
    if (!supabase) return

    setLoading(true)
    const { error: updateError } = await supabase.auth.updateUser({ password })
    setLoading(false)

    if (updateError) {
      setError(mapAuthError(updateError.message))
      return
    }
    setPhase('done')
  }

  if (phase === 'checking') {
    return (
      <AuthLayout title={t('Checking the link', 'Đang kiểm tra liên kết')}>
        <p className="text-center text-sm text-white/55">
          {t('One moment while we read the seal.', 'Chờ một chút để đọc con dấu.')}
        </p>
      </AuthLayout>
    )
  }

  if (phase === 'invalid') {
    return (
      <AuthLayout
        title={t('Link expired', 'Liên kết đã hết hạn')}
        subtitle={t('This seal no longer opens the gate.', 'Con dấu này không còn mở được cổng.')}
        footer={
          <Link to="/login" className="text-gold hover:underline">
            {t('Back to sign in', 'Về trang đăng nhập')}
          </Link>
        }
      >
        <p className="text-center text-sm leading-relaxed text-white/60">
          {t(
            'Reset links can only be used once and expire quickly. Request a fresh one and try again.',
            'Liên kết đặt lại chỉ dùng được một lần và hết hạn khá nhanh. Hãy yêu cầu liên kết mới rồi thử lại.',
          )}
        </p>
        <Link
          to="/forgot-password"
          className="mt-5 flex w-full items-center justify-center rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-midnight transition hover:brightness-110"
        >
          {t('Request a new link', 'Yêu cầu liên kết mới')}
        </Link>
      </AuthLayout>
    )
  }

  if (phase === 'done') {
    return (
      <AuthLayout
        title={t('Password changed', 'Đã đổi mật khẩu')}
        subtitle={t('The new seal is set.', 'Con dấu mới đã được đóng.')}
      >
        <p className="text-center text-sm leading-relaxed text-white/60">
          {t(
            'You are still signed in. Welcome back to the village.',
            'Bạn vẫn đang đăng nhập. Chào mừng trở lại ngôi làng.',
          )}
        </p>
        <Link
          to="/menu"
          className="mt-5 flex w-full items-center justify-center rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-midnight transition hover:brightness-110"
        >
          {t('Enter the village', 'Vào làng')}
        </Link>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title={t('New password', 'Mật khẩu mới')}
      subtitle={t('Choose a seal only you know.', 'Chọn một con dấu chỉ bạn biết.')}
      footer={
        <Link to="/login" className="text-gold hover:underline">
          {t('Back to sign in', 'Về trang đăng nhập')}
        </Link>
      }
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
        <Input
          label={t('New password', 'Mật khẩu mới')}
          type="password"
          autoComplete="new-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={fieldErrors.password}
          hint={t('At least 8 characters.', 'Ít nhất 8 ký tự.')}
          placeholder="••••••••"
        />
        <Input
          label={t('Confirm password', 'Nhập lại mật khẩu')}
          type="password"
          autoComplete="new-password"
          required
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          error={fieldErrors.confirm}
          placeholder="••••••••"
        />

        {error && (
          <p role="alert" className="rounded-lg border border-crimson/40 bg-crimson/10 px-3 py-2 text-xs text-crimson">
            {error}
          </p>
        )}

        <Button type="submit" loading={loading} className="mt-1 w-full">
          {t('Save new password', 'Lưu mật khẩu mới')}
        </Button>
      </form>
    </AuthLayout>
  )
}
