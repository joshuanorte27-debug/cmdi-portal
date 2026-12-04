import { useCallback, useEffect, useState } from 'react'
import { supabase, friendlyError } from './supabase'

export const MAX_LOAD_UNITS = 24
export const DAY_CODES = ['M', 'T', 'W', 'TH', 'F', 'S'] as const
const DAY_NAMES: Record<string, string> = { M: 'Mon', T: 'Tue', W: 'Wed', TH: 'Thu', F: 'Fri', S: 'Sat' }

export type EnrollStatus = 'draft' | 'submitted' | 'approved' | 'rejected' | 'cancelled'

export interface Term {
  id: number
  school_year_id: number
  name: string
  enroll_opens: string | null
  enroll_closes: string | null
  is_current: boolean
}

export interface SectionRow {
  id: number
  term_id: number
  program_id: number | null
  program_code: string | null
  section_name: string
  course_id: number
  course_code: string
  course_title: string
  units: number
  teacher_id: string | null
  teacher_name: string
  room: string | null
  days: string[]
  start_time: string
  end_time: string
  capacity: number
  taken: number
}

export interface MyEnrollment {
  id: string
  status: EnrollStatus
  submitted_at: string | null
  approved_at: string | null
  review_remark: string | null
  verification_code: string
  sectionIds: number[]
}

/** "07:30:00" -> "7:30 AM" */
export function formatTime(t: string): string {
  const [h, m] = t.split(':').map(Number)
  const suffix = h >= 12 ? 'PM' : 'AM'
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${suffix}`
}

/** "MWF 7:30–8:30 AM" style label */
export function formatSchedule(s: Pick<SectionRow, 'days' | 'start_time' | 'end_time'>): string {
  const days = s.days.join('')
  const start = formatTime(s.start_time)
  const end = formatTime(s.end_time)
  const sameHalf = start.slice(-2) === end.slice(-2)
  return `${days} ${sameHalf ? start.slice(0, -3) : start}–${end}`
}

export const dayNames = (days: string[]) => days.map(d => DAY_NAMES[d] ?? d).join(', ')

const minutes = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }

/** Same rule as the server: share a day and the times overlap. */
export function sectionsConflict(a: SectionRow, b: SectionRow): boolean {
  if (!a.days.some(d => b.days.includes(d))) return false
  return minutes(a.start_time) < minutes(b.end_time) && minutes(b.start_time) < minutes(a.end_time)
}

export async function getCurrentTerm(): Promise<Term> {
  const { data, error } = await supabase.from('terms').select('*').eq('is_current', true).maybeSingle()
  if (error) throw new Error(friendlyError(error))
  if (!data) throw new Error('No current term is set yet. Ask the registrar.')
  return data as Term
}

export async function loadCatalog(termId: number): Promise<SectionRow[]> {
  const { data, error } = await supabase.from('section_catalog').select('*').eq('term_id', termId).order('course_code').order('section_name')
  if (error) throw new Error(friendlyError(error))
  return (data ?? []).map(row => ({ ...row, units: Number(row.units) })) as SectionRow[]
}

export async function loadEnrollmentItems(enrollmentId: string): Promise<number[]> {
  const { data, error } = await supabase.from('enrollment_items').select('section_id').eq('enrollment_id', enrollmentId)
  if (error) throw new Error(friendlyError(error))
  return (data ?? []).map(r => r.section_id as number)
}

export function enrollmentWindow(term: Term): { open: boolean; message: string } {
  const now = Date.now()
  const opens = term.enroll_opens ? Date.parse(term.enroll_opens) : null
  const closes = term.enroll_closes ? Date.parse(term.enroll_closes) : null
  const fmt = (ms: number) => new Date(ms).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })
  if (opens && now < opens) return { open: false, message: `Enrollment opens on ${fmt(opens)}.` }
  if (closes && now > closes) return { open: false, message: `Enrollment closed on ${fmt(closes)}.` }
  return { open: true, message: closes ? `Enrollment is open until ${fmt(closes)}.` : 'Enrollment is open.' }
}

/** Student side: current term, class catalog, and my enrollment for the term. */
export function useMyEnrollment(studentId: string | undefined) {
  const [term, setTerm] = useState<Term | null>(null)
  const [catalog, setCatalog] = useState<SectionRow[]>([])
  const [mine, setMine] = useState<MyEnrollment | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const reload = useCallback(async () => {
    if (!studentId) return
    try {
      setError('')
      const t = await getCurrentTerm()
      setTerm(t)
      const [cat, enr] = await Promise.all([
        loadCatalog(t.id),
        supabase.from('enrollments').select('*').eq('student_id', studentId).eq('term_id', t.id).maybeSingle(),
      ])
      if (enr.error) throw new Error(friendlyError(enr.error))
      setCatalog(cat)
      if (enr.data) {
        setMine({ ...(enr.data as Omit<MyEnrollment, 'sectionIds'>), sectionIds: await loadEnrollmentItems(enr.data.id) })
      } else {
        setMine(null)
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [studentId])

  useEffect(() => { reload() }, [reload])

  const submit = useCallback(async (sectionIds: number[]): Promise<string | null> => {
    if (!term) return 'Still loading. Try again in a moment.'
    const { error: err } = await supabase.rpc('submit_enrollment', { p_term: term.id, p_sections: sectionIds })
    if (err) return friendlyError(err)
    await reload()
    return null
  }, [term, reload])

  const mySections = mine ? catalog.filter(s => mine.sectionIds.includes(s.id)) : []
  return { term, catalog, mine, mySections, loading, error, reload, submit }
}
