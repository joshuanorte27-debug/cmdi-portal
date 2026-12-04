import { useEffect, useState } from 'react'
import { Ic, CmdiLogo } from '../components/ui'
import { useAuth } from '../auth/AuthProvider'
import { supabase, friendlyError, maskPhone, toE164PH } from '../lib/supabase'

const input = 'w-full px-4 py-3 text-sm border border-gray-200 rounded-xl bg-gray-50 hover:border-[#008000] transition-colors'
const label = 'block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5'
const primary = 'w-full py-3 bg-[#005a00] hover:bg-[#004000] disabled:opacity-60 text-white font-semibold text-sm rounded-xl transition-colors shadow-sm'

type Method = 'choose' | 'email' | 'sms' | 'code'

function Alert({ tone, children }: { tone: 'error' | 'ok'; children: React.ReactNode }) {
  return tone === 'error'
    ? <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2.5 text-sm text-red-600"><span className="shrink-0 mt-0.5">{Ic.warn}</span><span>{children}</span></div>
    : <div className="px-4 py-3 bg-green-50 border border-green-200 rounded-xl flex items-start gap-2.5 text-sm text-[#005a00]"><span className="shrink-0 mt-0.5">{Ic.check}</span><span>{children}</span></div>
}

/** Seconds left before another code/link can be requested */
function useCooldown() {
  const [left, setLeft] = useState(0)
  useEffect(() => {
    if (left <= 0) return
    const t = setTimeout(() => setLeft(l => l - 1), 1000)
    return () => clearTimeout(t)
  }, [left])
  return [left, () => setLeft(60), () => setLeft(0)] as const
}

/**
 * Forgot password: choose an email link (Gmail or any inbox) or a 6-digit text-message code.
 * Used on the login screen and in My Account. `lockedEmail` / `verifiedPhone` prefill and lock the
 * account's own details when the user is already signed in.
 */
export function ForgotPassword({ onBack, lockedEmail, verifiedPhone, compact = false }: {
  onBack?: () => void
  lockedEmail?: string
  verifiedPhone?: string | null
  compact?: boolean
}) {
  const { startRecovery, finishRecovery } = useAuth()
  const [method, setMethod] = useState<Method>('choose')
  const [email, setEmail] = useState(lockedEmail ?? '')
  const [phone, setPhone] = useState('')
  const [sentTo, setSentTo] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')
  const [busy, setBusy] = useState(false)
  // Separate waits for email and text so using one doesn't block the other
  const [emailWait, startEmailWait] = useCooldown()
  const [smsWait, startSmsWait] = useCooldown()

  function go(next: Method) { setMethod(next); setError(''); setOk('') }

  async function sendEmail(e?: React.FormEvent) {
    e?.preventDefault(); setError(''); setOk('')
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter the email address of your account.')
    setBusy(true)
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/reset-password` })
    setBusy(false)
    if (err) return setError(friendlyError(err))
    startEmailWait()
    // Same message whether or not the account exists, so nobody can test which emails are registered.
    setOk(`If an account uses ${email.trim()}, a reset link is on its way. Open it on this device, then choose a new password. Check Spam too.`)
  }

  async function sendSms(e?: React.FormEvent) {
    e?.preventDefault(); setError(''); setOk('')
    const e164 = verifiedPhone ? `+${verifiedPhone.replace(/^\+/, '')}` : toE164PH(phone)
    if (!e164) return setError('Enter a valid PH mobile number, e.g. 0917 123 4567.')
    setBusy(true)
    const { error: err } = await supabase.auth.signInWithOtp({ phone: e164, options: { shouldCreateUser: false } })
    setBusy(false)
    if (err) return setError(friendlyError(err))
    startSmsWait(); setSentTo(e164); setCode(''); go('code')
    setOk(`We texted a 6-digit code to ${maskPhone(e164)}. It expires in a few minutes.`)
  }

  async function verifyCode(e: React.FormEvent) {
    e.preventDefault(); setError('')
    if (!/^\d{6}$/.test(code.trim())) return setError('Enter the 6-digit code from the text message.')
    setBusy(true)
    startRecovery() // the next screen after signing in with the code is "choose a new password"
    const { error: err } = await supabase.auth.verifyOtp({ phone: sentTo, token: code.trim(), type: 'sms' })
    setBusy(false)
    if (err) { finishRecovery(); setError(friendlyError(err)) }
  }

  return (
    <div className={compact ? 'space-y-4' : 'space-y-5'}>
      {!compact && (
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-green-50 text-[#005a00] text-xs font-semibold mb-3">{Ic.lock} Account recovery</div>
          <h2 className="text-2xl font-bold text-gray-900" style={{ fontFamily: 'DM Serif Display, serif' }}>Forgot your password?</h2>
          <p className="text-sm text-gray-400 mt-1">Choose how we should send you a way back in.</p>
        </div>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      {ok && <Alert tone="ok">{ok}</Alert>}

      {method === 'choose' && (
        <div className="space-y-3">
          <button type="button" onClick={() => go('email')} className="w-full text-left p-4 rounded-2xl border border-gray-200 hover:border-[#008000] hover:bg-green-50/40 flex items-start gap-3 transition-colors">
            <span className="w-10 h-10 rounded-xl bg-green-50 text-[#005a00] flex items-center justify-center shrink-0">{Ic.mail}</span>
            <span><span className="block text-sm font-semibold text-gray-800">Email me a reset link</span>
              <span className="block text-xs text-gray-500 mt-0.5">{lockedEmail ? `Sent to ${lockedEmail}` : 'Sent to your Gmail or the email you signed up with'}</span></span>
          </button>
          <button type="button" onClick={() => go('sms')} className="w-full text-left p-4 rounded-2xl border border-gray-200 hover:border-[#008000] hover:bg-green-50/40 flex items-start gap-3 transition-colors">
            <span className="w-10 h-10 rounded-xl bg-green-50 text-[#005a00] flex items-center justify-center shrink-0 text-lg">📱</span>
            <span><span className="block text-sm font-semibold text-gray-800">Text me a code</span>
              <span className="block text-xs text-gray-500 mt-0.5">{verifiedPhone ? `Sent to ${maskPhone(verifiedPhone)}` : 'Works if you verified your mobile number in My Account'}</span></span>
          </button>
        </div>
      )}

      {method === 'email' && (
        <form onSubmit={sendEmail} className="space-y-4">
          <div><label className={label} htmlFor="fp-email">Email address</label>
            <input id="fp-email" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} readOnly={Boolean(lockedEmail)}
              placeholder="you@gmail.com" className={`${input} ${lockedEmail ? 'text-gray-500' : ''}`} /></div>
          <button type="submit" disabled={busy || emailWait > 0} className={primary}>{busy ? 'Sending…' : emailWait > 0 ? `Send again in ${emailWait}s` : ok ? 'Send another link' : 'Send reset link'}</button>
        </form>
      )}

      {method === 'sms' && (
        <form onSubmit={sendSms} className="space-y-4">
          {verifiedPhone
            ? <p className="text-sm text-gray-600">We'll text a code to your verified number <span className="font-semibold">{maskPhone(`+${verifiedPhone.replace(/^\+/, '')}`)}</span>.</p>
            : <div><label className={label} htmlFor="fp-phone">Verified mobile number</label>
                <input id="fp-phone" type="tel" autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="0917 123 4567" className={input} /></div>}
          <button type="submit" disabled={busy || smsWait > 0} className={primary}>{busy ? 'Sending…' : smsWait > 0 ? `Send again in ${smsWait}s` : 'Text me a code'}</button>
        </form>
      )}

      {method === 'code' && (
        <form onSubmit={verifyCode} className="space-y-4">
          <div><label className={label} htmlFor="fp-code">6-digit code</label>
            <input id="fp-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
              placeholder="••••••" className={`${input} text-center text-xl tracking-[0.5em] font-mono`} /></div>
          <button type="submit" disabled={busy} className={primary}>{busy ? 'Checking…' : 'Verify code'}</button>
          <button type="button" disabled={smsWait > 0 || busy} onClick={() => sendSms()} className="w-full text-xs font-semibold text-[#005a00] disabled:text-gray-400">
            {smsWait > 0 ? `Didn't get it? Resend in ${smsWait}s` : "Didn't get it? Resend code"}
          </button>
        </form>
      )}

      <div className="flex items-center justify-between text-xs pt-1">
        {method !== 'choose'
          ? <button type="button" onClick={() => go('choose')} className="text-gray-500 hover:text-gray-800 font-semibold">← Other options</button>
          : <span />}
        {onBack && <button type="button" onClick={onBack} className="text-[#005a00] font-semibold hover:underline">Back to sign in</button>}
      </div>
    </div>
  )
}

