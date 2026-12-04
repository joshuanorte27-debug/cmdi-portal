import { useCallback, useEffect, useMemo, useState } from 'react'
import { Ic, EmptyState, Modal, BtnPrimary, BtnSecondary } from '../components/ui'
import { supabase, friendlyError } from '../lib/supabase'

export interface Subject { id: number; code: string; title: string; units: number; sections: number }
type Notify = (message: string, type?: 'success' | 'error' | 'info') => void

function subjectError(err: { message?: string }): string {
  const m = err.message ?? ''
  if (/courses_code_key/i.test(m)) return 'A subject with this code already exists.'
  if (/sections_course_id_fkey/i.test(m)) return 'This subject is used by class sections. Delete or change those sections first.'
  if (/units_check|units > 0/i.test(m)) return 'Units must be more than 0.'
  return friendlyError(err)
}

/** Add or edit one subject. Used by the Subjects list and by "+ New subject" in the section form. */
export function SubjectForm({ subject, onClose, onSaved }: {
  subject: Subject | null
  onClose: () => void
  onSaved: (s: { id: number; code: string }) => void
}) {
  const [code, setCode] = useState(subject?.code ?? '')
  const [title, setTitle] = useState(subject?.title ?? '')
  const [units, setUnits] = useState(subject ? String(subject.units) : '3')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const input = 'w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl bg-white hover:border-[#008000] transition-colors'
  const label = 'block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5'

  async function save(e: React.FormEvent) {
    e.preventDefault(); setError('')
    const u = Number(units)
    if (!/^[A-Za-z0-9 -]{2,20}$/.test(code.trim())) return setError('Subject code must be 2–15 letters/numbers, e.g. IT102.')
    if (title.trim().length < 3) return setError('Enter the subject title.')
    if (!(u > 0 && u <= 9)) return setError('Units must be between 0.5 and 9.')
    setSaving(true)
    const row = { code: code.trim(), title: title.trim(), units: u }
    const res = subject
      ? await supabase.from('courses').update(row).eq('id', subject.id).select('id, code').single()
      : await supabase.from('courses').insert(row).select('id, code').single()
    setSaving(false)
    if (res.error) return setError(subjectError(res.error))
    onSaved(res.data as { id: number; code: string })
  }

  return (
    <Modal title={subject ? `Edit subject · ${subject.code}` : 'New subject'} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        {error && <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}{error}</div>}
        <div className="grid grid-cols-3 gap-4">
          <div className="col-span-2"><label className={label} htmlFor="sj-code">Subject code</label>
            <input id="sj-code" value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="e.g. IT102" maxLength={20} className={`${input} font-mono`} /></div>
          <div><label className={label} htmlFor="sj-units">Units</label>
            <input id="sj-units" type="number" min={0.5} max={9} step={0.5} value={units} onChange={e => setUnits(e.target.value)} className={input} /></div>
        </div>
        <div><label className={label} htmlFor="sj-title">Subject title</label>
          <input id="sj-title" value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Web Development" maxLength={120} className={input} /></div>
        {subject && subject.sections > 0 && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">Used by {subject.sections} section{subject.sections > 1 ? 's' : ''}. Changing units also changes students' total load in those sections.</p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <BtnSecondary onClick={onClose}>Cancel</BtnSecondary>
          <BtnPrimary type="submit" disabled={saving}>{saving ? 'Saving…' : subject ? 'Save subject' : 'Add subject'}</BtnPrimary>
        </div>
      </form>
    </Modal>
  )
}

/** Staff: the subject catalog (code, title, units) that sections are created from. */
export function SubjectsPanel({ onNotify }: { onNotify: Notify }) {
  const [rows, setRows] = useState<Subject[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<Subject | null | 'new'>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('course_usage').select('*').order('code')
    if (error) onNotify(friendlyError(error), 'error')
    setRows(((data ?? []) as Subject[]).map(r => ({ ...r, units: Number(r.units) })))
    setLoading(false)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => { load() }, [load])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter(r => !q || r.code.toLowerCase().includes(q) || r.title.toLowerCase().includes(q))
  }, [rows, search])

  async function remove(s: Subject) {
    if (s.sections > 0) return onNotify(`${s.code} is used by ${s.sections} section${s.sections > 1 ? 's' : ''}. Delete or change those sections first.`, 'error')
    if (!window.confirm(`Delete ${s.code} — ${s.title}?`)) return
    const { error } = await supabase.from('courses').delete().eq('id', s.id)
    if (error) return onNotify(subjectError(error), 'error')
    onNotify(`${s.code} deleted`, 'info'); load()
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
      <div className="p-5 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-sm text-gray-500"><span className="font-semibold text-gray-800">{rows.length}</span> subjects in the catalog</p>
        <div className="flex gap-2">
          <div className="relative w-full sm:w-64">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">{Ic.search}</span>
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search code or title" className="w-full pl-9 pr-3 py-2.5 text-sm border border-gray-200 rounded-xl bg-gray-50" />
          </div>
          <BtnPrimary onClick={() => setEditing('new')}>{Ic.plus} New subject</BtnPrimary>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead><tr className="bg-gray-50/80 text-xs uppercase tracking-wider text-gray-400">
            <th className="px-5 py-3 font-semibold">Code</th><th className="px-5 py-3 font-semibold">Title</th>
            <th className="px-5 py-3 font-semibold">Units</th><th className="px-5 py-3 font-semibold">Sections</th><th className="px-5 py-3"></th>
          </tr></thead>
          <tbody className="divide-y divide-gray-50">
            {filtered.map(s => (
              <tr key={s.id} className="hover:bg-gray-50/60">
                <td className="px-5 py-3.5 text-sm font-mono font-bold text-[#005a00]">{s.code}</td>
                <td className="px-5 py-3.5 text-sm text-gray-800">{s.title}</td>
                <td className="px-5 py-3.5 text-sm text-gray-600">{s.units}</td>
                <td className="px-5 py-3.5 text-xs text-gray-500">{s.sections ? `${s.sections} this year` : <span className="text-gray-300">Not offered</span>}</td>
                <td className="px-5 py-3.5 text-right whitespace-nowrap">
                  <button onClick={() => setEditing(s)} className="p-2 text-gray-400 hover:text-[#005a00]" title="Edit">{Ic.edit}</button>
                  <button onClick={() => remove(s)} className="p-2 text-gray-400 hover:text-red-500" title={s.sections ? 'In use by sections' : 'Delete'}>{Ic.trash}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {loading && <p className="px-5 py-8 text-sm text-gray-400 text-center">Loading subjects…</p>}
        {!loading && filtered.length === 0 && <EmptyState className="m-5" icon={Ic.courses} title="No subjects found" message="Add the subjects your school offers." />}
      </div>
      {editing && (
        <SubjectForm subject={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
          onSaved={s => { onNotify(`${s.code} ${editing === 'new' ? 'added' : 'updated'}`); setEditing(null); load() }} />
      )}
    </div>
  )
}
