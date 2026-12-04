import { useCallback, useEffect, useMemo, useState } from 'react'
import { Ic, Initials, SectionHeader, EmptyState, Modal } from '../components/ui'
import { supabase, friendlyError, type DbRole } from '../lib/supabase'
import { getCurrentSchoolYearId, isPdf, loadRequirements, type DocStatus, type RequirementItem } from '../lib/requirements'

interface QueueRow {
  student_id: string
  student_no: string
  first_name: string
  last_name: string
  email: string
  program: string | null
  year_level: number
  admission_status: 'pending' | 'approved' | 'rejected'
  admission_remark: string | null
  created_at: string
  docs_verified: number
  docs_pending: number
}

interface EligibilityRule { rule: string; passed: boolean; detail: string }

type Filter = 'pending' | 'rejected' | 'approved' | 'all'

const ADMISSION_PILL = {
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  approved: 'bg-green-50 text-green-700 border-green-200',
  rejected: 'bg-red-50 text-red-700 border-red-200',
}

/** Staff: review requirement documents and approve or reject student accounts. */
export function StaffApprovals({ myRole, onNotify }: {
  myRole: DbRole
  onNotify: (message: string, type?: 'success' | 'error' | 'info') => void
}) {
  const [rows, setRows] = useState<QueueRow[]>([])
  const [requiredTotal, setRequiredTotal] = useState(4)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<Filter>('pending')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<QueueRow | null>(null)

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const [q, t] = await Promise.all([
      supabase.from('admission_queue').select('*').order('created_at', { ascending: true }),
      supabase.from('requirement_types').select('id', { count: 'exact', head: true }).eq('required', true),
    ])
    if (q.error) setError(friendlyError(q.error))
    else setRows((q.data as QueueRow[]) ?? [])
    if (t.count != null) setRequiredTotal(t.count)
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const counts = useMemo(() => ({
    pending: rows.filter(r => r.admission_status === 'pending').length,
    ready: rows.filter(r => r.admission_status === 'pending' && r.docs_verified + r.docs_pending >= requiredTotal).length,
    approved: rows.filter(r => r.admission_status === 'approved').length,
  }), [rows, requiredTotal])

  const filtered = rows.filter(r => {
    if (filter !== 'all' && r.admission_status !== filter) return false
    const q = search.trim().toLowerCase()
    return !q || `${r.first_name} ${r.last_name}`.toLowerCase().includes(q) || r.email.toLowerCase().includes(q) || r.student_no.toLowerCase().includes(q)
  })

  return (
    <div>
      <SectionHeader title="Pending Approvals" subtitle="Verify each student's requirements, then approve their account so they can enroll." />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        {[
          { label: 'Awaiting review', value: counts.pending, detail: 'Accounts not yet approved', icon: Ic.statPending },
          { label: 'Ready to check', value: counts.ready, detail: 'All requirements uploaded', icon: Ic.documents },
          { label: 'Approved', value: counts.approved, detail: 'Can enroll this term', icon: Ic.check },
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
            {(['pending', 'rejected', 'approved', 'all'] as Filter[]).map(id => (
              <button key={id} onClick={() => setFilter(id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-all ${filter === id ? 'bg-white text-[#005a00] shadow-sm' : 'text-gray-400 hover:text-gray-600'}`}>
                {id === 'rejected' ? 'Needs changes' : id}
              </button>
            ))}
          </div>
          <div className="flex gap-2 w-full lg:w-auto">
            <div className="relative flex-1 lg:w-72">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">{Ic.search}</span>
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, email, or student no."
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
                <th className="px-5 py-3 font-semibold">Documents</th>
                <th className="px-5 py-3 font-semibold">Status</th>
                <th className="px-5 py-3 font-semibold text-right"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {!loading && filtered.map(r => {
                const uploaded = r.docs_verified + r.docs_pending
                return (
                  <tr key={r.student_id} className="hover:bg-gray-50/60 transition-colors cursor-pointer" onClick={() => setOpen(r)}>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3 min-w-56">
                        <Initials name={`${r.first_name} ${r.last_name}`} size="sm" />
                        <div>
                          <p className="text-sm font-semibold text-gray-800">{r.first_name} {r.last_name}</p>
                          <p className="text-xs text-gray-400 font-mono">{r.student_no} · {r.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-sm text-gray-600 whitespace-nowrap">{r.program ?? '—'} · Year {r.year_level}</td>
                    <td className="px-5 py-4 text-xs whitespace-nowrap">
                      <span className="font-semibold text-green-700">{r.docs_verified} verified</span>
                      <span className="text-gray-300"> · </span>
                      <span className={r.docs_pending ? 'font-semibold text-amber-600' : 'text-gray-400'}>{r.docs_pending} to review</span>
                      <p className="text-gray-400 mt-0.5">{uploaded}/{requiredTotal} uploaded</p>
                    </td>
                    <td className="px-5 py-4">
                      <span className={`inline-flex px-2.5 py-1 rounded-full border text-xs font-medium capitalize ${ADMISSION_PILL[r.admission_status]}`}>
                        {r.admission_status === 'rejected' ? 'Needs changes' : r.admission_status}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-right"><span className="text-xs font-semibold text-[#005a00]">Review →</span></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {loading && <p className="px-5 py-8 text-sm text-gray-400 text-center">Loading students…</p>}
          {!loading && filtered.length === 0 && (
            <EmptyState className="m-5" icon={Ic.check} title={filter === 'pending' ? 'No accounts waiting' : 'No students found'}
              message={filter === 'pending' ? 'New sign-ups appear here after they choose a program.' : 'Try another filter or search.'} />
          )}
        </div>
      </div>

      {open && (
        <ReviewModal
          row={open}
          isSuperAdmin={myRole === 'super_admin'}
          onClose={() => { setOpen(null); load() }}
          onNotify={onNotify}
        />
      )}
    </div>
  )
}

function ReviewModal({ row, isSuperAdmin, onClose, onNotify }: {
  row: QueueRow
  isSuperAdmin: boolean
  onClose: () => void
  onNotify: (message: string, type?: 'success' | 'error' | 'info') => void
}) {
  const [items, setItems] = useState<RequirementItem[]>([])
  const [rules, setRules] = useState<EligibilityRule[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [rejecting, setRejecting] = useState<string | null>(null) // document id being rejected
  const [docRemark, setDocRemark] = useState('')
  const [remark, setRemark] = useState('')
  const [override, setOverride] = useState(false)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState(row.admission_status)

  const load = useCallback(async () => {
    setError('')
    try {
      const year = await getCurrentSchoolYearId()
      const [reqs, elig] = await Promise.all([
        loadRequirements(row.student_id, year),
        supabase.rpc('check_eligibility', { p_student: row.student_id }),
      ])
      setItems(reqs)
      if (elig.error) setError(friendlyError(elig.error))
      else setRules((elig.data as EligibilityRule[]) ?? [])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [row.student_id])

  useEffect(() => { load() }, [load])

  async function reviewDoc(docId: string, next: DocStatus, note: string | null) {
    setBusy(true)
    const { data: auth } = await supabase.auth.getUser()
    const { error: err } = await supabase.from('documents')
      .update({ status: next, remark: note, reviewed_by: auth.user?.id ?? null, reviewed_at: new Date().toISOString() })
      .eq('id', docId)
    setBusy(false)
    if (err) return onNotify(friendlyError(err), 'error')
    setRejecting(null); setDocRemark('')
    await load()
  }

  const failed = rules.filter(r => !r.passed)
  const eligible = rules.length > 0 && failed.length === 0

  async function decide(approve: boolean) {
    if (!approve && !remark.trim()) return setError('Write a reason so the student knows what to fix.')
    if (approve && !eligible && !(override && remark.trim())) return setError('Not eligible yet. Fix the failed items, or (super admin) override with a remark.')
    setBusy(true); setError('')
    const { error: err } = await supabase.rpc('approve_admission', {
      p_student: row.student_id, p_approve: approve, p_remark: remark.trim() || null, p_override: approve && !eligible && override,
    })
    setBusy(false)
    if (err) return setError(friendlyError(err))
    setStatus(approve ? 'approved' : 'rejected')
    onNotify(approve ? `${row.first_name} ${row.last_name} approved. They can now enroll.` : `${row.first_name} ${row.last_name} was sent back for changes.`, approve ? 'success' : 'info')
    onClose()
  }

  return (
    <Modal title={`${row.first_name} ${row.last_name} · ${row.student_no}`} onClose={onClose} size="lg">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500">
          <span>{row.email}</span><span>{row.program ?? 'No program'} · Year {row.year_level}</span>
          <span className={`inline-flex px-2.5 py-1 rounded-full border font-medium capitalize ${ADMISSION_PILL[status]}`}>{status === 'rejected' ? 'Needs changes' : status}</span>
        </div>
        {row.admission_remark && <p className="text-xs text-gray-500 bg-gray-50 rounded-xl px-3 py-2">Last remark: {row.admission_remark}</p>}
        {error && <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}<span>{error}</span></div>}
        {loading && <p className="text-sm text-gray-400 text-center py-6">Loading documents…</p>}

        {!loading && (
          <section>
            <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">1 · Requirements</h4>
            <div className="space-y-3">
              {items.map(({ type, doc, url }) => (
                <div key={type.id} className="border border-gray-100 rounded-xl p-3 flex gap-3">
                  <a href={url ?? undefined} target="_blank" rel="noreferrer"
                    className={`w-20 h-20 rounded-lg bg-gray-100 overflow-hidden shrink-0 flex items-center justify-center text-gray-300 ${url ? 'hover:ring-2 ring-[#008000]' : 'pointer-events-none'}`}>
                    {doc && url ? (isPdf(doc.file_path) ? Ic.pdf : <img src={url} alt={type.label} className="w-full h-full object-cover" />) : Ic.image}
                  </a>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-gray-800">{type.label}</p>
                        <p className="text-xs text-gray-400 mt-0.5">
                          {doc ? `Uploaded ${new Date(doc.uploaded_at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}` : 'Not uploaded yet'}
                          {doc && url && <> · <a href={url} target="_blank" rel="noreferrer" className="text-[#005a00] hover:underline">Open full size</a></>}
                        </p>
                      </div>
                      {doc && (
                        <span className={`inline-flex px-2 py-0.5 rounded-full border text-[11px] font-semibold capitalize shrink-0 ${
                          doc.status === 'verified' ? 'bg-green-50 text-green-700 border-green-200' : doc.status === 'rejected' ? 'bg-red-50 text-red-700 border-red-200' : 'bg-amber-50 text-amber-700 border-amber-200'
                        }`}>{doc.status}</span>
                      )}
                    </div>
                    {doc?.status === 'rejected' && doc.remark && <p className="text-xs text-red-600 mt-1">Remark: {doc.remark}</p>}
                    {doc && doc.status !== 'verified' && rejecting !== doc.id && (
                      <div className="flex gap-2 mt-2">
                        <button disabled={busy} onClick={() => reviewDoc(doc.id, 'verified', null)}
                          className="px-3 py-1.5 rounded-lg bg-[#005a00] hover:bg-[#004000] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1">{Ic.check} Verify</button>
                        {doc.status === 'pending' && (
                          <button disabled={busy} onClick={() => { setRejecting(doc.id); setDocRemark('') }}
                            className="px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 text-xs font-semibold">Reject</button>
                        )}
                      </div>
                    )}
                    {doc && rejecting === doc.id && (
                      <div className="mt-2 flex gap-2">
                        <input autoFocus value={docRemark} onChange={e => setDocRemark(e.target.value)} placeholder="Reason, e.g. blurry, cut off, wrong document"
                          className="flex-1 px-3 py-1.5 text-xs border border-gray-200 rounded-lg" />
                        <button disabled={busy || !docRemark.trim()} onClick={() => reviewDoc(doc.id, 'rejected', docRemark.trim())}
                          className="px-3 py-1.5 rounded-lg bg-red-600 disabled:opacity-50 text-white text-xs font-semibold">Send</button>
                        <button onClick={() => setRejecting(null)} className="px-2 text-xs text-gray-400">Cancel</button>
                      </div>
                    )}
                    {doc?.status === 'verified' && (
                      <button disabled={busy} onClick={() => reviewDoc(doc.id, 'pending', null)} className="mt-2 text-[11px] text-gray-400 hover:text-gray-600 underline">Undo verify</button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {!loading && (
          <section>
            <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">2 · Eligibility checklist</h4>
            <ul className="space-y-2">
              {rules.map(r => (
                <li key={r.rule} className="flex items-center gap-2.5 text-sm">
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${r.passed ? 'bg-green-100 text-[#008000]' : 'bg-red-100 text-red-500'}`}>{r.passed ? Ic.check : Ic.x}</span>
                  <span className="text-gray-700">{r.rule}</span>
                  <span className={`text-xs ml-auto ${r.passed ? 'text-gray-400' : 'text-red-500'}`}>{r.detail}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {!loading && (
          <section className="border-t border-gray-100 pt-5">
            <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">3 · Decision</h4>
            <textarea value={remark} onChange={e => setRemark(e.target.value)} rows={2}
              placeholder="Remark to the student (required when sending back, optional when approving)"
              className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl resize-none" />
            {!eligible && isSuperAdmin && (
              <label className="flex items-center gap-2 text-xs text-gray-500 mt-2 cursor-pointer">
                <input type="checkbox" checked={override} onChange={e => setOverride(e.target.checked)} className="accent-[#008000]" />
                Super admin override: approve even though some checks failed (remark required, logged in audit)
              </label>
            )}
            <div className="flex flex-col sm:flex-row justify-end gap-2 mt-4">
              <button disabled={busy} onClick={() => decide(false)}
                className="px-5 py-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 text-sm font-semibold disabled:opacity-50">Send back for changes</button>
              <button disabled={busy || (!eligible && !(isSuperAdmin && override))} onClick={() => decide(true)}
                className="px-5 py-2.5 rounded-xl bg-[#005a00] hover:bg-[#004000] text-white text-sm font-semibold disabled:opacity-50 flex items-center justify-center gap-2">
                {Ic.check} Approve account
              </button>
            </div>
            {!eligible && rules.length > 0 && <p className="text-xs text-gray-400 text-right mt-2">Approve unlocks when every checklist item passes.</p>}
          </section>
        )}
      </div>
    </Modal>
  )
}
