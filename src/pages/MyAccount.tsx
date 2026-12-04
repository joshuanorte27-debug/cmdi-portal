import { useEffect, useState } from 'react'
import { Ic, Initials, SectionHeader } from '../components/ui'
import { useAuth } from '../auth/AuthProvider'
import { ForgotPassword } from './PasswordRecovery'
import { supabase, friendlyError, ROLE_LABELS, displayPH, maskPhone, toE164PH } from '../lib/supabase'

type Notify = (message: string, type?: 'success' | 'error' | 'info') => void
const input = 'w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl bg-white hover:border-[#008000] transition-colors'
const label = 'block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5'
const btn = 'px-4 py-2.5 rounded-xl bg-[#005a00] hover:bg-[#004000] disabled:opacity-50 text-white text-sm font-semibold'

function Card({ icon, title, subtitle, children }: { icon: React.ReactNode; title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 md:p-6">
      <div className="flex items-start gap-3 mb-5">
        <span className="w-9 h-9 rounded-xl bg-green-50 text-[#005a00] flex items-center justify-center shrink-0">{icon}</span>
        <div><h3 className="font-semibold text-gray-900">{title}</h3><p className="text-xs text-gray-400 mt-0.5">{subtitle}</p></div>
      </div>
      {children}
    </section>
  )
}
function Err({ msg }: { msg: string }) {
  return msg ? <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}<span>{msg}</span></div> : null
}

