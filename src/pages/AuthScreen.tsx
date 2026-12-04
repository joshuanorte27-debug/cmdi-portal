import { useEffect, useState } from 'react'
import { Ic, CmdiLogo } from '../components/ui'
import { useAuth } from '../auth/AuthProvider'
import { supabase, supabaseConfigured, friendlyError } from '../lib/supabase'
import { ForgotPassword } from './PasswordRecovery'

type Mode = 'signin' | 'signup' | 'forgot' | 'check-email'

const EMPTY_SIGNUP = { firstName: '', lastName: '', email: '', phone: '', password: '', confirm: '' }

const inputClass = 'w-full px-4 py-3 text-sm border border-gray-200 rounded-xl bg-gray-50 hover:border-[#008000] transition-colors'
const labelClass = 'block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5'

function Spinner({ label }: { label: string }) {
  return (
    <>
      <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z"/></svg>
      {label}
    </>
  )
}

export function AuthScreen({ initialMode = 'signin', initialNotice = '' }: { initialMode?: Mode; initialNotice?: string }) {
  const { signIn, signUp, notice } = useAuth()
  const [mode, setMode] = useState<Mode>(initialMode)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [form, setForm] = useState(EMPTY_SIGNUP)
  const [consent, setConsent] = useState(false)
  const [showPw, setShowPw] = useState(false)
  const [error, setError] = useState(initialNotice)
  const [success, setSuccess] = useState('')
  const [loading, setLoading] = useState(false)
  const [pendingEmail, setPendingEmail] = useState('')
  const [unconfirmed, setUnconfirmed] = useState(false)
  const [resendWait, setResendWait] = useState(0)
  useEffect(() => { if (resendWait > 0) { const t = setTimeout(() => setResendWait(w => w - 1), 1000); return () => clearTimeout(t) } }, [resendWait])

  async function resendConfirmation(to: string) {
    setError(''); setSuccess('')
    const { error: err } = await supabase.auth.resend({ type: 'signup', email: to.trim().toLowerCase(), options: { emailRedirectTo: window.location.origin } })
    if (err) return setError(friendlyError(err))
    setResendWait(60)
    setSuccess(`We sent a new confirmation link to ${to.trim()}. Check Spam too.`)
  }

  function switchMode(next: Mode) {
    setMode(next); setError(''); setSuccess(''); setShowPw(false); setUnconfirmed(false)
  }

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault(); setError(''); setSuccess(''); setLoading(true)
    const err = await signIn(email, password)
    setUnconfirmed(Boolean(err && /confirm your email/i.test(err)))
    if (err) setError(err)
    setLoading(false)
    // On success the AuthProvider loads the profile and App redirects by role.
  }

  async function handleSignUp(e: React.FormEvent) {
    e.preventDefault(); setError(''); setSuccess('')
    if (!form.firstName.trim() || !form.lastName.trim()) return setError('Please enter your first and last name.')
    if (form.phone && !/^(\+?63|0)9\d{9}$/.test(form.phone.replace(/[\s-]/g, ''))) return setError('Enter a valid PH mobile number, e.g. 09171234567.')
    if (form.password.length < 8) return setError('Password must be at least 8 characters.')
    if (form.password !== form.confirm) return setError('Passwords do not match.')
    if (!consent) return setError('Please agree to the Data Privacy notice to create an account.')
    setLoading(true)
    const result = await signUp({
      firstName: form.firstName, lastName: form.lastName, email: form.email,
      phone: form.phone.replace(/[\s-]/g, ''), password: form.password,
    })
    setLoading(false)
    if (result.error) return setError(result.error)
    if (result.needsConfirmation) {
      setPendingEmail(form.email.trim().toLowerCase()); setEmail(form.email.trim().toLowerCase()); setPassword('')
      setForm(EMPTY_SIGNUP); setConsent(false); setResendWait(60); setMode('check-email')
    }
    // Without email confirmation Supabase signs the user in right away and App shows onboarding.
  }

  const set = (key: keyof typeof EMPTY_SIGNUP) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm(current => ({ ...current, [key]: e.target.value }))

  return (
    <div className="min-h-screen flex">
      <div className="hidden md:flex w-[44%] bg-[#004d00] flex-col justify-between p-10 relative overflow-hidden">
        <div className="absolute -top-24 -left-24 w-80 h-80 rounded-full bg-white/[0.04]" />
        <div className="absolute top-1/3 -right-20 w-64 h-64 rounded-full bg-white/[0.04]" />
        <div className="absolute -bottom-16 left-10 w-48 h-48 rounded-full bg-white/[0.04]" />
        <div className="relative z-10">
          <CmdiLogo size="lg" className="mb-6" />
          <h1 className="text-4xl font-bold text-white leading-tight" style={{ fontFamily: 'DM Serif Display, serif' }}>CARD-MRI<br />Development<br />Institute</h1>
          <p className="text-green-300 text-sm mt-3 leading-relaxed max-w-xs">Student Registration &amp; Enrollment System — AY 2026–2027, First Semester</p>
        </div>
        <div className="relative z-10 border-t border-white/10 pt-5">
          <p className="text-xs text-green-400 uppercase tracking-widest mb-3">Enroll online, no lining up</p>
          <div className="flex flex-wrap gap-2">
            {['Create an account', 'Upload requirements', 'Enroll every year'].map(t => (
              <span key={t} className="text-xs bg-white/10 text-green-200 px-2.5 py-1 rounded-full">{t}</span>
            ))}
          </div>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center bg-white p-8">
        <div className="w-full max-w-sm">
          <div className="md:hidden text-center mb-8">
            <CmdiLogo size="lg" className="mx-auto mb-3" />
          </div>

          {mode === 'check-email' ? (
            <div className="space-y-5">
              <div className="w-14 h-14 rounded-2xl bg-green-50 text-[#005a00] flex items-center justify-center scale-110">{Ic.mail}</div>
              <div>
                <h2 className="text-2xl font-bold text-gray-900" style={{ fontFamily: 'DM Serif Display, serif' }}>Verify your email</h2>
                <p className="text-sm text-gray-500 mt-2">We sent a confirmation link to <span className="font-semibold text-gray-800">{pendingEmail}</span>. Open it on this device to activate your account.</p>
              </div>
              {error && <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2.5 text-sm text-red-600"><span className="shrink-0 mt-0.5">{Ic.warn}</span>{error}</div>}
              {success && <div className="px-4 py-3 bg-green-50 border border-green-200 rounded-xl flex items-start gap-2.5 text-sm text-[#005a00]"><span className="shrink-0 mt-0.5">{Ic.check}</span>{success}</div>}
              <ul className="text-xs text-gray-500 space-y-1.5 list-disc pl-4">
                <li>Check your Spam or Promotions folder if you don't see it.</li>
                <li>Your account can't be used until the email is confirmed.</li>
                <li>Wrong email? Just create the account again with the right one.</li>
              </ul>
              <button type="button" disabled={resendWait > 0} onClick={() => resendConfirmation(pendingEmail)}
                className="w-full py-3 rounded-xl border border-[#008000]/40 text-[#005a00] text-sm font-semibold hover:bg-green-50 disabled:text-gray-400 disabled:border-gray-200">
                {resendWait > 0 ? `Resend email in ${resendWait}s` : 'Resend confirmation email'}
              </button>
              <div className="flex justify-between text-xs">
                <button type="button" onClick={() => switchMode('signup')} className="text-gray-500 hover:text-gray-800 font-semibold">← Use a different email</button>
                <button type="button" onClick={() => switchMode('signin')} className="text-[#005a00] font-semibold hover:underline">I've confirmed, sign in</button>
              </div>
            </div>
          ) : mode === 'forgot' ? (
            <>
              {error && (
                <div className="mb-5 px-4 py-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2.5 text-sm text-red-600">
                  <span className="shrink-0 text-red-400 mt-0.5">{Ic.warn}</span>{error}
                </div>
              )}
              <ForgotPassword onBack={() => switchMode('signin')} />
            </>
          ) : (
          <>
          <div className="mb-8">
            <div className="grid grid-cols-2 gap-1 p-1 bg-gray-100 rounded-xl mb-7">
              <button type="button" onClick={() => switchMode('signin')}
                className={`py-2.5 px-3 rounded-lg text-sm font-semibold transition-all ${mode === 'signin' ? 'bg-white text-[#005a00] shadow-sm' : 'text-gray-400 hover:text-gray-600'}`}>
                Sign in
              </button>
              <button type="button" onClick={() => switchMode('signup')}
                className={`py-2.5 px-3 rounded-lg text-sm font-semibold transition-all ${mode === 'signup' ? 'bg-white text-[#005a00] shadow-sm' : 'text-gray-400 hover:text-gray-600'}`}>
                Create account
              </button>
            </div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-green-50 text-[#005a00] text-xs font-semibold mb-3">
              {mode === 'signin' ? Ic.lock : Ic.person} {mode === 'signin' ? 'Students, teachers & staff' : 'New student'}
            </div>
            <h2 className="text-2xl font-bold text-gray-900" style={{ fontFamily: 'DM Serif Display, serif' }}>
              {mode === 'signin' ? 'Sign in to CMDI Portal' : 'Create your student account'}
            </h2>
            <p className="text-sm text-gray-400 mt-1">
              {mode === 'signin'
                ? 'One login for everyone. We take you to the right portal.'
                : 'After signing up, choose your program and upload your requirements.'}
            </p>
          </div>

          {!supabaseConfigured && (
            <div className="mb-5 px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-700">
              Supabase is not connected. Add <span className="font-mono">VITE_SUPABASE_URL</span> and <span className="font-mono">VITE_SUPABASE_ANON_KEY</span> to your <span className="font-mono">.env</span> file, then restart <span className="font-mono">npm run dev</span>.
            </div>
          )}
          {(error || notice) && (
            <div className="mb-5 px-4 py-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2.5 text-sm text-red-600">
              <span className="shrink-0 text-red-400 mt-0.5">{Ic.warn}</span>{error || notice}
            </div>
          )}
          {success && (
            <div className="mb-5 px-4 py-3 bg-green-50 border border-green-200 rounded-xl flex items-start gap-2.5 text-sm text-[#005a00]">
              <span className="shrink-0 mt-0.5">{Ic.check}</span>{success}
            </div>
          )}

          {mode === 'signin' ? (
            <form onSubmit={handleSignIn} className="space-y-4">
              <div>
                <label className={labelClass} htmlFor="signin-email">Email Address</label>
                <input id="signin-email" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)}
                  placeholder="you@example.com" required className={inputClass} />
              </div>
              <div>
                <label className={labelClass} htmlFor="signin-password">Password</label>
                <div className="relative">
                  <input id="signin-password" type={showPw ? 'text' : 'password'} autoComplete="current-password" value={password}
                    onChange={e => setPassword(e.target.value)} placeholder="••••••••" required className={`${inputClass} pr-12`} />
                  <button type="button" onClick={() => setShowPw(v => !v)} aria-label={showPw ? 'Hide password' : 'Show password'}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">{Ic.eye(showPw)}</button>
                </div>
              </div>
              {unconfirmed && (
                <button type="button" disabled={resendWait > 0} onClick={() => resendConfirmation(email)}
                  className="w-full py-2.5 rounded-xl border border-[#008000]/40 text-[#005a00] text-xs font-semibold hover:bg-green-50 disabled:text-gray-400 disabled:border-gray-200">
                  {resendWait > 0 ? `Resend in ${resendWait}s` : `Resend confirmation link to ${email || 'my email'}`}
                </button>
              )}
              <div className="flex justify-end -mt-1">
                <button type="button" onClick={() => switchMode('forgot')} className="text-xs font-semibold text-[#005a00] hover:underline">Forgot password?</button>
              </div>
              <button type="submit" disabled={loading || !supabaseConfigured}
                className="w-full py-3 bg-[#005a00] hover:bg-[#004000] disabled:opacity-60 text-white font-semibold text-sm rounded-xl transition-colors shadow-sm flex items-center justify-center gap-2">
                {loading ? <Spinner label="Signing in…" /> : 'Sign In'}
              </button>
              <p className="text-xs text-gray-400 text-center pt-2">
                New student?{' '}
                <button type="button" onClick={() => switchMode('signup')} className="text-[#005a00] font-semibold hover:underline">Create an account</button>
              </p>
            </form>
          ) : (
            <form onSubmit={handleSignUp} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClass} htmlFor="su-first">First name</label>
                  <input id="su-first" autoComplete="given-name" value={form.firstName} onChange={set('firstName')} required className={inputClass} />
                </div>
                <div>
                  <label className={labelClass} htmlFor="su-last">Last name</label>
                  <input id="su-last" autoComplete="family-name" value={form.lastName} onChange={set('lastName')} required className={inputClass} />
                </div>
              </div>
              <div>
                <label className={labelClass} htmlFor="su-email">Email Address</label>
                <input id="su-email" type="email" autoComplete="email" value={form.email} onChange={set('email')} placeholder="you@example.com" required className={inputClass} />
              </div>
              <div>
                <label className={labelClass} htmlFor="su-phone">Mobile number</label>
                <input id="su-phone" type="tel" autoComplete="tel" value={form.phone} onChange={set('phone')} placeholder="09171234567" className={inputClass} />
              </div>
              <div>
                <label className={labelClass} htmlFor="su-pw">Password</label>
                <div className="relative">
                  <input id="su-pw" type={showPw ? 'text' : 'password'} autoComplete="new-password" value={form.password} onChange={set('password')}
                    placeholder="At least 8 characters" required className={`${inputClass} pr-12`} />
                  <button type="button" onClick={() => setShowPw(v => !v)} aria-label={showPw ? 'Hide password' : 'Show password'}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">{Ic.eye(showPw)}</button>
                </div>
              </div>
              <div>
                <label className={labelClass} htmlFor="su-confirm">Confirm password</label>
                <input id="su-confirm" type={showPw ? 'text' : 'password'} autoComplete="new-password" value={form.confirm} onChange={set('confirm')} required className={inputClass} />
              </div>
              <label className="flex items-start gap-2.5 text-xs text-gray-500 leading-relaxed cursor-pointer">
                <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} className="mt-0.5 accent-[#008000]" />
                <span>
                  I agree that CMDI may collect and process my personal information for registration and enrollment,
                  in line with the Data Privacy Act of 2012 (RA 10173).
                </span>
              </label>
              <button type="submit" disabled={loading || !supabaseConfigured}
                className="w-full py-3 bg-[#005a00] hover:bg-[#004000] disabled:opacity-60 text-white font-semibold text-sm rounded-xl transition-colors shadow-sm flex items-center justify-center gap-2">
                {loading ? <Spinner label="Creating account…" /> : 'Create account'}
              </button>
              <p className="text-[11px] text-gray-400 text-center">Teachers and staff: sign up here too. The registrar will upgrade your account.</p>
            </form>
          )}
          </>
          )}
        </div>
      </div>
    </div>
  )
}
