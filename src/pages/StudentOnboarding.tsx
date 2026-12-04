import { useEffect, useState } from 'react'
import { Ic, CmdiLogo } from '../components/ui'
import { useAuth } from '../auth/AuthProvider'
import { supabase, friendlyError, type DbProgram } from '../lib/supabase'

/** Shown once after sign-up: the student picks program and year level, which creates their student record. */
export function StudentOnboarding() {
  const { profile, refresh, signOut } = useAuth()
  const [programs, setPrograms] = useState<DbProgram[]>([])
  const [programId, setProgramId] = useState('')
  const [yearLevel, setYearLevel] = useState('1')
  const [consent, setConsent] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    supabase.from('programs').select('*').order('code').then(({ data, error: err }) => {
      if (err) setError(friendlyError(err))
      else setPrograms((data as DbProgram[]) ?? [])
    })
  }, [])

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError('')
    if (!programId) return setError('Please choose your program.')
    if (!consent) return setError('Data privacy consent is required.')
    setSaving(true)
    const { error: err } = await supabase.rpc('complete_student_profile', {
      p_program: Number(programId), p_year: Number(yearLevel), p_consent: true,
    })
    if (err) { setError(friendlyError(err)); setSaving(false); return }
    await refresh()
  }

  return (
    <div className="min-h-screen bg-[#f6f8f6] flex items-center justify-center p-5">
      <div className="w-full max-w-lg bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="bg-[#003d00] text-white px-6 py-6 relative overflow-hidden">
          <div className="absolute -right-10 -top-16 w-48 h-48 rounded-full border-[30px] border-white/5" />
          <div className="relative flex items-center gap-3">
            <CmdiLogo size="md" />
            <div>
              <p className="text-xs text-green-300 uppercase tracking-widest font-semibold">One last step</p>
              <h1 className="text-xl font-bold mt-0.5" style={{ fontFamily: 'DM Serif Display, serif' }}>
                Welcome, {profile?.first_name || 'student'}!
              </h1>
            </div>
          </div>
          <p className="relative text-sm text-green-200/80 mt-3">Tell us your program and year level so we can set up your student record.</p>
        </div>

        <form onSubmit={submit} className="p-6 space-y-5">
          {error && (
            <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2.5 text-sm text-red-600">
              <span className="shrink-0 text-red-400 mt-0.5">{Ic.warn}</span>{error}
            </div>
          )}
          <div>
            <label htmlFor="ob-program" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Program</label>
            <select id="ob-program" value={programId} onChange={e => setProgramId(e.target.value)} required
              className="w-full px-3.5 py-3 text-sm border border-gray-200 rounded-xl bg-white hover:border-[#008000] transition-colors">
              <option value="">Select your program</option>
              {programs.map(p => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="ob-year" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Year level</label>
            <select id="ob-year" value={yearLevel} onChange={e => setYearLevel(e.target.value)}
              className="w-full px-3.5 py-3 text-sm border border-gray-200 rounded-xl bg-white hover:border-[#008000] transition-colors">
              {[1, 2, 3, 4].map(y => <option key={y} value={y}>Year {y}</option>)}
            </select>
          </div>
          <label className="flex items-start gap-2.5 text-xs text-gray-500 leading-relaxed cursor-pointer">
            <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} className="mt-0.5 accent-[#008000]" />
            <span>I confirm this information is correct and I consent to CMDI processing my data under the Data Privacy Act of 2012.</span>
          </label>
          <div className="rounded-xl bg-amber-50 border border-amber-100 px-4 py-3 text-xs text-amber-700">
            Your program and year level lock once the registrar approves your account. Double-check before continuing.
          </div>
          <div className="flex items-center justify-between gap-3 pt-1">
            <button type="button" onClick={signOut} className="text-xs text-gray-400 hover:text-gray-700 flex items-center gap-1.5">{Ic.signOut} Sign out</button>
            <button type="submit" disabled={saving}
              className="px-5 py-2.5 bg-[#005a00] hover:bg-[#004000] disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors shadow-sm">
              {saving ? 'Saving…' : 'Continue to portal'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
