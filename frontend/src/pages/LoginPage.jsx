import React, { useState } from 'react'
import { Eye, EyeOff, LogIn, Scale } from 'lucide-react'
import { api } from '../api/client'
import { InfoCallout } from '../components/StatusBadge'

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export default function LoginPage({ onLoginSuccess, onGoToSignUp, sessionMessage }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    const trimmedEmail = email.trim().toLowerCase()
    if (!trimmedEmail || !EMAIL_RE.test(trimmedEmail)) {
      setError('Please enter a valid email address.')
      return
    }
    if (!password) {
      setError('Please enter your password.')
      return
    }

    setLoading(true)
    try {
      const res = await api.login({ email: trimmedEmail, password })
      onLoginSuccess(res.user)
    } catch (err) {
      setError(err.message || 'Invalid email or password.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#f7f6f2] flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-teal-700 text-white flex items-center justify-center shadow-sm">
            <Scale className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold text-[#1f2933] tracking-tight">SmartResearch AI</h1>
          <p className="text-sm text-[#52606d]">Sign in to access your private research workspace</p>
        </div>

        <form onSubmit={handleSubmit} className="card p-6 sm:p-8 space-y-5" noValidate>
          <div>
            <h2 className="text-lg font-semibold text-[#1f2933]">Log In</h2>
            <p className="text-xs text-[#7b8794] mt-0.5">
              Enter your registered email and password.
            </p>
          </div>

          {sessionMessage && !error && (
            <InfoCallout tone="amber">{sessionMessage}</InfoCallout>
          )}
          {error && <InfoCallout tone="rose">{error}</InfoCallout>}

          <div className="space-y-4">
            <div>
              <label htmlFor="login-email" className="block text-xs font-medium text-[#323f4b] mb-1">
                Email Address
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="input-field"
                required
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-xs font-medium text-[#323f4b] mb-1">
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="input-field pr-10"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-2.5 rounded-lg p-1 text-[#7b8794] hover:text-[#1f2933]"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </div>

          <button type="submit" disabled={loading} className="btn-primary w-full">
            <LogIn className="h-4 w-4" />
            {loading ? 'Logging in…' : 'Log In'}
          </button>

          <p className="text-center text-xs text-[#52606d] pt-1">
            Don&apos;t have an account?{' '}
            <button
              type="button"
              onClick={onGoToSignUp}
              className="font-semibold text-teal-700 hover:underline"
            >
              Sign Up
            </button>
          </p>
        </form>
      </div>
    </div>
  )
}
