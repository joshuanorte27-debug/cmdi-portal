import { useCallback, useEffect, useState } from 'react'
import { Ic, Initials, SectionHeader, EmptyState, Modal } from '../components/ui'
import { supabase, friendlyError, type DbRole } from '../lib/supabase'
import { formatSchedule, getCurrentTerm, loadCatalog, loadEnrollmentItems, type EnrollStatus, type SectionRow } from '../lib/enrollment'

interface QueueRow {
  enrollment_id: string
  student_id: string
  student_no: string
  first_name: string
  last_name: string
  email: string
  program: string | null
  year_level: number
  term_id: number
  term_name: string
  status: EnrollStatus
  submitted_at: string | null
  approved_at: string | null
  review_remark: string | null
  units: number
  subjects: number
}

type Filter = 'submitted' | 'approved' | 'rejected' | 'all'
const PILL: Record<string, string> = {
  submitted: 'bg-amber-50 text-amber-700 border-amber-200',
  approved: 'bg-green-50 text-green-700 border-green-200',
  rejected: 'bg-red-50 text-red-700 border-red-200',
  draft: 'bg-gray-50 text-gray-500 border-gray-200',
  cancelled: 'bg-gray-50 text-gray-500 border-gray-200',
}
const LABEL: Record<string, string> = { submitted: 'For approval', approved: 'Enrolled', rejected: 'Sent back', draft: 'Draft', cancelled: 'Cancelled' }

