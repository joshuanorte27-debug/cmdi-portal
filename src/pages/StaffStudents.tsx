import { useCallback, useEffect, useMemo, useState } from 'react'
import { Ic, Initials, SectionHeader, EmptyState, Modal } from '../components/ui'
import { supabase, friendlyError, type DbStudentStatus } from '../lib/supabase'
import { loadStaffOverview, STUDENT_STATUS_LABEL, STUDENT_STATUS_PILL, type DirectoryRow, type StaffOverview } from '../lib/directory'

type SortKey = 'newest' | 'name' | 'student_no' | 'program'
const ENROLL_LABEL: Record<DirectoryRow['enrollment'], string> = { none: 'Not yet', draft: 'Draft', submitted: 'For approval', approved: 'Enrolled', rejected: 'Sent back', cancelled: 'Cancelled' }

/** Staff: real student directory with filters and status changes (drop / graduate / reactivate). */
export function StaffStudents({ initialFilter = 'all', onNavigate, onNotify }: {
  initialFilter?: string
  onNavigate: (tab: 'documents' | 'enroll') => void
  onNotify: (message: string, type?: 'success' | 'error' | 'info') => void
}) {
  const [data, setData] = useState<StaffOverview | null>(null)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<DbStudentStatus | 'all' | 'needs_approval'>(
    (['pending', 'active', 'enrolled', 'dropped', 'graduated'] as string[]).includes(initialFilter.toLowerCase()) ? initialFilter.toLowerCase() as DbStudentStatus : 'all')
  const [program, setProgram] = useState('all')
  const [sort, setSort] = useState<SortKey>('newest')
  const [open, setOpen] = useState<DirectoryRow | null>(null)

  const load = useCallback(async () => {
    try { setData(await loadStaffOverview()) } catch (e) { onNotify((e as Error).message, 'error') }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => { load() }, [load])

  const rows = useMemo(() => {
    if (!data) return []
    const q = search.trim().toLowerCase()
    const list = data.students.filter(s => {
      if (status === 'needs_approval' ? s.admission_status !== 'pending' : status !== 'all' && s.status !== status) return false
      if (program !== 'all' && String(s.program_id) !== program) return false
      return !q || `${s.first_name} ${s.last_name}`.toLowerCase().includes(q) || s.student_no.includes(q) || s.email.toLowerCase().includes(q)
    })
    const by: Record<SortKey, (a: DirectoryRow, b: DirectoryRow) => number> = {
      newest: (a, b) => b.created_at.localeCompare(a.created_at),
      name: (a, b) => `${a.last_name} ${a.first_name}`.localeCompare(`${b.last_name} ${b.first_name}`),
      student_no: (a, b) => a.student_no.localeCompare(b.student_no),
      program: (a, b) => (a.program ?? '').localeCompare(b.program ?? '') || a.year_level - b.year_level,
    }
    return [...list].sort(by[sort])
  }, [data, search, status, program, sort])

  function exportCsv() {
    const header = ['Student no', 'Last name', 'First name', 'Email', 'Phone', 'Program', 'Year', 'Status', 'Account', 'Docs verified', 'Enrollment', 'Units']
    const lines = rows.map(s => [s.student_no, s.last_name, s.first_name, s.email, s.phone ?? '', s.program ?? '', s.year_level, STUDENT_STATUS_LABEL[s.status], s.admission_status, `${s.docs_verified}/${data?.requiredDocs}`, ENROLL_LABEL[s.enrollment], s.units])
    const csv = [header, ...lines].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
    a.download = `cmdi-students-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
  }

  return (
    <div>
      <SectionHeader title="Students" subtitle={data ? `${data.students.length} registered · ${data.termName}` : 'Loading…'}
        action={<button onClick={exportCsv} disabled={!rows.length} className="px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-40">Export CSV</button>} />

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-gray-100 flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">{Ic.search}</span>
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, student no., or email" className="w-full pl-9 pr-3 py-2.5 text-sm border border-gray-200 rounded-xl bg-gray-50" />
          </div>
          <select value={status} onChange={e => setStatus(e.target.value as typeof status)} className="px-3 py-2.5 text-sm border border-gray-200 rounded-xl bg-white" aria-label="Status">
            <option value="all">All statuses</option>
            <option value="needs_approval">Needs account approval</option>
            {(Object.keys(STUDENT_STATUS_LABEL) as DbStudentStatus[]).map(s => <option key={s} value={s}>{STUDENT_STATUS_LABEL[s]}</option>)}
          </select>
          <select value={program} onChange={e => setProgram(e.target.value)} className="px-3 py-2.5 text-sm border border-gray-200 rounded-xl bg-white" aria-label="Program">
            <option value="all">All programs</option>
            {data?.programs.map(p => <option key={p.id} value={p.id}>{p.code}</option>)}
          </select>
          <select value={sort} onChange={e => setSort(e.target.value as SortKey)} className="px-3 py-2.5 text-sm border border-gray-200 rounded-xl bg-white" aria-label="Sort">
            <option value="newest">Newest first</option><option value="name">Name A–Z</option><option value="student_no">Student no.</option><option value="program">Program & year</option>
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead><tr className="bg-gray-50/80 text-xs uppercase tracking-wider text-gray-400">
              <th className="px-5 py-3 font-semibold">Student</th><th className="px-5 py-3 font-semibold">Program</th>
              <th className="px-5 py-3 font-semibold">Documents</th><th className="px-5 py-3 font-semibold">Enrollment</th>
              <th className="px-5 py-3 font-semibold">Status</th>
            </tr></thead>
            <tbody className="divide-y divide-gray-50">
              {rows.map(s => (
                <tr key={s.id} onClick={() => setOpen(s)} className="hover:bg-gray-50/60 cursor-pointer">
                  <td className="px-5 py-3.5"><div className="flex items-center gap-3 min-w-56"><Initials name={`${s.first_name} ${s.last_name}`} size="sm" /><div><p className="text-sm font-semibold text-gray-800">{s.last_name}, {s.first_name}</p><p className="text-xs text-gray-400 font-mono">{s.student_no}</p></div></div></td>
                  <td className="px-5 py-3.5 text-sm text-gray-600 whitespace-nowrap">{s.program ?? '—'} · Y{s.year_level}</td>
                  <td className="px-5 py-3.5 text-xs whitespace-nowrap">{s.docs_verified >= (data?.requiredDocs ?? 4)
                    ? <span className="text-green-700 font-semibold">{s.docs_verified}/{data?.requiredDocs} verified</span>
                    : <span className="text-gray-500"><span className={s.docs_submitted ? 'text-amber-600' : ''}>{s.docs_submitted}/{data?.requiredDocs} uploaded</span> · {s.docs_verified} verified</span>}{s.docs_rejected > 0 && <span className="text-red-600"> · {s.docs_rejected} rejected</span>}</td>
                  <td className="px-5 py-3.5 text-xs text-gray-600 whitespace-nowrap">{ENROLL_LABEL[s.enrollment]}{s.units ? ` · ${s.units} u` : ''}</td>
                  <td className="px-5 py-3.5">
                    {s.admission_status === 'pending'
                      ? <span className="inline-flex px-2.5 py-1 rounded-full border text-xs font-medium bg-amber-50 text-amber-700 border-amber-200">Needs approval</span>
                      : <span className={`inline-flex px-2.5 py-1 rounded-full border text-xs font-medium ${STUDENT_STATUS_PILL[s.status]}`}>{STUDENT_STATUS_LABEL[s.status]}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data && <p className="px-5 py-8 text-sm text-gray-400 text-center">Loading students…</p>}
          {data && rows.length === 0 && <EmptyState className="m-5" icon={Ic.students} title="No students found" message="Try another search or filter." />}
        </div>
      </div>

      {open && <StudentModal s={open} requiredDocs={data?.requiredDocs ?? 4} onNavigate={onNavigate} onNotify={onNotify} onClose={changed => { setOpen(null); if (changed) load() }} />}
    </div>
  )
}

function StudentModal({ s, requiredDocs, onClose, onNavigate, onNotify }: {
  s: DirectoryRow; requiredDocs: number
  onClose: (changed: boolean) => void
  onNavigate: (tab: 'documents' | 'enroll') => void
  onNotify: (message: string, type?: 'success' | 'error' | 'info') => void
}) {
  const [remark, setRemark] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function setStatus(next: 'active' | 'dropped' | 'graduated') {
    if (next !== 'active' && !window.confirm(`Mark ${s.first_name} ${s.last_name} as ${STUDENT_STATUS_LABEL[next].toLowerCase()}?`)) return
    setBusy(true); setError('')
    const { error: err } = await supabase.rpc('set_student_status', { p_student: s.id, p_status: next, p_remark: remark || null })
    setBusy(false)
    if (err) return setError(friendlyError(err))
    onNotify(`${s.first_name} ${s.last_name} is now ${STUDENT_STATUS_LABEL[next].toLowerCase()}`)
    onClose(true)
  }

  const facts: [string, string][] = [
    ['Student no.', s.student_no], ['Email', s.email], ['Mobile', s.phone ?? '—'], ['Program', `${s.program ?? '—'} · Year ${s.year_level}`],
    ['Registered', new Date(s.created_at).toLocaleDateString('en-PH', { dateStyle: 'medium' })],
    ['Account', s.admission_status === 'approved' ? 'Approved' : s.admission_status === 'rejected' ? 'Sent back for changes' : 'Waiting for approval'],
    ['Documents', `${s.docs_submitted}/${requiredDocs} uploaded · ${s.docs_verified} verified`],
    ['Enrollment', `${ENROLL_LABEL[s.enrollment]}${s.units ? ` · ${s.units} units` : ''}`],
  ]
  return (
    <Modal title={`${s.first_name} ${s.last_name}`} onClose={() => onClose(false)}>
      <div className="space-y-5">
        <div className="flex items-center gap-2"><span className={`inline-flex px-2.5 py-1 rounded-full border text-xs font-medium ${STUDENT_STATUS_PILL[s.status]}`}>{STUDENT_STATUS_LABEL[s.status]}</span></div>
        <dl className="divide-y divide-gray-100 border border-gray-100 rounded-xl text-sm">
          {facts.map(([k, v]) => <div key={k} className="flex justify-between gap-4 px-4 py-2.5"><dt className="text-gray-400">{k}</dt><dd className="text-gray-800 text-right">{v}</dd></div>)}
        </dl>
        {s.admission_remark && <p className="text-xs text-gray-500 bg-gray-50 rounded-xl px-3 py-2">Last remark: {s.admission_remark}</p>}
        <div className="flex flex-wrap gap-2">
          {s.admission_status !== 'approved' && <button onClick={() => onNavigate('documents')} className="px-4 py-2 rounded-xl bg-[#005a00] text-white text-xs font-semibold">Review in Approvals →</button>}
          {s.enrollment === 'submitted' && <button onClick={() => onNavigate('enroll')} className="px-4 py-2 rounded-xl bg-[#005a00] text-white text-xs font-semibold">Review enrollment →</button>}
        </div>
        {error && <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}{error}</div>}
        {s.admission_status === 'approved' && (
          <div className="border-t border-gray-100 pt-4 space-y-3">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Change status</p>
            <input value={remark} onChange={e => setRemark(e.target.value)} placeholder="Reason (saved in the audit log)" className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl" />
            <div className="flex flex-wrap gap-2">
              {s.status !== 'dropped' && <button disabled={busy} onClick={() => setStatus('dropped')} className="px-4 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 text-xs font-semibold disabled:opacity-50">Mark dropped</button>}
              {s.status !== 'graduated' && <button disabled={busy} onClick={() => setStatus('graduated')} className="px-4 py-2 rounded-xl bg-violet-50 hover:bg-violet-100 text-violet-700 text-xs font-semibold disabled:opacity-50">Mark graduated</button>}
              {(s.status === 'dropped' || s.status === 'graduated') && <button disabled={busy} onClick={() => setStatus('active')} className="px-4 py-2 rounded-xl bg-green-50 hover:bg-green-100 text-[#005a00] text-xs font-semibold disabled:opacity-50">Reactivate</button>}
            </div>
            <p className="text-[11px] text-gray-400">Enrollment and approval statuses change only through Approvals and Enrollments.</p>
          </div>
        )}
      </div>
    </Modal>
  )
}
