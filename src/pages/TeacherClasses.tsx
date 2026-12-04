import { useCallback, useEffect, useState } from 'react'
import { Ic, SectionHeader, EmptyState } from '../components/ui'
import { ClassWorkspace } from '../components/ClassWorkspace'
import { supabase, friendlyError, type DbRole } from '../lib/supabase'
import { formatSchedule, getCurrentTerm, type SectionRow } from '../lib/enrollment'

/** Teachers: the sections assigned to them (super admin: all sections) → class workspace. */
export function TeacherClasses({ myId, myRole, onNotify }: {
  myId: string
  myRole: DbRole
  onNotify: (message: string, type?: 'success' | 'error' | 'info') => void
}) {
  const [classes, setClasses] = useState<(SectionRow & { meeting_url: string | null })[]>([])
  const [termName, setTermName] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<SectionRow | null>(null)

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const term = await getCurrentTerm()
      setTermName(term.name)
      const { data, error: err } = await supabase.from('my_classes').select('*').eq('term_id', term.id).order('course_code').order('section_name')
      if (err) throw new Error(friendlyError(err))
      setClasses((data ?? []).map(r => ({ ...r, units: Number(r.units) })) as (SectionRow & { meeting_url: string | null })[])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  if (open) return <ClassWorkspace section={open} myId={myId} mode="teacher" onBack={() => { setOpen(null); load() }} onNotify={onNotify} />

  return (
    <div>
      <SectionHeader title="My Classes" subtitle={`${termName || 'Current term'} · ${myRole === 'super_admin' ? 'all class sections (super admin view)' : 'the sections assigned to you'}.`} />
      {error && <div className="mb-5 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}{error}</div>}
      {loading && <p className="text-sm text-gray-400 text-center py-10">Loading classes…</p>}
      {!loading && classes.length === 0 && (
        <EmptyState icon={Ic.courses} title="No classes assigned yet"
          message="Ask the registrar to assign you as the teacher of a section (Sections page)." />
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {classes.map(c => (
          <button key={c.id} onClick={() => setOpen(c)} className="lift-card text-left bg-white rounded-2xl border border-gray-100 shadow-sm p-5 hover:border-[#008000]/30">
            <div className="flex items-start justify-between gap-2">
              <span className="px-2.5 py-1 rounded-lg bg-green-50 text-[#005a00] text-xs font-mono font-bold">{c.course_code}</span>
              <span className="text-xs text-gray-400">{c.section_name}</span>
            </div>
            <h3 className="text-base font-semibold text-gray-900 mt-3">{c.course_title}</h3>
            {myRole === 'super_admin' && <p className="text-xs text-gray-400 mt-0.5">{c.teacher_name}</p>}
            <div className="mt-4 space-y-1.5 text-xs text-gray-500">
              <p className="flex items-center gap-2">{Ic.cal} {formatSchedule(c)}{c.room ? ` · ${c.room}` : ''}</p>
              <p className="flex items-center gap-2">{Ic.users} {c.taken} / {c.capacity} students</p>
              <p className={`flex items-center gap-2 ${c.meeting_url ? 'text-[#005a00]' : 'text-amber-600'}`}>{c.meeting_url ? '● Online class link set' : '○ No online class link'}</p>
            </div>
            <p className="text-xs font-semibold text-[#005a00] mt-4">Open class →</p>
          </button>
        ))}
      </div>
    </div>
  )
}
