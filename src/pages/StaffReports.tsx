import { useCallback, useEffect, useState } from 'react'
import { Ic, SectionHeader, EmptyState, Modal } from '../components/ui'
import { ReportThread } from '../components/ReportThread'
import { supabase, friendlyError } from '../lib/supabase'
import { timeAgo } from '../lib/classes'
import { REPORT_TYPES, STATUS_LABEL, STATUS_PILL, typeLabel, staffEditReport, type Report, type ReportStatus, type ReportType } from '../lib/reports'

type Filter = 'open' | ReportStatus | 'all'
interface Named { id: string; first_name: string; last_name: string; student_no?: string }

/** Staff: review reports (anonymous reporters stay hidden), reply, and resolve. */
export function StaffReports({ myId, onNotify }: { myId: string; onNotify: (message: string, type?: 'success' | 'error' | 'info') => void }) {
  const [rows, setRows] = useState<Report[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<Filter>('open')
  const [type, setType] = useState<ReportType | 'all'>('all')
  const [open, setOpen] = useState<Report | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase.from('reports_staff_view').select('*').order('created_at', { ascending: false })
    if (error) onNotify(friendlyError(error), 'error')
    const list = (data ?? []) as Report[]
    setRows(list)
    const ids = [...new Set(list.flatMap(r => [r.reporter_id, r.respondent_student_id, r.assigned_to]).filter(Boolean) as string[])]
    if (ids.length) {
      const [{ data: profs }, { data: studs }] = await Promise.all([
        supabase.from('profiles').select('id, first_name, last_name').in('id', ids),
        supabase.from('students').select('id, student_no').in('id', ids),
      ])
      const map: Record<string, string> = {}
      for (const p of (profs ?? []) as Named[]) {
        const no = (studs ?? []).find(s => s.id === p.id)?.student_no
        map[p.id] = `${p.first_name} ${p.last_name}`.trim() + (no ? ` (${no})` : '')
      }
      setNames(map)
    }
    setLoading(false)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => { load() }, [load])

  const filtered = rows.filter(r =>
    (filter === 'all' || (filter === 'open' ? r.status === 'submitted' || r.status === 'under_review' : r.status === filter)) &&
    (type === 'all' || r.type === type))
  const openCount = rows.filter(r => r.status === 'submitted' || r.status === 'under_review').length
  const bullyingOpen = rows.filter(r => r.type === 'bullying' && (r.status === 'submitted' || r.status === 'under_review')).length

  return (
    <div>
      <SectionHeader title="Reports" subtitle="Bullying, lost & found, requests, and complaints from students and teachers." />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        {[
          { label: 'Open reports', value: openCount, icon: Ic.statPending },
          { label: 'Open bullying cases', value: bullyingOpen, icon: Ic.warn },
          { label: 'Resolved', value: rows.filter(r => r.status === 'resolved').length, icon: Ic.check },
        ].map(c => (
          <div key={c.label} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 flex items-center justify-between">
            <div><p className="text-2xl font-bold text-gray-900 tabular-nums">{c.value}</p><p className="text-sm font-semibold text-gray-700 mt-1">{c.label}</p></div>
            <div className="w-9 h-9 rounded-xl bg-green-50 text-[#005a00] flex items-center justify-center">{c.icon}</div>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-gray-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex gap-1 p-1 bg-gray-100 rounded-xl self-start overflow-x-auto">
            {(['open', 'submitted', 'under_review', 'resolved', 'dismissed', 'all'] as Filter[]).map(f => (
              <button key={f} onClick={() => setFilter(f)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${filter === f ? 'bg-white text-[#005a00] shadow-sm' : 'text-gray-400 hover:text-gray-600'}`}>
                {f === 'open' ? 'Open' : f === 'all' ? 'All' : STATUS_LABEL[f]}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <select value={type} onChange={e => setType(e.target.value as ReportType | 'all')} className="px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white">
              <option value="all">All types</option>
              {REPORT_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
            <button onClick={load} className="px-3 rounded-xl border border-gray-200 text-xs font-semibold text-gray-500 hover:bg-gray-50">Reload</button>
          </div>
        </div>
        <div className="divide-y divide-gray-50">
          {!loading && filtered.map(r => (
            <button key={r.id} onClick={() => setOpen(r)} className="w-full text-left px-5 py-4 hover:bg-gray-50/60 flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className={`text-xs font-semibold ${r.type === 'bullying' ? 'text-red-600' : 'text-gray-500'}`}>{typeLabel(r.type)}</span>
                  <span className="text-xs text-gray-400">· {timeAgo(r.created_at)}</span>
                  {r.edited_at && <span className="text-[10px] font-semibold uppercase text-blue-500">Edited</span>}
                </div>
                <p className="text-sm font-semibold text-gray-900 truncate mt-0.5">{r.title}</p>
                <p className="text-xs text-gray-400 mt-0.5">From {r.is_anonymous ? (r.reporter_id ? `${names[r.reporter_id] ?? 'reporter'} (anonymous to staff)` : 'Anonymous') : names[r.reporter_id ?? ''] ?? '—'}
                  {r.respondent_student_id && <> · About <span className="text-gray-600">{names[r.respondent_student_id] ?? 'a student'}</span></>}</p>
              </div>
              <span className={`self-start sm:self-center inline-flex px-2.5 py-1 rounded-full border text-xs font-medium ${STATUS_PILL[r.status]}`}>{STATUS_LABEL[r.status]}</span>
            </button>
          ))}
        </div>
        {loading && <p className="px-5 py-8 text-sm text-gray-400 text-center">Loading reports…</p>}
        {!loading && filtered.length === 0 && <EmptyState className="m-5" icon={Ic.check} title="No reports here" message="Try another filter." />}
      </div>

      {open && (
        <ReportModal report={open} names={names} myId={myId} onNotify={onNotify}
          onClose={changed => { setOpen(null); if (changed) load() }} />
      )}
    </div>
  )
}

function ReportModal({ report, names, myId, onClose, onNotify }: {
  report: Report; names: Record<string, string>; myId: string
  onClose: (changed: boolean) => void
  onNotify: (message: string, type?: 'success' | 'error' | 'info') => void
}) {
  const [status, setStatus] = useState<ReportStatus>(report.status)
  const [note, setNote] = useState(report.resolution_note ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [eType, setEType] = useState<ReportType>(report.type)
  const [eTitle, setETitle] = useState(report.title)
  const [shown, setShown] = useState({ type: report.type, title: report.title })
  const [edited, setEdited] = useState(false)

  async function saveDetails() {
    setBusy(true); setError('')
    const err = await staffEditReport(report.id, eType, eTitle)
    setBusy(false)
    if (err) return setError(err)
    setShown({ type: eType, title: eTitle.trim() }); setEditing(false); setEdited(true)
    onNotify('Report details updated')
  }

  async function save() {
    setBusy(true); setError('')
    const { error: err } = await supabase.rpc('staff_update_report', {
      p_report: report.id, p_status: status, p_note: note || null, p_assign_me: !report.assigned_to,
    })
    setBusy(false)
    if (err) return setError(friendlyError(err))
    onNotify(`Report marked ${STATUS_LABEL[status].toLowerCase()}`)
    onClose(true)
  }

  return (
    <Modal title={shown.title} onClose={() => onClose(edited)} size="lg">
      <div className="space-y-5">
        {editing ? (
          <div className="bg-gray-50 rounded-xl p-4 space-y-3">
            <p className="text-xs text-gray-500">Correct the type or title, for example when a complaint is really a bullying case. The reporter's own words in the details are not changed.</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select value={eType} onChange={e => setEType(e.target.value as ReportType)} aria-label="Report type" className="px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white">
                {REPORT_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
              <input value={eTitle} onChange={e => setETitle(e.target.value)} maxLength={150} aria-label="Report title" className="sm:col-span-2 px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => { setEditing(false); setEType(shown.type); setETitle(shown.title) }} className="px-4 py-2 bg-white border border-gray-200 text-gray-700 text-xs font-semibold rounded-xl">Cancel</button>
              <button type="button" onClick={saveDetails} disabled={busy} className="px-4 py-2 bg-[#005a00] hover:bg-[#004000] disabled:opacity-50 text-white text-xs font-semibold rounded-xl">{busy ? 'Saving…' : 'Save details'}</button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 text-xs text-gray-400">
            <span>{report.edited_at || edited ? `Edited ${timeAgo(edited ? new Date().toISOString() : report.edited_at!)}` : 'Not edited since it was sent'}</span>
            <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 font-semibold text-gray-600 hover:border-[#008000] hover:text-[#005a00]">{Ic.edit} Edit type or title</button>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="bg-gray-50 rounded-xl p-3"><p className="text-gray-400">Type</p><p className={`font-semibold mt-0.5 ${shown.type === 'bullying' ? 'text-red-600' : 'text-gray-800'}`}>{typeLabel(shown.type)}</p></div>
          <div className="bg-gray-50 rounded-xl p-3"><p className="text-gray-400">Reported by</p><p className="font-semibold text-gray-800 mt-0.5">{report.reporter_id ? names[report.reporter_id] ?? '—' : 'Anonymous (hidden from staff)'}</p></div>
          {report.respondent_student_id && <div className="bg-red-50 rounded-xl p-3"><p className="text-red-400">Person involved</p><p className="font-semibold text-red-800 mt-0.5">{names[report.respondent_student_id] ?? 'Student'}</p><p className="text-red-400 mt-0.5">Their Guidance clearance is on hold while this is open.</p></div>}
          {(report.location || report.happened_at) && <div className="bg-gray-50 rounded-xl p-3"><p className="text-gray-400">Where / when</p><p className="font-semibold text-gray-800 mt-0.5">{[report.location, report.happened_at && new Date(report.happened_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })].filter(Boolean).join(' · ')}</p></div>}
          <div className="bg-gray-50 rounded-xl p-3"><p className="text-gray-400">Assigned to</p><p className="font-semibold text-gray-800 mt-0.5">{report.assigned_to ? (report.assigned_to === myId ? 'You' : names[report.assigned_to] ?? 'Staff') : 'Nobody yet (saving assigns you)'}</p></div>
        </div>
        <p className="text-sm text-gray-700 whitespace-pre-wrap bg-gray-50 rounded-xl p-4">{report.details}</p>
        {error && <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}{error}</div>}
        <ReportThread reportId={report.id} myId={myId} closed={false} onError={m => setError(m)} />
        <div className="border-t border-gray-100 pt-5 space-y-3">
          <div className="flex flex-wrap gap-2">
            {(['submitted', 'under_review', 'resolved', 'dismissed'] as ReportStatus[]).map(s => (
              <button key={s} type="button" onClick={() => setStatus(s)} className={`px-3 py-1.5 rounded-lg border text-xs font-semibold ${status === s ? STATUS_PILL[s] : 'border-gray-200 text-gray-400'}`}>{STATUS_LABEL[s]}</button>
            ))}
          </div>
          <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} placeholder="Resolution note (required to resolve or dismiss; the reporter will see it)"
            className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl resize-none" />
          <div className="flex justify-end">
            <button onClick={save} disabled={busy} className="px-5 py-2.5 rounded-xl bg-[#005a00] hover:bg-[#004000] disabled:opacity-50 text-white text-sm font-semibold">{busy ? 'Saving…' : 'Save status'}</button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