export function StaffEnrollments({ myRole, onNotify }: {
  myRole: DbRole
  onNotify: (message: string, type?: 'success' | 'error' | 'info') => void
}) {
  const [rows, setRows] = useState<QueueRow[]>([])
  const [catalog, setCatalog] = useState<SectionRow[]>([])
  const [termName, setTermName] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<Filter>('submitted')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<QueueRow | null>(null)

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const term = await getCurrentTerm()
      setTermName(term.name)
      const [q, cat] = await Promise.all([
        supabase.from('enrollment_queue').select('*').eq('term_id', term.id).order('submitted_at', { ascending: true }),
        loadCatalog(term.id),
      ])
      if (q.error) throw new Error(friendlyError(q.error))
      setRows((q.data ?? []).map(r => ({ ...r, units: Number(r.units) })) as QueueRow[])
      setCatalog(cat)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const filtered = rows.filter(r => {
    if (filter !== 'all' && r.status !== filter) return false
    const q = search.trim().toLowerCase()
    return !q || `${r.first_name} ${r.last_name}`.toLowerCase().includes(q) || r.student_no.toLowerCase().includes(q) || r.email.toLowerCase().includes(q)
  })
  const count = (s: EnrollStatus) => rows.filter(r => r.status === s).length

  return (
    <div>
      <SectionHeader title="Enrollments" subtitle={`${termName || 'Current term'} · approve the subjects students picked online.`} />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        {[
          { label: 'For approval', value: count('submitted'), icon: Ic.statPending, detail: 'Submitted by students' },
          { label: 'Enrolled', value: count('approved'), icon: Ic.check, detail: 'Officially enrolled' },
          { label: 'Sent back', value: count('rejected'), icon: Ic.warn, detail: 'Waiting for the student' },
        ].map(item => (
          <div key={item.label} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
            <div className="flex items-center justify-between">
              <div className="w-9 h-9 rounded-xl bg-green-50 text-[#005a00] flex items-center justify-center">{item.icon}</div>
              <span className="text-2xl font-bold text-gray-900 tabular-nums">{item.value}</span>
            </div>
            <p className="text-sm font-semibold text-gray-700 mt-3">{item.label}</p>
            <p className="text-xs text-gray-400 mt-0.5">{item.detail}</p>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-gray-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex gap-1 p-1 bg-gray-100 rounded-xl self-start">
            {(['submitted', 'approved', 'rejected', 'all'] as Filter[]).map(id => (
              <button key={id} onClick={() => setFilter(id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${filter === id ? 'bg-white text-[#005a00] shadow-sm' : 'text-gray-400 hover:text-gray-600'}`}>
                {id === 'all' ? 'All' : LABEL[id]}
              </button>
            ))}
          </div>
          <div className="flex gap-2 w-full lg:w-auto">
            <div className="relative flex-1 lg:w-72">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">{Ic.search}</span>
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name or student no."
                className="w-full pl-9 pr-3 py-2.5 text-sm border border-gray-200 rounded-xl bg-gray-50" />
            </div>
            <button onClick={load} className="px-3 rounded-xl border border-gray-200 text-xs font-semibold text-gray-500 hover:bg-gray-50">Reload</button>
          </div>
        </div>
        {error && <div className="m-5 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}{error}</div>}
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-gray-50/80 text-xs uppercase tracking-wider text-gray-400">
                <th className="px-5 py-3 font-semibold">Student</th>
                <th className="px-5 py-3 font-semibold">Program</th>
                <th className="px-5 py-3 font-semibold">Load</th>
                <th className="px-5 py-3 font-semibold">Submitted</th>
                <th className="px-5 py-3 font-semibold">Status</th>
                <th className="px-5 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {!loading && filtered.map(r => (
                <tr key={r.enrollment_id} onClick={() => setOpen(r)} className="hover:bg-gray-50/60 transition-colors cursor-pointer">
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3 min-w-56">
                      <Initials name={`${r.first_name} ${r.last_name}`} size="sm" />
                      <div>
                        <p className="text-sm font-semibold text-gray-800">{r.first_name} {r.last_name}</p>
                        <p className="text-xs text-gray-400 font-mono">{r.student_no}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-4 text-sm text-gray-600 whitespace-nowrap">{r.program ?? '—'} · Year {r.year_level}</td>
                  <td className="px-5 py-4 text-sm text-gray-700 whitespace-nowrap">{r.subjects} subjects · {r.units} units</td>
                  <td className="px-5 py-4 text-xs text-gray-400 whitespace-nowrap">{r.submitted_at ? new Date(r.submitted_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}</td>
                  <td className="px-5 py-4"><span className={`inline-flex px-2.5 py-1 rounded-full border text-xs font-medium ${PILL[r.status]}`}>{LABEL[r.status]}</span></td>
                  <td className="px-5 py-4 text-right"><span className="text-xs font-semibold text-[#005a00]">{r.status === 'submitted' ? 'Review →' : 'View →'}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          {loading && <p className="px-5 py-8 text-sm text-gray-400 text-center">Loading enrollments…</p>}
          {!loading && filtered.length === 0 && (
            <EmptyState className="m-5" icon={Ic.enroll} title={filter === 'submitted' ? 'Nothing to approve' : 'No enrollments found'}
              message={filter === 'submitted' ? 'Submitted enrollments will appear here.' : 'Try another filter.'} />
          )}
        </div>
      </div>

      {open && (
        <EnrollmentModal row={open} catalog={catalog} isSuperAdmin={myRole === 'super_admin'} onNotify={onNotify}
          onClose={changed => { setOpen(null); if (changed) load() }} />
      )}
    </div>
  )
}

function EnrollmentModal({ row, catalog, isSuperAdmin, onClose, onNotify }: {
  row: QueueRow
  catalog: SectionRow[]
  isSuperAdmin: boolean
  onClose: (changed: boolean) => void
  onNotify: (message: string, type?: 'success' | 'error' | 'info') => void
}) {
  const [sections, setSections] = useState<SectionRow[]>([])
  const [remark, setRemark] = useState('')
  const [override, setOverride] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    loadEnrollmentItems(row.enrollment_id)
      .then(ids => setSections(catalog.filter(s => ids.includes(s.id))))
      .catch(e => setError((e as Error).message))
  }, [row.enrollment_id, catalog])

  async function decide(approve: boolean) {
    if (!approve && !remark.trim()) return setError('Write a reason so the student knows what to change.')
    setBusy(true); setError('')
    const { error: err } = await supabase.rpc('approve_enrollment', {
      p_enrollment: row.enrollment_id, p_approve: approve, p_remark: remark.trim() || null, p_override: approve && override,
    })
    setBusy(false)
    if (err) return setError(friendlyError(err))
    onNotify(approve ? `${row.first_name} ${row.last_name} is now officially enrolled.` : `Enrollment sent back to ${row.first_name}.`, approve ? 'success' : 'info')
    onClose(true)
  }

  return (
    <Modal title={`${row.first_name} ${row.last_name} · ${row.student_no}`} onClose={() => onClose(false)} size="lg">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500">
          <span>{row.program ?? 'No program'} · Year {row.year_level}</span>
          <span>{row.term_name}</span>
          <span className={`inline-flex px-2.5 py-1 rounded-full border font-medium ${PILL[row.status]}`}>{LABEL[row.status]}</span>
        </div>
        {row.review_remark && <p className="text-xs text-gray-500 bg-gray-50 rounded-xl px-3 py-2">Last remark: {row.review_remark}</p>}
        {error && <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}<span>{error}</span></div>}

        <div className="border border-gray-100 rounded-xl overflow-hidden">
          <table className="w-full text-left">
            <thead><tr className="bg-gray-50 text-[11px] text-gray-400 uppercase tracking-wider">
              <th className="px-4 py-2.5 font-semibold">Subject</th><th className="px-4 py-2.5 font-semibold">Section · Teacher</th>
              <th className="px-4 py-2.5 font-semibold">Schedule</th><th className="px-4 py-2.5 font-semibold text-right">Units</th>
            </tr></thead>
            <tbody className="divide-y divide-gray-50">
              {sections.map(s => (
                <tr key={s.id}>
                  <td className="px-4 py-3"><p className="text-xs font-mono font-bold text-[#005a00]">{s.course_code}</p><p className="text-xs text-gray-700">{s.course_title}</p></td>
                  <td className="px-4 py-3 text-xs text-gray-600">{s.section_name} · {s.teacher_name}</td>
                  <td className="px-4 py-3 text-xs text-gray-600 whitespace-nowrap">{formatSchedule(s)}</td>
                  <td className="px-4 py-3 text-xs font-semibold text-right">{s.units}</td>
                </tr>
              ))}
              <tr className="bg-gray-50/60">
                <td colSpan={3} className="px-4 py-2.5 text-xs font-semibold text-gray-500 text-right">Total</td>
                <td className="px-4 py-2.5 text-sm font-bold text-right">{row.units}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-xs text-gray-400">Capacity, the 24-unit limit, and schedule conflicts were already checked by the server when the student submitted. Approving also re-checks documents, reports, and clearance.</p>

        {row.status === 'submitted' && (
          <div className="border-t border-gray-100 pt-5">
            <textarea value={remark} onChange={e => setRemark(e.target.value)} rows={2}
              placeholder="Remark to the student (required when sending back)"
              className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl resize-none" />
            {isSuperAdmin && (
              <label className="flex items-center gap-2 text-xs text-gray-500 mt-2 cursor-pointer">
                <input type="checkbox" checked={override} onChange={e => setOverride(e.target.checked)} className="accent-[#008000]" />
                Super admin override if an eligibility check fails (remark required, logged)
              </label>
            )}
            <div className="flex flex-col sm:flex-row justify-end gap-2 mt-4">
              <button disabled={busy} onClick={() => decide(false)} className="px-5 py-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 text-sm font-semibold disabled:opacity-50">Send back</button>
              <button disabled={busy} onClick={() => decide(true)} className="px-5 py-2.5 rounded-xl bg-[#005a00] hover:bg-[#004000] text-white text-sm font-semibold disabled:opacity-50 flex items-center justify-center gap-2">{Ic.check} Approve enrollment</button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
