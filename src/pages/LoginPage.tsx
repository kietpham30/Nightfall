import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AuthLayout } from '../components/layout/AuthLayout'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { mapAuthError } from '../lib/authErrors'
import { useT } from '../lib/lang'
import { supabase } from '../lib/supabase'
import { useAuthStore } from '../stores/authStore'

export function LoginPage() {
  const t = useT()
  const navigate = useNavigate()
  const session = useAuthStore((s) => s.session)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (session) navigate('/menu', { replace: true })
  }, [session, navigate])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError(null)

    if (!supabase) {
      setError(t('Supabase is not configured. Check your .env file.', 'Supabase chưa được cấu hình. Hãy kiểm tra tệp .env.'))
      return
    }

    setLoading(true)
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    })
    setLoading(false)

    if (signInError) {
      setError(mapAuthError(signInError.message))
      return
    }
    navigate('/menu', { replace: true })
  }

  return (
    <AuthLayout
      title={t('Welcome back', 'Chào mừng trở lại')}
      subtitle={t('The village has been waiting.', 'Ngôi làng vẫn đang chờ bạn.')}
      footer={
        <>
          {t('No account yet?', 'Chưa có tài khoản?')}{' '}
          <Link to="/register" className="text-gold hover:underline">
            {t('Create one', 'Tạo ngay')}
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
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
        />
        <Input
          label={t('Password', 'Mật khẩu')}
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="••••••••"
        />
        <div className="-mt-2 text-right">
          <Link to="/forgot-password" className="text-xs text-moonlight/70 transition hover:text-gold">
            {t('Forgot password?', 'Quên mật khẩu?')}
          </Link>
        </div>

        {error && (
          <p role="alert" className="rounded-lg border border-crimson/40 bg-crimson/10 px-3 py-2 text-xs text-crimson">
            {error}
          </p>
        )}

        <Button type="submit" loading={loading} className="mt-1 w-full">
          {t('Sign in', 'Đăng nhập')}
        </Button>
      </form>
    </AuthLayout>
  )
}
