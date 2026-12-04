import { supabase, friendlyError, type DbAdmissionStatus, type DbProgram, type DbStudentStatus } from './supabase'
import { getCurrentTerm, loadCatalog, type SectionRow } from './enrollment'

export interface DirectoryRow {
  id: string
  student_no: string
  first_name: string
  last_name: string
  email: string
  phone: string | null
  program: string | null
  program_id: number | null
  year_level: number
  status: DbStudentStatus
  admission_status: DbAdmissionStatus
  admission_remark: string | null
  created_at: string
  docs_submitted: number
  docs_verified: number
  docs_rejected: number
  enrollment: 'none' | 'draft' | 'submitted' | 'approved' | 'rejected' | 'cancelled'
  units: number
}

export interface StaffOverview {
  students: DirectoryRow[]
  programs: DbProgram[]
  sections: SectionRow[]
  requiredDocs: number
  termName: string
  reports: { open: number; bullyingOpen: number }
}

/** Staff only (RLS): every student with profile, documents, and current-term enrollment, joined in the browser. */
export async function loadStaffOverview(): Promise<StaffOverview> {
  const term = await getCurrentTerm()
  const [st, pf, pr, sy, dc, rt, en, rp, sections] = await Promise.all([
    supabase.from('students').select('id, student_no, program_id, year_level, status, admission_status, admission_remark, created_at').order('created_at', { ascending: false }),
    supabase.from('profiles').select('id, first_name, last_name, email, phone').eq('role', 'student'),
    supabase.from('programs').select('*').order('code'),
    supabase.from('school_years').select('id').eq('is_current', true).maybeSingle(),
    supabase.from('documents').select('student_id, status, school_year_id, requirement_id'),
    supabase.from('requirement_types').select('id').eq('required', true),
    supabase.from('enrollments').select('id, student_id, status').eq('term_id', term.id),
    supabase.from('reports_staff_view').select('status, type'),
    loadCatalog(term.id),
  ])
  for (const r of [st, pf, pr, dc, rt, en]) if (r.error) throw new Error(friendlyError(r.error))

  const yearId = sy.data?.id as number | undefined
  const required = new Set((rt.data ?? []).map(r => r.id as number))
  const programs = (pr.data ?? []) as DbProgram[]
  const profiles = new Map((pf.data ?? []).map(p => [p.id as string, p]))
  const docs = (dc.data ?? []).filter(d => d.school_year_id === yearId && required.has(d.requirement_id as number))
  const enrollments = new Map((en.data ?? []).map(e => [e.student_id as string, e]))

  // units per approved/submitted enrollment
  const unitsByEnrollment = new Map<string, number>()
  const enrollmentIds = (en.data ?? []).map(e => e.id as string)
  if (enrollmentIds.length) {
    const { data: items } = await supabase.from('enrollment_items').select('enrollment_id, section_id').in('enrollment_id', enrollmentIds)
    for (const it of items ?? []) {
      const sec = sections.find(s => s.id === it.section_id)
      unitsByEnrollment.set(it.enrollment_id as string, (unitsByEnrollment.get(it.enrollment_id as string) ?? 0) + (sec?.units ?? 0))
    }
  }

  const students: DirectoryRow[] = (st.data ?? []).map(s => {
    const p = profiles.get(s.id as string)
    const mine = docs.filter(d => d.student_id === s.id)
    const e = enrollments.get(s.id as string)
    return {
      id: s.id as string,
      student_no: s.student_no as string,
      first_name: (p?.first_name as string) ?? '',
      last_name: (p?.last_name as string) ?? '',
      email: (p?.email as string) ?? '',
      phone: (p?.phone as string | null) ?? null,
      program: programs.find(x => x.id === s.program_id)?.code ?? null,
      program_id: s.program_id as number | null,
      year_level: s.year_level as number,
      status: s.status as DbStudentStatus,
      admission_status: s.admission_status as DbAdmissionStatus,
      admission_remark: s.admission_remark as string | null,
      created_at: s.created_at as string,
      docs_submitted: mine.length,
      docs_verified: mine.filter(d => d.status === 'verified').length,
      docs_rejected: mine.filter(d => d.status === 'rejected').length,
      enrollment: (e?.status as DirectoryRow['enrollment']) ?? 'none',
      units: e ? unitsByEnrollment.get(e.id as string) ?? 0 : 0,
    }
  })

  const reportRows = rp.data ?? []
  const isOpen = (s: string) => s === 'submitted' || s === 'under_review'
  return {
    students, programs, sections, requiredDocs: required.size, termName: term.name,
    reports: {
      open: reportRows.filter(r => isOpen(r.status as string)).length,
      bullyingOpen: reportRows.filter(r => r.type === 'bullying' && isOpen(r.status as string)).length,
    },
  }
}

export const STUDENT_STATUS_LABEL: Record<DbStudentStatus, string> = {
  pending: 'Pending', active: 'Active', enrolled: 'Enrolled', dropped: 'Dropped', graduated: 'Graduated',
}
export const STUDENT_STATUS_PILL: Record<DbStudentStatus, string> = {
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  enrolled: 'bg-blue-50 text-blue-700 border-blue-200',
  dropped: 'bg-red-50 text-red-700 border-red-200',
  graduated: 'bg-violet-50 text-violet-700 border-violet-200',
}
