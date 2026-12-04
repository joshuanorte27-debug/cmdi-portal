import { useEffect, useMemo, useState } from 'react'
import { Ic, Initials, SectionHeader } from '../components/ui'
import {
  MAX_LOAD_UNITS, enrollmentWindow, formatSchedule, sectionsConflict,
  type SectionRow, type useMyEnrollment,
} from '../lib/enrollment'

type Enr = ReturnType<typeof useMyEnrollment>

const STATUS_STYLE = {
  submitted: { label: 'Waiting for Registrar approval', cls: 'bg-amber-50 border-amber-200 text-amber-800' },
  approved: { label: 'Officially enrolled', cls: 'bg-green-50 border-green-200 text-green-800' },
  rejected: { label: 'Sent back for changes', cls: 'bg-red-50 border-red-200 text-red-800' },
}

export function StudentEnrollment({ enr, programCode, onNotice }: {
  enr: Enr
  programCode: string | null
  onNotice: (message: string, type: 'success' | 'error') => void
}) {
  const { term, catalog, mine, mySections, loading, error, submit } = enr
  const [picked, setPicked] = useState<number[]>([])
  const [showAll, setShowAll] = useState(false)
  const [search, setSearch] = useState('')
  const [saving, setSaving] = useState(false)

  // When sent back, start from what the student picked last time.
  useEffect(() => {
    if (mine && (mine.status === 'rejected' || mine.status === 'draft')) setPicked(mine.sectionIds)
  }, [mine])

  const editable = !mine || mine.status === 'draft' || mine.status === 'rejected'
  const window_ = term ? enrollmentWindow(term) : { open: false, message: '' }
  const selected = catalog.filter(s => picked.includes(s.id))
  const units = selected.reduce((sum, s) => sum + s.units, 0)

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return catalog.filter(s => {
      if (!showAll && programCode && s.program_code && s.program_code !== programCode) return false
      return !q || s.course_code.toLowerCase().includes(q) || s.course_title.toLowerCase().includes(q) || s.teacher_name.toLowerCase().includes(q)
    })
  }, [catalog, showAll, programCode, search])

  function blockReason(s: SectionRow): string | null {
    if (picked.includes(s.id)) return null
    if (s.taken >= s.capacity) return 'Class full'
    if (selected.some(x => x.course_id === s.course_id)) return 'Subject already picked'
    const clash = selected.find(x => sectionsConflict(x, s))
    if (clash) return `Conflicts with ${clash.course_code}`
    if (units + s.units > MAX_LOAD_UNITS) return 'Over unit limit'
    return null
  }

  function toggle(s: SectionRow) {
    setPicked(cur => cur.includes(s.id) ? cur.filter(id => id !== s.id) : [...cur, s.id])
  }

  async function send() {
    if (picked.length === 0) return onNotice('Pick at least one subject.', 'error')
    setSaving(true)
    const err = await submit(picked)
    setSaving(false)
    onNotice(err ?? 'Enrollment submitted. The Registrar will review it.', err ? 'error' : 'success')
  }

  if (loading) return <p className="text-sm text-gray-400 py-10 text-center">Loading classes…</p>

  return (
    <div>
      <SectionHeader title="Online Enrollment" subtitle={term ? `${term.name} · pick your subjects, then submit for approval.` : 'Pick your subjects, then submit for approval.'} />
      {error && <div className="mb-5 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}{error}</div>}

      {mine && mine.status !== 'draft' && mine.status !== 'cancelled' && (
        <div className={`rounded-2xl border p-5 mb-6 ${STATUS_STYLE[mine.status].cls}`}>
          <p className="text-[10px] uppercase tracking-wider font-semibold opacity-60">Enrollment status</p>
          <p className="text-sm font-semibold mt-0.5">{STATUS_STYLE[mine.status].label}</p>
          {mine.status === 'submitted' && <p className="text-xs opacity-75 mt-1">Submitted {mine.submitted_at ? new Date(mine.submitted_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' }) : ''}. Your slots are reserved while you wait.</p>}
          {mine.status === 'approved' && <p className="text-xs opacity-75 mt-1">You are officially enrolled for {term?.name}. Your Certificate of Registration with QR code comes in the next update.</p>}
          {mine.status === 'rejected' && (
            <p className="text-xs mt-1"><span className="font-semibold">Registrar remark:</span> {mine.review_remark || 'Please review your subjects and resubmit.'}</p>
          )}
        </div>
      )}

      {!editable ? (
        <EnrolledTable sections={mySections} />
      ) : !window_.open ? (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-10 text-center">
          <div className="w-12 h-12 mx-auto rounded-xl bg-gray-100 text-gray-500 flex items-center justify-center mb-4">{Ic.cal}</div>
          <p className="text-sm font-semibold text-gray-700">{window_.message}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <div className="lg:col-span-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
              <div>
                <h3 className="font-semibold text-gray-900">Available classes</h3>
                <p className="text-xs text-gray-400 mt-0.5">{window_.message} Slots are first come, first served.</p>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">{Ic.search}</span>
                  <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search subject or teacher"
                    className="pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-xl bg-white w-52" />
                </div>
                {programCode && (
                  <label className="flex items-center gap-1.5 text-xs text-gray-500 whitespace-nowrap cursor-pointer">
                    <input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} className="accent-[#008000]" />
                    All programs
                  </label>
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {visible.map(s => {
                const on = picked.includes(s.id)
                const reason = blockReason(s)
                const left = s.capacity - s.taken
                return (
                  <div key={s.id} className={`lift-card bg-white rounded-2xl border p-5 shadow-sm transition-colors ${on ? 'border-[#008000] ring-1 ring-[#008000]/30' : reason ? 'border-gray-100 opacity-70' : 'border-gray-100 hover:border-[#008000]/30'}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <Initials name={s.teacher_name} size="sm" />
                        <div className="min-w-0">
                          <p className="text-xs text-gray-400"><span className="font-mono font-bold text-[#005a00]">{s.course_code}</span> · {s.section_name}</p>
                          <h4 className="text-sm font-semibold text-gray-800 mt-0.5 truncate">{s.course_title}</h4>
                          <p className="text-xs text-gray-500 mt-0.5">{s.teacher_name}</p>
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-gray-50 text-xs font-semibold text-gray-600 shrink-0">{s.units} units</span>
                    </div>
                    <div className="mt-4 pt-4 border-t border-gray-50 flex items-end justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium text-gray-600">{formatSchedule(s)}{s.room ? ` · ${s.room}` : ''}</p>
                        <p className={`text-xs mt-1 ${left <= 0 ? 'text-red-500' : left <= 5 ? 'text-amber-600' : 'text-gray-400'}`}>{Math.max(left, 0)} of {s.capacity} slots left</p>
                      </div>
                      <button onClick={() => toggle(s)} disabled={!on && Boolean(reason)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed ${on ? 'bg-green-50 text-[#005a00] border border-[#008000]/30 hover:bg-red-50 hover:text-red-600 hover:border-red-200' : 'bg-[#005a00] text-white hover:bg-[#004000]'}`}>
                        {on ? 'Selected ✓' : reason ?? 'Add'}
                      </button>
                    </div>
                  </div>
                )
              })}
              {visible.length === 0 && (
                <div className="md:col-span-2 bg-white rounded-2xl border border-dashed border-gray-200 p-10 text-center text-sm text-gray-400">
                  No classes found for {showAll || !programCode ? 'this term' : programCode}. {programCode && !showAll && 'Try “All programs”.'}
                </div>
              )}
            </div>
          </div>

          <aside className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 lg:sticky lg:top-36">
            <h3 className="font-semibold text-gray-900">My load</h3>
            <p className="text-3xl font-bold text-gray-900 mt-3 tabular-nums">{units}<span className="text-sm text-gray-400 font-medium"> / {MAX_LOAD_UNITS} units</span></p>
            <div className="h-2 bg-gray-100 rounded-full overflow-hidden mt-3 mb-4">
              <div className="h-full bg-[#008000] rounded-full transition-all" style={{ width: `${Math.min(100, (units / MAX_LOAD_UNITS) * 100)}%` }} />
            </div>
            <ul className="space-y-2 mb-5">
              {selected.map(s => (
                <li key={s.id} className="flex items-start justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-700"><span className="font-mono text-[#005a00]">{s.course_code}</span> · {s.section_name}</p>
                    <p className="text-gray-400">{formatSchedule(s)}</p>
                  </div>
                  <button onClick={() => toggle(s)} className="text-gray-300 hover:text-red-500 shrink-0" aria-label={`Remove ${s.course_code}`}>{Ic.x}</button>
                </li>
              ))}
              {selected.length === 0 && <li className="text-xs text-gray-400">No subjects selected yet.</li>}
            </ul>
            <button onClick={send} disabled={saving || picked.length === 0}
              className="w-full py-3 rounded-xl bg-[#005a00] hover:bg-[#004000] disabled:opacity-50 text-white text-sm font-semibold">
              {saving ? 'Submitting…' : mine?.status === 'rejected' ? 'Resubmit enrollment' : 'Submit enrollment'}
            </button>
            <p className="text-[11px] text-gray-400 mt-2 text-center">The Registrar approves your enrollment. You can't edit it while it's being reviewed.</p>
          </aside>
        </div>
      )}
    </div>
  )
}

function EnrolledTable({ sections }: { sections: SectionRow[] }) {
  const units = sections.reduce((sum, s) => sum + s.units, 0)
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
      <div className="p-5 border-b border-gray-100 flex items-center justify-between">
        <h3 className="font-semibold text-gray-900">My subjects</h3>
        <p className="text-sm font-bold text-gray-900">{units} <span className="text-gray-400 font-medium">units</span></p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead><tr className="bg-gray-50 text-xs text-gray-400 uppercase tracking-wider">
            <th className="px-5 py-3 font-semibold">Subject</th><th className="px-5 py-3 font-semibold">Section</th>
            <th className="px-5 py-3 font-semibold">Teacher</th><th className="px-5 py-3 font-semibold">Schedule</th>
            <th className="px-5 py-3 font-semibold text-right">Units</th>
          </tr></thead>
          <tbody className="divide-y divide-gray-50">
            {sections.map(s => (
              <tr key={s.id}>
                <td className="px-5 py-4"><p className="text-xs font-mono font-bold text-[#005a00]">{s.course_code}</p><p className="text-sm font-medium text-gray-800 mt-0.5">{s.course_title}</p></td>
                <td className="px-5 py-4 text-sm text-gray-600">{s.section_name}</td>
                <td className="px-5 py-4 text-sm text-gray-700 whitespace-nowrap">{s.teacher_name}</td>
                <td className="px-5 py-4 text-sm text-gray-600 whitespace-nowrap">{formatSchedule(s)}{s.room ? ` · ${s.room}` : ''}</td>
                <td className="px-5 py-4 text-sm font-semibold text-gray-800 text-right">{s.units}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
