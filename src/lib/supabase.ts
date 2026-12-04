import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/**
 * True when the page was opened from a "reset your password" email link.
 * Checked once at startup, before Supabase reads and clears the link from the URL.
 */
export const openedFromRecoveryLink =
  window.location.pathname.startsWith('/reset-password') || /type=recovery/.test(window.location.hash)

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
  // Messages written by our SMS hook (supabase/functions/send-sms) are already friendly: show them as-is.
  if (/^(the sms provider|the text message|could not reach the sms|only philippine mobile|text messages are not configured)/i.test(msg)) return msg
  if (/unsupported phone provider|phone (logins|signups|provider) (are |is )?(disabled|not enabled)|sms provider (is )?not (configured|set)/i.test(msg)) return 'Text-message codes are not set up for this school yet. Use the email option instead.'
  if (/error (running|invoking) hook|hook.*(timeout|failed|unreachable)/i.test(msg)) return "We couldn't send the text right now. Please try again in a minute, or use email instead."
  if (/email rate limit|over_email_send_rate_limit/i.test(msg)) return 'Too many emails were sent in the last hour. Please try again later. (Admin: set up custom SMTP in Supabase to raise this limit.)'
  if (/signups not allowed for otp|user not found/i.test(msg)) return 'No account has this verified mobile number. Use the email option, or verify your number in My Account first.'
  if (/token has expired|invalid.*(otp|token)|otp.*(expired|invalid)/i.test(msg)) return 'That code is wrong or has expired. Request a new one.'
  if (/should be different from the old password|same_password/i.test(msg)) return 'Your new password must be different from your current one.'
  if (/for security purposes, you can only request this after (\d+) seconds/i.test(msg)) return `Please wait ${msg.match(/after (\d+) seconds/i)?.[1] ?? 'a few'} seconds before requesting again.`
  if (/already been registered|email.*already.*(exists|in use)|email_exists/i.test(msg)) return 'Another account already uses this email.'
  if (/unable to validate email|invalid.*email|email.*invalid/i.test(msg)) return 'Please enter a valid email address.'
  if (/phone.*(exists|already)/i.test(msg)) return 'Another account already uses this mobile number.'
  if (/weak.?password|password is too weak|pwned|leaked/i.test(msg)) return 'That password is too easy to guess or has appeared in a data leak. Choose a different one.'
  if (/failed to fetch|networkerror/i.test(msg)) return 'Cannot reach the server. Check your internet connection and the .env values.'
  return msg
}

// ── Philippine mobile numbers ───────────────────────────────────────────────
/** "0917 123 4567", "9171234567", "+639171234567" -> "+639171234567" (or null if not a PH mobile) */
export function toE164PH(input: string): string | null {
  const digits = input.replace(/[^\d+]/g, '')
  const m = digits.match(/^(?:\+?63|0)?(9\d{9})$/)
  return m ? `+63${m[1]}` : null
}
/** "+639171234567" -> "0917 123 4567" */
export function displayPH(e164: string | null | undefined): string {
  const m = (e164 ?? '').replace(/^\+?63/, '0').match(/^(0\d{3})(\d{3})(\d{4})$/)
  return m ? `${m[1]} ${m[2]} ${m[3]}` : (e164 ?? '')
}
/** Hide most of a number/email when showing where a code was sent */
export function maskPhone(e164: string): string {
  const d = displayPH(e164).replace(/\s/g, '')
  return d.length >= 11 ? `${d.slice(0, 4)} *** ${d.slice(-4)}` : d
}
