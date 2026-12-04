import { useState } from 'react'
import { Ic } from './ui'
import { supabase, friendlyError, type DbStudent } from '../lib/supabase'

type Counts = { requiredCount: number; submittedCount: number; verifiedCount: number; rejectedCount: number }
type GoTo = (tab: 'requirements' | 'enrollment') => void

/** "What's next" banner on the student Home page, based on the real admission status. */
export function AdmissionBanner({ student, counts, onNavigate, onChanged }: {
  student: DbStudent
  counts: Counts
  onNavigate: GoTo
  onChanged: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { requiredCount, submittedCount, rejectedCount } = counts

  async function resubmit() {
    setBusy(true); setError('')
    const { error: err } = await supabase.rpc('resubmit_admission')
    setBusy(false)
    if (err) return setError(friendlyError(err))
    onChanged()
  }

  if (student.status === 'enrolled') return null

  let tone: 'amber' | 'green' | 'red' = 'amber'
  let title = ''
  let body = ''
  let action: React.ReactNode = null

  if (student.admission_status === 'approved') {
    tone = 'green'
    title = 'Approved — you can enroll now'
    body = 'The Registrar approved your account. Choose your subjects to finish enrollment.'
    action = <button onClick={() => onNavigate('enrollment')} className="px-4 py-2.5 rounded-xl bg-[#005a00] hover:bg-[#004000] text-white text-xs font-semibold">Go to Enrollment</button>
  } else if (student.admission_status === 'rejected') {
    tone = 'red'
    title = 'Your account needs changes'
    body = student.admission_remark || 'Please check your requirements and resubmit.'
    action = (
      <div className="flex gap-2">
        <button onClick={() => onNavigate('requirements')} className="px-4 py-2.5 rounded-xl bg-white border border-red-200 text-red-600 text-xs font-semibold hover:bg-red-50">Fix requirements</button>
        <button onClick={resubmit} disabled={busy || rejectedCount > 0}
          title={rejectedCount > 0 ? 'Re-upload the rejected documents first' : undefined}
          className="px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold">
          {busy ? 'Sending…' : 'Resubmit for review'}
        </button>
      </div>
    )
  } else if (submittedCount < requiredCount) {
    title = 'Upload your requirements'
    body = `${submittedCount} of ${requiredCount} submitted. The Registrar reviews your account once all are uploaded.`
    action = <button onClick={() => onNavigate('requirements')} className="px-4 py-2.5 rounded-xl bg-[#005a00] hover:bg-[#004000] text-white text-xs font-semibold">Go to Requirements</button>
  } else if (rejectedCount > 0) {
    tone = 'red'
    title = `${rejectedCount} requirement${rejectedCount > 1 ? 's need' : ' needs'} a new upload`
    body = 'Open Requirements to see the Registrar’s remark and upload a clearer copy.'
    action = <button onClick={() => onNavigate('requirements')} className="px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold">Re-upload</button>
  } else {
    title = 'Pending review'
    body = 'All requirements are in. The Registrar is reviewing your account. You will be able to enroll once approved.'
  }

  const styles = {
    amber: 'bg-amber-50 border-amber-200 text-amber-900',
    green: 'bg-green-50 border-green-200 text-green-900',
    red: 'bg-red-50 border-red-200 text-red-900',
  }[tone]
  const iconBg = { amber: 'bg-amber-100 text-amber-600', green: 'bg-green-100 text-[#008000]', red: 'bg-red-100 text-red-600' }[tone]

  return (
    <section className={`rounded-2xl border p-5 mb-6 flex flex-col md:flex-row md:items-center gap-4 ${styles}`} aria-live="polite">
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconBg}`}>
        {tone === 'green' ? Ic.check : tone === 'red' ? Ic.warn : Ic.statPending}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[10px] uppercase tracking-wider font-semibold opacity-60">Account status</p>
        <p className="text-sm font-semibold mt-0.5">{title}</p>
        <p className="text-xs opacity-75 mt-0.5">{body}</p>
        {error && <p className="text-xs text-red-600 mt-1">{error}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </section>
  )
}

/** Replaces the enrollment page until the Registrar approves the account. */
export function EnrollmentLocked({ student, onNavigate }: { student: DbStudent; onNavigate: GoTo }) {
  const rejected = student.admission_status === 'rejected'
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-10 text-center max-w-xl mx-auto">
      <div className="w-12 h-12 mx-auto rounded-xl bg-gray-100 text-gray-500 flex items-center justify-center mb-4">{Ic.lock}</div>
      <h3 className="text-lg font-bold text-gray-900" style={{ fontFamily: 'DM Serif Display, serif' }}>Enrollment is locked</h3>
      <p className="text-sm text-gray-500 mt-2">
        {rejected
          ? 'Your account needs changes before you can enroll. Check the Registrar’s remark on your Home page.'
          : 'You can choose subjects once the Registrar verifies your requirements and approves your account.'}
      </p>
      <button onClick={() => onNavigate('requirements')}
        className="mt-6 px-5 py-2.5 rounded-xl bg-[#005a00] hover:bg-[#004000] text-white text-sm font-semibold">
        View my requirements
      </button>
    </div>
  )
}
