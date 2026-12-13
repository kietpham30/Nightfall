import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AuthLayout } from '../components/layout/AuthLayout'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { mapAuthError } from '../lib/authErrors'
import { useT } from '../lib/lang'
import { supabase } from '../lib/supabase'

export function RegisterPage() {
  const t = useT()
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null)

  function validate(): boolean {
    const errors: Record<string, string> = {}
    const name = username.trim()
    if (name.length < 3 || name.length > 24) {
      errors.username = t('Username must be 3–24 characters.', 'Tên hiển thị phải từ 3–24 ký tự.')
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = t('Enter a valid email address.', 'Nhập địa chỉ email hợp lệ.')
    }
    if (password.length < 8) {
      errors.password = t('Password must be at least 8 characters.', 'Mật khẩu phải có ít nhất 8 ký tự.')
    }
    if (confirm !== password) {
      errors.confirm = t('Passwords do not match.', 'Mật khẩu không khớp.')
    }
    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError(null)
    if (!validate()) return

    if (!supabase) {
      setError(t('Supabase is not configured. Check your .env file.', 'Supabase chưa được cấu hình. Hãy kiểm tra tệp .env.'))
      return
    }

    setLoading(true)

    const { data: available, error: rpcError } = await supabase.rpc('is_username_available', {
      candidate: username.trim(),
    })
    if (rpcError) {
      setLoading(false)
      setError(t('Could not verify that username right now. Please try again.', 'Không thể kiểm tra tên hiển thị lúc này. Vui lòng thử lại.'))
      return
    }
    if (!available) {
      setLoading(false)
      setFieldErrors({ username: t('That name is already taken.', 'Tên này đã có người dùng.') })
      return
    }

    const { data, error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: { username: username.trim() },
        emailRedirectTo: `${window.location.origin}/login`,
      },
    })
    setLoading(false)

    if (signUpError) {
      setError(mapAuthError(signUpError.message))
      return
    }
    if (data.session) {
      navigate('/menu', { replace: true })
      return
    }
    setSubmittedEmail(email.trim())
  }

  if (submittedEmail) {
    return (
      <AuthLayout
        title={t('Check your email', 'Kiểm tra email')}
        subtitle={t('One last step before the gates open.', 'Một bước cuối trước khi cổng làng mở.')}
      >
        <div className="flex flex-col gap-4 text-center">
          <p className="text-sm leading-relaxed text-white/70">
            {t('We sent a confirmation link to', 'Chúng tôi đã gửi liên kết xác nhận đến')}{' '}
            <span className="font-medium text-gold">{submittedEmail}</span>
            {t(
              '. Open it to activate your account, then sign in.',
              '. Mở liên kết để kích hoạt tài khoản, rồi đăng nhập.',
            )}
          </p>
          <Link
            to="/login"
            className="mt-2 inline-flex items-center justify-center rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-midnight transition hover:brightness-110"
          >
            {t('Go to sign in', 'Đi tới đăng nhập')}
          </Link>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title={t('Join the village', 'Tham gia ngôi làng')}
      subtitle={t('Choose the name your neighbors will fear.', 'Chọn cái tên khiến hàng xóm phải khiếp sợ.')}
      footer={
        <>
          {t('Already have an account?', 'Đã có tài khoản?')}{' '}
          <Link to="/login" className="text-gold hover:underline">
            {t('Sign in', 'Đăng nhập')}
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
        <Input
          label={t('Username', 'Tên hiển thị')}
          autoComplete="username"
          required
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder={t('e.g. moonwatcher', 'vd: ngamtrang')}
          error={fieldErrors.username}
          hint={
            !fieldErrors.username
              ? t('3–24 characters, visible to other players.', 'Từ 3–24 ký tự, hiển thị với người chơi khác.')
              : undefined
          }
        />
        <Input
          label={t('Email', 'Email')}
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          error={fieldErrors.email}
        />
        <Input
          label={t('Password', 'Mật khẩu')}
          type="password"
          autoComplete="new-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={t('At least 8 characters', 'Ít nhất 8 ký tự')}
          error={fieldErrors.password}
        />
        <Input
          label={t('Confirm password', 'Xác nhận mật khẩu')}
          type="password"
          autoComplete="new-password"
          required
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          placeholder={t('Repeat your password', 'Nhập lại mật khẩu')}
          error={fieldErrors.confirm}
        />

        {error && (
          <p role="alert" className="rounded-lg border border-crimson/40 bg-crimson/10 px-3 py-2 text-xs text-crimson">
            {error}
          </p>
        )}

        <Button type="submit" loading={loading} className="mt-1 w-full">
          {t('Create account', 'Tạo tài khoản')}
        </Button>
      </form>
    </AuthLayout>
  )
}
