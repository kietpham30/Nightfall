import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AuthLayout } from '../components/layout/AuthLayout'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { mapAuthError } from '../lib/authErrors'
import { useT } from '../lib/lang'
import { supabase } from '../lib/supabase'

export function ForgotPasswordPage() {
  const t = useT()
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [sentTo, setSentTo] = useState<string | null>(null)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError(null)
    const address = email.trim()

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setError(t('Enter a valid email address.', 'Nhập địa chỉ email hợp lệ.'))
      return
    }
    if (!supabase) {
      setError(
        t('Supabase is not configured. Check your .env file.', 'Supabase chưa được cấu hình. Hãy kiểm tra tệp .env.'),
      )
      return
    }

    setLoading(true)
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(address, {
      redirectTo: `${window.location.origin}/reset-password`,
    })
    setLoading(false)

    if (resetError) {
      setError(mapAuthError(resetError.message))
      return
    }
    setSentTo(address)
  }

  if (sentTo) {
    return (
      <AuthLayout
        title={t('Check your email', 'Kiểm tra email')}
        subtitle={t('The ravens are on their way.', 'Chim quạ đã lên đường.')}
        footer={
          <Link to="/login" className="text-gold hover:underline">
            {t('Back to sign in', 'Về trang đăng nhập')}
          </Link>
        }
      >
        <div className="flex flex-col items-center gap-3 text-center">
          <p className="text-sm leading-relaxed text-white/70">
            {t(
              'If an account exists for',
              'Nếu có tài khoản với địa chỉ',
            )}{' '}
            <span className="font-medium text-gold">{sentTo}</span>
            {t(
              ', a reset link is on its way. Open it to choose a new password.',
              ', một liên kết đặt lại mật khẩu đang được gửi tới. Mở liên kết để chọn mật khẩu mới.',
            )}
          </p>
          <button
            type="button"
            onClick={() => setSentTo(null)}
            className="text-xs text-white/45 underline-offset-4 transition hover:text-white/80 hover:underline"
          >
            {t('Use a different email', 'Dùng email khác')}
          </button>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title={t('Forgot password', 'Quên mật khẩu')}
      subtitle={t('We will send a link to open the gate again.', 'Chúng tôi sẽ gửi liên kết để mở lại cổng làng.')}
      footer={
        <>
          {t('Remembered it?', 'Nhớ ra rồi?')}{' '}
          <Link to="/login" className="text-gold hover:underline">
            {t('Sign in', 'Đăng nhập')}
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
        <Input
          label={t('Email', 'Email')}
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
        />

        {error && (
          <p role="alert" className="rounded-lg border border-crimson/40 bg-crimson/10 px-3 py-2 text-xs text-crimson">
            {error}
          </p>
        )}

        <Button type="submit" loading={loading} className="mt-1 w-full">
          {t('Send reset link', 'Gửi liên kết đặt lại')}
        </Button>
      </form>
    </AuthLayout>
  )
}
