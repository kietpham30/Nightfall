import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AuthLayout } from '../components/layout/AuthLayout'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { mapAuthError } from '../lib/authErrors'
import { supabase } from '../lib/supabase'

export function RegisterPage() {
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
      errors.username = 'Username must be 3–24 characters.'
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = 'Enter a valid email address.'
    }
    if (password.length < 8) {
      errors.password = 'Password must be at least 8 characters.'
    }
    if (confirm !== password) {
      errors.confirm = 'Passwords do not match.'
    }
    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError(null)
    if (!validate()) return

    if (!supabase) {
      setError('Supabase is not configured. Check your .env file.')
      return
    }

    setLoading(true)

    const { data: available, error: rpcError } = await supabase.rpc('is_username_available', {
      candidate: username.trim(),
    })
    if (rpcError) {
      setLoading(false)
      setError('Could not verify that username right now. Please try again.')
      return
    }
    if (!available) {
      setLoading(false)
      setFieldErrors({ username: 'That name is already taken.' })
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
      <AuthLayout title="Check your email" subtitle="One last step before the gates open.">
        <div className="flex flex-col gap-4 text-center">
          <p className="text-sm leading-relaxed text-white/70">
            We sent a confirmation link to{' '}
            <span className="font-medium text-gold">{submittedEmail}</span>. Open it to activate
            your account, then sign in.
          </p>
          <Link
            to="/login"
            className="mt-2 inline-flex items-center justify-center rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-midnight transition hover:brightness-110"
          >
            Go to sign in
          </Link>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title="Join the village"
      subtitle="Choose the name your neighbors will fear."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="text-gold hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
        <Input
          label="Username"
          autoComplete="username"
          required
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="e.g. moonwatcher"
          error={fieldErrors.username}
          hint={!fieldErrors.username ? '3–24 characters, visible to other players.' : undefined}
        />
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          error={fieldErrors.email}
        />
        <Input
          label="Password"
          type="password"
          autoComplete="new-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="At least 8 characters"
          error={fieldErrors.password}
        />
        <Input
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          required
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          placeholder="Repeat your password"
          error={fieldErrors.confirm}
        />

        {error && (
          <p role="alert" className="rounded-lg border border-crimson/40 bg-crimson/10 px-3 py-2 text-xs text-crimson">
            {error}
          </p>
        )}

        <Button type="submit" loading={loading} className="mt-1 w-full">
          Create account
        </Button>
      </form>
    </AuthLayout>
  )
}