/** Everyone: change name, mobile, email, password; verify a phone for SMS recovery. */
export function MyAccount({ onNotify }: { onNotify: Notify }) {
  const { profile, user, student, refresh } = useAuth()
  const [tab, setTab] = useState<'profile' | 'email' | 'password' | 'phone'>('profile')
  if (!profile || !user) return null
  const verifiedPhone = user.phone && user.phone_confirmed_at ? user.phone : null

  const tabs = [
    { id: 'profile' as const, label: 'Name & mobile' },
    { id: 'email' as const, label: 'Email' },
    { id: 'password' as const, label: 'Password' },
    { id: 'phone' as const, label: 'Text-message recovery' },
  ]

  return (
    <div className="max-w-3xl">
      <SectionHeader title="My Account" subtitle="Update your details and how you sign in." />
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-5 flex items-center gap-4">
        <Initials name={`${profile.first_name} ${profile.last_name}`} size="lg" />
        <div className="min-w-0">
          <p className="text-lg font-semibold text-gray-900 truncate">{profile.first_name} {profile.last_name}</p>
          <p className="text-sm text-gray-500 truncate">{profile.email}</p>
          <p className="text-xs text-gray-400 mt-0.5">{ROLE_LABELS[profile.role]}{student ? ` · ${student.student_no}` : ''}{profile.department ? ` · ${profile.department}` : ''}</p>
        </div>
      </div>

      <div className="flex gap-1 border-b border-gray-200 mb-5 overflow-x-auto scrollbar-none">
        {tabs.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px whitespace-nowrap ${tab === t.id ? 'border-[#008000] text-[#005a00]' : 'border-transparent text-gray-400 hover:text-gray-700'}`}>{t.label}</button>
        ))}
      </div>

      {tab === 'profile' && <ProfileCard onNotify={onNotify} refresh={refresh} />}
      {tab === 'email' && <EmailCard onNotify={onNotify} refresh={refresh} />}
      {tab === 'password' && <PasswordCard onNotify={onNotify} verifiedPhone={verifiedPhone} />}
      {tab === 'phone' && <PhoneCard onNotify={onNotify} refresh={refresh} verifiedPhone={verifiedPhone} />}
    </div>
  )
}

function ProfileCard({ onNotify, refresh }: { onNotify: Notify; refresh: () => Promise<void> }) {
  const { profile, student } = useAuth()
  const [first, setFirst] = useState(profile?.first_name ?? '')
  const [last, setLast] = useState(profile?.last_name ?? '')
  const [phone, setPhone] = useState(displayPH(profile?.phone))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const changed = first.trim() !== profile?.first_name || last.trim() !== profile?.last_name || phone.replace(/\s/g, '') !== (profile?.phone ?? '').replace(/\s/g, '').replace(/^\+63/, '0')

  async function save(e: React.FormEvent) {
    e.preventDefault(); setError('')
    if (!first.trim() || !last.trim()) return setError('First and last name are required.')
    const e164 = phone.trim() ? toE164PH(phone) : null
    if (phone.trim() && !e164) return setError('Enter a valid PH mobile number, e.g. 0917 123 4567.')
    setBusy(true)
    const { error: err } = await supabase.from('profiles').update({
      first_name: first.trim(), last_name: last.trim(), phone: e164 ? displayPH(e164).replace(/\s/g, '') : null,
    }).eq('id', profile!.id)
    setBusy(false)
    if (err) return setError(friendlyError(err))
    await refresh()
    onNotify('Your details were updated')
  }

  return (
    <Card icon={Ic.person} title="Name & mobile number" subtitle="Shown to teachers, staff, and classmates.">
      <Err msg={error} />
      <form onSubmit={save} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div><label className={label} htmlFor="ma-first">First name</label><input id="ma-first" value={first} onChange={e => setFirst(e.target.value)} autoComplete="given-name" className={input} /></div>
          <div><label className={label} htmlFor="ma-last">Last name</label><input id="ma-last" value={last} onChange={e => setLast(e.target.value)} autoComplete="family-name" className={input} /></div>
        </div>
        <div><label className={label} htmlFor="ma-phone">Mobile number (contact)</label>
          <input id="ma-phone" type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="0917 123 4567" autoComplete="tel" className={input} />
          <p className="text-[11px] text-gray-400 mt-1">For school contact. To get password codes by text, verify your number under <span className="font-semibold">Text-message recovery</span>.</p></div>
        {student?.admission_status === 'approved' && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">Your name appears on your COR. Use your legal name, the same as on your PSA birth certificate.</p>
        )}
        <div className="flex justify-end"><button type="submit" disabled={busy || !changed} className={btn}>{busy ? 'Saving…' : 'Save changes'}</button></div>
      </form>
    </Card>
  )
}

function EmailCard({ onNotify, refresh }: { onNotify: Notify; refresh: () => Promise<void> }) {
  const { user, profile } = useAuth()
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [sent, setSent] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = user?.new_email

  async function save(e: React.FormEvent) {
    e.preventDefault(); setError(''); setSent('')
    const next = email.trim().toLowerCase()
    if (!/^\S+@\S+\.\S+$/.test(next)) return setError('Enter a valid email address.')
    if (next === profile?.email.toLowerCase()) return setError('That is already your email.')
    setBusy(true)
    const { data, error: err } = await supabase.auth.updateUser({ email: next }, { emailRedirectTo: window.location.origin })
    setBusy(false)
    if (err) return setError(friendlyError(err))
    if (data.user?.email?.toLowerCase() === next) {
      // Project does not require confirmation: changed right away.
      await refresh(); setEmail('')
      return onNotify(`Your email is now ${next}`)
    }
    setSent(next); setEmail('')
  }

  return (
    <Card icon={Ic.mail} title="Email address" subtitle="Used to sign in and to receive password reset links.">
      <Err msg={error} />
      <p className="text-sm text-gray-600 mb-4">Current email: <span className="font-semibold text-gray-900">{profile?.email}</span></p>
      {(sent || pending) && (
        <div className="mb-4 px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-800">
          <p className="font-semibold">Check your inbox to confirm {sent || pending}</p>
          <p className="text-xs mt-1">We sent a confirmation link. Your email changes only after you click it. Depending on the school's settings, your current email may also get a link to approve the change. Check Spam too.</p>
        </div>
      )}
      <form onSubmit={save} className="space-y-4">
        <div><label className={label} htmlFor="ma-email">New email</label>
          <input id="ma-email" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@gmail.com" className={input} /></div>
        <div className="flex justify-end"><button type="submit" disabled={busy || !email.trim()} className={btn}>{busy ? 'Sending…' : 'Send confirmation link'}</button></div>
      </form>
    </Card>
  )
}

function PasswordCard({ onNotify, verifiedPhone }: { onNotify: Notify; verifiedPhone: string | null }) {
  const { user, profile } = useAuth()
  const [current, setCurrent] = useState('')
  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [forgot, setForgot] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault(); setError('')
    if (pw.length < 8) return setError('Your new password must be at least 8 characters.')
    if (pw !== confirm) return setError('New passwords do not match.')
    setBusy(true)
    // Re-check the current password first so a borrowed, still-signed-in device can't change it.
    const check = await supabase.auth.signInWithPassword({ email: user?.email ?? profile!.email, password: current })
    if (check.error) { setBusy(false); return setError('Your current password is incorrect.') }
    const { error: err } = await supabase.auth.updateUser({ password: pw })
    setBusy(false)
    if (err) return setError(friendlyError(err))
    setCurrent(''); setPw(''); setConfirm('')
    onNotify('Password changed')
  }

  if (forgot) {
    return (
      <Card icon={Ic.lock} title="Forgot your current password?" subtitle="We'll send you a way to choose a new one.">
        <ForgotPassword compact lockedEmail={profile?.email} verifiedPhone={verifiedPhone} />
        <button onClick={() => setForgot(false)} className="mt-4 text-xs font-semibold text-gray-500 hover:text-gray-800">← Back to change password</button>
      </Card>
    )
  }
  return (
    <Card icon={Ic.lock} title="Change password" subtitle="Use at least 8 characters. Don't reuse a password from another site.">
      <Err msg={error} />
      <form onSubmit={save} className="space-y-4">
        <div><label className={label} htmlFor="ma-cur">Current password</label>
          <div className="relative">
            <input id="ma-cur" type={show ? 'text' : 'password'} autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} className={`${input} pr-12`} />
            <button type="button" onClick={() => setShow(v => !v)} aria-label={show ? 'Hide passwords' : 'Show passwords'} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400">{Ic.eye(show)}</button>
          </div></div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div><label className={label} htmlFor="ma-new">New password</label><input id="ma-new" type={show ? 'text' : 'password'} autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} className={input} /></div>
          <div><label className={label} htmlFor="ma-conf">Confirm new password</label><input id="ma-conf" type={show ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} className={input} /></div>
        </div>
        <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
          <button type="button" onClick={() => setForgot(true)} className="text-xs font-semibold text-[#005a00] hover:underline text-left">Forgot your current password?</button>
          <button type="submit" disabled={busy || !current || !pw} className={btn}>{busy ? 'Saving…' : 'Change password'}</button>
        </div>
      </form>
    </Card>
  )
}

function PhoneCard({ onNotify, refresh, verifiedPhone }: { onNotify: Notify; refresh: () => Promise<void>; verifiedPhone: string | null }) {
  const { profile } = useAuth()
  const [phone, setPhone] = useState(displayPH(profile?.phone))
  const [sentTo, setSentTo] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  useEffect(() => { if (cooldown > 0) { const t = setTimeout(() => setCooldown(c => c - 1), 1000); return () => clearTimeout(t) } }, [cooldown])

  async function send(e?: React.FormEvent) {
    e?.preventDefault(); setError('')
    const e164 = toE164PH(phone)
    if (!e164) return setError('Enter a valid PH mobile number, e.g. 0917 123 4567.')
    setBusy(true)
    const { error: err } = await supabase.auth.updateUser({ phone: e164 })
    setBusy(false)
    if (err) return setError(friendlyError(err))
    setSentTo(e164); setCode(''); setCooldown(60)
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault(); setError('')
    if (!/^\d{6}$/.test(code)) return setError('Enter the 6-digit code from the text message.')
    setBusy(true)
    const { error: err } = await supabase.auth.verifyOtp({ phone: sentTo, token: code, type: 'phone_change' })
    if (err) { setBusy(false); return setError(friendlyError(err)) }
    await supabase.from('profiles').update({ phone: displayPH(sentTo).replace(/\s/g, '') }).eq('id', profile!.id)
    await supabase.auth.refreshSession()
    await refresh()
    setBusy(false); setSentTo('')
    onNotify('Mobile number verified. You can now reset your password by text message.')
  }

  return (
    <Card icon={<span className="text-base">📱</span>} title="Text-message recovery" subtitle="Get a 6-digit code by SMS if you forget your password.">
      <Err msg={error} />
      {verifiedPhone
        ? <p className="mb-4 text-sm text-[#005a00] bg-green-50 border border-green-100 rounded-xl px-3 py-2 flex items-center gap-2">{Ic.check} Verified: <span className="font-semibold">{maskPhone(`+${verifiedPhone.replace(/^\+/, '')}`)}</span></p>
        : <p className="mb-4 text-sm text-gray-500">No verified number yet. Verify one so you can reset your password without email.</p>}
      {!sentTo ? (
        <form onSubmit={send} className="space-y-4">
          <div><label className={label} htmlFor="ma-sms">{verifiedPhone ? 'Change to a new number' : 'Mobile number'}</label>
            <input id="ma-sms" type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="0917 123 4567" className={input} /></div>
          <div className="flex justify-end"><button type="submit" disabled={busy || cooldown > 0} className={btn}>{busy ? 'Sending…' : cooldown > 0 ? `Wait ${cooldown}s` : 'Send verification code'}</button></div>
        </form>
      ) : (
        <form onSubmit={verify} className="space-y-4">
          <p className="text-sm text-gray-600">We texted a code to <span className="font-semibold">{maskPhone(sentTo)}</span>.</p>
          <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} placeholder="••••••"
            aria-label="6-digit code" className={`${input} text-center text-xl tracking-[0.5em] font-mono max-w-xs`} />
          <div className="flex items-center justify-between gap-3">
            <button type="button" disabled={cooldown > 0 || busy} onClick={() => send()} className="text-xs font-semibold text-[#005a00] disabled:text-gray-400">{cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}</button>
            <div className="flex gap-2">
              <button type="button" onClick={() => setSentTo('')} className="px-4 py-2.5 rounded-xl bg-gray-100 text-gray-600 text-sm font-semibold">Cancel</button>
              <button type="submit" disabled={busy} className={btn}>{busy ? 'Checking…' : 'Verify'}</button>
            </div>
          </div>
        </form>
      )}
      <p className="text-[11px] text-gray-400 mt-4">Text messages are sent by the school's SMS provider. If this says texts aren't set up, ask the admin to turn on phone sign-in in Supabase.</p>
    </Card>
  )
}
