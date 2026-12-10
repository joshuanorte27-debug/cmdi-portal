import { useCallback, useEffect, useState } from 'react'
import { Ic, Initials, SectionHeader, PageSkeleton } from '../components/ui'
import { timeAgo } from '../lib/classes'
import { formatSchedule } from '../lib/enrollment'
import { AuditTrail } from '../components/AuditTrail'
import { loadStaffOverview, STUDENT_STATUS_LABEL, STUDENT_STATUS_PILL, type StaffOverview } from '../lib/directory'

type Go = (tab: 'students' | 'documents' | 'enroll' | 'sections' | 'reports', filter?: string) => void

/** Staff home: real numbers from Supabase. */
export function StaffDashboard({ onNavigate }: { onNavigate: Go }) {
  const [data, setData] = useState<StaffOverview | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try { setError(''); setData(await loadStaffOverview()) } catch (e) { setError((e as Error).message) }
  }, [])
  useEffect(() => {
    load()
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [load])

  if (error) return <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}{error}</div>
  if (!data) return <PageSkeleton />

  const { students, programs, sections, requiredDocs, termName, reports } = data
  const pendingAdmission = students.filter(s => s.admission_status === 'pending')
  const readyToReview = pendingAdmission.filter(s => s.docs_submitted >= requiredDocs && s.docs_verified < requiredDocs)
  const enrolled = students.filter(s => s.enrollment === 'approved').length
  const awaitingEnrollment = students.filter(s => s.enrollment === 'submitted').length
  const recent = students.slice(0, 6)
  const byProgram = programs.map(p => ({ code: p.code, count: students.filter(s => s.program_id === p.id).length }))
  const maxProgram = Math.max(...byProgram.map(p => p.count), 1)
  const fullest = [...sections].sort((a, b) => b.taken / b.capacity - a.taken / a.capacity).slice(0, 5)
  const docsComplete = students.filter(s => s.docs_verified >= requiredDocs).length
  const missingDocs = students.filter(s => s.admission_status !== 'approved' && s.docs_verified < requiredDocs)
    .sort((a, b) => b.docs_submitted - a.docs_submitted).slice(0, 4)

  const stats = [
    { label: 'Registered students', value: students.length, sub: `${pendingAdmission.length} awaiting approval`, icon: Ic.statStudents, accent: 'bg-emerald-50 text-emerald-600', go: () => onNavigate('students') },
    { label: 'Ready for review', value: readyToReview.length, sub: 'All documents uploaded', icon: Ic.documents, accent: 'bg-amber-50 text-amber-600', go: () => onNavigate('documents') },
    { label: 'Officially enrolled', value: enrolled, sub: `${awaitingEnrollment} enrollment${awaitingEnrollment === 1 ? '' : 's'} to approve`, icon: Ic.enroll, accent: 'bg-blue-50 text-blue-600', go: () => onNavigate('enroll') },
    { label: 'Open reports', value: reports.open, sub: reports.bullyingOpen ? `${reports.bullyingOpen} bullying case${reports.bullyingOpen > 1 ? 's' : ''}` : 'No open bullying cases', icon: Ic.warn, accent: reports.bullyingOpen ? 'bg-red-50 text-red-600' : 'bg-violet-50 text-violet-600', go: () => onNavigate('reports') },
  ]

  return (
    <div>
      <SectionHeader title="Overview" subtitle={`${termName} · live data from the portal`}
        action={<button onClick={load} className="px-3 py-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-500 hover:bg-white">Refresh</button>} />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {stats.map(s => (
          <button key={s.label} onClick={s.go} className="bg-white rounded-2xl border border-gray-100 p-5 shadow-sm hover:shadow-md transition-all group text-left hover:border-[#008000]/20">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-4 ${s.accent} group-hover:scale-110 transition-transform`}>{s.icon}</div>
            <div className="text-3xl font-bold text-gray-900 tabular-nums">{s.value}</div>
            <div className="text-sm font-semibold text-gray-700 mt-1">{s.label}</div>
            <div className="text-xs text-gray-400 mt-0.5">{s.sub}</div>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-50 flex items-center justify-between">
            <h3 className="font-semibold text-gray-800 text-sm uppercase tracking-wide">Recent Registrations</h3>
            <button onClick={() => onNavigate('students')} className="text-xs text-[#005a00] hover:underline font-medium">View All →</button>
          </div>
          <div className="divide-y divide-gray-50">
            {recent.map(s => (
              <button key={s.id} onClick={() => onNavigate(s.admission_status === 'pending' ? 'documents' : 'students')} className="w-full px-5 py-3.5 flex items-center gap-3 hover:bg-gray-50/60 transition-colors text-left">
                <Initials name={`${s.first_name} ${s.last_name}`} size="sm" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-gray-900 truncate">{s.first_name} {s.last_name}</div>
                  <div className="text-xs text-gray-400 font-mono">{s.student_no} · {s.program ?? 'No program'} · {timeAgo(s.created_at)}</div>
                </div>
                {s.admission_status === 'pending'
                  ? <span className="inline-flex px-2.5 py-1 rounded-full border text-xs font-medium bg-amber-50 text-amber-700 border-amber-200">Needs approval</span>
                  : s.admission_status === 'rejected'
                    ? <span className="inline-flex px-2.5 py-1 rounded-full border text-xs font-medium bg-red-50 text-red-700 border-red-200">Sent back</span>
                    : <span className={`inline-flex px-2.5 py-1 rounded-full border text-xs font-medium ${STUDENT_STATUS_PILL[s.status]}`}>{STUDENT_STATUS_LABEL[s.status]}</span>}
              </button>
            ))}
            {recent.length === 0 && <p className="px-5 py-8 text-sm text-gray-400 text-center">No students have signed up yet.</p>}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-50"><h3 className="font-semibold text-gray-800 text-sm uppercase tracking-wide">By Program</h3></div>
          <div className="px-5 py-4 space-y-3.5">
            {byProgram.map(p => (
              <div key={p.code}>
                <div className="flex items-center justify-between mb-1.5 text-xs">
                  <span className="text-gray-600 font-medium">{p.code}</span>
                  <span className="text-gray-400 tabular-nums">{p.count}</span>
                </div>
                <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                  <div className="h-full bg-[#008000] rounded-full transition-all" style={{ width: `${(p.count / maxProgram) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-50 flex items-center justify-between">
            <h3 className="font-semibold text-gray-800 text-sm uppercase tracking-wide">Section Capacity</h3>
            <button onClick={() => onNavigate('sections')} className="text-xs text-[#005a00] hover:underline font-medium">View All →</button>
          </div>
          <div className="divide-y divide-gray-50 px-5">
            {fullest.map(s => {
              const pct = (s.taken / s.capacity) * 100
              return (
                <div key={s.id} className="py-3.5">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs"><span className="font-mono font-bold text-[#005a00]">{s.course_code}</span> <span className="text-gray-500">{s.section_name} · {formatSchedule(s)}</span></span>
                    <span className="text-xs font-mono text-gray-400 tabular-nums">{s.taken}/{s.capacity}</span>
                  </div>
                  <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${Math.min(pct, 100)}%`, backgroundColor: pct >= 100 ? '#dc2626' : pct >= 80 ? '#f59e0b' : '#008000' }} />
                  </div>
                </div>
              )
            })}
            {fullest.length === 0 && <p className="py-8 text-sm text-gray-400 text-center">No sections this term yet.</p>}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-50 flex items-center justify-between">
            <h3 className="font-semibold text-gray-800 text-sm uppercase tracking-wide">Document Status</h3>
            <button onClick={() => onNavigate('documents')} className="text-xs text-[#005a00] hover:underline font-medium">Review →</button>
          </div>
          <div className="px-5 py-5">
            <div className="flex items-center gap-4 mb-4">
              <div className="text-4xl font-bold text-gray-900 tabular-nums">{docsComplete}<span className="text-xl text-gray-300">/{students.length}</span></div>
              <div>
                <div className="text-sm font-semibold text-gray-700">Students verified</div>
                <div className="text-xs text-gray-400 mt-0.5">All {requiredDocs} required documents verified</div>
              </div>
            </div>
            <div className="h-2 bg-gray-100 rounded-full overflow-hidden mb-4">
              <div className="h-full bg-[#008000] rounded-full transition-all" style={{ width: `${students.length ? (docsComplete / students.length) * 100 : 0}%` }} />
            </div>
            <div className="space-y-2">
              {missingDocs.map(s => (
                <div key={s.id} className="flex items-center justify-between text-xs">
                  <span className="text-gray-600 truncate">{s.first_name} {s.last_name}</span>
                  <span className="shrink-0 ml-2 font-medium">
                    <span className="text-amber-600">{s.docs_submitted}/{requiredDocs} uploaded</span>
                    <span className="text-gray-300"> · </span>
                    <span className="text-green-700">{s.docs_verified} verified</span>
                    {s.docs_rejected > 0 && <span className="text-red-600"> · {s.docs_rejected} rejected</span>}
                  </span>
                </div>
              ))}
              {missingDocs.length === 0 && students.length > 0 && <p className="text-xs text-emerald-600 font-medium">✓ Every pending student has verified documents</p>}
            </div>
          </div>
        </div>
      </div>

      <AuditTrail />
    </div>
  )
}
