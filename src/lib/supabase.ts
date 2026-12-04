import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** True when the .env file has both values. The login screen shows a setup message otherwise. */
export const supabaseConfigured = Boolean(url && anonKey)

export const supabase = createClient(
  url || 'https://missing-project.supabase.co',
  anonKey || 'missing-key',
  { auth: { persistSession: true, autoRefreshToken: true } },
)

// ── Database row types (match supabase/schema.sql) ─────────────────────────
export type DbRole = 'student' | 'teacher' | 'staff' | 'super_admin'
export type DbStudentStatus = 'pending' | 'active' | 'enrolled' | 'dropped' | 'graduated'
export type DbAdmissionStatus = 'pending' | 'approved' | 'rejected'

export interface DbProfile {
  id: string
  role: DbRole
  first_name: string
  last_name: string
  email: string
  phone: string | null
  department: string | null
  is_active: boolean
  created_at: string
}

export interface DbStudent {
  id: string
  student_no: string
  program_id: number | null
  year_level: number
  status: DbStudentStatus
  privacy_consent_at: string | null
  created_at: string
  admission_status: DbAdmissionStatus
  admission_remark: string | null
}

export interface DbProgram {
  id: number
  code: string
  name: string
}

export const ROLE_LABELS: Record<DbRole, string> = {
  student: 'Student',
  teacher: 'Teacher',
  staff: 'Staff',
  super_admin: 'Super Admin',
}

/** Turns Supabase/Postgres errors into short messages a student can understand. */
export function friendlyError(error: { message?: string } | null | undefined): string {
  const msg = error?.message ?? 'Something went wrong. Please try again.'
  if (/invalid login credentials/i.test(msg)) return 'Incorrect email or password.'
  if (/email not confirmed/i.test(msg)) return 'Please confirm your email first. Check your inbox for the link.'
  if (/user already registered/i.test(msg)) return 'An account with this email already exists. Sign in instead.'
  if (/password should be at least/i.test(msg)) return 'Password must be at least 6 characters.'
  if (/rate limit/i.test(msg)) return 'Too many attempts. Please wait a few minutes and try again.'
  if (/meeting_url_https/i.test(msg)) return 'The online class link must be a Google Classroom, Google Meet, or Zoom link (https://…).'
  if (/sections_course_id_term_id_name_key/i.test(msg)) return 'That subject already has a section with this name this term.'
  if (/enrollment_items_section_id_fkey|violates foreign key constraint.*sections/i.test(msg)) return 'Students are already enrolled in this section, so it cannot be deleted.'
  if (/end_time > start_time|sections_check/i.test(msg)) return 'End time must be after start time.'
  if (/reports_details_check/i.test(msg)) return 'Please describe what happened in at least 10 characters.'
  if (/reports_title_check/i.test(msg)) return 'The title must be 3 to 150 characters.'
  if (/failed to fetch|networkerror/i.test(msg)) return 'Cannot reach the server. Check your internet connection and the .env values.'
  return msg
}