/** Shown after opening a reset link or verifying a text code: the user picks a new password. */
export function SetNewPassword() {
  const { profile, user, finishRecovery, signOut } = useAuth()
  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault(); setError('')
    if (pw.length < 8) return setError('Use at least 8 characters.')
    if (pw !== confirm) return setError('Passwords do not match.')
    setBusy(true)
    const { error: err } = await supabase.auth.updateUser({ password: pw })
    setBusy(false)
    if (err) return setError(friendlyError(err))
    setDone(true)
  }

  return (
    <div className="min-h-screen bg-[#f6f8f6] flex items-center justify-center p-5">
      <div className="w-full max-w-sm bg-white rounded-2xl border border-gray-100 shadow-sm p-7">
        <CmdiLogo size="lg" className="mb-5" />
        {done ? (
          <div className="space-y-4">
            <Alert tone="ok">Your password has been changed.</Alert>
            <button onClick={finishRecovery} className={primary}>Continue to the portal</button>
          </div>
        ) : (
          <form onSubmit={save} className="space-y-4">
            <div>
              <h2 className="text-2xl font-bold text-gray-900" style={{ fontFamily: 'DM Serif Display, serif' }}>Choose a new password</h2>
              <p className="text-sm text-gray-400 mt-1">For {profile?.email ?? user?.email ?? user?.phone ?? 'your account'}</p>
            </div>
            {error && <Alert tone="error">{error}</Alert>}
            <div><label className={label} htmlFor="np-pw">New password</label>
              <div className="relative">
                <input id="np-pw" type={show ? 'text' : 'password'} autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} placeholder="At least 8 characters" className={`${input} pr-12`} />
                <button type="button" onClick={() => setShow(v => !v)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400">{Ic.eye(show)}</button>
              </div></div>
            <div><label className={label} htmlFor="np-confirm">Confirm new password</label>
              <input id="np-confirm" type={show ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} className={input} /></div>
            <button type="submit" disabled={busy} className={primary}>{busy ? 'Saving…' : 'Save new password'}</button>
            <button type="button" onClick={() => { finishRecovery(); signOut() }} className="w-full text-xs text-gray-400 hover:text-gray-700">Cancel and sign out</button>
          </form>
        )}
      </div>
    </div>
  )
}
