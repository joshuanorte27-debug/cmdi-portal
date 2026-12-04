import { useCallback, useEffect, useMemo, useState } from 'react'
import { Ic, SectionHeader, EmptyState, Modal, BtnPrimary, BtnSecondary } from '../components/ui'
import { supabase, friendlyError, type DbProgram } from '../lib/supabase'
import { SubjectForm, SubjectsPanel } from './StaffSubjects'
import { DAY_CODES, formatSchedule, getCurrentTerm, loadCatalog, type SectionRow, type Term } from '../lib/enrollment'

interface Course { id: number; code: string; title: string; units: number }
interface Teacher { id: string; first_name: string; last_name: string; department: string | null }
interface SectionFull extends SectionRow { meeting_url: string | null }

const EMPTY = { id: null as number | null, course: '', program: '', name: '', teacher: '', room: '', days: [] as string[], start: '07:30', end: '09:00', capacity: '40', meeting: '' }

/** Staff: class sections offered this term (subject + section + teacher + schedule + capacity). */
export function StaffSections({ onNotify }: { onNotify: (message: string, type?: 'success' | 'error' | 'info') => void }) {
  const [term, setTerm] = useState<Term | null>(null)
  const [rows, setRows] = useState<SectionFull[]>([])
  const [courses, setCourses] = useState<Course[]>([])
  const [programs, setPrograms] = useState<DbProgram[]>([])
  const [teachers, setTeachers] = useState<Teacher[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [form, setForm] = useState<typeof EMPTY | null>(null)
  const [view, setView] = useState<'sections' | 'subjects'>('sections')

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const t = await getCurrentTerm()
      setTerm(t)
      const [cat, links, c, p, te] = await Promise.all([
        loadCatalog(t.id),
        supabase.from('sections').select('id, meeting_url').eq('term_id', t.id),
        supabase.from('courses').select('*').order('code'),
        supabase.from('programs').select('*').order('code'),
        supabase.from('profiles').select('id, first_name, last_name, department').in('role', ['teacher', 'staff', 'super_admin']).eq('is_active', true).order('last_name'),
      ])
      for (const r of [links, c, p, te]) if (r.error) throw new Error(friendlyError(r.error))
      const urlById = new Map((links.data ?? []).map(l => [l.id as number, l.meeting_url as string | null]))
      setRows(cat.map(s => ({ ...s, meeting_url: urlById.get(s.id) ?? null })))
      setCourses(((c.data ?? []) as Course[]).map(x => ({ ...x, units: Number(x.units) })))
      setPrograms((p.data ?? []) as DbProgram[])
      setTeachers((te.data ?? []) as Teacher[])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter(s => !q || s.course_code.toLowerCase().includes(q) || s.course_title.toLowerCase().includes(q) ||
      s.section_name.toLowerCase().includes(q) || s.teacher_name.toLowerCase().includes(q))
  }, [rows, search])

  function edit(s: SectionFull) {
    setForm({
      id: s.id, course: String(s.course_id), program: s.program_id ? String(s.program_id) : '', name: s.section_name,
      teacher: s.teacher_id ?? '', room: s.room ?? '', days: s.days, start: s.start_time.slice(0, 5), end: s.end_time.slice(0, 5),
      capacity: String(s.capacity), meeting: s.meeting_url ?? '',
    })
  }

  async function remove(s: SectionFull) {
    if (!window.confirm(`Delete ${s.course_code} ${s.section_name}? This cannot be undone.`)) return
    const { error: err } = await supabase.from('sections').delete().eq('id', s.id)
    if (err) return onNotify(friendlyError(err), 'error')
    onNotify(`${s.course_code} ${s.section_name} deleted`, 'info')
    load()
  }

  return (
    <div>
      <SectionHeader title={view === 'sections' ? 'Class Sections' : 'Subjects'}
        subtitle={view === 'sections' ? `${term?.name ?? 'Current term'} · the classes students can pick during enrollment.` : 'Every subject the school offers. Sections are created from these.'}
        action={view === 'sections' ? <BtnPrimary onClick={() => setForm({ ...EMPTY })}>{Ic.plus} Add section</BtnPrimary> : undefined} />

      <div className="grid grid-cols-2 gap-1 p-1 bg-gray-100 rounded-xl mb-5 w-full sm:w-80">
        {(['sections', 'subjects'] as const).map(v => (
          <button key={v} onClick={() => { setView(v); if (v === 'sections') load() }}
            className={`py-2 px-3 rounded-lg text-sm font-semibold ${view === v ? 'bg-white text-[#005a00] shadow-sm' : 'text-gray-400 hover:text-gray-600'}`}>
            {v === 'sections' ? 'Class sections' : 'Subjects'}
          </button>
        ))}
      </div>

      {view === 'subjects' && <SubjectsPanel onNotify={onNotify} />}

      {view === 'sections' && <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-sm text-gray-500"><span className="font-semibold text-gray-800">{rows.length}</span> sections · {rows.reduce((a, s) => a + s.taken, 0)} seats taken</p>
          <div className="relative w-full sm:w-72">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">{Ic.search}</span>
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search subject, section, teacher"
              className="w-full pl-9 pr-3 py-2.5 text-sm border border-gray-200 rounded-xl bg-gray-50" />
          </div>
        </div>
        {error && <div className="m-5 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}{error}</div>}
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-gray-50/80 text-xs uppercase tracking-wider text-gray-400">
                <th className="px-5 py-3 font-semibold">Subject</th>
                <th className="px-5 py-3 font-semibold">Section</th>
                <th className="px-5 py-3 font-semibold">Teacher</th>
                <th className="px-5 py-3 font-semibold">Schedule</th>
                <th className="px-5 py-3 font-semibold">Seats</th>
                <th className="px-5 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {!loading && filtered.map(s => {
                const pct = (s.taken / s.capacity) * 100
                return (
                  <tr key={s.id} className="hover:bg-gray-50/60">
                    <td className="px-5 py-4"><p className="text-xs font-mono font-bold text-[#005a00]">{s.course_code}</p><p className="text-sm text-gray-800">{s.course_title}</p></td>
                    <td className="px-5 py-4 text-sm text-gray-600 whitespace-nowrap">{s.section_name}{s.program_code ? <span className="text-xs text-gray-400"> · {s.program_code}</span> : ''}</td>
                    <td className={`px-5 py-4 text-sm whitespace-nowrap ${s.teacher_id ? 'text-gray-700' : 'text-amber-600 font-medium'}`}>{s.teacher_id ? s.teacher_name : 'No teacher yet'}</td>
                    <td className="px-5 py-4 text-sm text-gray-600 whitespace-nowrap">{formatSchedule(s)}{s.room ? <span className="text-xs text-gray-400"> · {s.room}</span> : ''}</td>
                    <td className="px-5 py-4 w-36">
                      <p className="text-xs font-mono text-gray-500 tabular-nums">{s.taken}/{s.capacity}</p>
                      <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden mt-1">
                        <div className="h-full rounded-full" style={{ width: `${Math.min(pct, 100)}%`, backgroundColor: pct >= 100 ? '#dc2626' : pct >= 80 ? '#f59e0b' : '#008000' }} />
                      </div>
                    </td>
                    <td className="px-5 py-4 text-right whitespace-nowrap">
                      <button onClick={() => edit(s)} className="p-2 text-gray-400 hover:text-[#005a00]" title="Edit">{Ic.edit}</button>
                      <button onClick={() => remove(s)} className="p-2 text-gray-400 hover:text-red-500" title="Delete">{Ic.trash}</button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {loading && <p className="px-5 py-8 text-sm text-gray-400 text-center">Loading sections…</p>}
          {!loading && filtered.length === 0 && <EmptyState className="m-5" icon={Ic.courses} title="No sections yet" message="Add a section so students can enroll in it." />}
        </div>
      </div>}

      {form && term && (
        <SectionForm form={form} setForm={setForm} term={term} courses={courses} programs={programs} teachers={teachers}
          onSaved={msg => { setForm(null); onNotify(msg); load() }}
          onSubjectAdded={async (id, code) => { await load(); setForm(f => f && { ...f, course: String(id) }); onNotify(`${code} added and selected`) }} />
      )}
    </div>
  )
}

function SectionForm({ form, setForm, term, courses, programs, teachers, onSaved, onSubjectAdded }: {
  form: typeof EMPTY
  setForm: React.Dispatch<React.SetStateAction<typeof EMPTY | null>>
  onSubjectAdded: (id: number, code: string) => Promise<void>
  term: Term
  courses: Course[]
  programs: DbProgram[]
  teachers: Teacher[]
  onSaved: (message: string) => void
}) {
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [addingSubject, setAddingSubject] = useState(false)
  const set = <K extends keyof typeof EMPTY>(key: K, value: (typeof EMPTY)[K]) => setForm({ ...form, [key]: value })
  const label = 'block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5'
  const input = 'w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl bg-white hover:border-[#008000] transition-colors'

  async function save(e: React.FormEvent) {
    e.preventDefault(); setError('')
    if (!form.course) return setError('Choose a subject.')
    if (form.days.length === 0) return setError('Pick at least one class day.')
    setSaving(true)
    const { error: err } = await supabase.rpc('staff_save_section', {
      p_id: form.id, p_course: Number(form.course), p_term: term.id, p_program: form.program ? Number(form.program) : null,
      p_name: form.name, p_teacher: form.teacher || null, p_room: form.room, p_days: DAY_CODES.filter(d => form.days.includes(d)),
      p_start: form.start, p_end: form.end, p_capacity: Number(form.capacity), p_meeting_url: form.meeting || null,
    })
    setSaving(false)
    if (err) return setError(friendlyError(err))
    const code = courses.find(c => String(c.id) === form.course)?.code
    onSaved(`${code} ${form.name} ${form.id ? 'updated' : 'added'}`)
  }

  return (
    <Modal title={form.id ? 'Edit section' : `Add section · ${term.name}`} onClose={() => setForm(null)} size="lg">
      <form onSubmit={save} className="space-y-4">
        {error && <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}{error}</div>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <div className="flex items-center justify-between">
              <label className={label} htmlFor="sec-course">Subject</label>
              <button type="button" onClick={() => setAddingSubject(true)} className="text-[11px] font-semibold text-[#005a00] hover:underline mb-1.5">+ New subject</button>
            </div>
            <select id="sec-course" value={form.course} onChange={e => set('course', e.target.value)} className={input} required>
              <option value="">Choose a subject</option>
              {courses.map(c => <option key={c.id} value={c.id}>{c.code} — {c.title} ({c.units} u)</option>)}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="sec-name">Section name</label>
            <input id="sec-name" value={form.name} onChange={e => set('name', e.target.value)} placeholder="e.g. BSIS 1A" className={input} required />
          </div>
          <div>
            <label className={label} htmlFor="sec-program">Program</label>
            <select id="sec-program" value={form.program} onChange={e => set('program', e.target.value)} className={input}>
              <option value="">Open to all programs</option>
              {programs.map(p => <option key={p.id} value={p.id}>{p.code}</option>)}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="sec-teacher">Teacher</label>
            <select id="sec-teacher" value={form.teacher} onChange={e => set('teacher', e.target.value)} className={input}>
              <option value="">To be announced</option>
              {teachers.map(t => <option key={t.id} value={t.id}>{t.first_name} {t.last_name}{t.department ? ` · ${t.department}` : ''}</option>)}
            </select>
          </div>
        </div>
        <div>
          <p className={label}>Days</p>
          <div className="flex flex-wrap gap-2">
            {DAY_CODES.map(d => {
              const on = form.days.includes(d)
              return (
                <button key={d} type="button" onClick={() => set('days', on ? form.days.filter(x => x !== d) : [...form.days, d])}
                  className={`w-11 py-2 rounded-xl text-xs font-semibold border transition-colors ${on ? 'bg-[#005a00] border-[#005a00] text-white' : 'bg-white border-gray-200 text-gray-500 hover:border-[#008000]'}`}>
                  {d}
                </button>
              )
            })}
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div><label className={label} htmlFor="sec-start">Start</label><input id="sec-start" type="time" value={form.start} onChange={e => set('start', e.target.value)} className={input} required /></div>
          <div><label className={label} htmlFor="sec-end">End</label><input id="sec-end" type="time" value={form.end} onChange={e => set('end', e.target.value)} className={input} required /></div>
          <div><label className={label} htmlFor="sec-room">Room</label><input id="sec-room" value={form.room} onChange={e => set('room', e.target.value)} placeholder="Lab 1" className={input} /></div>
          <div><label className={label} htmlFor="sec-cap">Capacity</label><input id="sec-cap" type="number" min={1} value={form.capacity} onChange={e => set('capacity', e.target.value)} className={input} required /></div>
        </div>
        <div>
          <label className={label} htmlFor="sec-url">Online class link (optional)</label>
          <input id="sec-url" value={form.meeting} onChange={e => set('meeting', e.target.value)} placeholder="https://classroom.google.com/… or Meet / Zoom link" className={input} />
          <p className="text-[11px] text-gray-400 mt-1">Only Google Classroom, Google Meet, or Zoom links are accepted. Teachers can also set this later.</p>
        </div>
        {form.days.length > 0 && <p className="text-xs text-gray-500">Preview: <span className="font-semibold">{formatSchedule({ days: DAY_CODES.filter(d => form.days.includes(d)), start_time: form.start, end_time: form.end })}</span></p>}
        <div className="flex justify-end gap-2 pt-2">
          <BtnSecondary onClick={() => setForm(null)}>Cancel</BtnSecondary>
          <BtnPrimary type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save section'}</BtnPrimary>
        </div>
      </form>
      {addingSubject && (
        <SubjectForm subject={null} onClose={() => setAddingSubject(false)}
          onSaved={async created => { setAddingSubject(false); await onSubjectAdded(created.id, created.code) }} />
      )}
    </Modal>
  )
}
