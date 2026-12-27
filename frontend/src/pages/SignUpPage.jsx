import React, { useState } from 'react'
import { Eye, EyeOff, Scale, UserPlus } from 'lucide-react'
import { api } from '../api/client'
import { InfoCallout } from '../components/StatusBadge'

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export default function SignUpPage({ onGoToLogin }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setSuccess('')

    const trimmedEmail = email.trim().toLowerCase()
    if (!trimmedEmail || !EMAIL_RE.test(trimmedEmail)) {
      setError('Please enter a valid email address.')
      return
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.')
      return
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    setLoading(true)
    try {
      const res = await api.signup({
        email: trimmedEmail,
        password,
        confirm_password: confirmPassword,
      })
      setSuccess(res.message || 'Account created successfully. You can now log in.')
      setPassword('')
      setConfirmPassword('')
    } catch (err) {
      setError(err.message || 'Unable to create account.')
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
          <p className="text-sm text-[#52606d]">Create your account to save comparisons and reports</p>
        </div>

        <form onSubmit={handleSubmit} className="card p-6 sm:p-8 space-y-5" noValidate>
          <div>
            <h2 className="text-lg font-semibold text-[#1f2933]">Sign Up</h2>
            <p className="text-xs text-[#7b8794] mt-0.5">
              Use a valid email and a password of at least 8 characters.
            </p>
          </div>

          {error && <InfoCallout tone="rose">{error}</InfoCallout>}
          {success && (
            <InfoCallout tone="emerald" title="Account Created">
              {success}{' '}
              <button
                type="button"
                onClick={onGoToLogin}
                className="font-semibold underline hover:text-emerald-950"
              >
                Go to Login
              </button>
            </InfoCallout>
          )}

          <div className="space-y-4">
            <div>
              <label htmlFor="signup-email" className="block text-xs font-medium text-[#323f4b] mb-1">
                Email Address
              </label>
              <input
                id="signup-email"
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
              <label htmlFor="signup-password" className="block text-xs font-medium text-[#323f4b] mb-1">
                Password
              </label>
              <div className="relative">
                <input
                  id="signup-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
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

            <div>
              <label htmlFor="signup-confirm-password" className="block text-xs font-medium text-[#323f4b] mb-1">
                Confirm Password
              </label>
              <div className="relative">
                <input
                  id="signup-confirm-password"
                  type={showConfirm ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  className="input-field pr-10"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((v) => !v)}
                  className="absolute right-2.5 top-2.5 rounded-lg p-1 text-[#7b8794] hover:text-[#1f2933]"
                  aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                >
                  {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </div>

          <button type="submit" disabled={loading} className="btn-primary w-full">
            <UserPlus className="h-4 w-4" />
            {loading ? 'Creating Account…' : 'Create Account'}
          </button>

          <p className="text-center text-xs text-[#52606d] pt-1">
            Already have an account?{' '}
            <button
              type="button"
              onClick={onGoToLogin}
              className="font-semibold text-teal-700 hover:underline"
            >
              Log In
            </button>
          </p>
        </form>
      </div>
    </div>
  )
}
