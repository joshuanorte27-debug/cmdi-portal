import { useCallback, useEffect, useMemo, useState } from 'react'
import { Ic, Initials, SectionHeader, EmptyState, Modal } from '../components/ui'
import { supabase, friendlyError } from '../lib/supabase'
import { getCurrentSchoolYearId } from '../lib/requirements'

type SignStatus = 'pending' | 'cleared' | 'blocked'
interface MyRow { clearance_id: string; school_year_id: number; office_id: number; office: string; sort: number; status: SignStatus; remark: string | null; signed_at: string | null; signed_by_name: string | null }
const PILL: Record<SignStatus, string> = {
  pending: 'bg-gray-50 text-gray-500 border-gray-200',
  cleared: 'bg-green-50 text-green-700 border-green-200',
  blocked: 'bg-red-50 text-red-700 border-red-200',
}
const LABEL: Record<SignStatus, string> = { pending: 'Waiting', cleared: 'Cleared', blocked: 'Needs action' }

/** Student: yearly clearance checklist. Needed before enrolling next school year. */
export function StudentClearance({ myId, onNotify }: { myId: string; onNotify: (message: string, type?: 'success' | 'error') => void }) {
  const [rows, setRows] = useState<MyRow[] | null>(null)
  const [yearId, setYearId] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const y = await getCurrentSchoolYearId()
      setYearId(y)
      const { data, error } = await supabase.from('my_clearance').select('*').eq('school_year_id', y).order('sort')
      if (error) throw new Error(friendlyError(error))
      setRows((data ?? []) as MyRow[])
    } catch (e) { onNotify((e as Error).message, 'error'); setRows([]) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => { load() }, [load])

  async function request() {
    if (!yearId) return
    setBusy(true)
    const { error } = await supabase.from('clearances').insert({ student_id: myId, school_year_id: yearId })
    setBusy(false)
    if (error) return onNotify(friendlyError(error), 'error')
    onNotify('Clearance started. Each office will sign off online.')
    load()
  }

  const cleared = rows?.filter(r => r.status === 'cleared').length ?? 0
  const total = rows?.length ?? 0
  const complete = total > 0 && cleared === total

  return (
    <div>
      <SectionHeader title="Clearance" subtitle="Each office signs your clearance online. You need a complete clearance to enroll next school year." />
      {rows === null && <p className="text-sm text-gray-400 text-center py-10">Loading…</p>}
      {rows && rows.length === 0 && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-10 text-center">
          <div className="w-12 h-12 mx-auto rounded-xl bg-green-50 text-[#005a00] flex items-center justify-center mb-4">{Ic.check}</div>
          <p className="text-sm font-semibold text-gray-800">Start your clearance for this school year</p>
          <p className="text-xs text-gray-400 mt-1 max-w-sm mx-auto">Usually done near the end of the school year. The Library, Guidance, Cashier, and other offices will review and sign it here. No lining up needed.</p>
          <button onClick={request} disabled={busy} className="mt-5 px-5 py-2.5 rounded-xl bg-[#005a00] hover:bg-[#004000] disabled:opacity-50 text-white text-sm font-semibold">{busy ? 'Starting…' : 'Request clearance'}</button>
        </div>
      )}
      {rows && rows.length > 0 && (
        <>
          <div className={`rounded-2xl border p-5 mb-5 ${complete ? 'bg-green-50 border-green-200' : 'bg-white border-gray-100 shadow-sm'}`}>
            <div className="flex items-center justify-between mb-3">
              <p className="text-sm font-semibold text-gray-800">{complete ? 'Fully cleared for this school year' : `${cleared} of ${total} offices cleared`}</p>
              <span className="text-sm font-bold text-[#005a00]">{Math.round((cleared / total) * 100)}%</span>
            </div>
            <div className="h-2 bg-gray-100 rounded-full overflow-hidden"><div className="h-full bg-[#008000] rounded-full" style={{ width: `${(cleared / total) * 100}%` }} /></div>
          </div>
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm divide-y divide-gray-50">
            {rows.map(r => (
              <div key={r.office_id} className="px-5 py-4 flex items-start gap-3">
                <span className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${r.status === 'cleared' ? 'bg-green-100 text-[#008000]' : r.status === 'blocked' ? 'bg-red-100 text-red-500' : 'bg-gray-100 text-gray-400'}`}>
                  {r.status === 'cleared' ? Ic.check : r.status === 'blocked' ? Ic.warn : Ic.statPending}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-800">{r.office}</p>
                  {r.remark && <p className={`text-xs mt-0.5 ${r.status === 'blocked' ? 'text-red-600' : 'text-gray-500'}`}>{r.remark}</p>}
                  {r.signed_at && <p className="text-[11px] text-gray-400 mt-0.5">{r.signed_by_name ?? 'Staff'} · {new Date(r.signed_at).toLocaleDateString('en-PH', { dateStyle: 'medium' })}</p>}
                </div>
                <span className={`inline-flex px-2.5 py-1 rounded-full border text-xs font-medium shrink-0 ${PILL[r.status]}`}>{LABEL[r.status]}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

interface QueueRow {
  clearance_id: string; student_id: string; school_year_id: number; school_year: string; created_at: string
  student_no: string; first_name: string; last_name: string; program: string | null; year_level: number
  offices_total: number; offices_cleared: number; offices_blocked: number; open_reports: number
}
interface Office { id: number; name: string; sort: number }
interface Signoff { office_id: number; status: SignStatus; remark: string | null }

/** Staff: sign clearance per office. Guidance can't clear a student with open reports (server rule). */
export function StaffClearance({ onNotify }: { onNotify: (message: string, type?: 'success' | 'error' | 'info') => void }) {
  const [rows, setRows] = useState<QueueRow[]>([])
  const [offices, setOffices] = useState<Office[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<'incomplete' | 'complete' | 'all'>('incomplete')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<QueueRow | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const y = await getCurrentSchoolYearId().catch(() => null)
    const [q, o] = await Promise.all([
      supabase.from('clearance_queue').select('*').eq('school_year_id', y ?? -1).order('created_at'),
      supabase.from('clearance_offices').select('*').order('sort'),
    ])
    if (q.error) onNotify(friendlyError(q.error), 'error')
    setRows((q.data ?? []) as QueueRow[]); setOffices((o.data ?? []) as Office[]); setLoading(false)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => { load() }, [load])

  const filtered = useMemo(() => rows.filter(r => {
    const done = r.offices_cleared === r.offices_total
    if (filter === 'incomplete' && done) return false
    if (filter === 'complete' && !done) return false
    const q = search.trim().toLowerCase()
    return !q || `${r.first_name} ${r.last_name}`.toLowerCase().includes(q) || r.student_no.includes(q)
  }), [rows, filter, search])

  return (
    <div>
      <SectionHeader title="Clearance" subtitle={`${rows[0]?.school_year ?? 'This school year'} · sign each office's clearance for students who requested it.`} />
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-gray-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex gap-1 p-1 bg-gray-100 rounded-xl self-start">
            {(['incomplete', 'complete', 'all'] as const).map(f => (
              <button key={f} onClick={() => setFilter(f)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize ${filter === f ? 'bg-white text-[#005a00] shadow-sm' : 'text-gray-400'}`}>{f}</button>
            ))}
          </div>
          <div className="relative lg:w-72">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">{Ic.search}</span>
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name or student no." className="w-full pl-9 pr-3 py-2.5 text-sm border border-gray-200 rounded-xl bg-gray-50" />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead><tr className="bg-gray-50/80 text-xs uppercase tracking-wider text-gray-400">
              <th className="px-5 py-3 font-semibold">Student</th><th className="px-5 py-3 font-semibold">Program</th>
              <th className="px-5 py-3 font-semibold">Progress</th><th className="px-5 py-3 font-semibold">Flags</th><th className="px-5 py-3"></th>
            </tr></thead>
            <tbody className="divide-y divide-gray-50">
              {!loading && filtered.map(r => (
                <tr key={r.clearance_id} onClick={() => setOpen(r)} className="hover:bg-gray-50/60 cursor-pointer">
                  <td className="px-5 py-4"><div className="flex items-center gap-3"><Initials name={`${r.first_name} ${r.last_name}`} size="sm" /><div><p className="text-sm font-semibold text-gray-800">{r.first_name} {r.last_name}</p><p className="text-xs font-mono text-gray-400">{r.student_no}</p></div></div></td>
                  <td className="px-5 py-4 text-sm text-gray-600">{r.program ?? '—'} · Year {r.year_level}</td>
                  <td className="px-5 py-4 w-48"><p className="text-xs text-gray-500">{r.offices_cleared}/{r.offices_total} cleared</p><div className="h-1.5 bg-gray-100 rounded-full overflow-hidden mt-1"><div className="h-full bg-[#008000] rounded-full" style={{ width: `${(r.offices_cleared / r.offices_total) * 100}%` }} /></div></td>
                  <td className="px-5 py-4 text-xs space-x-2 whitespace-nowrap">
                    {r.offices_blocked > 0 && <span className="text-red-600 font-semibold">{r.offices_blocked} on hold</span>}
                    {r.open_reports > 0 && <span className="text-amber-600 font-semibold">{r.open_reports} open report{r.open_reports > 1 ? 's' : ''}</span>}
                    {r.offices_blocked === 0 && r.open_reports === 0 && <span className="text-gray-300">—</span>}
                  </td>
                  <td className="px-5 py-4 text-right text-xs font-semibold text-[#005a00]">Sign →</td>
                </tr>
              ))}
            </tbody>
          </table>
          {loading && <p className="px-5 py-8 text-sm text-gray-400 text-center">Loading…</p>}
          {!loading && filtered.length === 0 && <EmptyState className="m-5" icon={Ic.check} title="No clearances here" message="Students appear after they request clearance." />}
        </div>
      </div>
      {open && <SignModal row={open} offices={offices} onNotify={onNotify} onClose={() => { setOpen(null); load() }} />}
    </div>
  )
}

function SignModal({ row, offices, onClose, onNotify }: { row: QueueRow; offices: Office[]; onClose: () => void; onNotify: (message: string, type?: 'success' | 'error' | 'info') => void }) {
  const [signs, setSigns] = useState<Signoff[]>([])
  const [remarks, setRemarks] = useState<Record<number, string>>({})
  const [busy, setBusy] = useState<number | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const { data } = await supabase.from('clearance_signoffs').select('office_id, status, remark').eq('clearance_id', row.clearance_id)
    setSigns((data ?? []) as Signoff[])
  }, [row.clearance_id])
  useEffect(() => { load() }, [load])

  async function sign(office: Office, status: SignStatus) {
    setBusy(office.id); setError('')
    const { error: err } = await supabase.rpc('sign_clearance', { p_clearance: row.clearance_id, p_office: office.id, p_status: status, p_remark: remarks[office.id] || null })
    setBusy(null)
    if (err) return setError(`${office.name}: ${friendlyError(err)}`)
    onNotify(`${office.name}: ${LABEL[status].toLowerCase()}`)
    load()
  }

  return (
    <Modal title={`Clearance · ${row.first_name} ${row.last_name}`} onClose={onClose} size="lg">
      <div className="space-y-4">
        <p className="text-xs text-gray-500">{row.student_no} · {row.program ?? '—'} · Year {row.year_level} · {row.school_year}</p>
        {row.open_reports > 0 && <div className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800">This student is named in {row.open_reports} open report(s). Guidance / Discipline can't clear them until the report is resolved.</div>}
        {error && <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}<span>{error}</span></div>}
        <div className="divide-y divide-gray-100 border border-gray-100 rounded-xl">
          {offices.map(o => {
            const s = signs.find(x => x.office_id === o.id)
            const status: SignStatus = s?.status ?? 'pending'
            return (
              <div key={o.id} className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-semibold text-gray-800">{o.name}</p>
                  <span className={`inline-flex px-2.5 py-1 rounded-full border text-xs font-medium ${PILL[status]}`}>{LABEL[status]}</span>
                </div>
                {s?.remark && <p className="text-xs text-gray-500 mt-1">Remark: {s.remark}</p>}
                <div className="flex flex-col sm:flex-row gap-2 mt-3">
                  <input value={remarks[o.id] ?? ''} onChange={e => setRemarks({ ...remarks, [o.id]: e.target.value })} placeholder="Remark (required to put on hold)"
                    className="flex-1 px-3 py-2 text-xs border border-gray-200 rounded-lg" />
                  <button disabled={busy === o.id || status === 'cleared'} onClick={() => sign(o, 'cleared')} className="px-3 py-2 rounded-lg bg-[#005a00] hover:bg-[#004000] disabled:opacity-40 text-white text-xs font-semibold">Clear</button>
                  <button disabled={busy === o.id} onClick={() => sign(o, 'blocked')} className="px-3 py-2 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 text-xs font-semibold">Put on hold</button>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </Modal>
  )
}
