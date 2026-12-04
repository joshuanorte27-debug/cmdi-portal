import { useState, useRef, useMemo, useEffect } from 'react'
import { useAuth } from './auth/AuthProvider'
import { AuthScreen } from './pages/AuthScreen'
import { StudentOnboarding } from './pages/StudentOnboarding'
import { AccountsAdmin } from './pages/AccountsAdmin'
import { StudentRequirements } from './pages/StudentRequirements'
import { StaffApprovals } from './pages/StaffApprovals'
import { AdmissionBanner, EnrollmentLocked } from './components/AdmissionStatus'
import { useMyRequirements } from './lib/requirements'
import { ROLE_LABELS, type DbRole, type DbStudentStatus } from './lib/supabase'
import { Ic, Initials, CmdiLogo, EmptyState, PageSkeleton, SectionHeader, Toast, Modal, BtnPrimary, BtnSecondary, InputBase } from './components/ui'

// ── Types ──────────────────────────────────────────────────────────────────
type Status = 'Active' | 'Enrolled' | 'Dropped' | 'Graduated' | 'Pending'
type Tab = 'dashboard' | 'enroll' | 'students' | 'courses' | 'documents' | 'announcements' | 'admin'
type UserRole = 'faculty_staff' | 'student'
type StudentTab = 'home' | 'enrollment' | 'requirements' | 'subjects' | 'announcements' | 'grades'

interface Session {
  name: string
  email: string
  role: UserRole
  /** Real role from Supabase: student, teacher, staff, super_admin */
  dbRole: DbRole
  /** Supabase auth user id */
  userId: string
  studentId?: string
}

interface Student {
  id: string; firstName: string; lastName: string; email: string
  phone: string; program: string; yearLevel: number; status: Status
  enrolledCourses: string[]; gpa: number; dateRegistered: string
}

interface Course {
  code: string; name: string; units: number; schedule: string
  instructor: string; slots: number; enrolled: number
}

type SubjectPostType = 'Announcement' | 'Topic' | 'Reminder' | 'Activity'
type ReactionType = 'acknowledge' | 'like' | 'love'

interface SubjectComment {
  id: string
  authorId: string
  authorName: string
  body: string
  timestamp: string
  isTeacher: boolean
}

interface SubjectPost {
  id: string
  type: SubjectPostType
  title: string
  body: string
  authorName: string
  date: string
  time: string
  reactions: Record<ReactionType, { count: number; userIds: string[] }>
  comments: SubjectComment[]
}

interface SubjectFeed {
  pinned: {
    title: string
    description: string
    date: string
    attachment?: string
  }
  posts: SubjectPost[]
}

interface SchoolAnnouncement {
  id: string
  title: string
  body: string
  date: string
  audience: { type: 'all' | 'program'; program?: string }
  priority?: 'amber' | 'red'
  reactions: SubjectPost['reactions']
}

interface StudentCourseGrade {
  prelim: number | null
  midterm: number | null
  final: number | null
}

type CourseGradebook = Record<string, Record<string, StudentCourseGrade>>

interface UploadedFile {
  id: string; name: string; size: number; type: string; dataUrl: string; uploadedAt: string
}

interface StudentDocuments {
  studentId: string
  psa: UploadedFile | null; form137: UploadedFile | null; goodMoral: UploadedFile | null
  diploma: UploadedFile | null; birthCertificate: UploadedFile | null; idPhoto: UploadedFile | null
  others: UploadedFile[]
}

type DocKey = 'psa' | 'form137' | 'goodMoral' | 'diploma' | 'birthCertificate' | 'idPhoto'
type RequiredDocKey = 'psa' | 'form137' | 'goodMoral' | 'diploma'
type DocumentReviewStatus = 'pending' | 'verified' | 'rejected'

interface DocumentReview {
  status: DocumentReviewStatus
  remark?: string
}

interface StudentDocumentVerification {
  studentId: string
  requirements: Record<RequiredDocKey, DocumentReview>
  cleared: boolean
}


// ── Initial data ───────────────────────────────────────────────────────────
const PROGRAMS = ['BSIS', 'Criminology', 'BSAIS', 'Tourism Management', 'Entrepreneurship']
const MAX_UNITS = 24

const INITIAL_COURSES: Course[] = [
  { code: 'CS101',   name: 'Introduction to Computing',        units: 3, schedule: 'MWF 7:30–8:30 AM',   instructor: 'Prof. Maria Santos',   slots: 40, enrolled: 28 },
  { code: 'CS201',   name: 'Data Structures & Algorithms',     units: 3, schedule: 'TTH 9:00–10:30 AM',  instructor: 'Prof. Juan dela Cruz',  slots: 35, enrolled: 35 },
  { code: 'MATH101', name: 'College Algebra',                  units: 3, schedule: 'MWF 10:00–11:00 AM', instructor: 'Prof. Ana Reyes',       slots: 45, enrolled: 30 },
  { code: 'ENG101',  name: 'English Communication',            units: 3, schedule: 'TTH 1:00–2:30 PM',   instructor: 'Prof. Lisa Tan',        slots: 40, enrolled: 22 },
  { code: 'PE101',   name: 'Physical Education',               units: 2, schedule: 'WF 3:00–4:30 PM',    instructor: 'Coach Ben Ramos',       slots: 50, enrolled: 41 },
  { code: 'HUM101',  name: 'Humanities & Arts',                units: 3, schedule: 'MWF 1:00–2:00 PM',   instructor: 'Prof. Clara Mendoza',   slots: 40, enrolled: 18 },
  { code: 'SCI101',  name: 'Natural Science',                  units: 3, schedule: 'TTH 7:30–9:00 AM',   instructor: 'Prof. Rico Bautista',   slots: 38, enrolled: 25 },
  { code: 'NSTP101', name: 'National Service Training Program', units: 3, schedule: 'SAT 8:00–11:00 AM', instructor: 'Lt. Felix Torres',      slots: 60, enrolled: 54 },
]

const SUBJECT_DETAILS: Record<string, { room: string; section: string; unread: number }> = {
  CS101: { room: 'Computer Lab 1', section: 'BSIS 1A', unread: 2 },
  MATH101: { room: 'Room 204', section: 'BSIS 1A', unread: 0 },
  ENG101: { room: 'Room 108', section: 'BSIS 1A', unread: 0 },
}

const SUBJECT_TEACHER_DETAILS: Record<string, { department: string }> = {
  CS101: { department: 'Information Systems Department' },
  MATH101: { department: 'Mathematics and General Education' },
  ENG101: { department: 'Languages and Humanities Department' },
}

const SUBJECT_CLASSMATES = [
  { id: '2026-00001', name: 'Marco Villanueva', program: 'BSIS' },
  { id: '2024-00002', name: 'Sofia Aquino', program: 'Criminology' },
  { id: '2024-00003', name: 'Diego Mercado', program: 'Entrepreneurship' },
  { id: '2026-00004', name: 'Angela Mae Garcia', program: 'BSIS' },
  { id: '2026-00005', name: 'Paolo Mendoza', program: 'BSIS' },
  { id: '2026-00006', name: 'Trisha Anne Ramos', program: 'BSAIS' },
  { id: '2026-00007', name: 'Jerome Bautista', program: 'BSIS' },
  { id: '2026-00008', name: 'Camille de Leon', program: 'Tourism Management' },
  { id: '2026-00009', name: 'Nathaniel Flores', program: 'BSIS' },
]

const SUBJECT_GRADES: Record<string, { prelim: number; midterm: number; final: number | null }> = {
  CS101: { prelim: 1.25, midterm: 1.50, final: null },
  MATH101: { prelim: 1.75, midterm: 2.00, final: null },
  ENG101: { prelim: 1.50, midterm: 1.50, final: null },
}

function createInitialGradebook(): CourseGradebook {
  const gradebook: CourseGradebook = {}
  INITIAL_COURSES.forEach(course => {
    gradebook[course.code] = {}
    INITIAL_STUDENTS.filter(student => student.enrolledCourses.includes(course.code)).forEach(student => {
      const sample = student.id === '2026-00001' ? SUBJECT_GRADES[course.code] : undefined
      gradebook[course.code][student.id] = {
        prelim: sample?.prelim ?? null,
        midterm: sample?.midterm ?? null,
        final: sample?.final ?? null,
      }
    })
  })
  return gradebook
}

const LATEST_UPDATES = [
  { code: 'CS101', title: 'Week 1 learning materials are now available', time: '2 hours ago' },
  { code: 'ENG101', title: 'Reading assignment for our next meeting', time: 'Yesterday' },
  { code: 'MATH101', title: 'College Algebra course orientation', time: '2 days ago' },
]

const INITIAL_SCHOOL_ANNOUNCEMENTS: SchoolAnnouncement[] = [
  {
    id: 'school-enrollment-deadline',
    title: 'Enrollment deadline for First Semester',
    body: 'All students must complete online enrollment and submit outstanding requirements on or before August 21, 2026. Late enrollment requests will require approval from the Registrar.',
    date: 'August 12, 2026',
    audience: { type: 'all' },
    priority: 'red',
    reactions: {
      acknowledge: { count: 146, userIds: [] },
      like: { count: 32, userIds: [] },
      love: { count: 8, userIds: [] },
    },
  },
  {
    id: 'school-holiday-notice',
    title: 'Holiday notice and campus closure',
    body: 'CMDI offices and classes will be closed on August 24 in observance of the national holiday. Regular operations resume the following day.',
    date: 'August 10, 2026',
    audience: { type: 'all' },
    priority: 'amber',
    reactions: {
      acknowledge: { count: 121, userIds: [] },
      like: { count: 24, userIds: [] },
      love: { count: 5, userIds: [] },
    },
  },
  {
    id: 'school-id-release',
    title: 'Student ID release schedule',
    body: 'New student IDs may be claimed from the Registrar’s Office beginning August 17. Please bring your registration form and one valid identification document.',
    date: 'August 8, 2026',
    audience: { type: 'all' },
    reactions: {
      acknowledge: { count: 89, userIds: [] },
      like: { count: 18, userIds: [] },
      love: { count: 4, userIds: [] },
    },
  },
]

const SUBJECT_CONTENT: Record<string, {
  pinned: SubjectFeed['pinned']
  posts: Array<Pick<SubjectPost, 'type' | 'title' | 'body'>>
}> = {
  CS101: {
    pinned: {
      title: 'Computer Hardware and Responsible Lab Use',
      description: 'We will identify basic computer components and review the proper use of equipment in Computer Lab 1.',
      date: 'August 12, 2026',
      attachment: 'Lesson 3.pdf',
    },
    posts: [
      { type: 'Announcement', title: 'Bring your laptop for our next meeting', body: 'Please bring a fully charged laptop on Friday. Students without a device may use an available laboratory computer.' },
      { type: 'Activity', title: 'Lab activity: Identify the computer components', body: 'Complete the component identification worksheet during our laboratory period and submit it before leaving the room.' },
      { type: 'Reminder', title: 'Computer Lab 1 guidelines', body: 'Food and drinks are not allowed inside the laboratory. Please log out and arrange your workstation before dismissal.' },
    ],
  },
  MATH101: {
    pinned: {
      title: 'Linear Equations and Their Applications',
      description: 'Today we will solve linear equations and translate practical problems into algebraic expressions.',
      date: 'August 12, 2026',
      attachment: 'Linear Equations.pdf',
    },
    posts: [
      { type: 'Reminder', title: 'Quiz 1 on Friday', body: 'Quiz 1 will cover real numbers, algebraic expressions, and linear equations. Bring your own calculator and solution sheet.' },
      { type: 'Topic', title: 'Practice problems for linear equations', body: 'Work through exercises 1–15 in the practice set. We will discuss selected solutions before the quiz.' },
      { type: 'Announcement', title: 'Quiz consultation schedule', body: 'I will be available in Room 204 after Wednesday’s class for questions about the upcoming quiz.' },
    ],
  },
  ENG101: {
    pinned: {
      title: 'Building a Clear Academic Paragraph',
      description: 'We will examine topic sentences, supporting evidence, transitions, and effective concluding statements.',
      date: 'August 12, 2026',
      attachment: 'Essay Guide.pdf',
    },
    posts: [
      { type: 'Activity', title: 'Personal essay first draft', body: 'Write a 500-word personal essay using the outline discussed in class. Bring a printed draft for peer review.' },
      { type: 'Topic', title: 'Using evidence in academic writing', body: 'Read the sample essay and identify how each paragraph supports the writer’s main claim.' },
      { type: 'Reminder', title: 'Essay peer review on Thursday', body: 'Please arrive with two printed copies of your draft and use the provided peer-review checklist.' },
    ],
  },
}

function createInitialSubjectFeeds(): Record<string, SubjectFeed> {
  const dates = [
    { date: 'August 11, 2026', time: '3:15 PM' },
    { date: 'August 9, 2026', time: '10:30 AM' },
    { date: 'August 7, 2026', time: '1:45 PM' },
  ]
  const teachers: Record<string, string> = {
    CS101: 'Prof. Maria Santos',
    MATH101: 'Prof. Ana Reyes',
    ENG101: 'Prof. Lisa Tan',
  }
  const classmates: Record<string, string> = {
    CS101: 'Joshua Lim',
    MATH101: 'Bea Navarro',
    ENG101: 'Nina Cruz',
  }

  return Object.fromEntries(Object.entries(SUBJECT_CONTENT).map(([code, content]) => [
    code,
    {
      pinned: content.pinned,
      posts: content.posts.map((post, index) => ({
        ...post,
        id: `${code}-post-${index + 1}`,
        authorName: teachers[code],
        ...dates[index],
        reactions: {
          acknowledge: { count: 18 - index * 2, userIds: index === 0 ? ['2026-00001'] : [] },
          like: { count: 7 + index, userIds: index === 1 ? ['2026-00001'] : [] },
          love: { count: 3 + index, userIds: [] },
        },
        comments: [
          {
            id: `${code}-post-${index + 1}-comment-1`,
            authorId: `${code}-classmate`,
            authorName: classmates[code],
            body: index === 0 ? 'Thank you for the update, Professor.' : 'This is noted. I will prepare before our next class.',
            timestamp: `${dates[index].date} · ${index === 0 ? '4:02 PM' : '11:18 AM'}`,
            isTeacher: false,
          },
          {
            id: `${code}-post-${index + 1}-comment-2`,
            authorId: `${code}-teacher`,
            authorName: teachers[code],
            body: index === 0 ? 'You’re welcome. Please let me know if you have any questions.' : 'Thank you. We will also review this briefly in class.',
            timestamp: `${dates[index].date} · ${index === 0 ? '4:20 PM' : '11:35 AM'}`,
            isTeacher: true,
          },
        ],
      })),
    },
  ]))
}

const INITIAL_STUDENTS: Student[] = [
  { id: '2026-00001', firstName: 'Marco',    lastName: 'Villanueva', email: 'marco.v@school.edu.ph',    phone: '09171234567', program: 'BSIS',                yearLevel: 1, status: 'Enrolled',  enrolledCourses: ['CS101','MATH101','ENG101'], gpa: 1.50, dateRegistered: '2026-06-10' },
  { id: '2024-00002', firstName: 'Sofia',    lastName: 'Aquino',     email: 'sofia.a@school.edu.ph',    phone: '09281234567', program: 'Criminology',         yearLevel: 2, status: 'Active',    enrolledCourses: ['ENG101','HUM101','SCI101'], gpa: 1.25, dateRegistered: '2024-06-10' },
  { id: '2023-00045', firstName: 'Rafael',   lastName: 'Castillo',   email: 'rafael.c@school.edu.ph',   phone: '09391234567', program: 'BSAIS',               yearLevel: 3, status: 'Enrolled',  enrolledCourses: ['MATH101','HUM101'],         gpa: 1.75, dateRegistered: '2023-06-12' },
  { id: '2022-00089', firstName: 'Isabella', lastName: 'Flores',     email: 'isabella.f@school.edu.ph', phone: '09451234567', program: 'Tourism Management',  yearLevel: 4, status: 'Graduated', enrolledCourses: [],                          gpa: 1.10, dateRegistered: '2022-06-08' },
  { id: '2024-00003', firstName: 'Diego',    lastName: 'Mercado',    email: 'diego.m@school.edu.ph',    phone: '09561234567', program: 'Entrepreneurship',    yearLevel: 1, status: 'Pending',   enrolledCourses: [],                          gpa: 0,    dateRegistered: '2024-08-15' },
]

const statusConfig: Record<Status, { dot: string; pill: string }> = {
  Active:    { dot: 'bg-emerald-500', pill: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  Enrolled:  { dot: 'bg-blue-500',    pill: 'bg-blue-50 text-blue-700 border-blue-200' },
  Dropped:   { dot: 'bg-red-500',     pill: 'bg-red-50 text-red-700 border-red-200' },
  Graduated: { dot: 'bg-violet-500',  pill: 'bg-violet-50 text-violet-700 border-violet-200' },
  Pending:   { dot: 'bg-amber-400',   pill: 'bg-amber-50 text-amber-700 border-amber-200' },
}

function StatusBadge({ status }: { status: Status }) {
  const c = statusConfig[status]
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-medium ${c.pill}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${c.dot}`} />
      {status}
    </span>
  )
}

function DocumentStatusPill({ status }: { status?: DocumentReviewStatus }) {
  if (!status) {
    return <span className="inline-flex px-2.5 py-1 rounded-full border border-gray-200 bg-gray-50 text-gray-500 text-[11px] font-semibold whitespace-nowrap">Not submitted</span>
  }
  const config = {
    pending: { label: 'Pending Review', classes: 'bg-amber-50 text-amber-700 border-amber-200', icon: null },
    verified: { label: 'Verified', classes: 'bg-green-50 text-green-700 border-green-200', icon: Ic.check },
    rejected: { label: 'Rejected', classes: 'bg-red-50 text-red-700 border-red-200', icon: Ic.x },
  }[status]
  return (
    <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-semibold whitespace-nowrap ${config.classes}`}>
      {config.icon}{config.label}
    </span>
  )
}


function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

// ── Schedule conflict detection ────────────────────────────────────────────
function parseSchedule(schedule: string): { days: string[]; start: number; end: number } | null {
  const m = schedule.match(/([A-Z]+)\s+(\d+):(\d+)[–\-](\d+):(\d+)\s+(AM|PM)/)
  if (!m) return null
  const [, dayStr, sh, sm, eh, em, period] = m
  const days: string[] = []
  let i = 0
  while (i < dayStr.length) {
    if (dayStr.slice(i, i + 3) === 'SAT') { days.push('SAT'); i += 3 }
    else if (dayStr.slice(i, i + 3) === 'SUN') { days.push('SUN'); i += 3 }
    else if (dayStr.slice(i, i + 2) === 'TH') { days.push('TH'); i += 2 }
    else if (dayStr[i] === 'M') { days.push('M'); i++ }
    else if (dayStr[i] === 'T') { days.push('T'); i++ }
    else if (dayStr[i] === 'W') { days.push('W'); i++ }
    else if (dayStr[i] === 'F') { days.push('F'); i++ }
    else i++
  }
  let startH = parseInt(sh), endH = parseInt(eh)
  if (period === 'PM') {
    if (startH !== 12) startH += 12
    if (endH !== 12) endH += 12
  } else {
    if (startH === 12) startH = 0
    if (endH === 12) endH = 0
  }
  return { days, start: startH * 60 + parseInt(sm), end: endH * 60 + parseInt(em) }
}

function schedulesConflict(s1: string, s2: string): boolean {
  const a = parseSchedule(s1), b = parseSchedule(s2)
  if (!a || !b) return false
  if (!a.days.some(d => b.days.includes(d))) return false
  return a.start < b.end && b.start < a.end
}


// ── Dashboard ─────────────────────────────────────────────────────────────
function Dashboard({ students, courses, studentDocs, onNavigate }: {
  students: Student[]; courses: Course[]; studentDocs: StudentDocuments[]
  onNavigate: (tab: Tab, filter?: string) => void
}) {
  const totalEnrolled = students.filter(s => s.status === 'Enrolled' || s.status === 'Active').length
  const avgGpa = (() => { const gs = students.filter(s => s.gpa > 0); return gs.length ? gs.reduce((a, s) => a + s.gpa, 0) / gs.length : 0 })()
  const pending = students.filter(s => s.status === 'Pending').length
  const totalRequired = 4 // psa, form137, goodMoral, diploma

  const docComplete = students.filter(s => {
    const d = studentDocs.find(x => x.studentId === s.id)
    return d && d.psa && d.form137 && d.goodMoral && d.diploma
  }).length

  const stats = [
    { label: 'Total Students', value: students.length, sub: `${totalEnrolled} enrolled`, icon: Ic.statStudents, accent: 'bg-emerald-50 text-emerald-600', onClick: () => onNavigate('students', 'All') },
    { label: 'Active Courses',  value: courses.length, sub: `${courses.reduce((a,c) => a+c.enrolled,0)} enrollments`, icon: Ic.statCourses, accent: 'bg-blue-50 text-blue-600', onClick: () => onNavigate('courses') },
    { label: 'Average GPA',    value: avgGpa.toFixed(2), sub: 'Students with grades', icon: Ic.statGPA, accent: 'bg-violet-50 text-violet-600', onClick: () => onNavigate('students', 'All') },
    { label: 'Pending',        value: pending, sub: 'Awaiting enrollment', icon: Ic.statPending, accent: 'bg-amber-50 text-amber-600', onClick: () => onNavigate('students', 'Pending') },
  ]

  const recentStudents = [...students].sort((a, b) => b.dateRegistered.localeCompare(a.dateRegistered)).slice(0, 5)

  const programCounts = PROGRAMS.map(p => ({ program: p, count: students.filter(s => s.program === p).length }))
  const maxCount = Math.max(...programCounts.map(p => p.count), 1)

  return (
    <div>
      <SectionHeader title="Overview" subtitle="Academic Year 2026–2027 · First Semester · New Enrollees" />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {stats.map(s => (
          <button key={s.label} onClick={s.onClick}
            className="bg-white rounded-2xl border border-gray-100 p-5 shadow-sm hover:shadow-md transition-all group text-left hover:border-[#008000]/20">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-4 ${s.accent} group-hover:scale-110 transition-transform`}>{s.icon}</div>
            <div className="text-3xl font-bold text-gray-900 tabular-nums">{s.value}</div>
            <div className="text-sm font-semibold text-gray-700 mt-1">{s.label}</div>
            <div className="text-xs text-gray-400 mt-0.5">{s.sub}</div>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
        {/* Recent registrations */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-50 flex items-center justify-between">
            <h3 className="font-semibold text-gray-800 text-sm uppercase tracking-wide">Recent Registrations</h3>
            <button onClick={() => onNavigate('students', 'All')} className="text-xs text-[#005a00] hover:underline font-medium">View All →</button>
          </div>
          <div className="divide-y divide-gray-50">
            {recentStudents.map(s => (
              <div key={s.id} className="px-5 py-3.5 flex items-center gap-3 hover:bg-gray-50/60 transition-colors">
                <Initials name={`${s.firstName} ${s.lastName}`} size="sm" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-gray-900 truncate">{s.firstName} {s.lastName}</div>
                  <div className="text-xs text-gray-400 font-mono">{s.id} · {s.program}</div>
                </div>
                <StatusBadge status={s.status} />
              </div>
            ))}
          </div>
        </div>

        {/* Program distribution */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-50">
            <h3 className="font-semibold text-gray-800 text-sm uppercase tracking-wide">By Program</h3>
          </div>
          <div className="px-5 py-4 space-y-3.5">
            {programCounts.map(p => (
              <div key={p.program}>
                <div className="flex items-center justify-between mb-1.5 text-xs">
                  <span className="text-gray-600 font-medium truncate mr-2">{p.program}</span>
                  <span className="text-gray-400 tabular-nums shrink-0">{p.count}</span>
                </div>
                <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                  <div className="h-full bg-[#008000] rounded-full transition-all" style={{ width: `${(p.count / maxCount) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Course capacity */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-50 flex items-center justify-between">
            <h3 className="font-semibold text-gray-800 text-sm uppercase tracking-wide">Course Capacity</h3>
            <button onClick={() => onNavigate('courses')} className="text-xs text-[#005a00] hover:underline font-medium">View All →</button>
          </div>
          <div className="divide-y divide-gray-50 px-5">
            {courses.slice(0, 5).map(c => {
              const pct = (c.enrolled / c.slots) * 100
              const full = c.enrolled >= c.slots
              return (
                <div key={c.code} className="py-3.5">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-mono font-bold text-[#005a00]">{c.code}</span>
                    <span className="text-xs font-mono text-gray-400 tabular-nums">{c.enrolled}/{c.slots}</span>
                  </div>
                  <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                    <div className="h-full rounded-full transition-all" style={{ width: `${Math.min(pct,100)}%`, backgroundColor: full ? '#dc2626' : pct >= 80 ? '#f59e0b' : '#008000' }} />
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Document completion */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-50 flex items-center justify-between">
            <h3 className="font-semibold text-gray-800 text-sm uppercase tracking-wide">Document Status</h3>
            <button onClick={() => onNavigate('documents')} className="text-xs text-[#005a00] hover:underline font-medium">Manage →</button>
          </div>
          <div className="px-5 py-5">
            <div className="flex items-center gap-4 mb-4">
              <div className="text-4xl font-bold text-gray-900 tabular-nums">{docComplete}<span className="text-xl text-gray-300">/{students.length}</span></div>
              <div>
                <div className="text-sm font-semibold text-gray-700">Students Cleared</div>
                <div className="text-xs text-gray-400 mt-0.5">All required docs submitted</div>
              </div>
            </div>
            <div className="h-2 bg-gray-100 rounded-full overflow-hidden mb-4">
              <div className="h-full bg-[#008000] rounded-full transition-all" style={{ width: `${students.length ? (docComplete/students.length)*100 : 0}%` }} />
            </div>
            <div className="space-y-2">
              {students.filter(s => {
                const d = studentDocs.find(x => x.studentId === s.id)
                const filled = d ? [d.psa, d.form137, d.goodMoral, d.diploma].filter(Boolean).length : 0
                return filled < totalRequired
              }).slice(0, 3).map(s => {
                const d = studentDocs.find(x => x.studentId === s.id)
                const filled = d ? [d.psa, d.form137, d.goodMoral, d.diploma].filter(Boolean).length : 0
                return (
                  <div key={s.id} className="flex items-center justify-between text-xs">
                    <span className="text-gray-600 truncate">{s.firstName} {s.lastName}</span>
                    <span className="text-amber-600 font-medium shrink-0 ml-2">{filled}/{totalRequired} docs</span>
                  </div>
                )
              })}
              {students.filter(s => {
                const d = studentDocs.find(x => x.studentId === s.id)
                const filled = d ? [d.psa, d.form137, d.goodMoral, d.diploma].filter(Boolean).length : 0
                return filled < totalRequired
              }).length === 0 && (
                <p className="text-xs text-emerald-600 font-medium">✓ All students have complete documents</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Subject Workspace ────────────────────────────────────────────────────
function ReactionBar({ reactions, userId, onToggle }: {
  reactions: SubjectPost['reactions']
  userId: string
  onToggle: (reaction: ReactionType) => void
}) {
  const acknowledged = reactions.acknowledge.userIds.includes(userId)
  const liked = reactions.like.userIds.includes(userId)
  const loved = reactions.love.userIds.includes(userId)

  return (
    <div className="px-5 md:px-6 py-3 bg-gray-50/70 border-y border-gray-100 flex flex-wrap items-center gap-2">
      <button onClick={() => onToggle('acknowledge')}
        className={`px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${acknowledged ? 'bg-[#005a00] border-[#005a00] text-white' : 'bg-white border-gray-200 text-gray-600 hover:border-[#008000]/40'}`}>
        Acknowledge {acknowledged ? '✓ Seen' : '✓'}
      </button>
      <button onClick={() => onToggle('like')} aria-label="Like post"
        className={`px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${liked ? 'bg-green-50 border-green-200 text-[#005a00]' : 'bg-white border-gray-200 text-gray-600 hover:border-[#008000]/40'}`}>
        👍 {reactions.like.count}
      </button>
      <button onClick={() => onToggle('love')} aria-label="Love post"
        className={`px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${loved ? 'bg-red-50 border-red-200 text-red-600' : 'bg-white border-gray-200 text-gray-600 hover:border-red-200'}`}>
        ❤️ {reactions.love.count}
      </button>
      <span className="text-xs text-gray-400 sm:ml-auto">{reactions.acknowledge.count} acknowledged</span>
    </div>
  )
}

function GradeChip({ grade }: { grade: number | null }) {
  let style = 'bg-gray-50 text-gray-400 border-gray-200'
  if (grade !== null) {
    if (grade <= 1.75) style = 'bg-green-50 text-green-700 border-green-200'
    else if (grade <= 2.75) style = 'bg-amber-50 text-amber-700 border-amber-200'
    else if (grade === 3) style = 'bg-orange-50 text-orange-700 border-orange-200'
    else style = 'bg-red-50 text-red-700 border-red-200'
  }
  return (
    <span className={`inline-flex min-w-14 justify-center px-2.5 py-1.5 rounded-lg border text-xs font-mono font-bold ${style}`}>
      {grade === null ? '—' : grade.toFixed(2)}
    </span>
  )
}

function calculateFinalGrade(grades?: StudentCourseGrade): number | null {
  if (!grades || grades.prelim === null || grades.midterm === null || grades.final === null) return null
  return Number(((grades.prelim + grades.midterm + grades.final) / 3).toFixed(2))
}

function SubjectWorkspace({ course, student, feed, studentGrade, gradesReleased, initialView = 'stream', onBack, onToggleReaction, onAddComment, onDeleteComment, onNotify }: {
  course: Course
  student: Student
  feed?: SubjectFeed
  studentGrade?: StudentCourseGrade
  gradesReleased: boolean
  initialView?: 'stream' | 'classmates' | 'grades'
  onBack: () => void
  onToggleReaction: (postId: string, reaction: ReactionType) => void
  onAddComment: (postId: string, body: string) => void
  onDeleteComment: (postId: string, commentId: string) => void
  onNotify: (message: string) => void
}) {
  const [view, setView] = useState<'stream' | 'classmates' | 'grades'>(initialView)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [classmateSearch, setClassmateSearch] = useState('')
  const [showAllClassmates, setShowAllClassmates] = useState(false)
  const details = SUBJECT_DETAILS[course.code] ?? { room: 'Room TBA', section: `${student.program} ${student.yearLevel}A`, unread: 0 }
  const teacherDetails = SUBJECT_TEACHER_DETAILS[course.code] ?? { department: 'CMDI Faculty' }
  const matchingClassmates = SUBJECT_CLASSMATES.filter(classmate => {
    const query = classmateSearch.trim().toLowerCase()
    return !query || `${classmate.name} ${classmate.id} ${classmate.program}`.toLowerCase().includes(query)
  })
  const visibleClassmates = classmateSearch || showAllClassmates ? matchingClassmates : matchingClassmates.slice(0, 8)
  const grades = gradesReleased ? studentGrade : undefined
  const finalGrade = calculateFinalGrade(grades)

  function submitComment(postId: string) {
    const body = drafts[postId]?.trim()
    if (!body) return
    onAddComment(postId, body)
    setDrafts(current => ({ ...current, [postId]: '' }))
    onNotify('Your comment was posted.')
  }

  const typeStyles: Record<SubjectPostType, string> = {
    Announcement: 'bg-blue-50 text-blue-700 border-blue-100',
    Topic: 'bg-green-50 text-[#005a00] border-green-100',
    Reminder: 'bg-amber-50 text-amber-700 border-amber-100',
    Activity: 'bg-violet-50 text-violet-700 border-violet-100',
  }

  return (
    <div>
      <button onClick={onBack} className="text-xs font-semibold text-[#005a00] hover:underline mb-5">← Back to my subjects</button>

      <div className="rounded-2xl bg-[#003d00] text-white p-6 md:p-8 relative overflow-hidden">
        <div className="absolute -right-12 -top-20 w-64 h-64 rounded-full border-[38px] border-white/5" />
        <div className="absolute -bottom-24 right-1/3 w-44 h-44 rounded-full bg-white/[0.03]" />
        <div className="relative">
          <span className="inline-flex px-2.5 py-1 rounded-lg bg-white/10 border border-white/10 text-green-200 text-xs font-mono font-bold">{course.code}</span>
          <h2 className="text-3xl md:text-4xl font-bold mt-4" style={{ fontFamily: 'DM Serif Display, serif' }}>{course.name}</h2>
          <p className="text-sm text-green-200 mt-2">{course.instructor}</p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-5 text-xs text-green-100/80">
            <span>{course.schedule}</span>
            <span>{details.room}</span>
            <span>{course.units} units</span>
            <span>AY 2026–2027 · First Semester</span>
          </div>
        </div>
      </div>

      <div className="bg-white border border-gray-100 rounded-2xl shadow-sm mt-4 mb-6 px-2 flex overflow-x-auto scrollbar-none">
        {([
          { id: 'stream', label: 'Stream' },
          { id: 'classmates', label: 'Classmates' },
          { id: 'grades', label: 'Grades' },
        ] as const).map(item => (
          <button key={item.id} onClick={() => setView(item.id)}
            className={`px-5 py-3.5 text-sm font-semibold border-b-2 transition-colors ${view === item.id ? 'border-[#008000] text-[#005a00]' : 'border-transparent text-gray-400 hover:text-gray-700'}`}>
            {item.label}
          </button>
        ))}
      </div>

      {view === 'stream' && (
        <div className="max-w-3xl mx-auto">
          {feed?.pinned && (
            <div className="bg-white rounded-2xl border border-gray-100 border-l-4 border-l-[#008000] shadow-sm p-5 mb-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] uppercase tracking-widest font-bold text-[#008000]">Pinned · Topic for Today</p>
                  <h3 className="text-lg font-semibold text-gray-900 mt-2">{feed.pinned.title}</h3>
                </div>
                <span className="text-xs text-gray-400">{feed.pinned.date}</span>
              </div>
              <p className="text-sm text-gray-600 leading-relaxed mt-2">{feed.pinned.description}</p>
              {feed.pinned.attachment && (
                <span className="mt-4 inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-gray-50 border border-gray-100 text-xs font-semibold text-gray-600">
                  {Ic.file}<span>{feed.pinned.attachment}</span>
                </span>
              )}
            </div>
          )}

          {!feed || feed.posts.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-gray-200 p-12 text-center">
              <p className="text-sm font-semibold text-gray-600">No posts yet.</p>
              <p className="text-xs text-gray-400 mt-1">Your teacher&apos;s updates will appear here.</p>
            </div>
          ) : (
            <div className="space-y-5">
              {feed.posts.map(post => {
                return (
                  <article key={post.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                    <div className="p-5 md:p-6">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <span className={`inline-flex px-2.5 py-1 rounded-full border text-[11px] font-semibold ${typeStyles[post.type]}`}>{post.type}</span>
                        <span className="text-xs text-gray-400">{post.date} · {post.time}</span>
                      </div>
                      <h3 className="text-xl font-semibold text-gray-900 mt-4">{post.title}</h3>
                      <p className="text-sm text-gray-600 leading-relaxed mt-2">{post.body}</p>
                      <div className="flex items-center gap-2.5 mt-5 pt-4 border-t border-gray-50">
                        <Initials name={post.authorName.replace(/^Prof\.\s*/, '')} size="sm" />
                        <div>
                          <p className="text-xs font-semibold text-gray-700">Posted by {post.authorName}</p>
                          <p className="text-[11px] text-gray-400 mt-0.5">{post.date} at {post.time}</p>
                        </div>
                      </div>
                    </div>

                    <ReactionBar reactions={post.reactions} userId={student.id} onToggle={reaction => onToggleReaction(post.id, reaction)} />

                    <div className="p-5 md:p-6">
                      <p className="text-[10px] uppercase tracking-wider font-semibold text-gray-400 mb-4">Comments · {post.comments.length}</p>
                      <div className="space-y-3">
                        {post.comments.map(comment => {
                          const isOwn = comment.authorId === student.id
                          return (
                            <div key={comment.id} className="flex items-start gap-3">
                              <Initials name={comment.authorName} size="sm" />
                              <div className={`flex-1 min-w-0 rounded-2xl rounded-tl-md px-4 py-3 ${comment.isTeacher ? 'bg-green-50 border border-green-100' : 'bg-gray-50'}`}>
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="text-xs font-semibold text-gray-800">{comment.authorName}</p>
                                  {isOwn && <span className="px-1.5 py-0.5 rounded bg-white border border-gray-200 text-[9px] font-bold uppercase tracking-wide text-gray-500">You</span>}
                                  {comment.isTeacher && <span className="px-1.5 py-0.5 rounded bg-white border border-green-200 text-[9px] font-bold uppercase tracking-wide text-[#005a00]">Teacher</span>}
                                  <span className="text-[10px] text-gray-400">{comment.timestamp}</span>
                                </div>
                                <p className="text-sm text-gray-600 mt-1.5 leading-relaxed">{comment.body}</p>
                                {isOwn && (
                                  <button onClick={() => onDeleteComment(post.id, comment.id)} className="text-[10px] font-semibold text-red-500 hover:underline mt-2">Delete</button>
                                )}
                              </div>
                            </div>
                          )
                        })}
                      </div>

                      <div className="flex items-start gap-3 mt-5 pt-5 border-t border-gray-100">
                        <Initials name={`${student.firstName} ${student.lastName}`} size="sm" />
                        <div className="flex-1">
                          <textarea value={drafts[post.id] ?? ''} onChange={event => setDrafts(current => ({ ...current, [post.id]: event.target.value }))}
                            placeholder="Add a comment…" rows={2}
                            className="w-full resize-none px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl bg-gray-50 hover:border-[#008000] transition-colors" />
                          <div className="flex justify-end mt-2">
                            <button onClick={() => submitComment(post.id)} disabled={!drafts[post.id]?.trim()}
                              className="px-4 py-2 rounded-xl bg-[#005a00] hover:bg-[#004000] disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors">
                              Post comment
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </div>
      )}

      {view === 'classmates' && (
        <div>
          <div className="bg-white rounded-2xl border border-green-100 shadow-sm p-5 mb-5 flex items-center gap-4">
            <Initials name={course.instructor.replace(/^Prof\.\s*/, '')} />
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-gray-900">{course.instructor}</p>
                <span className="px-2 py-0.5 rounded-full bg-green-50 border border-green-100 text-[10px] font-bold uppercase tracking-wide text-[#005a00]">Teacher</span>
              </div>
              <p className="text-xs text-gray-400 mt-1">{teacherDetails.department}</p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div className="relative w-full sm:max-w-sm">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400">{Ic.search}</span>
              <input type="search" value={classmateSearch} onChange={event => setClassmateSearch(event.target.value)}
                placeholder="Search classmates…"
                className="w-full pl-10 pr-4 py-2.5 text-sm border border-gray-200 rounded-xl bg-white hover:border-[#008000] transition-colors" />
            </div>
            <span className="text-xs font-semibold text-gray-400">28 classmates</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {visibleClassmates.map(classmate => {
              const isCurrentStudent = classmate.id === student.id
              return (
                <div key={classmate.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 flex items-center gap-3">
                  <Initials name={classmate.name} size="sm" />
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-gray-800 truncate">{classmate.name}</p>
                      {isCurrentStudent && <span className="px-1.5 py-0.5 rounded bg-green-50 border border-green-100 text-[9px] font-bold uppercase tracking-wide text-[#005a00]">You</span>}
                    </div>
                    <p className="text-xs text-gray-400 mt-1"><span className="font-mono">{classmate.id}</span> · {classmate.program}</p>
                  </div>
                </div>
              )
            })}
          </div>

          {visibleClassmates.length === 0 && (
            <div className="bg-white rounded-2xl border border-dashed border-gray-200 p-10 text-center mt-3">
              <p className="text-sm text-gray-500">No classmates match your search.</p>
            </div>
          )}

          {!classmateSearch && matchingClassmates.length > 8 && (
            <div className="flex justify-center mt-5">
              <button onClick={() => setShowAllClassmates(current => !current)}
                className="px-4 py-2.5 rounded-xl bg-white border border-gray-200 text-xs font-semibold text-[#005a00] hover:border-[#008000]/40 hover:bg-green-50/40 transition-colors">
                {showAllClassmates ? 'Show less' : 'Show more'}
              </button>
            </div>
          )}
        </div>
      )}

      {view === 'grades' && (
        <div>
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold text-gray-900">My Grades</h3>
                <p className="text-xs text-gray-400 mt-0.5">{course.code} · {course.name}</p>
              </div>
              <span className="text-xs text-gray-400 font-mono">{student.id}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="bg-gray-50/80 text-xs uppercase tracking-wider text-gray-400">
                    <th className="px-5 py-3 font-semibold">Prelim</th>
                    <th className="px-5 py-3 font-semibold">Midterm</th>
                    <th className="px-5 py-3 font-semibold">Final</th>
                    <th className="px-5 py-3 font-semibold">Final Grade</th>
                    <th className="px-5 py-3 font-semibold">Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    {[grades?.prelim ?? null, grades?.midterm ?? null, grades?.final ?? null, finalGrade].map((grade, index) => (
                      <td key={index} className="px-5 py-5">
                        <GradeChip grade={grade} />
                      </td>
                    ))}
                    <td className="px-5 py-5">
                      <span className={`inline-flex px-2.5 py-1 rounded-full border text-xs font-semibold ${finalGrade === null ? 'bg-amber-50 text-amber-700 border-amber-200' : finalGrade <= 3 ? 'bg-green-50 text-green-700 border-green-200' : 'bg-red-50 text-red-700 border-red-200'}`}>
                        {finalGrade === null ? 'In Progress' : finalGrade <= 3 ? 'Passed' : 'Failed'}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
          <div className="mt-4 px-4 py-3 rounded-xl bg-green-50/60 border border-green-100 flex items-center gap-2.5">
            <span className="text-[#008000]">{Ic.info}</span>
            <p className="text-xs text-green-800">Grades are released by your instructor.</p>
          </div>
          <p className="text-[11px] text-gray-400 mt-3">Philippine grading scale: 1.00 is the highest grade, 3.00 is passing, and 5.00 is failed.</p>
        </div>
      )}
    </div>
  )
}

function EnrollmentProgressCard({ student, completedDocs, documentsVerified, onNavigate }: {
  student: Student
  completedDocs: number
  documentsVerified: boolean
  onNavigate: (tab: StudentTab) => void
}) {
  const documentsComplete = completedDocs === 4
  const verificationComplete = documentsComplete && documentsVerified
  const enrollmentComplete = verificationComplete && student.status === 'Enrolled'
  const registeredDate = new Date(`${student.dateRegistered}T00:00:00`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
  const steps = [
    { label: 'Registered', detail: registeredDate, icon: Ic.register, complete: true },
    { label: 'Documents Submitted', detail: `${completedDocs}/4 requirements`, icon: Ic.documents, complete: documentsComplete },
    {
      label: 'Documents Verified',
      detail: verificationComplete ? 'Verified by Registrar' : documentsComplete ? 'Awaiting review' : 'Pending submission',
      icon: Ic.check,
      complete: verificationComplete,
    },
    {
      label: 'Enrolled',
      detail: enrollmentComplete ? 'First Semester' : verificationComplete ? 'Ready to enroll' : 'Pending verification',
      icon: Ic.enroll,
      complete: enrollmentComplete,
    },
  ]
  const currentStep = steps.findIndex(step => !step.complete)
  const next = !documentsComplete
    ? {
        hint: completedDocs === 0 ? 'Upload your 4 requirements' : `Upload ${4 - completedDocs} remaining requirement${4 - completedDocs === 1 ? '' : 's'}`,
        button: 'Go to Requirements',
        tab: 'requirements' as StudentTab,
      }
    : !verificationComplete
      ? { hint: 'Your documents are awaiting verification', button: 'View Requirements', tab: 'requirements' as StudentTab }
      : !enrollmentComplete
        ? { hint: 'Complete your course enrollment', button: 'Continue Enrollment', tab: 'enrollment' as StudentTab }
        : { hint: 'Your enrollment is complete', button: 'View My Subjects', tab: 'subjects' as StudentTab }

  return (
    <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 md:p-6 mb-6" aria-labelledby="enrollment-progress-title">
      <h3 id="enrollment-progress-title" className="font-semibold text-gray-900">Enrollment Progress</h3>
      <div className="flex flex-col lg:flex-row lg:items-center gap-6 mt-5">
        <div className="grid grid-cols-1 sm:grid-cols-4 flex-1 min-w-0">
          {steps.map((step, index) => {
            const current = index === currentStep
            return (
              <div key={step.label} className="relative flex sm:block gap-3 pb-5 last:pb-0 sm:pb-0">
                {index < steps.length - 1 && (
                  <>
                    <span className={`absolute left-5 top-10 bottom-0 w-px sm:hidden ${step.complete ? 'bg-[#008000]' : 'bg-gray-200'}`} />
                    <span className={`hidden sm:block absolute left-10 right-0 top-5 h-px ${step.complete ? 'bg-[#008000]' : 'bg-gray-200'}`} />
                  </>
                )}
                <div className={`relative z-10 w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                  step.complete
                    ? 'bg-[#008000] text-white'
                    : current
                      ? 'bg-white text-[#008000] border-2 border-[#008000]'
                      : 'bg-gray-100 text-gray-400'
                }`}>
                  {current && <span className="absolute inset-0 rounded-full border border-[#008000] animate-ping opacity-20" />}
                  <span className="relative scale-90">{step.complete ? Ic.check : step.icon}</span>
                </div>
                <div className="sm:mt-3 sm:pr-4 min-w-0">
                  <p className={`text-xs font-semibold leading-snug ${step.complete || current ? 'text-gray-800' : 'text-gray-400'}`}>{step.label}</p>
                  <p className={`text-[10px] mt-1 ${current ? 'text-[#008000] font-medium' : 'text-gray-400'} ${index === 0 ? 'font-mono' : ''}`}>{step.detail}</p>
                </div>
              </div>
            )
          })}
        </div>
        <div className="lg:w-56 lg:pl-6 lg:border-l border-gray-100 shrink-0">
          <p className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">Next step</p>
          <p className="text-sm font-semibold text-gray-700 mt-1 mb-3">{next.hint}</p>
          <button onClick={() => onNavigate(next.tab)}
            className="w-full sm:w-auto px-4 py-2.5 bg-[#005a00] hover:bg-[#004000] text-white text-xs font-semibold rounded-xl transition-colors shadow-sm">
            {next.button}
          </button>
        </div>
      </div>
    </section>
  )
}

// ── Student Portal ────────────────────────────────────────────────────────
function StudentPortal({ session, student, students, courses, documents, documentVerification, subjectFeeds, courseGrades, gradeReleases, schoolAnnouncements, onSignOut, onEnrollCourse, onSaveDocuments, onResetDocumentReview, onToggleReaction, onToggleSchoolReaction, onAddComment, onDeleteComment }: {
  session: Session
  student: Student
  students: Student[]
  courses: Course[]
  documents?: StudentDocuments
  documentVerification?: StudentDocumentVerification
  subjectFeeds: Record<string, SubjectFeed>
  courseGrades: CourseGradebook
  gradeReleases: Record<string, boolean>
  schoolAnnouncements: SchoolAnnouncement[]
  onSignOut: () => void
  onEnrollCourse: (studentId: string, courseCode: string) => void
  onSaveDocuments: (documents: StudentDocuments) => void
  onResetDocumentReview: (key: RequiredDocKey) => void
  onToggleReaction: (subjectCode: string, postId: string, reaction: ReactionType, userId: string) => void
  onToggleSchoolReaction: (announcementId: string, reaction: ReactionType, userId: string) => void
  onAddComment: (subjectCode: string, postId: string, comment: SubjectComment) => void
  onDeleteComment: (subjectCode: string, postId: string, commentId: string) => void
}) {
  const { student: dbStudent, refresh: refreshAccount } = useAuth()
  const reqs = useMyRequirements(dbStudent?.id)
  const admissionApproved = dbStudent?.admission_status === 'approved'
  const [tab, setTab] = useState<StudentTab>('home')

  // Pick up approvals made by staff when the student comes back to this tab/window.
  useEffect(() => {
    const onFocus = () => { refreshAccount(); reqs.reload() }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refreshAccount, reqs.reload])
  const [selectedSubject, setSelectedSubject] = useState<string | null>(null)
  const [selectedSubjectView, setSelectedSubjectView] = useState<'stream' | 'classmates' | 'grades'>('stream')
  const [subjectSearch, setSubjectSearch] = useState('')
  const [subjectTerm, setSubjectTerm] = useState('2026-2027-1')
  const [gradesTerm, setGradesTerm] = useState('2026-2027-1')
  const [announcementView, setAnnouncementView] = useState<'school' | 'subject'>('school')
  const [announcementSubject, setAnnouncementSubject] = useState('All')
  const [pageLoading, setPageLoading] = useState(false)
  const transitionTimer = useRef<number | null>(null)
  const [unreadAnnouncements, setUnreadAnnouncements] = useState<Set<string>>(
    () => new Set(['school-enrollment-deadline', 'school-holiday-notice', 'subject-CS101', 'subject-ENG101']),
  )
  const [studentNotice, setStudentNotice] = useState<{ message: string; type: 'success' | 'error' } | null>(null)
  const enrolled = courses.filter(course => student.enrolledCourses.includes(course.code))
  const filteredSubjects = subjectTerm === '2026-2027-1'
    ? enrolled.filter(course => {
        const query = subjectSearch.trim().toLowerCase()
        return !query || course.code.toLowerCase().includes(query) || course.name.toLowerCase().includes(query)
      })
    : []
  const availableCourses = courses.filter(course => !student.enrolledCourses.includes(course.code))
  const totalUnits = enrolled.reduce((sum, course) => sum + course.units, 0)
  // Real requirement documents from Supabase (Step 3)
  const requiredDocs = reqs.items.filter(item => item.type.required).map(item => ({
    key: item.type.code, label: item.type.label, complete: Boolean(item.doc),
  }))
  const completedDocs = reqs.submittedCount
  const studentNav: { id: StudentTab; label: string; icon: React.ReactNode }[] = [
    { id: 'home', label: 'Home', icon: Ic.dashboard },
    { id: 'requirements', label: '1. Requirements', icon: Ic.documents },
    { id: 'enrollment', label: '2. Enroll', icon: Ic.enroll },
    { id: 'subjects', label: 'My Subjects', icon: Ic.subjects },
    { id: 'announcements', label: 'Announcements', icon: Ic.bell },
    { id: 'grades', label: 'Grades', icon: Ic.grades },
  ]

  function openSubject(code: string, view: 'stream' | 'classmates' | 'grades' = 'stream') {
    markAnnouncementRead(`subject-${code}`)
    setSelectedSubjectView(view)
    setSelectedSubject(code)
    setTab('subjects')
  }

  function navigateStudent(nextTab: StudentTab) {
    if (nextTab === tab) return
    if (nextTab !== 'subjects') setSelectedSubject(null)
    if (nextTab === 'subjects') setSelectedSubject(null)
    setPageLoading(true)
    if (transitionTimer.current) window.clearTimeout(transitionTimer.current)
    transitionTimer.current = window.setTimeout(() => setPageLoading(false), 180)
    setTab(nextTab)
  }

  function markAnnouncementRead(id: string) {
    setUnreadAnnouncements(current => {
      if (!current.has(id)) return current
      const next = new Set(current)
      next.delete(id)
      return next
    })
  }

  function toggleSchoolReaction(announcementId: string, reaction: ReactionType) {
    markAnnouncementRead(announcementId)
    onToggleSchoolReaction(announcementId, reaction, student.id)
  }

  function showStudentNotice(message: string, type: 'success' | 'error') {
    setStudentNotice({ message, type })
    window.setTimeout(() => setStudentNotice(null), 3500)
  }

  function enrollCourse(course: Course) {
    if (course.enrolled >= course.slots) {
      showStudentNotice(`${course.code} has no remaining slots.`, 'error')
      return
    }
    if (totalUnits + course.units > MAX_UNITS) {
      showStudentNotice(`Adding ${course.code} would exceed the ${MAX_UNITS}-unit limit.`, 'error')
      return
    }
    const conflict = enrolled.find(item => schedulesConflict(item.schedule, course.schedule))
    if (conflict) {
      showStudentNotice(`${course.code} conflicts with ${conflict.code} (${conflict.schedule}).`, 'error')
      return
    }
    onEnrollCourse(student.id, course.code)
    showStudentNotice(`You are now enrolled in ${course.code}.`, 'success')
  }

  return (
    <div className="min-h-screen bg-[#f6f8f6]">
      {studentNotice && <Toast message={studentNotice.message} type={studentNotice.type} />}
      <header className="bg-[#003d00] text-white sticky top-0 z-30 shadow-lg shadow-green-950/10">
        <div className="max-w-6xl mx-auto px-5 md:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <CmdiLogo size="md" />
            <div>
              <h1 className="text-sm font-bold leading-tight" style={{ fontFamily: 'DM Serif Display, serif' }}>CMDI Student Portal</h1>
              <p className="text-[10px] text-green-400 font-mono">AY 2026–2027 · First Semester</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden sm:block text-right">
              <p className="text-xs font-semibold">{session.name}</p>
              <p className="text-[10px] text-green-400 font-mono">{student.id}</p>
            </div>
            <Initials name={session.name} size="sm" />
            <button onClick={onSignOut} title="Sign out" className="w-8 h-8 rounded-lg flex items-center justify-center text-green-300 hover:text-white hover:bg-white/10 transition-colors">{Ic.signOut}</button>
          </div>
        </div>
      </header>

      <div className="bg-white border-b border-gray-100 sticky top-16 z-20">
        <nav className="max-w-6xl mx-auto px-5 md:px-8 flex overflow-x-auto scrollbar-none">
          {studentNav.map(item => (
            <div key={item.id} className={`flex items-stretch ${item.id === 'subjects' ? 'ml-2 pl-2 border-l border-gray-200 my-2' : ''}`}>
              <button onClick={() => navigateStudent(item.id)}
                className={`relative shrink-0 px-4 py-3.5 text-sm font-medium flex items-center gap-2 border-b-2 transition-colors ${tab === item.id ? 'border-[#008000] text-[#005a00]' : 'border-transparent text-gray-400 hover:text-gray-700'}`}>
                {item.icon}<span>{item.label}</span>
                {item.id === 'announcements' && unreadAnnouncements.size > 0 && <span className="w-1.5 h-1.5 rounded-full bg-[#008000]" aria-label="Unread announcements" />}
              </button>
            </div>
          ))}
        </nav>
      </div>

      <main className="max-w-6xl mx-auto px-5 md:px-8 py-8">
        {pageLoading ? <PageSkeleton table={tab === 'enrollment' || tab === 'grades'} /> : (
        <div key={`${tab}-${selectedSubject ?? 'index'}`} className="page-transition">
        {tab === 'home' && (
          <>
            <div className="rounded-2xl bg-[#003d00] text-white p-6 md:p-8 mb-6 relative overflow-hidden">
              <div className="absolute -right-12 -top-20 w-64 h-64 rounded-full border-[38px] border-white/5" />
              <div className="relative">
                <p className="text-green-300 text-sm">Welcome back,</p>
                <h2 className="text-3xl font-bold mt-1" style={{ fontFamily: 'DM Serif Display, serif' }}>{student.firstName} {student.lastName}</h2>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-4 text-xs text-green-100/80">
                  <span className="font-mono">{student.id}</span>
                  <span>{student.program}</span>
                  <span>Year {student.yearLevel}</span>
                  <StatusBadge status={student.status} />
                </div>
              </div>
            </div>

            {dbStudent && (
              <AdmissionBanner student={dbStudent} counts={reqs} onNavigate={navigateStudent}
                onChanged={() => { refreshAccount(); showStudentNotice('Sent to the Registrar for another review.', 'success') }} />
            )}

            <EnrollmentProgressCard
              student={student}
              completedDocs={completedDocs}
              documentsVerified={admissionApproved}
              onNavigate={navigateStudent}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
              {[
                { label: 'Enrolled Courses', value: enrolled.length, detail: 'This semester', icon: Ic.courses },
                { label: 'Total Units', value: totalUnits, detail: `${MAX_UNITS - totalUnits} units available`, icon: Ic.enroll },
                { label: 'Current GPA', value: student.gpa ? student.gpa.toFixed(2) : '—', detail: 'Academic standing', icon: Ic.statGPA },
                { label: 'Documents', value: `${completedDocs}/4`, detail: completedDocs === 4 ? 'Requirements complete' : 'Requirements submitted', icon: Ic.documents },
              ].map(item => (
                <div key={item.label} className="lift-card bg-white rounded-2xl border border-gray-100 shadow-sm p-4 md:p-5">
                  <div className="w-9 h-9 rounded-xl bg-green-50 text-[#005a00] flex items-center justify-center mb-4">{item.icon}</div>
                  <p className="text-2xl font-bold text-gray-900">{item.value}</p>
                  <p className="text-sm font-semibold text-gray-700 mt-1">{item.label}</p>
                  <p className="text-xs text-gray-400 mt-0.5">{item.detail}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="px-5 py-4 border-b border-gray-100 flex justify-between items-center">
                  <h3 className="font-semibold text-gray-900">Class Schedule</h3>
                  <button onClick={() => navigateStudent('enrollment')} className="text-xs font-semibold text-[#005a00] hover:underline">View enrollment →</button>
                </div>
                <div className="divide-y divide-gray-50">
                  {enrolled.map(course => (
                    <button key={course.code} onClick={() => openSubject(course.code)}
                      className="w-full px-5 py-4 flex items-center gap-4 text-left hover:bg-green-50/40 transition-colors group">
                      <div className="w-11 h-11 rounded-xl bg-green-50 flex items-center justify-center text-xs font-mono font-bold text-[#005a00] shrink-0">{course.code.slice(0, 3)}</div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-gray-800 truncate">{course.instructor}</p>
                        <p className="text-xs text-gray-400 mt-0.5">{course.code} · {course.name}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs font-medium text-gray-600">{course.schedule}</p>
                        <p className="text-xs text-gray-400 mt-0.5">{course.units} units</p>
                      </div>
                      <span className="text-[#005a00] opacity-0 group-hover:opacity-100 transition-opacity" aria-hidden="true">→</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                <h3 className="font-semibold text-gray-900">Document Progress</h3>
                <div className="flex items-end gap-2 mt-5">
                  <span className="text-4xl font-bold text-gray-900">{Math.round((completedDocs / 4) * 100)}%</span>
                  <span className="text-xs text-gray-400 mb-1">complete</span>
                </div>
                <div className="h-2 bg-gray-100 rounded-full overflow-hidden mt-3 mb-5">
                  <div className="h-full bg-[#008000] rounded-full" style={{ width: `${(completedDocs / 4) * 100}%` }} />
                </div>
                <div className="space-y-3">
                  {requiredDocs.map(item => (
                    <div key={item.label} className="flex items-center gap-2 text-xs">
                      <span className={`w-5 h-5 rounded-full flex items-center justify-center ${item.complete ? 'bg-green-100 text-[#008000]' : 'bg-amber-50 text-amber-500'}`}>{item.complete ? Ic.check : '!'}</span>
                      <span className={item.complete ? 'text-gray-600' : 'text-gray-500'}>{item.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-6 bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
                <div>
                  <h3 className="font-semibold text-gray-900">Latest Updates</h3>
                  <p className="text-xs text-gray-400 mt-0.5">Recent posts from your enrolled subjects</p>
                </div>
                <button onClick={() => navigateStudent('announcements')} className="text-xs font-semibold text-[#005a00] hover:underline">View all →</button>
              </div>
              <div className="divide-y divide-gray-50">
                {LATEST_UPDATES.map(update => (
                  <div key={`${update.code}-${update.title}`} className="px-5 py-4 flex items-center gap-3">
                    <span className="px-2.5 py-1 rounded-lg bg-green-50 text-[#005a00] text-xs font-mono font-bold shrink-0">{update.code}</span>
                    <p className="text-sm font-medium text-gray-700 flex-1 min-w-0 truncate">{update.title}</p>
                    <span className="text-xs text-gray-400 shrink-0 hidden sm:block">{update.time}</span>
                    <button onClick={() => openSubject(update.code)} className="text-xs font-semibold text-[#005a00] hover:underline shrink-0">Open</button>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {tab === 'enrollment' && dbStudent && !admissionApproved && (
          <EnrollmentLocked student={dbStudent} onNavigate={navigateStudent} />
        )}

        {tab === 'enrollment' && admissionApproved && (
          <div>
            <SectionHeader title="Online Enrollment" subtitle="Select available courses for AY 2026–2027, First Semester." />
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden mb-6">
              <div className="p-5 bg-green-50/60 border-b border-green-100 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-gray-400 uppercase tracking-wider font-semibold">Enrollment status</p>
                  <div className="mt-1"><StatusBadge status={student.status} /></div>
                </div>
                <div className="text-right">
                  <p className="text-2xl font-bold text-gray-900">{totalUnits}<span className="text-sm text-gray-400 font-medium"> / {MAX_UNITS} units</span></p>
                  <p className="text-xs text-gray-400">Current academic load</p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead><tr className="bg-gray-50 text-xs text-gray-400 uppercase tracking-wider">
                    <th className="px-5 py-3 font-semibold">Class</th><th className="px-5 py-3 font-semibold">Professor</th><th className="px-5 py-3 font-semibold">Schedule</th><th className="px-5 py-3 font-semibold text-right">Units</th>
                  </tr></thead>
                  <tbody className="divide-y divide-gray-50">
                    {enrolled.map(course => (
                      <tr key={course.code}>
                        <td className="px-5 py-4"><p className="text-xs font-mono font-bold text-[#005a00]">{course.code}</p><p className="text-sm font-medium text-gray-800 mt-0.5">{course.name}</p></td>
                        <td className="px-5 py-4 text-sm font-medium text-gray-700 whitespace-nowrap">{course.instructor}</td>
                        <td className="px-5 py-4 text-sm text-gray-600 whitespace-nowrap">{course.schedule}</td>
                        <td className="px-5 py-4 text-sm font-semibold text-gray-800 text-right">{course.units}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex items-end justify-between gap-4 mb-3">
              <div>
                <h3 className="font-semibold text-gray-900">Choose Your Professor &amp; Class</h3>
                <p className="text-xs text-gray-400 mt-0.5">Each class shows its assigned professor, schedule, and available slots.</p>
              </div>
              <span className="text-xs font-semibold text-[#005a00]">{MAX_UNITS - totalUnits} units remaining</span>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {availableCourses.map(course => {
                const full = course.enrolled >= course.slots
                const conflict = enrolled.some(item => schedulesConflict(item.schedule, course.schedule))
                const exceedsUnits = totalUnits + course.units > MAX_UNITS
                const unavailable = full || conflict || exceedsUnits
                return (
                  <div key={course.code} className={`lift-card bg-white rounded-2xl border p-5 shadow-sm ${unavailable ? 'border-gray-100 opacity-70' : 'border-gray-100 hover:border-[#008000]/30'}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <Initials name={course.instructor.replace(/^Prof\.\s*/, '')} size="sm" />
                        <div>
                          <p className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">Professor</p>
                          <h4 className="text-sm font-semibold text-gray-800 mt-0.5">{course.instructor}</h4>
                          <p className="text-xs text-gray-400 mt-1"><span className="font-mono font-bold text-[#005a00]">{course.code}</span> · {course.name}</p>
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-gray-50 text-xs font-semibold text-gray-600 shrink-0">{course.units} units</span>
                    </div>
                    <div className="mt-4 pt-4 border-t border-gray-50 flex items-end justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium text-gray-600">{course.schedule}</p>
                        <p className={`text-xs mt-1 ${full ? 'text-red-500' : 'text-gray-400'}`}>{course.slots - course.enrolled} of {course.slots} slots available</p>
                      </div>
                      <button onClick={() => enrollCourse(course)} disabled={unavailable}
                        className="px-3.5 py-2 rounded-xl bg-[#005a00] text-white text-xs font-semibold hover:bg-[#004000] disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed transition-colors">
                        {full ? 'Class Full' : conflict ? 'Schedule Conflict' : exceedsUnits ? 'Unit Limit' : 'Enroll'}
                      </button>
                    </div>
                  </div>
                )
              })}
              {availableCourses.length === 0 && (
                <div className="lg:col-span-2 bg-white rounded-2xl border border-dashed border-gray-200 p-10 text-center text-sm text-gray-400">
                  You are enrolled in all currently offered courses.
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'requirements' && (
          <StudentRequirements reqs={reqs} onNotice={showStudentNotice} />
        )}

        {tab === 'subjects' && !selectedSubject && (
          <div>
            <SectionHeader title="My Subjects" subtitle={`AY 2026–2027 · First Semester · ${enrolled.length} enrolled subjects`} />
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 mb-6 flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400">{Ic.search}</span>
                <input type="search" value={subjectSearch} onChange={event => setSubjectSearch(event.target.value)}
                  placeholder="Search by subject code or title…"
                  className="w-full pl-10 pr-4 py-2.5 text-sm border border-gray-200 rounded-xl bg-gray-50 hover:border-[#008000] transition-colors" />
              </div>
              <select value={subjectTerm} onChange={event => setSubjectTerm(event.target.value)}
                className="w-full sm:w-64 px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl bg-gray-50 hover:border-[#008000] transition-colors">
                <option value="2026-2027-1">AY 2026–2027 · 1st Sem</option>
                <option value="2025-2026-2">AY 2025–2026 · 2nd Sem</option>
                <option value="2025-2026-1">AY 2025–2026 · 1st Sem</option>
              </select>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {filteredSubjects.map(course => {
                const details = SUBJECT_DETAILS[course.code] ?? { room: 'Room TBA', section: `${student.program} ${student.yearLevel}A`, unread: 0 }
                return (
                  <button key={course.code} onClick={() => openSubject(course.code)}
                    className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 text-left transition-all hover:-translate-y-1 hover:shadow-md hover:border-[#008000]/30 group flex flex-col min-h-72">
                    <div className="flex items-start justify-between gap-3">
                      <span className="px-2.5 py-1 rounded-lg bg-green-50 text-[#005a00] text-xs font-mono font-bold">{course.code}</span>
                      {details.unread > 0 && (
                        <span className="px-2.5 py-1 rounded-full bg-green-50 border border-green-100 text-[11px] font-semibold text-[#005a00]">{details.unread} new posts</span>
                      )}
                    </div>
                    <h3 className="text-lg font-semibold text-gray-900 mt-4 leading-snug">{course.name}</h3>
                    <div className="flex items-center gap-2.5 mt-4">
                      <Initials name={course.instructor.replace(/^(Prof\.|Coach)\s*/, '')} size="sm" />
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">Instructor</p>
                        <p className="text-sm font-medium text-gray-700 mt-0.5">{course.instructor}</p>
                      </div>
                    </div>
                    <div className="mt-4 pt-4 border-t border-gray-50 space-y-2 text-xs text-gray-500">
                      <p className="flex items-center gap-2"><span className="text-[#008000]">{Ic.cal}</span>{course.schedule}</p>
                      <p className="flex items-center gap-2"><span className="text-[#008000]">{Ic.dashboard}</span>{details.room}</p>
                    </div>
                    <div className="mt-4 flex items-center justify-between gap-3">
                      <p className="text-[11px] text-gray-400">{course.units} units · AY 2026–2027 · 1st Sem</p>
                      <span className="px-2.5 py-1 rounded-full bg-gray-50 border border-gray-100 text-[11px] font-semibold text-gray-600 shrink-0">{details.section}</span>
                    </div>
                    <span className="mt-auto pt-5 text-xs font-semibold text-[#005a00] group-hover:translate-x-1 transition-transform">Open subject →</span>
                  </button>
                )
              })}
            </div>
            {filteredSubjects.length === 0 && (
              <EmptyState
                icon={Ic.subjects}
                title={subjectTerm === '2026-2027-1' ? 'No enrolled subjects found' : 'No subjects for this term'}
                message={subjectTerm === '2026-2027-1' ? 'Try a different subject code or title.' : 'Choose the current term to view your enrolled subjects.'}
              />
            )}
          </div>
        )}

        {tab === 'subjects' && selectedSubject && (() => {
          const course = enrolled.find(item => item.code === selectedSubject)
          if (!course) return null
          return (
            <SubjectWorkspace
              course={course}
              student={student}
              feed={subjectFeeds[course.code]}
              studentGrade={courseGrades[course.code]?.[student.id]}
              gradesReleased={Boolean(gradeReleases[course.code])}
              initialView={selectedSubjectView}
              onBack={() => setSelectedSubject(null)}
              onToggleReaction={(postId, reaction) => onToggleReaction(course.code, postId, reaction, student.id)}
              onAddComment={(postId, body) => onAddComment(course.code, postId, {
                id: `${student.id}-${Date.now()}`,
                authorId: student.id,
                authorName: `${student.firstName} ${student.lastName}`,
                body,
                timestamp: 'Just now',
                isTeacher: false,
              })}
              onDeleteComment={(postId, commentId) => onDeleteComment(course.code, postId, commentId)}
              onNotify={message => showStudentNotice(message, 'success')}
            />
          )
        })()}

        {tab === 'announcements' && (
          <div>
            <SectionHeader
              title="Announcements"
              subtitle="School notices and updates from your enrolled subjects."
              action={
                <div className="grid grid-cols-2 gap-1 p-1 bg-gray-100 rounded-xl">
                  <button onClick={() => setAnnouncementView('school')}
                    className={`py-2 px-3 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${announcementView === 'school' ? 'bg-white text-[#005a00] shadow-sm' : 'text-gray-400 hover:text-gray-600'}`}>
                    School-wide
                  </button>
                  <button onClick={() => setAnnouncementView('subject')}
                    className={`py-2 px-3 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${announcementView === 'subject' ? 'bg-white text-[#005a00] shadow-sm' : 'text-gray-400 hover:text-gray-600'}`}>
                    By Subject
                  </button>
                </div>
              }
            />

            <div className="flex justify-end mb-4">
              <button onClick={() => setUnreadAnnouncements(new Set())} disabled={unreadAnnouncements.size === 0}
                className="text-xs font-semibold text-[#005a00] hover:underline disabled:text-gray-400 disabled:no-underline disabled:cursor-default">
                {unreadAnnouncements.size > 0 ? 'Mark all as read' : 'All announcements read'}
              </button>
            </div>

            {announcementView === 'school' && (
              schoolAnnouncements.filter(announcement => announcement.audience.type === 'all' || announcement.audience.program === student.program).length === 0 ? (
                <EmptyState icon={Ic.announcements} title="No school announcements" message="New notices from CMDI will appear here." />
              ) : (
                <div className="space-y-4">
                  {schoolAnnouncements
                    .filter(announcement => announcement.audience.type === 'all' || announcement.audience.program === student.program)
                    .map(announcement => (
                    <article key={announcement.id} className="lift-card bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                      <div className="p-5 md:p-6">
                        <div className="flex items-start justify-between gap-4">
                          <div className="flex items-center gap-2">
                            {unreadAnnouncements.has(announcement.id) && <span className="w-2 h-2 rounded-full bg-[#008000] shrink-0" aria-label="Unread" />}
                            {announcement.priority && (
                              <span className={`px-2.5 py-1 rounded-full border text-[10px] font-bold uppercase tracking-wide ${announcement.priority === 'red' ? 'bg-red-50 text-red-700 border-red-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                                Important
                              </span>
                            )}
                          </div>
                          <span className="text-xs text-gray-400 shrink-0">{announcement.date}</span>
                        </div>
                        <h3 className="text-lg font-semibold text-gray-900 mt-4">{announcement.title}</h3>
                        <p className="text-sm text-gray-600 leading-relaxed mt-2">{announcement.body}</p>
                        <div className="flex items-center gap-2.5 mt-5 pt-4 border-t border-gray-50">
                          <Initials name="Registrar Office" size="sm" />
                          <div>
                            <p className="text-xs font-semibold text-gray-700">Posted by Registrar&apos;s Office</p>
                            <p className="text-[11px] text-gray-400 mt-0.5">{announcement.date}</p>
                          </div>
                        </div>
                      </div>
                      <ReactionBar reactions={announcement.reactions} userId={student.id} onToggle={reaction => toggleSchoolReaction(announcement.id, reaction)} />
                    </article>
                  ))}
                </div>
              )
            )}

            {announcementView === 'subject' && (() => {
              const subjectItems = enrolled
                .filter(course => announcementSubject === 'All' || course.code === announcementSubject)
                .map(course => ({
                  course,
                  post: subjectFeeds[course.code]?.posts[0],
                  time: LATEST_UPDATES.find(update => update.code === course.code)?.time ?? 'Recently',
                }))
                .filter(item => item.post)
              return (
                <div>
                  <div className="flex flex-wrap gap-2 mb-5">
                    {['All', 'CS101', 'MATH101', 'ENG101'].map(filter => (
                      <button key={filter} onClick={() => setAnnouncementSubject(filter)}
                        className={`px-3.5 py-2 rounded-full border text-xs font-semibold transition-colors ${announcementSubject === filter ? 'bg-[#005a00] border-[#005a00] text-white' : 'bg-white border-gray-200 text-gray-500 hover:border-[#008000]/40 hover:text-[#005a00]'}`}>
                        {filter}
                      </button>
                    ))}
                  </div>

                  {subjectItems.length === 0 ? (
                    <EmptyState icon={Ic.announcements} title="No subject announcements" message="Updates from this subject will appear here." />
                  ) : (
                    <div className="space-y-4">
                      {subjectItems.map(({ course, post, time }) => post && (
                        <article key={post.id} className="lift-card bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                          <div className="p-5 md:p-6">
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-center gap-2">
                                {unreadAnnouncements.has(`subject-${course.code}`) && <span className="w-2 h-2 rounded-full bg-[#008000] shrink-0" aria-label="Unread" />}
                                <span className="px-2.5 py-1 rounded-lg bg-green-50 text-[#005a00] text-xs font-mono font-bold">{course.code}</span>
                              </div>
                              <span className="text-xs text-gray-400">{time}</span>
                            </div>
                            <h3 className="text-lg font-semibold text-gray-900 mt-4">{post.title}</h3>
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mt-3">
                              <p className="text-xs text-gray-500">{course.instructor}</p>
                              <button onClick={() => {
                                markAnnouncementRead(`subject-${course.code}`)
                                openSubject(course.code)
                              }} className="text-xs font-semibold text-[#005a00] hover:underline text-left">
                                Open Stream →
                              </button>
                            </div>
                          </div>
                          <ReactionBar reactions={post.reactions} userId={student.id} onToggle={reaction => {
                            markAnnouncementRead(`subject-${course.code}`)
                            onToggleReaction(course.code, post.id, reaction, student.id)
                          }} />
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              )
            })()}
            </div>
        )}

        {tab === 'grades' && (
          <div>
            <SectionHeader
              title="My Grades"
              subtitle="View your academic results for the selected term."
              action={
                <select value={gradesTerm} onChange={event => setGradesTerm(event.target.value)}
                  aria-label="Academic term"
                  className="w-full sm:w-64 px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl bg-white hover:border-[#008000] transition-colors">
                  <option value="2026-2027-1">AY 2026–2027 · First Semester</option>
                </select>
              }
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
              {[
                { label: 'Current GPA', value: '1.50', detail: 'Current academic average', icon: Ic.statGPA },
                { label: 'Units Enrolled', value: totalUnits, detail: 'Current semester', icon: Ic.enroll },
                { label: 'Subjects Passed', value: `0 of ${enrolled.length}`, detail: 'Still in progress', icon: Ic.check },
                { label: 'Standing', value: "Dean's Lister", detail: 'Academic distinction', icon: Ic.grades, badge: 'Good standing' },
              ].map(item => (
                <div key={item.label} className="lift-card bg-white rounded-2xl border border-gray-100 shadow-sm p-4 md:p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="w-9 h-9 rounded-xl bg-green-50 text-[#005a00] flex items-center justify-center mb-4">{item.icon}</div>
                    {item.badge && <span className="px-2 py-1 rounded-full bg-green-50 border border-green-100 text-[9px] font-bold uppercase tracking-wide text-[#005a00]">{item.badge}</span>}
                  </div>
                  <p className={`${item.label === 'Standing' ? 'text-lg leading-7' : 'text-2xl'} font-bold text-gray-900`}>{item.value}</p>
                  <p className="text-sm font-semibold text-gray-700 mt-1">{item.label}</p>
                  <p className="text-xs text-gray-400 mt-0.5">{item.detail}</p>
                </div>
              ))}
            </div>

            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-100">
                <h3 className="font-semibold text-gray-900">Grade Report</h3>
                <p className="text-xs text-gray-400 mt-0.5">AY 2026–2027 · First Semester</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="bg-gray-50/80 text-xs uppercase tracking-wider text-gray-400">
                      <th className="px-5 py-3 font-semibold">Code</th>
                      <th className="px-5 py-3 font-semibold">Subject</th>
                      <th className="px-5 py-3 font-semibold text-center">Units</th>
                      <th className="px-5 py-3 font-semibold">Prelim</th>
                      <th className="px-5 py-3 font-semibold">Midterm</th>
                      <th className="px-5 py-3 font-semibold">Final</th>
                      <th className="px-5 py-3 font-semibold">Final Grade</th>
                      <th className="px-5 py-3 font-semibold">Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {enrolled.map(course => {
                      const subjectGrades = gradeReleases[course.code] ? courseGrades[course.code]?.[student.id] : undefined
                      const finalPeriod = subjectGrades?.final ?? null
                      const finalGrade = calculateFinalGrade(subjectGrades)
                      return (
                        <tr key={course.code} onClick={() => openSubject(course.code, 'grades')}
                          onKeyDown={event => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault()
                              openSubject(course.code, 'grades')
                            }
                          }}
                          tabIndex={0} role="button"
                          className="hover:bg-green-50/30 focus:bg-green-50/40 focus:outline-none transition-colors cursor-pointer">
                          <td className="px-5 py-4 text-xs font-mono font-bold text-[#005a00]">{course.code}</td>
                          <td className="px-5 py-4">
                            <p className="text-sm font-semibold text-gray-800 whitespace-nowrap">{course.name}</p>
                            <p className="text-xs text-gray-400 mt-0.5 whitespace-nowrap">{course.instructor}</p>
                          </td>
                          <td className="px-5 py-4 text-sm font-semibold text-gray-700 text-center">{course.units}</td>
                          <td className="px-5 py-4"><GradeChip grade={subjectGrades?.prelim ?? null} /></td>
                          <td className="px-5 py-4"><GradeChip grade={subjectGrades?.midterm ?? null} /></td>
                          <td className="px-5 py-4"><GradeChip grade={finalPeriod} /></td>
                          <td className="px-5 py-4"><GradeChip grade={finalGrade} /></td>
                          <td className="px-5 py-4">
                            <span className={`inline-flex px-2.5 py-1 rounded-full border text-xs font-semibold ${finalGrade === null ? 'bg-amber-50 text-amber-700 border-amber-200' : finalGrade <= 3 ? 'bg-green-50 text-green-700 border-green-200' : 'bg-red-50 text-red-700 border-red-200'}`}>
                              {finalGrade === null ? 'In Progress' : finalGrade <= 3 ? 'Passed' : 'Failed'}
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="mt-4 px-4 py-3 rounded-xl bg-green-50/60 border border-green-100 flex items-center gap-2.5">
              <span className="text-[#008000] shrink-0">{Ic.info}</span>
              <p className="text-xs text-green-800">Grades are released by your instructor. Only you can see your grades.</p>
            </div>
          </div>
        )}
        </div>
        )}
      </main>
    </div>
  )
}

// ── Enrollment ────────────────────────────────────────────────────────────
function Enrollment({ students, courses, onEnroll, onDrop, initialStudentId = '' }: {
  students: Student[]; courses: Course[]
  onEnroll: (sid: string, code: string) => void
  onDrop: (sid: string, code: string) => void
  initialStudentId?: string
}) {
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState(initialStudentId)
  const student = students.find(s => s.id === selectedId)

  const filtered = students.filter(s => `${s.firstName} ${s.lastName} ${s.id}`.toLowerCase().includes(search.toLowerCase()))

  const totalUnits = student
    ? student.enrolledCourses.reduce((sum, code) => sum + (courses.find(c => c.code === code)?.units ?? 0), 0)
    : 0

  const canEnroll = student && student.status !== 'Dropped' && student.status !== 'Graduated'

  function getConflict(courseCode: string): string | null {
    if (!student) return null
    const newC = courses.find(c => c.code === courseCode)
    if (!newC) return null
    for (const enrolled of student.enrolledCourses) {
      const ec = courses.find(c => c.code === enrolled)
      if (ec && schedulesConflict(ec.schedule, newC.schedule)) return ec.code
    }
    return null
  }

  return (
    <div>
      <SectionHeader title="Course Enrollment" subtitle="Search for a student, then enroll or drop courses." />

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-5">
        <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">Find Student</label>
        <div className="relative">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400">{Ic.search}</span>
          <input type="text" value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Search by name or student ID…"
            className="w-full pl-10 pr-4 py-2.5 text-sm border border-gray-200 rounded-xl hover:border-[#008000]" />
        </div>
        {search && (
          <div className="mt-2 border border-gray-100 rounded-xl overflow-hidden divide-y divide-gray-50 max-h-52 overflow-y-auto shadow-sm">
            {filtered.length === 0 && <div className="px-4 py-3 text-sm text-gray-400">No students found</div>}
            {filtered.map(s => (
              <button key={s.id} onClick={() => { setSelectedId(s.id); setSearch('') }}
                className="w-full text-left px-4 py-3 hover:bg-green-50/60 transition-colors flex items-center gap-3">
                <Initials name={`${s.firstName} ${s.lastName}`} size="sm" />
                <div className="flex-1 min-w-0">
                  <span className="text-sm font-medium text-gray-800">{s.firstName} {s.lastName}</span>
                  <span className="text-xs text-gray-400 font-mono ml-2">{s.id}</span>
                </div>
                <StatusBadge status={s.status} />
              </button>
            ))}
          </div>
        )}
      </div>

      {student && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="px-5 py-4 bg-[#005a00]/5 border-b border-[#005a00]/10 flex items-center gap-3">
            <Initials name={`${student.firstName} ${student.lastName}`} />
            <div className="flex-1">
              <h3 className="font-semibold text-gray-900">{student.firstName} {student.lastName}</h3>
              <p className="text-xs text-gray-500 font-mono mt-0.5">{student.id} · {student.program} · Year {student.yearLevel}</p>
            </div>
            <div className="flex items-center gap-3">
              <StatusBadge status={student.status} />
              <button onClick={() => setSelectedId('')}
                className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-700 hover:bg-white/80 transition-all text-xs">✕</button>
            </div>
          </div>

          {/* Unit summary bar */}
          <div className="px-5 py-3 border-b border-gray-50 flex items-center gap-4 bg-gray-50/50">
            <div className="flex-1">
              <div className="flex items-center justify-between mb-1 text-xs">
                <span className="text-gray-600 font-medium">Units Enrolled</span>
                <span className={`font-bold tabular-nums ${totalUnits >= MAX_UNITS ? 'text-red-500' : totalUnits >= MAX_UNITS * 0.8 ? 'text-amber-500' : 'text-[#005a00]'}`}>
                  {totalUnits} / {MAX_UNITS}
                </span>
              </div>
              <div className="h-1.5 bg-gray-200 rounded-full overflow-hidden">
                <div className="h-full rounded-full transition-all" style={{ width: `${Math.min((totalUnits/MAX_UNITS)*100,100)}%`, backgroundColor: totalUnits >= MAX_UNITS ? '#dc2626' : totalUnits >= MAX_UNITS*0.8 ? '#f59e0b' : '#008000' }} />
              </div>
            </div>
          </div>

          {!canEnroll && (
            <div className="mx-5 mt-4 px-4 py-3 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2 text-sm text-red-700">
              <span>{Ic.warn}</span>
              <strong>{student.status}</strong> students cannot be enrolled in new courses.
            </div>
          )}

          {student.enrolledCourses.length > 0 && (
            <div className="px-5 py-4 border-b border-gray-50">
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Enrolled ({student.enrolledCourses.length} courses, {totalUnits} units)</p>
              <div className="space-y-2">
                {student.enrolledCourses.map(code => {
                  const c = courses.find(x => x.code === code)
                  return c ? (
                    <div key={code} className="flex items-center justify-between p-3 bg-emerald-50/60 rounded-xl border border-emerald-100">
                      <div>
                        <span className="text-xs font-mono font-bold text-[#005a00]">{c.code}</span>
                        <span className="text-sm text-gray-700 ml-2">{c.name}</span>
                        <span className="text-xs text-gray-400 ml-2">· {c.units} units</span>
                        <div className="text-xs text-gray-400 mt-0.5">{c.schedule}</div>
                      </div>
                      <button onClick={() => onDrop(student.id, code)}
                        className="text-xs px-3 py-1.5 bg-white hover:bg-red-50 text-red-500 border border-red-200 rounded-lg transition-colors font-medium shrink-0 ml-3">
                        Drop
                      </button>
                    </div>
                  ) : null
                })}
              </div>
            </div>
          )}

          <div className="px-5 py-4">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Available Courses</p>
            <div className="space-y-2">
              {courses.filter(c => !student.enrolledCourses.includes(c.code)).map(c => {
                const full = c.enrolled >= c.slots
                const conflict = getConflict(c.code)
                const overUnits = totalUnits + c.units > MAX_UNITS
                const blocked = full || !!conflict || overUnits || !canEnroll
                return (
                  <div key={c.code} className={`p-3 rounded-xl border transition-all ${blocked ? 'bg-gray-50 border-gray-100 opacity-60' : 'bg-white border-gray-100 hover:border-[#008000]/40 hover:bg-green-50/20'}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div>
                          <span className="text-xs font-mono font-bold text-[#005a00]">{c.code}</span>
                          <span className="text-sm text-gray-800 ml-2">{c.name}</span>
                          <span className="text-xs text-gray-400 ml-2">· {c.units} units</span>
                        </div>
                        <div className="text-xs text-gray-400 mt-0.5">{c.schedule} · {c.instructor}</div>
                        {conflict && <p className="text-xs text-red-500 mt-1 font-medium">⚠ Schedule conflict with {conflict}</p>}
                        {overUnits && !conflict && <p className="text-xs text-amber-600 mt-1 font-medium">⚠ Would exceed {MAX_UNITS}-unit limit</p>}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-mono text-gray-400 tabular-nums">{c.enrolled}/{c.slots}</span>
                        <button disabled={blocked} onClick={() => onEnroll(student.id, c.code)}
                          className={`text-xs px-3 py-1.5 rounded-lg border font-medium transition-colors ${blocked ? 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed' : 'bg-[#005a00] hover:bg-[#004000] text-white border-transparent'}`}>
                          {full ? 'Full' : conflict ? 'Conflict' : overUnits ? 'Over Limit' : 'Enroll'}
                        </button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {!student && !search && (
        <div className="bg-white rounded-2xl border border-dashed border-gray-200 p-12 text-center">
          <div className="text-gray-300 flex justify-center mb-3">{Ic.search}</div>
          <p className="text-sm text-gray-400">Search for a student above to manage their course enrollment.</p>
        </div>
      )}
    </div>
  )
}

// ── Students List ─────────────────────────────────────────────────────────
type SortKey = 'name' | 'id' | 'program' | 'yearLevel' | 'gpa' | 'dateRegistered'

const ALL_STATUSES: (Status | 'All')[] = ['All', 'Active', 'Enrolled', 'Pending', 'Dropped', 'Graduated']

function StudentList({ students, initialFilter = 'All', onUpdateStatus, onDelete, onEdit }: {
  students: Student[]; initialFilter?: Status | 'All'
  onUpdateStatus: (id: string, status: Status) => void
  onDelete: (id: string) => void
  onEdit: (updated: Student) => void
}) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Status | 'All'>(initialFilter)
  const [sortKey, setSortKey] = useState<SortKey>('dateRegistered')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [viewStudent, setViewStudent] = useState<Student | null>(null)
  const [editStudent, setEditStudent] = useState<Student | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<Student | null>(null)
  const [confirmStatus, setConfirmStatus] = useState<{ student: Student; status: Status } | null>(null)

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortKey(key); setSortDir('asc') }
  }

  const filtered = useMemo(() => {
    let list = students.filter(s => {
      const ms = `${s.firstName} ${s.lastName} ${s.id} ${s.program}`.toLowerCase().includes(search.toLowerCase())
      return ms && (filter === 'All' || s.status === filter)
    })
    list = [...list].sort((a, b) => {
      let av: string | number = '', bv: string | number = ''
      if (sortKey === 'name') { av = `${a.lastName} ${a.firstName}`; bv = `${b.lastName} ${b.firstName}` }
      else if (sortKey === 'id') { av = a.id; bv = b.id }
      else if (sortKey === 'program') { av = a.program; bv = b.program }
      else if (sortKey === 'yearLevel') { av = a.yearLevel; bv = b.yearLevel }
      else if (sortKey === 'gpa') { av = a.gpa; bv = b.gpa }
      else if (sortKey === 'dateRegistered') { av = a.dateRegistered; bv = b.dateRegistered }
      if (av < bv) return sortDir === 'asc' ? -1 : 1
      if (av > bv) return sortDir === 'asc' ? 1 : -1
      return 0
    })
    return list
  }, [students, search, filter, sortKey, sortDir])

  const counts = useMemo(() => ALL_STATUSES.reduce((acc, s) => {
    acc[s] = s === 'All' ? students.length : students.filter(x => x.status === s).length
    return acc
  }, {} as Record<string, number>), [students])

  function SortTh({ col, label }: { col: SortKey; label: string }) {
    return (
      <th className="text-left px-5 py-3.5 text-xs font-semibold text-gray-400 uppercase tracking-wider cursor-pointer select-none hover:text-gray-600 transition-colors" onClick={() => toggleSort(col)}>
        <span className="flex items-center gap-1.5">
          {label}
          <span className="opacity-50">{sortKey === col ? (sortDir === 'asc' ? Ic.sortAsc : Ic.sortDesc) : Ic.sortNone}</span>
        </span>
      </th>
    )
  }

  return (
    <div>
      <SectionHeader title="Student Records" subtitle={`${students.length} registered · ${filtered.length} shown`} />

      <div className="flex flex-col sm:flex-row gap-3 mb-5">
        <div className="relative flex-1">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400">{Ic.search}</span>
          <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name, ID, or program…"
            className="w-full pl-10 pr-4 py-2.5 text-sm border border-gray-200 rounded-xl hover:border-[#008000] bg-white" />
        </div>
        <div className="flex gap-1 flex-wrap">
          {ALL_STATUSES.map(s => (
            <button key={s} onClick={() => setFilter(s)}
              className={`px-3 py-2 text-xs font-semibold rounded-xl transition-colors flex items-center gap-1.5 ${filter === s ? 'bg-[#005a00] text-white shadow-sm' : 'bg-white border border-gray-200 text-gray-600 hover:border-[#008000]'}`}>
              {s}
              {counts[s] > 0 && <span className={`text-xs tabular-nums px-1.5 py-0.5 rounded-full ${filter === s ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-500'}`}>{counts[s]}</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100">
                <SortTh col="id" label="Student ID" />
                <SortTh col="name" label="Name" />
                <SortTh col="program" label="Program" />
                <SortTh col="yearLevel" label="Yr" />
                <SortTh col="gpa" label="GPA" />
                <th className="text-left px-5 py-3.5 text-xs font-semibold text-gray-400 uppercase tracking-wider">Status</th>
                <th className="text-left px-5 py-3.5 text-xs font-semibold text-gray-400 uppercase tracking-wider">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {filtered.map(s => (
                <tr key={s.id} className="hover:bg-gray-50/60 transition-colors">
                  <td className="px-5 py-3.5 font-mono text-xs text-gray-400 tabular-nums">{s.id}</td>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <Initials name={`${s.firstName} ${s.lastName}`} size="sm" />
                      <div>
                        <div className="font-medium text-gray-900">{s.firstName} {s.lastName}</div>
                        <div className="text-xs text-gray-400">{s.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-gray-600 text-xs">{s.program}</td>
                  <td className="px-5 py-3.5 text-gray-600 text-xs tabular-nums">{s.yearLevel}</td>
                  <td className="px-5 py-3.5 font-mono text-xs text-gray-600 tabular-nums">{s.gpa > 0 ? s.gpa.toFixed(2) : '—'}</td>
                  <td className="px-5 py-3.5">
                    <select value={s.status}
                      onChange={e => {
                        const newStatus = e.target.value as Status
                        if (newStatus === 'Dropped' || newStatus === 'Graduated') setConfirmStatus({ student: s, status: newStatus })
                        else onUpdateStatus(s.id, newStatus)
                      }}
                      className="text-xs px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white text-gray-700">
                      {(['Active','Enrolled','Pending','Dropped','Graduated'] as Status[]).map(st => <option key={st} value={st}>{st}</option>)}
                    </select>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex gap-1.5">
                      <button onClick={() => setViewStudent(s)} className="text-xs px-2.5 py-1.5 bg-[#005a00]/8 hover:bg-[#005a00]/15 text-[#005a00] rounded-lg transition-colors font-medium">View</button>
                      <button onClick={() => setEditStudent(s)} className="text-xs px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-lg transition-colors font-medium flex items-center gap-1">{Ic.edit}</button>
                      <button onClick={() => setConfirmDelete(s)} className="text-xs px-2.5 py-1.5 bg-red-50 hover:bg-red-100 text-red-500 rounded-lg transition-colors font-medium">{Ic.trash}</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && <EmptyState className="m-5" icon={Ic.students} title="No students found" message="Try a different search term or status filter." />}
        </div>
      </div>

      {/* View modal */}
      {viewStudent && (
        <Modal title="Student Profile" onClose={() => setViewStudent(null)}>
          <div className="space-y-5">
            <div className="flex items-center gap-4">
              <Initials name={`${viewStudent.firstName} ${viewStudent.lastName}`} size="lg" />
              <div className="flex-1">
                <h4 className="text-lg font-bold text-gray-900" style={{ fontFamily: 'DM Serif Display, serif' }}>{viewStudent.firstName} {viewStudent.lastName}</h4>
                <p className="text-sm text-gray-400 font-mono">{viewStudent.id}</p>
              </div>
              <StatusBadge status={viewStudent.status} />
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-sm">
              {[['Program', viewStudent.program],['Year Level', `Year ${viewStudent.yearLevel}`],['Email', viewStudent.email],['Phone', viewStudent.phone],['GPA', viewStudent.gpa > 0 ? viewStudent.gpa.toFixed(2) : 'N/A'],['Registered', viewStudent.dateRegistered]].map(([k,v]) => (
                <div key={k} className="bg-gray-50 rounded-xl px-3.5 py-3">
                  <div className="text-xs text-gray-400 font-semibold uppercase tracking-wider mb-0.5">{k}</div>
                  <div className="text-gray-800 font-medium text-sm">{v}</div>
                </div>
              ))}
            </div>
            {viewStudent.enrolledCourses.length > 0 && (
              <div>
                <div className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Enrolled Courses</div>
                <div className="flex flex-wrap gap-1.5">
                  {viewStudent.enrolledCourses.map(c => <span key={c} className="text-xs px-2.5 py-1 bg-green-50 text-[#005a00] border border-green-100 rounded-lg font-mono font-medium">{c}</span>)}
                </div>
              </div>
            )}
            <button onClick={() => { setViewStudent(null); setEditStudent(viewStudent) }}
              className="w-full py-2.5 border border-[#005a00] text-[#005a00] hover:bg-green-50 text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-2">
              {Ic.edit} Edit Student
            </button>
          </div>
        </Modal>
      )}

      {/* Edit modal */}
      {editStudent && (
        <EditStudentModal student={editStudent} onSave={s => { onEdit(s); setEditStudent(null) }} onClose={() => setEditStudent(null)} />
      )}

      {/* Status change confirmation */}
      {confirmStatus && (
        <Modal title={`Change Status to ${confirmStatus.status}?`} onClose={() => setConfirmStatus(null)} size="sm">
          <div className="space-y-4">
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2.5">
              <span className="text-amber-500 shrink-0 mt-0.5">{Ic.warn}</span>
              <p className="text-sm text-amber-800">
                Setting <strong>{confirmStatus.student.firstName} {confirmStatus.student.lastName}</strong> to <strong>{confirmStatus.status}</strong> is a significant change.
                {confirmStatus.status === 'Dropped' && ' This will mark them as having dropped out.'}
                {confirmStatus.status === 'Graduated' && ' This should only be done when the student has completed all requirements.'}
              </p>
            </div>
            <div className="flex gap-3">
              <button onClick={() => { onUpdateStatus(confirmStatus.student.id, confirmStatus.status); setConfirmStatus(null) }}
                className="flex-1 py-2.5 bg-[#005a00] hover:bg-[#004000] text-white text-sm font-semibold rounded-xl transition-colors">
                Confirm
              </button>
              <BtnSecondary onClick={() => setConfirmStatus(null)}>Cancel</BtnSecondary>
            </div>
          </div>
        </Modal>
      )}

      {/* Delete confirmation */}
      {confirmDelete && (
        <Modal title="Confirm Deletion" onClose={() => setConfirmDelete(null)} size="sm">
          <div className="space-y-4">
            <div className="p-4 bg-red-50 border border-red-100 rounded-xl flex items-start gap-2.5">
              <span className="text-red-400 shrink-0 mt-0.5">{Ic.warn}</span>
              <p className="text-sm text-gray-700">Permanently delete the record for <strong>{confirmDelete.firstName} {confirmDelete.lastName}</strong> ({confirmDelete.id})? This cannot be undone.</p>
            </div>
            <div className="flex gap-3">
              <button onClick={() => { onDelete(confirmDelete.id); setConfirmDelete(null) }}
                className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white text-sm font-semibold rounded-xl transition-colors">Delete Record</button>
              <BtnSecondary onClick={() => setConfirmDelete(null)}>Cancel</BtnSecondary>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

// ── Edit Student Modal ─────────────────────────────────────────────────────
function EditStudentModal({ student, onSave, onClose }: { student: Student; onSave: (s: Student) => void; onClose: () => void }) {
  const [form, setForm] = useState({
    firstName: student.firstName, lastName: student.lastName,
    email: student.email, phone: student.phone,
    program: student.program, yearLevel: student.yearLevel, gpa: student.gpa,
  })
  const [errors, setErrors] = useState<Partial<Record<keyof typeof form, string>>>({})

  function set<K extends keyof typeof form>(k: K, v: typeof form[K]) {
    setForm(f => ({ ...f, [k]: v }))
    setErrors(e => ({ ...e, [k]: undefined }))
  }

  function validate() {
    const e: Partial<Record<keyof typeof form, string>> = {}
    if (!form.firstName.trim()) e.firstName = 'Required'
    if (!form.lastName.trim()) e.lastName = 'Required'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) e.email = 'Valid email required'
    if (!form.phone.match(/^09\d{9}$/)) e.phone = 'Must be 09XXXXXXXXX'
    if (!form.program) e.program = 'Select a program'
    if (form.gpa < 0 || form.gpa > 4) e.gpa = 'GPA must be 0–4.00'
    return e
  }

  function handleSave() {
    const errs = validate()
    if (Object.keys(errs).length) { setErrors(errs); return }
    onSave({ ...student, ...form, gpa: Number(form.gpa) })
  }

  const ic = (err?: unknown) => `w-full px-3.5 py-2.5 text-sm border rounded-xl transition-colors ${err ? 'border-red-300 bg-red-50' : 'border-gray-200 hover:border-[#008000]'}`

  function FieldRow({ label, error, children }: { label: string; error?: unknown; children: React.ReactNode }) {
    return (
      <div>
        <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">{label}</label>
        {children}
        {Boolean(error) && <p className="text-xs text-red-500 mt-1">{error as string}</p>}
      </div>
    )
  }

  return (
    <Modal title={`Edit — ${student.firstName} ${student.lastName}`} onClose={onClose} size="md">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <FieldRow label="First Name" error={errors.firstName}>
            <input type="text" value={form.firstName} onChange={e => set('firstName', e.target.value)} className={ic(errors.firstName)} />
          </FieldRow>
          <FieldRow label="Last Name" error={errors.lastName}>
            <input type="text" value={form.lastName} onChange={e => set('lastName', e.target.value)} className={ic(errors.lastName)} />
          </FieldRow>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <FieldRow label="Email" error={errors.email}>
            <input type="email" value={form.email} onChange={e => set('email', e.target.value)} className={ic(errors.email)} />
          </FieldRow>
          <FieldRow label="Phone" error={errors.phone}>
            <input type="tel" value={form.phone} onChange={e => set('phone', e.target.value)} className={ic(errors.phone)} />
          </FieldRow>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <FieldRow label="Program" error={errors.program}>
            <select value={form.program} onChange={e => set('program', e.target.value)} className={ic(errors.program)}>
              <option value="">Select…</option>
              {PROGRAMS.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
          </FieldRow>
          <FieldRow label="Year Level">
            <select value={form.yearLevel} onChange={e => set('yearLevel', Number(e.target.value))} className={ic()}>
              {[1,2,3,4].map(y => <option key={y} value={y}>Year {y}</option>)}
            </select>
          </FieldRow>
        </div>
        <FieldRow label="GPA (0.00 – 4.00)" error={errors.gpa}>
          <input type="number" step="0.01" min="0" max="4" value={form.gpa} onChange={e => set('gpa', parseFloat(e.target.value) || 0)} className={ic(errors.gpa)} placeholder="e.g. 1.75" />
        </FieldRow>
        <div className="flex gap-3 pt-2 border-t border-gray-100">
          <BtnPrimary onClick={handleSave}>Save Changes</BtnPrimary>
          <BtnSecondary onClick={onClose}>Cancel</BtnSecondary>
        </div>
      </div>
    </Modal>
  )
}

// ── Courses ───────────────────────────────────────────────────────────────
interface CourseForm { code: string; name: string; units: number; schedule: string; instructor: string; slots: number }
const EMPTY_COURSE: CourseForm = { code: '', name: '', units: 3, schedule: '', instructor: '', slots: 30 }

function ClassManagement({ course, students, feed, gradebook, gradesReleased, onBack, onPost, onReply, onSaveGrades, onToggleRelease, onNotify }: {
  course: Course
  students: Student[]
  feed?: SubjectFeed
  gradebook: Record<string, StudentCourseGrade>
  gradesReleased: boolean
  onBack: () => void
  onPost: (post: SubjectPost, pinned?: SubjectFeed['pinned']) => void
  onReply: (postId: string, comment: SubjectComment) => void
  onSaveGrades: (grades: Record<string, StudentCourseGrade>) => void
  onToggleRelease: (released: boolean) => void
  onNotify: (message: string) => void
}) {
  const [view, setView] = useState<'stream' | 'students' | 'grades'>('stream')
  const [postType, setPostType] = useState<SubjectPostType>('Announcement')
  const [postTitle, setPostTitle] = useState('')
  const [postBody, setPostBody] = useState('')
  const [attachment, setAttachment] = useState('')
  const [pinPost, setPinPost] = useState(false)
  const [replies, setReplies] = useState<Record<string, string>>({})
  const [acknowledgementPost, setAcknowledgementPost] = useState<SubjectPost | null>(null)
  const enrolledStudents = students.filter(student => student.enrolledCourses.includes(course.code))
  const [gradeDraft, setGradeDraft] = useState<Record<string, StudentCourseGrade>>(() =>
    Object.fromEntries(enrolledStudents.map(student => [
      student.id,
      gradebook[student.id] ?? { prelim: null, midterm: null, final: null },
    ])),
  )
  const [gradeErrors, setGradeErrors] = useState<Set<string>>(new Set())

  function submitPost() {
    if (!postTitle.trim() || !postBody.trim()) return
    const now = new Date()
    const post: SubjectPost = {
      id: `${course.code}-post-${Date.now()}`,
      type: postType,
      title: postTitle.trim(),
      body: postBody.trim() + (attachment ? `\nAttachment: ${attachment}` : ''),
      authorName: course.instructor,
      date: now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
      time: now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
      reactions: {
        acknowledge: { count: 0, userIds: [] },
        like: { count: 0, userIds: [] },
        love: { count: 0, userIds: [] },
      },
      comments: [],
    }
    onPost(post, pinPost ? {
      title: post.title,
      description: post.body,
      date: post.date,
      attachment: attachment || undefined,
    } : undefined)
    setPostTitle('')
    setPostBody('')
    setAttachment('')
    setPinPost(false)
    onNotify('Announcement posted to the class stream.')
  }

  function submitReply(postId: string) {
    const body = replies[postId]?.trim()
    if (!body) return
    onReply(postId, {
      id: `${course.code}-teacher-${Date.now()}`,
      authorId: `${course.code}-teacher`,
      authorName: course.instructor,
      body,
      timestamp: 'Just now',
      isTeacher: true,
    })
    setReplies(current => ({ ...current, [postId]: '' }))
    onNotify('Reply posted.')
  }

  function updateGrade(studentId: string, period: keyof StudentCourseGrade, raw: string) {
    const value = raw === '' ? null : Number(raw)
    setGradeDraft(current => ({
      ...current,
      [studentId]: { ...current[studentId], [period]: value },
    }))
    setGradeErrors(current => {
      const next = new Set(current)
      next.delete(`${studentId}-${period}`)
      return next
    })
  }

  function saveGrades() {
    const errors = new Set<string>()
    Object.entries(gradeDraft).forEach(([studentId, grades]) => {
      ;(['prelim', 'midterm', 'final'] as const).forEach(period => {
        const value = grades[period]
        if (value !== null && (value < 1 || value > 5)) errors.add(`${studentId}-${period}`)
      })
    })
    setGradeErrors(errors)
    if (errors.size > 0) return
    onSaveGrades(gradeDraft)
    onNotify('Grade changes saved.')
  }

  return (
    <div>
      <button onClick={onBack} className="text-xs font-semibold text-[#005a00] hover:underline mb-5">← Back to course offerings</button>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="inline-flex px-2.5 py-1 rounded-lg bg-green-50 border border-green-100 text-[#005a00] text-xs font-mono font-bold">{course.code}</span>
            <h2 className="text-2xl font-bold text-gray-900 mt-3" style={{ fontFamily: 'DM Serif Display, serif' }}>{course.name}</h2>
            <p className="text-sm text-gray-500 mt-1">{course.instructor}</p>
          </div>
          <div className="text-right text-xs text-gray-400">
            <p className="font-medium text-gray-600">{course.schedule}</p>
            <p className="mt-1">{course.units} units · AY 2026–2027</p>
          </div>
        </div>
      </div>

      <div className="bg-white border border-gray-100 rounded-2xl shadow-sm mt-4 mb-6 px-2 flex overflow-x-auto scrollbar-none">
        {([
          { id: 'stream', label: 'Stream' },
          { id: 'students', label: 'Students' },
          { id: 'grades', label: 'Grades' },
        ] as const).map(item => (
          <button key={item.id} onClick={() => setView(item.id)}
            className={`px-5 py-3.5 text-sm font-semibold border-b-2 transition-colors ${view === item.id ? 'border-[#008000] text-[#005a00]' : 'border-transparent text-gray-400 hover:text-gray-700'}`}>
            {item.label}
          </button>
        ))}
      </div>

      {view === 'stream' && (
        <div className="max-w-3xl">
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-6">
            <h3 className="font-semibold text-gray-900">Post an announcement</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Type</label>
                <select value={postType} onChange={event => setPostType(event.target.value as SubjectPostType)}
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl bg-white">
                  {(['Announcement', 'Topic', 'Reminder', 'Activity'] as SubjectPostType[]).map(type => <option key={type}>{type}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Optional attachment</label>
                <label className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl bg-white flex items-center gap-2 cursor-pointer">
                  <span className="text-gray-400">{Ic.file}</span>
                  <span className="truncate text-gray-500">{attachment || 'Choose a file'}</span>
                  <input type="file" className="hidden" onChange={event => setAttachment(event.target.files?.[0]?.name ?? '')} />
                </label>
              </div>
            </div>
            <div className="mt-4">
              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Title</label>
              <input value={postTitle} onChange={event => setPostTitle(event.target.value)} placeholder="Announcement title"
                className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl" />
            </div>
            <div className="mt-4">
              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Body</label>
              <textarea value={postBody} onChange={event => setPostBody(event.target.value)} rows={4} placeholder="Write your message to the class…"
                className="w-full resize-none px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl" />
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mt-4 pt-4 border-t border-gray-100">
              <label className="flex items-center gap-3 cursor-pointer">
                <button type="button" onClick={() => setPinPost(current => !current)}
                  className={`relative inline-flex w-10 h-6 rounded-full transition-colors ${pinPost ? 'bg-[#008000]' : 'bg-gray-200'}`}>
                  <span className={`absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-transform ${pinPost ? 'translate-x-5' : 'translate-x-1'}`} />
                </button>
                <span className="text-xs font-semibold text-gray-600">Pin as Topic for Today</span>
              </label>
              <BtnPrimary onClick={submitPost} disabled={!postTitle.trim() || !postBody.trim()}>Post</BtnPrimary>
            </div>
          </div>

          {!feed || feed.posts.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-gray-200 p-12 text-center text-sm text-gray-400">No class posts yet.</div>
          ) : (
            <div className="space-y-5">
              {feed.posts.map(post => (
                <article key={post.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                  <div className="p-5">
                    <div className="flex justify-between gap-3">
                      <span className="px-2.5 py-1 rounded-full bg-green-50 border border-green-100 text-[11px] font-semibold text-[#005a00]">{post.type}</span>
                      <span className="text-xs text-gray-400">{post.date} · {post.time}</span>
                    </div>
                    <h3 className="text-lg font-semibold text-gray-900 mt-4">{post.title}</h3>
                    <p className="text-sm text-gray-600 leading-relaxed whitespace-pre-line mt-2">{post.body}</p>
                  </div>
                  <button onClick={() => setAcknowledgementPost(post)}
                    className="w-full px-5 py-3 bg-gray-50/70 border-y border-gray-100 text-left text-xs font-semibold text-[#005a00] hover:bg-green-50 transition-colors">
                    {post.reactions.acknowledge.count} of {course.enrolled} acknowledged · View details
                  </button>
                  <div className="p-5">
                    <p className="text-[10px] uppercase tracking-wider font-semibold text-gray-400 mb-3">Student comments</p>
                    <div className="space-y-3">
                      {post.comments.map(comment => (
                        <div key={comment.id} className={`flex items-start gap-3 rounded-xl p-3 ${comment.isTeacher ? 'bg-green-50 border border-green-100' : 'bg-gray-50'}`}>
                          <Initials name={comment.authorName} size="sm" />
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-xs font-semibold text-gray-800">{comment.authorName}</p>
                              {comment.isTeacher && <span className="px-1.5 py-0.5 rounded bg-white border border-green-200 text-[9px] font-bold uppercase text-[#005a00]">Teacher</span>}
                              <span className="text-[10px] text-gray-400">{comment.timestamp}</span>
                            </div>
                            <p className="text-sm text-gray-600 mt-1">{comment.body}</p>
                          </div>
                        </div>
                      ))}
                      {post.comments.length === 0 && <p className="text-xs text-gray-400">No comments yet.</p>}
                    </div>
                    <div className="flex gap-2 mt-4 pt-4 border-t border-gray-100">
                      <input value={replies[post.id] ?? ''} onChange={event => setReplies(current => ({ ...current, [post.id]: event.target.value }))}
                        placeholder="Reply as teacher…" className="flex-1 px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl" />
                      <button onClick={() => submitReply(post.id)} disabled={!replies[post.id]?.trim()}
                        className="px-4 py-2.5 bg-[#005a00] text-white text-xs font-semibold rounded-xl disabled:bg-gray-100 disabled:text-gray-400">Reply</button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {view === 'students' && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-gray-100">
                {['Student', 'Student ID', 'Program', 'Year'].map(label => <th key={label} className="text-left px-5 py-3.5 text-xs font-semibold text-gray-400 uppercase tracking-wider">{label}</th>)}
              </tr></thead>
              <tbody className="divide-y divide-gray-50">
                {enrolledStudents.map(student => (
                  <tr key={student.id} className="hover:bg-gray-50/60">
                    <td className="px-5 py-3.5"><div className="flex items-center gap-2.5"><Initials name={`${student.firstName} ${student.lastName}`} size="sm" /><span className="font-medium text-gray-900">{student.firstName} {student.lastName}</span></div></td>
                    <td className="px-5 py-3.5 font-mono text-xs text-gray-500">{student.id}</td>
                    <td className="px-5 py-3.5 text-xs text-gray-600">{student.program}</td>
                    <td className="px-5 py-3.5 text-xs text-gray-600">Year {student.yearLevel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {enrolledStudents.length === 0 && <div className="p-12 text-center text-sm text-gray-400">No students enrolled in this class.</div>}
          </div>
        </div>
      )}

      {view === 'grades' && (
        <div>
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
              <div><h3 className="font-semibold text-gray-900">Class Gradebook</h3><p className="text-xs text-gray-400 mt-0.5">Enter values from 1.00 to 5.00.</p></div>
              <label className="flex items-center gap-3 cursor-pointer">
                <span className="text-xs font-semibold text-gray-600">Release grades to students</span>
                <button type="button" onClick={() => onToggleRelease(!gradesReleased)}
                  className={`relative inline-flex w-10 h-6 rounded-full transition-colors ${gradesReleased ? 'bg-[#008000]' : 'bg-gray-200'}`}>
                  <span className={`absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-transform ${gradesReleased ? 'translate-x-5' : 'translate-x-1'}`} />
                </button>
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="bg-gray-50/80 text-xs uppercase tracking-wider text-gray-400">
                  {['Student', 'Prelim', 'Midterm', 'Final', 'Final Grade', 'Remarks'].map(label => <th key={label} className="px-5 py-3 font-semibold text-left">{label}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-gray-50">
                  {enrolledStudents.map(student => {
                    const grades = gradeDraft[student.id] ?? { prelim: null, midterm: null, final: null }
                    const values = [grades.prelim, grades.midterm, grades.final]
                    const complete = values.every(value => value !== null)
                    const average = complete ? values.reduce<number>((sum, value) => sum + (value ?? 0), 0) / 3 : null
                    return (
                      <tr key={student.id}>
                        <td className="px-5 py-4 min-w-52"><div className="flex items-center gap-2.5"><Initials name={`${student.firstName} ${student.lastName}`} size="sm" /><div><p className="font-medium text-gray-900">{student.firstName} {student.lastName}</p><p className="font-mono text-xs text-gray-400">{student.id}</p></div></div></td>
                        {(['prelim', 'midterm', 'final'] as const).map(period => (
                          <td key={period} className="px-5 py-4">
                            <input type="number" min="1" max="5" step="0.01" value={grades[period] ?? ''} onChange={event => updateGrade(student.id, period, event.target.value)}
                              className={`w-20 px-2.5 py-2 text-xs font-mono border rounded-lg ${gradeErrors.has(`${student.id}-${period}`) ? 'border-red-300 bg-red-50' : 'border-gray-200'}`} />
                          </td>
                        ))}
                        <td className="px-5 py-4"><GradeChip grade={average === null ? null : Number(average.toFixed(2))} /></td>
                        <td className="px-5 py-4"><span className={`px-2.5 py-1 rounded-full border text-xs font-semibold ${average === null ? 'bg-amber-50 text-amber-700 border-amber-200' : average <= 3 ? 'bg-green-50 text-green-700 border-green-200' : 'bg-red-50 text-red-700 border-red-200'}`}>{average === null ? 'In Progress' : average <= 3 ? 'Passed' : 'Failed'}</span></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-5 py-4 border-t border-gray-100 flex items-center justify-between gap-3">
              {gradeErrors.size > 0 ? <p className="text-xs text-red-500">All grades must be between 1.00 and 5.00.</p> : <span />}
              <BtnPrimary onClick={saveGrades}>Save changes</BtnPrimary>
            </div>
          </div>
        </div>
      )}

      {acknowledgementPost && (
        <Modal title="Acknowledgement Details" onClose={() => setAcknowledgementPost(null)}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            {[
              { label: 'Acknowledged', matches: true },
              { label: 'Not yet acknowledged', matches: false },
            ].map(group => {
              const members = enrolledStudents.filter(student => acknowledgementPost.reactions.acknowledge.userIds.includes(student.id) === group.matches)
              return (
                <div key={group.label}>
                  <p className="text-xs font-semibold uppercase tracking-wider text-gray-400 mb-3">{group.label} ({members.length})</p>
                  <div className="space-y-2">
                    {members.map(student => <div key={student.id} className="flex items-center gap-2.5 p-2.5 rounded-xl bg-gray-50"><Initials name={`${student.firstName} ${student.lastName}`} size="sm" /><div><p className="text-xs font-semibold text-gray-800">{student.firstName} {student.lastName}</p><p className="text-[10px] font-mono text-gray-400">{student.id}</p></div></div>)}
                    {members.length === 0 && <p className="text-xs text-gray-400">No students in this group.</p>}
                  </div>
                </div>
              )
            })}
          </div>
        </Modal>
      )}
    </div>
  )
}

function CoursesView({ courses, students, subjectFeeds, courseGrades, gradeReleases, onAddCourse, onEditCourse, onDeleteCourse, onPost, onReply, onSaveGrades, onToggleRelease, onNotify }: {
  courses: Course[]; students: Student[]
  subjectFeeds: Record<string, SubjectFeed>
  courseGrades: CourseGradebook
  gradeReleases: Record<string, boolean>
  onAddCourse: (c: Course) => void
  onEditCourse: (c: Course) => void
  onDeleteCourse: (code: string) => void
  onPost: (courseCode: string, post: SubjectPost, pinned?: SubjectFeed['pinned']) => void
  onReply: (courseCode: string, postId: string, comment: SubjectComment) => void
  onSaveGrades: (courseCode: string, grades: Record<string, StudentCourseGrade>) => void
  onToggleRelease: (courseCode: string, released: boolean) => void
  onNotify: (message: string) => void
}) {
  const [search, setSearch] = useState('')
  const [addModal, setAddModal] = useState(false)
  const [editCourse, setEditCourse] = useState<Course | null>(null)
  const [viewEnrolled, setViewEnrolled] = useState<Course | null>(null)
  const [confirmDeleteCourse, setConfirmDeleteCourse] = useState<Course | null>(null)
  const [openClass, setOpenClass] = useState<Course | null>(null)

  const filtered = courses.filter(c =>
    `${c.code} ${c.name} ${c.instructor}`.toLowerCase().includes(search.toLowerCase())
  )

  if (openClass) {
    return (
      <ClassManagement
        course={openClass}
        students={students}
        feed={subjectFeeds[openClass.code]}
        gradebook={courseGrades[openClass.code] ?? {}}
        gradesReleased={Boolean(gradeReleases[openClass.code])}
        onBack={() => setOpenClass(null)}
        onPost={(post, pinned) => onPost(openClass.code, post, pinned)}
        onReply={(postId, comment) => onReply(openClass.code, postId, comment)}
        onSaveGrades={grades => onSaveGrades(openClass.code, grades)}
        onToggleRelease={released => onToggleRelease(openClass.code, released)}
        onNotify={onNotify}
      />
    )
  }

  return (
    <div>
      <SectionHeader title="Course Offerings" subtitle={`${courses.length} courses available this semester`}
        action={<BtnPrimary onClick={() => setAddModal(true)}><span>{Ic.plus}</span>Add Course</BtnPrimary>} />

      <div className="relative mb-5">
        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400">{Ic.search}</span>
        <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by code, name, or instructor…"
          className="w-full pl-10 pr-4 py-2.5 text-sm border border-gray-200 rounded-xl bg-white hover:border-[#008000]" />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.map(c => {
          const pct = Math.round((c.enrolled / Math.max(c.slots, 1)) * 100)
          const full = c.enrolled >= c.slots
          const enrolledStudents = students.filter(s => s.enrolledCourses.includes(c.code))
          return (
            <div key={c.code} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 hover:shadow-md transition-shadow">
              <div className="flex items-start justify-between mb-3">
                <div>
                  <span className="text-xs font-mono font-bold text-[#005a00] bg-green-50 border border-green-100 px-2 py-0.5 rounded-lg">{c.code}</span>
                  <h3 className="font-semibold text-gray-900 mt-2 text-sm leading-snug">{c.name}</h3>
                </div>
                <div className="flex gap-1.5 ml-2 shrink-0">
                  <button onClick={() => setEditCourse(c)} className="w-7 h-7 flex items-center justify-center bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-lg transition-colors">{Ic.edit}</button>
                  <button onClick={() => setConfirmDeleteCourse(c)} className="w-7 h-7 flex items-center justify-center bg-red-50 hover:bg-red-100 text-red-500 rounded-lg transition-colors">{Ic.trash}</button>
                </div>
              </div>
              <div className="text-xs text-gray-400 space-y-1 mb-4">
                <div className="flex items-center gap-1.5"><span className="opacity-50">{Ic.cal}</span>{c.schedule} · <span className="font-medium text-gray-500">{c.units} units</span></div>
                <div className="flex items-center gap-1.5"><span className="opacity-50">{Ic.person}</span>{c.instructor}</div>
              </div>
              <div className="mb-3">
                <div className="flex items-center justify-between mb-1.5 text-xs">
                  <span className="text-gray-400 tabular-nums">{c.enrolled} / {c.slots} seats</span>
                  <span className={`font-semibold ${full ? 'text-red-500' : pct >= 80 ? 'text-amber-500' : 'text-[#008000]'}`}>
                    {full ? 'Full' : `${c.slots - c.enrolled} open`}
                  </span>
                </div>
                <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                  <div className="h-full rounded-full transition-all" style={{ width: `${Math.min(pct,100)}%`, backgroundColor: pct >= 100 ? '#dc2626' : pct >= 80 ? '#f59e0b' : '#008000' }} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => setViewEnrolled(c)}
                  className="text-xs py-2 border border-gray-200 hover:border-[#008000] hover:text-[#005a00] text-gray-500 rounded-lg transition-colors font-medium flex items-center justify-center gap-1.5">
                  {Ic.users} View enrolled students
                </button>
                <button onClick={() => setOpenClass(c)}
                  className="text-xs py-2 px-3 bg-[#005a00] hover:bg-[#004000] text-white rounded-lg transition-colors font-semibold">
                  Open class
                </button>
              </div>
            </div>
          )
        })}
        {filtered.length === 0 && (
          <EmptyState className="md:col-span-2" icon={Ic.courses} title="No courses found" message="Try a different course code or title." />
        )}
      </div>

      {/* Add/Edit course modals */}
      {(addModal || editCourse) && (
        <CourseFormModal
          course={editCourse ?? undefined}
          existingCodes={courses.map(c => c.code)}
          onSave={c => {
            if (editCourse) onEditCourse(c)
            else onAddCourse(c)
            setAddModal(false); setEditCourse(null)
          }}
          onClose={() => { setAddModal(false); setEditCourse(null) }}
        />
      )}

      {/* View enrolled students */}
      {viewEnrolled && (
        <Modal title={`${viewEnrolled.code} — Enrolled Students`} onClose={() => setViewEnrolled(null)}>
          {(() => {
            const es = students.filter(s => s.enrolledCourses.includes(viewEnrolled.code))
            return es.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-6">No students enrolled in this course.</p>
            ) : (
              <div className="space-y-2">
                {es.map(s => (
                  <div key={s.id} className="flex items-center gap-3 p-3 bg-gray-50 rounded-xl">
                    <Initials name={`${s.firstName} ${s.lastName}`} size="sm" />
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-gray-900 text-sm">{s.firstName} {s.lastName}</div>
                      <div className="text-xs text-gray-400 font-mono">{s.id} · {s.program}</div>
                    </div>
                    <StatusBadge status={s.status} />
                  </div>
                ))}
              </div>
            )
          })()}
        </Modal>
      )}

      {/* Delete course confirmation */}
      {confirmDeleteCourse && (
        <Modal title="Delete Course?" onClose={() => setConfirmDeleteCourse(null)} size="sm">
          <div className="space-y-4">
            {(() => {
              const count = students.filter(s => s.enrolledCourses.includes(confirmDeleteCourse.code)).length
              return (
                <div className={`p-4 ${count > 0 ? 'bg-red-50 border-red-200' : 'bg-amber-50 border-amber-200'} border rounded-xl`}>
                  <p className="text-sm text-gray-700">
                    Delete <strong>{confirmDeleteCourse.code} — {confirmDeleteCourse.name}</strong>?
                    {count > 0 && <span className="text-red-600 font-medium"> {count} student{count !== 1 ? 's are' : ' is'} enrolled in this course.</span>}
                  </p>
                </div>
              )
            })()}
            <div className="flex gap-3">
              <button onClick={() => { onDeleteCourse(confirmDeleteCourse.code); setConfirmDeleteCourse(null) }}
                className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white text-sm font-semibold rounded-xl transition-colors">Delete</button>
              <BtnSecondary onClick={() => setConfirmDeleteCourse(null)}>Cancel</BtnSecondary>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

function CourseFormModal({ course, existingCodes, onSave, onClose }: {
  course?: Course; existingCodes: string[]
  onSave: (c: Course) => void; onClose: () => void
}) {
  const [form, setForm] = useState<CourseForm>(course ? { code: course.code, name: course.name, units: course.units, schedule: course.schedule, instructor: course.instructor, slots: course.slots } : EMPTY_COURSE)
  const [errors, setErrors] = useState<Partial<Record<keyof CourseForm, string>>>({})

  function set<K extends keyof CourseForm>(k: K, v: CourseForm[K]) {
    setForm(f => ({ ...f, [k]: v }))
    setErrors(e => ({ ...e, [k]: undefined }))
  }

  function validate() {
    const e: Partial<Record<keyof CourseForm, string>> = {}
    if (!form.code.trim()) e.code = 'Required'
    else if (!course && existingCodes.includes(form.code.trim().toUpperCase())) e.code = 'Course code already exists'
    if (!form.name.trim()) e.name = 'Required'
    if (form.units < 1 || form.units > 6) e.units = '1–6 units'
    if (!form.instructor.trim()) e.instructor = 'Required'
    if (!form.schedule.trim()) e.schedule = 'Required'
    if (form.slots < 1) e.slots = 'At least 1 slot'
    return e
  }

  function handleSave() {
    const errs = validate()
    if (Object.keys(errs).length) { setErrors(errs); return }
    onSave({ ...form, code: form.code.toUpperCase(), enrolled: course?.enrolled ?? 0 })
  }

  const ic = (err?: unknown) => `w-full px-3.5 py-2.5 text-sm border rounded-xl transition-colors ${err ? 'border-red-300 bg-red-50' : 'border-gray-200 hover:border-[#008000]'}`

  function FieldRow({ label, error, children }: { label: string; error?: unknown; children: React.ReactNode }) {
    return (
      <div>
        <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">{label}</label>
        {children}
        {Boolean(error) && <p className="text-xs text-red-500 mt-1">{error as string}</p>}
      </div>
    )
  }

  return (
    <Modal title={course ? `Edit — ${course.code}` : 'Add New Course'} onClose={onClose}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <FieldRow label="Course Code" error={errors.code}>
            <input type="text" value={form.code} onChange={e => set('code', e.target.value.toUpperCase())} className={ic(errors.code)} placeholder="e.g. CS301" disabled={!!course} />
          </FieldRow>
          <FieldRow label="Units" error={errors.units}>
            <input type="number" min="1" max="6" value={form.units} onChange={e => set('units', Number(e.target.value))} className={ic(errors.units)} />
          </FieldRow>
        </div>
        <FieldRow label="Course Name" error={errors.name}>
          <input type="text" value={form.name} onChange={e => set('name', e.target.value)} className={ic(errors.name)} placeholder="e.g. Object Oriented Programming" />
        </FieldRow>
        <FieldRow label="Instructor" error={errors.instructor}>
          <input type="text" value={form.instructor} onChange={e => set('instructor', e.target.value)} className={ic(errors.instructor)} placeholder="e.g. Prof. Juan dela Cruz" />
        </FieldRow>
        <div className="grid grid-cols-2 gap-4">
          <FieldRow label="Schedule" error={errors.schedule}>
            <input type="text" value={form.schedule} onChange={e => set('schedule', e.target.value)} className={ic(errors.schedule)} placeholder="e.g. MWF 9:00–10:00 AM" />
          </FieldRow>
          <FieldRow label="Total Slots" error={errors.slots}>
            <input type="number" min="1" max="200" value={form.slots} onChange={e => set('slots', Number(e.target.value))} className={ic(errors.slots)} />
          </FieldRow>
        </div>
        <div className="flex gap-3 pt-2 border-t border-gray-100">
          <BtnPrimary onClick={handleSave}>{course ? 'Save Changes' : 'Add Course'}</BtnPrimary>
          <BtnSecondary onClick={onClose}>Cancel</BtnSecondary>
        </div>
      </div>
    </Modal>
  )
}

// ── School Announcements ──────────────────────────────────────────────────
function SchoolAnnouncementsView({ announcements, students, onSave, onDelete }: {
  announcements: SchoolAnnouncement[]; students: Student[]
  onSave: (announcement: SchoolAnnouncement) => void; onDelete: (id: string) => void
}) {
  const [composerOpen, setComposerOpen] = useState(false)
  const [editing, setEditing] = useState<SchoolAnnouncement | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<SchoolAnnouncement | null>(null)

  function openComposer(announcement?: SchoolAnnouncement) {
    setEditing(announcement ?? null)
    setComposerOpen(true)
  }

  return (
    <div>
      <SectionHeader title="School Announcements" subtitle="Publish school-wide notices and program updates."
        action={<BtnPrimary onClick={() => openComposer()}><span>{Ic.plus}</span>New Announcement</BtnPrimary>} />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {announcements.map(announcement => {
          const audienceStudents = announcement.audience.type === 'all'
            ? students
            : students.filter(student => student.program === announcement.audience.program)
          const acknowledged = Math.min(announcement.reactions.acknowledge.count, audienceStudents.length)
          const audienceLabel = announcement.audience.type === 'all' ? 'All students' : announcement.audience.program
          return (
            <article key={announcement.id} className="lift-card bg-white rounded-2xl border border-gray-100 shadow-sm p-5 hover:shadow-md transition-shadow">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-gray-400">{announcement.date}</span>
                    {announcement.priority && <span className="px-2.5 py-1 rounded-full border text-[10px] font-bold uppercase tracking-wide bg-red-50 text-red-700 border-red-200">Important</span>}
                  </div>
                  <h3 className="font-semibold text-gray-900 mt-3 text-sm leading-snug">{announcement.title}</h3>
                </div>
                <div className="flex gap-1.5 shrink-0">
                  <button onClick={() => openComposer(announcement)} aria-label={`Edit ${announcement.title}`} className="w-7 h-7 flex items-center justify-center bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-lg transition-colors">{Ic.edit}</button>
                  <button onClick={() => setConfirmDelete(announcement)} aria-label={`Delete ${announcement.title}`} className="w-7 h-7 flex items-center justify-center bg-red-50 hover:bg-red-100 text-red-500 rounded-lg transition-colors">{Ic.trash}</button>
                </div>
              </div>
              <p className="text-xs text-gray-500 leading-relaxed mt-3 line-clamp-3">{announcement.body}</p>
              <div className="flex items-center justify-between gap-3 mt-5 pt-4 border-t border-gray-100 text-xs">
                <span className="font-medium text-[#005a00]">{audienceLabel}</span>
                <span className="text-gray-400 tabular-nums">{acknowledged} of {audienceStudents.length} students</span>
              </div>
            </article>
          )
        })}
        {announcements.length === 0 && (
          <EmptyState className="md:col-span-2" icon={Ic.announcements} title="No published announcements" message="Create an announcement to notify students." />
        )}
      </div>

      {composerOpen && <AnnouncementFormModal announcement={editing}
        onClose={() => { setComposerOpen(false); setEditing(null) }}
        onSave={announcement => { onSave(announcement); setComposerOpen(false); setEditing(null) }} />}

      {confirmDelete && (
        <Modal title="Delete Announcement?" onClose={() => setConfirmDelete(null)} size="sm">
          <div className="space-y-4">
            <div className="p-4 bg-red-50 border border-red-100 rounded-xl flex items-start gap-2.5">
              <span className="text-red-400 shrink-0 mt-0.5">{Ic.warn}</span>
              <p className="text-sm text-gray-700">Delete <strong>{confirmDelete.title}</strong>? Students will no longer see this announcement.</p>
            </div>
            <div className="flex gap-3">
              <button onClick={() => { onDelete(confirmDelete.id); setConfirmDelete(null) }} className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white text-sm font-semibold rounded-xl transition-colors">Delete</button>
              <BtnSecondary onClick={() => setConfirmDelete(null)}>Cancel</BtnSecondary>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

function AnnouncementFormModal({ announcement, onSave, onClose }: {
  announcement: SchoolAnnouncement | null
  onSave: (announcement: SchoolAnnouncement) => void; onClose: () => void
}) {
  const [title, setTitle] = useState(announcement?.title ?? '')
  const [body, setBody] = useState(announcement?.body ?? '')
  const [audienceType, setAudienceType] = useState<'all' | 'program'>(announcement?.audience.type ?? 'all')
  const [program, setProgram] = useState(announcement?.audience.program ?? PROGRAMS[0])
  const [important, setImportant] = useState(Boolean(announcement?.priority))
  const [errors, setErrors] = useState<{ title?: string; body?: string }>({})
  const inputClass = (error?: string) => `w-full px-3.5 py-2.5 text-sm border rounded-xl transition-colors ${error ? 'border-red-300 bg-red-50' : 'border-gray-200 hover:border-[#008000]'}`

  function publish() {
    const nextErrors = { title: title.trim() ? undefined : 'Required', body: body.trim() ? undefined : 'Required' }
    setErrors(nextErrors)
    if (nextErrors.title || nextErrors.body) return
    onSave({
      id: announcement?.id ?? `school-${Date.now()}`,
      title: title.trim(),
      body: body.trim(),
      date: announcement?.date ?? new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
      audience: audienceType === 'all' ? { type: 'all' } : { type: 'program', program },
      priority: important ? 'red' : undefined,
      reactions: announcement?.reactions ?? {
        acknowledge: { count: 0, userIds: [] },
        like: { count: 0, userIds: [] },
        love: { count: 0, userIds: [] },
      },
    })
  }

  return (
    <Modal title={announcement ? 'Edit Announcement' : 'New Announcement'} onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Title</label>
          <input value={title} onChange={event => { setTitle(event.target.value); setErrors(current => ({ ...current, title: undefined })) }} className={inputClass(errors.title)} placeholder="Announcement title" />
          {errors.title && <p className="text-xs text-red-500 mt-1">{errors.title}</p>}
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Body</label>
          <textarea value={body} onChange={event => { setBody(event.target.value); setErrors(current => ({ ...current, body: undefined })) }} rows={5} className={`${inputClass(errors.body)} resize-none`} placeholder="Write the announcement details…" />
          {errors.body && <p className="text-xs text-red-500 mt-1">{errors.body}</p>}
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Audience</label>
          <select value={audienceType} onChange={event => setAudienceType(event.target.value as 'all' | 'program')} className={inputClass()}>
            <option value="all">All students</option><option value="program">By program</option>
          </select>
        </div>
        {audienceType === 'program' && (
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Program</label>
            <select value={program} onChange={event => setProgram(event.target.value)} className={inputClass()}>
              {PROGRAMS.map(item => <option key={item}>{item}</option>)}
            </select>
          </div>
        )}
        <div className="flex items-center justify-between gap-4 p-4 bg-gray-50 border border-gray-100 rounded-xl">
          <div><p className="text-sm font-semibold text-gray-700">Mark as Important</p><p className="text-xs text-gray-400 mt-0.5">Display an Important label for students.</p></div>
          <button type="button" role="switch" aria-checked={important} onClick={() => setImportant(value => !value)} className={`relative w-11 h-6 rounded-full transition-colors ${important ? 'bg-[#008000]' : 'bg-gray-300'}`}>
            <span className={`absolute left-1 top-1 w-4 h-4 rounded-full bg-white shadow transition-transform ${important ? 'translate-x-5' : ''}`} />
          </button>
        </div>
        <div className="flex gap-3 pt-2 border-t border-gray-100">
          <BtnPrimary onClick={publish}>{announcement ? 'Save Changes' : 'Publish'}</BtnPrimary>
          <BtnSecondary onClick={onClose}>Cancel</BtnSecondary>
        </div>
      </div>
    </Modal>
  )
}

// ── Documents Upload ──────────────────────────────────────────────────────
const MAX_FILE_SIZE = 10 * 1024 * 1024 // 10 MB
const ALLOWED_TYPES = ['application/pdf','image/jpeg','image/jpg','image/png','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document']

const REQUIRED_DOCS: { key: DocKey; label: string; description: string; required: boolean }[] = [
  { key: 'psa',              label: 'PSA Birth Certificate',      description: 'Philippine Statistics Authority certified birth certificate',     required: true },
  { key: 'form137',          label: 'Form 137',                   description: 'Official school records / academic transcript from previous school', required: true },
  { key: 'goodMoral',        label: 'Certificate of Good Moral',  description: 'Issued by previous school principal or guidance officer',          required: true },
  { key: 'diploma',          label: 'High School Diploma / TOR',  description: 'Certified true copy of diploma or transcript of records',          required: true },
  { key: 'birthCertificate', label: 'NSO / Live Birth Certificate', description: 'Authenticated copy from local civil registry',                  required: false },
  { key: 'idPhoto',          label: 'ID Photo (2×2)',              description: 'Recent 2×2 colored photo, white background, school uniform',      required: false },
]

const TOTAL_REQUIRED = REQUIRED_DOCS.filter(d => d.required).length

const REQUIRED_REVIEW_DOCS = REQUIRED_DOCS.filter((doc): doc is typeof doc & { key: RequiredDocKey } => doc.required)

function sampleDocument(label: string, color: string): UploadedFile {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="620" viewBox="0 0 900 620"><rect width="900" height="620" fill="#f8faf8"/><rect x="70" y="55" width="760" height="510" rx="10" fill="white" stroke="${color}" stroke-width="5"/><circle cx="450" cy="155" r="42" fill="${color}" opacity=".16"/><path d="M425 155h50M450 130v50" stroke="${color}" stroke-width="8" stroke-linecap="round"/><text x="450" y="250" text-anchor="middle" font-family="Arial,sans-serif" font-size="34" font-weight="700" fill="#1f2937">${label}</text><text x="450" y="300" text-anchor="middle" font-family="Arial,sans-serif" font-size="20" fill="#6b7280">Marco Villanueva · 2026-00001</text><path d="M180 355h540M180 395h540M180 435h420" stroke="#d1d5db" stroke-width="12" stroke-linecap="round"/><text x="450" y="520" text-anchor="middle" font-family="Arial,sans-serif" font-size="18" fill="${color}">CMDI enrollment requirement</text></svg>`
  return {
    id: `sample-${label.toLowerCase().replace(/\W+/g, '-')}`,
    name: `${label}.jpg`,
    size: 428000,
    type: 'image/svg+xml',
    dataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    uploadedAt: 'August 10, 2026, 9:30 AM',
  }
}

const INITIAL_STUDENT_DOCS: StudentDocuments[] = [{
  studentId: '2026-00001',
  psa: sampleDocument('PSA Birth Certificate', '#008000'),
  form137: sampleDocument('Form 137', '#008000'),
  goodMoral: sampleDocument('Good Moral Certificate', '#d97706'),
  diploma: sampleDocument('Senior High School Diploma', '#dc2626'),
  birthCertificate: null,
  idPhoto: null,
  others: [],
}]

const INITIAL_DOCUMENT_VERIFICATIONS: StudentDocumentVerification[] = [{
  studentId: '2026-00001',
  requirements: {
    psa: { status: 'verified' },
    form137: { status: 'verified' },
    goodMoral: { status: 'pending' },
    diploma: { status: 'rejected', remark: 'Photo is blurry' },
  },
  cleared: false,
}]

function DropZone({ label, description, required, file, onUpload, onRemove, onPreview, onError }: {
  label: string; description: string; required: boolean
  file: UploadedFile | null
  onUpload: (f: UploadedFile) => void
  onRemove: () => void
  onPreview: (f: UploadedFile) => void
  onError: (msg: string) => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  function readFile(raw: File) {
    if (raw.size > MAX_FILE_SIZE) { onError(`File too large (${formatBytes(raw.size)}). Max is 10 MB.`); return }
    if (!ALLOWED_TYPES.includes(raw.type)) { onError(`File type not allowed. Use PDF, JPG, PNG, or DOC.`); return }
    const reader = new FileReader()
    reader.onload = () => onUpload({ id: Math.random().toString(36).slice(2), name: raw.name, size: raw.size, type: raw.type, dataUrl: reader.result as string, uploadedAt: new Date().toLocaleString() })
    reader.readAsDataURL(raw)
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault(); setDragging(false)
    const f = e.dataTransfer.files[0]; if (f) readFile(f)
  }

  return (
    <div className={`rounded-2xl border-2 transition-all ${file ? 'border-[#008000] bg-green-50/40' : dragging ? 'border-[#008000] bg-green-50' : 'border-dashed border-gray-200 bg-white hover:border-[#008000]/50 hover:bg-green-50/20'}`}>
      <input ref={ref} type="file" className="hidden" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
        onChange={e => { const f = e.target.files?.[0]; if (f) readFile(f); e.target.value = '' }} />
      {file ? (
        <div className="p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#005a00]/10 flex items-center justify-center text-[#005a00] shrink-0">
            {file.type.startsWith('image/') ? Ic.image : Ic.pdf}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-gray-800 truncate">{file.name}</p>
            <p className="text-xs text-gray-400">{formatBytes(file.size)} · {file.uploadedAt}</p>
          </div>
          <div className="flex gap-1.5 shrink-0">
            <button onClick={() => onPreview(file)} className="text-xs px-2.5 py-1.5 bg-[#005a00]/8 hover:bg-[#005a00]/15 text-[#005a00] rounded-lg font-medium transition-colors">View</button>
            <button onClick={onRemove} className="text-xs px-2.5 py-1.5 bg-red-50 hover:bg-red-100 text-red-500 rounded-lg font-medium transition-colors">Remove</button>
          </div>
        </div>
      ) : (
        <div className="p-5 flex flex-col items-center text-center cursor-pointer"
          onDragOver={e => { e.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          onClick={() => ref.current?.click()}>
          <div className="w-10 h-10 rounded-xl bg-gray-100 flex items-center justify-center text-gray-400 mb-3">{Ic.upload}</div>
          <p className="text-sm font-semibold text-gray-700">{label}{required && <span className="text-red-400 ml-1">*</span>}</p>
          <p className="text-xs text-gray-400 mt-1 max-w-[18ch]">{description}</p>
          <p className="text-xs text-[#008000] font-medium mt-3">Click or drag to upload</p>
          <p className="text-xs text-gray-300 mt-0.5">PDF, JPG, PNG up to 10 MB</p>
        </div>
      )}
    </div>
  )
}

function DocumentsUpload({ students, studentDocs, documentVerifications, onSaveDocs, onSaveVerifications, showToast }: {
  students: Student[]; studentDocs: StudentDocuments[]
  documentVerifications: StudentDocumentVerification[]
  onSaveDocs: React.Dispatch<React.SetStateAction<StudentDocuments[]>>
  onSaveVerifications: React.Dispatch<React.SetStateAction<StudentDocumentVerification[]>>
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void
}) {
  const [selectedId, setSelectedId] = useState('')
  const [search, setSearch] = useState('')
  const [preview, setPreview] = useState<UploadedFile | null>(null)
  const [otherDragging, setOtherDragging] = useState(false)
  const [docView, setDocView] = useState<'upload' | 'overview' | 'review'>('review')
  const [reviewStudentId, setReviewStudentId] = useState<string | null>(null)
  const [rejectingKey, setRejectingKey] = useState<RequiredDocKey | null>(null)
  const [rejectRemark, setRejectRemark] = useState('')
  const otherRef = useRef<HTMLInputElement>(null)

  const student = students.find(s => s.id === selectedId)
  const docs: StudentDocuments = studentDocs.find(d => d.studentId === selectedId) ?? {
    studentId: selectedId, psa: null, form137: null, goodMoral: null,
    diploma: null, birthCertificate: null, idPhoto: null, others: []
  }

  function updateDocs(updated: StudentDocuments) {
    onSaveDocs(prev => {
      const exists = prev.find(d => d.studentId === selectedId)
      return exists ? prev.map(d => d.studentId === selectedId ? updated : d) : [...prev, updated]
    })
  }

  function setDoc(key: DocKey, file: UploadedFile | null) {
    updateDocs({ ...docs, [key]: file })
    if (REQUIRED_REVIEW_DOCS.some(item => item.key === key)) resetReview(key as RequiredDocKey)
    if (file) showToast(`${file.name} uploaded`)
  }

  function getVerification(studentId: string): StudentDocumentVerification {
    return documentVerifications.find(item => item.studentId === studentId) ?? {
      studentId,
      requirements: {
        psa: { status: 'pending' },
        form137: { status: 'pending' },
        goodMoral: { status: 'pending' },
        diploma: { status: 'pending' },
      },
      cleared: false,
    }
  }

  function saveVerification(updated: StudentDocumentVerification) {
    onSaveVerifications(current => current.some(item => item.studentId === updated.studentId)
      ? current.map(item => item.studentId === updated.studentId ? updated : item)
      : [...current, updated])
  }

  function resetReview(key: RequiredDocKey) {
    if (!selectedId) return
    const verification = getVerification(selectedId)
    saveVerification({
      ...verification,
      requirements: { ...verification.requirements, [key]: { status: 'pending' } },
      cleared: false,
    })
  }

  function updateReview(studentId: string, key: RequiredDocKey, review: DocumentReview) {
    const verification = getVerification(studentId)
    saveVerification({
      ...verification,
      requirements: { ...verification.requirements, [key]: review },
      cleared: false,
    })
    setRejectingKey(null)
    setRejectRemark('')
    showToast(review.status === 'verified' ? 'Document verified successfully' : 'Document rejected and student notified')
  }

  function markCleared(studentId: string) {
    const verification = getVerification(studentId)
    saveVerification({ ...verification, cleared: true })
    showToast('Student marked as cleared')
  }

  function addOther(raw: File) {
    if (raw.size > MAX_FILE_SIZE) { showToast(`File too large (max 10 MB)`, 'error'); return }
    if (!ALLOWED_TYPES.includes(raw.type)) { showToast(`File type not allowed. Use PDF, JPG, PNG, or DOC.`, 'error'); return }
    const reader = new FileReader()
    reader.onload = () => {
      const file: UploadedFile = { id: Math.random().toString(36).slice(2), name: raw.name, size: raw.size, type: raw.type, dataUrl: reader.result as string, uploadedAt: new Date().toLocaleString() }
      updateDocs({ ...docs, others: [...docs.others, file] })
      showToast(`${raw.name} uploaded`)
    }
    reader.readAsDataURL(raw)
  }

  const completedRequired = REQUIRED_DOCS.filter(d => d.required && docs[d.key]).length
  const allComplete = completedRequired === TOTAL_REQUIRED

  const filteredStudents = students.filter(s => `${s.firstName} ${s.lastName} ${s.id}`.toLowerCase().includes(search.toLowerCase()))
  const reviewStudent = students.find(item => item.id === reviewStudentId)
  const reviewDocs = studentDocs.find(item => item.studentId === reviewStudentId)
  const reviewVerification = reviewStudentId ? getVerification(reviewStudentId) : null
  const allReviewedAndVerified = Boolean(reviewDocs && reviewVerification && REQUIRED_REVIEW_DOCS.every(item =>
    reviewDocs[item.key] && reviewVerification.requirements[item.key].status === 'verified'
  ))

  return (
    <div>
      <div className="flex items-start justify-between mb-7">
        <div>
          <h2 className="text-[1.65rem] font-bold text-gray-900" style={{ fontFamily: 'DM Serif Display, serif' }}>Document Submission</h2>
          <p className="text-sm text-gray-400 mt-1">Upload required enrollment documents for each student.</p>
        </div>
        <div className="flex gap-1 bg-gray-100 rounded-xl p-1 mt-1">
          <button onClick={() => setDocView('upload')} className={`text-xs px-3 py-1.5 rounded-lg font-semibold transition-colors ${docView === 'upload' ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>Upload</button>
          <button onClick={() => setDocView('overview')} className={`text-xs px-3 py-1.5 rounded-lg font-semibold transition-colors ${docView === 'overview' ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>Overview</button>
          <button onClick={() => setDocView('review')} className={`text-xs px-3 py-1.5 rounded-lg font-semibold transition-colors ${docView === 'review' ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>Review</button>
        </div>
      </div>

      {docView === 'review' && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-50">
            <h3 className="font-semibold text-gray-800 text-sm uppercase tracking-wide">Requirements Review</h3>
            <p className="text-xs text-gray-400 mt-1">Select a student to inspect, verify, or reject submitted documents.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-gray-50 text-[10px] text-gray-400 uppercase tracking-wider">
                  <th className="px-5 py-3 font-semibold min-w-56">Student</th>
                  {REQUIRED_REVIEW_DOCS.map(item => <th key={item.key} className="px-3 py-3 font-semibold min-w-36">{item.label}</th>)}
                  <th className="px-5 py-3 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {students.map(s => {
                  const studentDocuments = studentDocs.find(item => item.studentId === s.id)
                  const verification = documentVerifications.find(item => item.studentId === s.id)
                  return (
                    <tr key={s.id} className="hover:bg-green-50/30 transition-colors">
                      <td className="px-5 py-4">
                        <button onClick={() => setReviewStudentId(s.id)} className="flex items-center gap-3 text-left">
                          <Initials name={`${s.firstName} ${s.lastName}`} size="sm" />
                          <span><span className="block text-sm font-semibold text-gray-800">{s.firstName} {s.lastName}</span><span className="block text-xs text-gray-400 font-mono mt-0.5">{s.id} · {s.program}</span></span>
                        </button>
                      </td>
                      {REQUIRED_REVIEW_DOCS.map(item => (
                        <td key={item.key} className="px-3 py-4">
                          <DocumentStatusPill status={studentDocuments?.[item.key] ? (verification?.requirements[item.key]?.status ?? 'pending') : undefined} />
                        </td>
                      ))}
                      <td className="px-5 py-4 text-right">
                        <button onClick={() => setReviewStudentId(s.id)} className="text-xs px-3 py-2 bg-[#005a00]/8 hover:bg-[#005a00]/15 text-[#005a00] rounded-lg font-semibold transition-colors">Review</button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {docView === 'overview' && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-50">
            <h3 className="font-semibold text-gray-800 text-sm uppercase tracking-wide">All Students — Document Completion</h3>
          </div>
          <div className="divide-y divide-gray-50">
            {students.map(s => {
              const d = studentDocs.find(x => x.studentId === s.id)
              const filled = d ? REQUIRED_DOCS.filter(r => r.required && d[r.key]).length : 0
              const complete = filled === TOTAL_REQUIRED
              return (
                <div key={s.id} className="px-5 py-3.5 flex items-center gap-3 hover:bg-gray-50/60 transition-colors">
                  <Initials name={`${s.firstName} ${s.lastName}`} size="sm" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-gray-900 truncate">{s.firstName} {s.lastName}</div>
                    <div className="text-xs text-gray-400 font-mono mt-0.5">{s.id} · {s.program}</div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="w-24 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${(filled / TOTAL_REQUIRED) * 100}%`, backgroundColor: complete ? '#008000' : filled > 0 ? '#f59e0b' : '#e5e7eb' }} />
                    </div>
                    <span className={`text-xs font-semibold tabular-nums w-10 text-right ${complete ? 'text-emerald-600' : filled > 0 ? 'text-amber-500' : 'text-gray-400'}`}>{filled}/{TOTAL_REQUIRED}</span>
                    <button onClick={() => { setSelectedId(s.id); setDocView('upload') }}
                      className="text-xs px-2.5 py-1.5 bg-[#005a00]/8 hover:bg-[#005a00]/15 text-[#005a00] rounded-lg font-medium transition-colors">
                      {complete ? 'View' : 'Upload'}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {docView === 'upload' && (
        <>
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-5">
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">Select Student</label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400">{Ic.search}</span>
              <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name or student ID…"
                className="w-full pl-10 pr-4 py-2.5 text-sm border border-gray-200 rounded-xl hover:border-[#008000] bg-gray-50" />
            </div>
            {search && (
              <div className="mt-2 border border-gray-100 rounded-xl overflow-hidden divide-y divide-gray-50 max-h-52 overflow-y-auto shadow-sm">
                {filteredStudents.length === 0 && <div className="px-4 py-3 text-sm text-gray-400">No students found</div>}
                {filteredStudents.map(s => {
                  const d = studentDocs.find(x => x.studentId === s.id)
                  const filled = d ? REQUIRED_DOCS.filter(r => r.required && d[r.key]).length : 0
                  return (
                    <button key={s.id} onClick={() => { setSelectedId(s.id); setSearch('') }}
                      className="w-full text-left px-4 py-3 hover:bg-green-50/60 transition-colors flex items-center gap-3">
                      <Initials name={`${s.firstName} ${s.lastName}`} size="sm" />
                      <div className="flex-1 min-w-0">
                        <span className="text-sm font-medium text-gray-800">{s.firstName} {s.lastName}</span>
                        <span className="text-xs text-gray-400 font-mono ml-2">{s.id}</span>
                      </div>
                      <span className={`text-xs font-medium px-2.5 py-1 rounded-full border ${filled === TOTAL_REQUIRED ? 'bg-green-50 text-green-700 border-green-200' : filled > 0 ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-gray-50 text-gray-500 border-gray-200'}`}>
                        {filled}/{TOTAL_REQUIRED}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {student && (
            <>
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-5">
                <div className="flex items-center gap-4 flex-wrap">
                  <Initials name={`${student.firstName} ${student.lastName}`} />
                  <div className="flex-1">
                    <p className="font-semibold text-gray-900">{student.firstName} {student.lastName}</p>
                    <p className="text-xs text-gray-400 font-mono mt-0.5">{student.id} · {student.program} · Year {student.yearLevel}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-gray-400 mb-1.5">Required docs: <span className={`font-bold ${allComplete ? 'text-[#008000]' : 'text-amber-500'}`}>{completedRequired}/{TOTAL_REQUIRED}</span></p>
                    <div className="w-44 h-2 bg-gray-100 rounded-full overflow-hidden">
                      <div className="h-full rounded-full transition-all" style={{ width: `${(completedRequired / TOTAL_REQUIRED) * 100}%`, backgroundColor: allComplete ? '#008000' : '#f59e0b' }} />
                    </div>
                  </div>
                </div>
                {allComplete && (
                  <div className="mt-4 px-4 py-3 bg-green-50 border border-green-200 rounded-xl flex items-center gap-2.5 text-sm text-[#004d00] font-medium">
                    <span className="text-green-500">{Ic.check}</span> All required documents submitted. Student is cleared for enrollment.
                  </div>
                )}
              </div>

              <div className="mb-6">
                <div className="flex items-center gap-2 mb-3">
                  <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Required Documents</h3>
                  <span className="text-red-400 text-xs">*</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {REQUIRED_DOCS.filter(d => d.required).map(d => (
                    <DropZone key={d.key} label={d.label} description={d.description} required={d.required}
                      file={docs[d.key]}
                      onUpload={f => setDoc(d.key, f)}
                      onRemove={() => { setDoc(d.key, null); showToast('File removed', 'info') }}
                      onPreview={setPreview}
                      onError={msg => showToast(msg, 'error')}
                    />
                  ))}
                </div>
              </div>

              <div className="mb-6">
                <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Supporting Documents <span className="text-gray-300 font-normal normal-case">(optional)</span></h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {REQUIRED_DOCS.filter(d => !d.required).map(d => (
                    <DropZone key={d.key} label={d.label} description={d.description} required={d.required}
                      file={docs[d.key]}
                      onUpload={f => setDoc(d.key, f)}
                      onRemove={() => { setDoc(d.key, null); showToast('File removed', 'info') }}
                      onPreview={setPreview}
                      onError={msg => showToast(msg, 'error')}
                    />
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Additional Files</h3>
                <div className={`rounded-2xl border-2 border-dashed transition-all p-7 text-center cursor-pointer ${otherDragging ? 'border-[#008000] bg-green-50' : 'border-gray-200 bg-white hover:border-[#008000]/50 hover:bg-green-50/20'}`}
                  onDragOver={e => { e.preventDefault(); setOtherDragging(true) }}
                  onDragLeave={() => setOtherDragging(false)}
                  onDrop={e => { e.preventDefault(); setOtherDragging(false); Array.from(e.dataTransfer.files).forEach(addOther) }}
                  onClick={() => otherRef.current?.click()}>
                  <input ref={otherRef} type="file" multiple className="hidden" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
                    onChange={e => { Array.from(e.target.files ?? []).forEach(addOther); e.target.value = '' }} />
                  <div className="flex justify-center text-gray-300 mb-2">{Ic.folder}</div>
                  <p className="text-sm font-semibold text-gray-600">Drag & drop any additional files</p>
                  <p className="text-xs text-gray-400 mt-1">Barangay clearance, certifications, etc.</p>
                  <p className="text-xs text-[#008000] font-medium mt-3">Click to browse</p>
                </div>
                {docs.others.length > 0 && (
                  <div className="mt-3 space-y-2">
                    {docs.others.map(f => (
                      <div key={f.id} className="flex items-center gap-3 px-4 py-3 bg-white rounded-xl border border-gray-100 shadow-sm hover:border-[#008000]/20 transition-colors">
                        <div className="text-gray-400 shrink-0">{f.type.startsWith('image/') ? Ic.image : Ic.pdf}</div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-gray-800 truncate">{f.name}</p>
                          <p className="text-xs text-gray-400">{formatBytes(f.size)} · {f.uploadedAt}</p>
                        </div>
                        <div className="flex gap-1.5 shrink-0">
                          <button onClick={() => setPreview(f)} className="text-xs px-2.5 py-1.5 bg-[#005a00]/8 hover:bg-[#005a00]/15 text-[#005a00] rounded-lg font-medium transition-colors">View</button>
                          <button onClick={() => { updateDocs({ ...docs, others: docs.others.filter(x => x.id !== f.id) }); showToast('File removed', 'info') }} className="text-xs px-2.5 py-1.5 bg-red-50 hover:bg-red-100 text-red-500 rounded-lg font-medium transition-colors">Remove</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {!student && !search && (
            <div className="bg-white rounded-2xl border border-dashed border-gray-200 p-14 text-center">
              <div className="text-gray-200 flex justify-center mb-3">{Ic.folder}</div>
              <p className="text-sm text-gray-400">Search for a student above to manage their enrollment documents.</p>
              <button onClick={() => setDocView('overview')} className="text-xs text-[#005a00] hover:underline mt-2 font-medium">View all students' document status →</button>
            </div>
          )}
        </>
      )}

      {reviewStudent && reviewVerification && (
        <Modal title={`Review documents — ${reviewStudent.firstName} ${reviewStudent.lastName}`} onClose={() => { setReviewStudentId(null); setRejectingKey(null); setRejectRemark('') }} size="lg">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div className="flex items-center gap-3">
              <Initials name={`${reviewStudent.firstName} ${reviewStudent.lastName}`} size="sm" />
              <div>
                <p className="text-sm font-semibold text-gray-800">{reviewStudent.id} · {reviewStudent.program}</p>
                <p className="text-xs text-gray-400 mt-0.5">Review all four enrollment requirements</p>
              </div>
            </div>
            {reviewVerification.cleared && <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-green-200 bg-green-50 text-green-700 text-xs font-semibold">{Ic.check} Cleared</span>}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {REQUIRED_REVIEW_DOCS.map(item => {
              const file = reviewDocs?.[item.key]
              const review = file ? reviewVerification.requirements[item.key] : undefined
              const isRejecting = rejectingKey === item.key
              return (
                <div key={item.key} className="rounded-2xl border border-gray-100 overflow-hidden bg-white shadow-sm">
                  {file ? (
                    <button onClick={() => setPreview(file)} className="block w-full h-40 bg-gray-100 relative group" aria-label={`Zoom ${item.label}`}>
                      <img src={file.dataUrl} alt={item.label} className="w-full h-full object-cover" />
                      <span className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                        <span className="opacity-0 group-hover:opacity-100 px-3 py-1.5 rounded-lg bg-white text-gray-700 text-xs font-semibold shadow">Click to zoom</span>
                      </span>
                    </button>
                  ) : (
                    <div className="h-40 bg-gray-50 flex flex-col items-center justify-center text-gray-300">
                      {Ic.image}<span className="text-xs mt-2">Not submitted</span>
                    </div>
                  )}
                  <div className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-semibold text-gray-800">{item.label}</h4>
                        <p className="text-[11px] text-gray-400 mt-1">{file ? `Submitted ${file.uploadedAt}` : 'Awaiting student upload'}</p>
                      </div>
                      <DocumentStatusPill status={review?.status} />
                    </div>
                    {review?.status === 'rejected' && review.remark && (
                      <div className="mt-3 px-3 py-2.5 rounded-xl border border-red-100 bg-red-50 text-xs text-red-700">{review.remark}</div>
                    )}
                    {file && (
                      <>
                        <div className="flex gap-2 mt-4">
                          <button onClick={() => updateReview(reviewStudent.id, item.key, { status: 'verified' })}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-[#008000] hover:bg-[#006d00] text-white text-xs font-semibold">
                            {Ic.check} Verify
                          </button>
                          <button onClick={() => { setRejectingKey(item.key); setRejectRemark(review?.remark ?? '') }}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 text-xs font-semibold">
                            {Ic.x} Reject
                          </button>
                        </div>
                        {isRejecting && (
                          <div className="mt-3 p-3 rounded-xl border border-red-100 bg-red-50/50">
                            <label className="block text-[10px] font-semibold uppercase tracking-wider text-red-500 mb-1.5">Rejection remark</label>
                            <textarea value={rejectRemark} onChange={event => setRejectRemark(event.target.value)} rows={2} autoFocus
                              placeholder="Explain what needs to be corrected…"
                              className="w-full px-3 py-2 text-xs border border-red-200 rounded-lg bg-white resize-none" />
                            <div className="flex justify-end gap-2 mt-2">
                              <button onClick={() => { setRejectingKey(null); setRejectRemark('') }} className="px-3 py-1.5 rounded-lg text-xs font-semibold text-gray-500 hover:bg-gray-100">Cancel</button>
                              <button disabled={!rejectRemark.trim()} onClick={() => updateReview(reviewStudent.id, item.key, { status: 'rejected', remark: rejectRemark.trim() })}
                                className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white text-xs font-semibold">Confirm rejection</button>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
          {allReviewedAndVerified && (
            <div className="mt-5 pt-5 border-t border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-gray-800">All requirements verified</p>
                <p className="text-xs text-gray-400 mt-0.5">The student is ready to be cleared for enrollment.</p>
              </div>
              <BtnPrimary onClick={() => markCleared(reviewStudent.id)} disabled={reviewVerification.cleared}>
                {Ic.check} {reviewVerification.cleared ? 'Student cleared' : 'Mark as cleared'}
              </BtnPrimary>
            </div>
          )}
        </Modal>
      )}

      {/* File preview modal */}
      {preview && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setPreview(null)}>
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <div>
                <p className="font-semibold text-gray-900 text-sm truncate">{preview.name}</p>
                <p className="text-xs text-gray-400">{formatBytes(preview.size)}</p>
              </div>
              <button onClick={() => setPreview(null)} className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-all">{Ic.close}</button>
            </div>
            <div className="overflow-auto max-h-[75vh] flex items-center justify-center bg-gray-50 p-4">
              {preview.type.startsWith('image/') ? (
                <img src={preview.dataUrl} alt={preview.name} className="max-w-full max-h-full rounded-xl shadow" />
              ) : preview.type === 'application/pdf' ? (
                <iframe src={preview.dataUrl} className="w-full h-[65vh] rounded-xl" title={preview.name} />
              ) : (
                <div className="text-center text-gray-400 py-10">
                  <div className="text-gray-200 flex justify-center mb-3">{Ic.file}</div>
                  <p className="text-sm">Preview not available for this file type.</p>
                  <a href={preview.dataUrl} download={preview.name} className="text-xs text-[#008000] underline mt-2 inline-block">Download file</a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Root App ──────────────────────────────────────────────────────────────
const DB_STATUS: Record<DbStudentStatus, Status> = {
  pending: 'Pending', active: 'Active', enrolled: 'Enrolled', dropped: 'Dropped', graduated: 'Graduated',
}

function FullScreenLoader({ label }: { label: string }) {
  return (
    <div className="min-h-screen bg-[#f6f8f6] flex flex-col items-center justify-center gap-4" role="status">
      <CmdiLogo size="lg" className="animate-pulse" />
      <p className="text-sm text-gray-400">{label}</p>
    </div>
  )
}

export default function App() {
  const auth = useAuth()
  const { profile, student: dbStudent, program: dbProgram } = auth
  const session: Session | null = useMemo(() => {
    if (!auth.session || !profile) return null
    return {
      name: `${profile.first_name} ${profile.last_name}`.trim() || profile.email,
      email: profile.email,
      role: profile.role === 'student' ? 'student' : 'faculty_staff',
      dbRole: profile.role,
      userId: profile.id,
      studentId: dbStudent?.student_no,
    }
  }, [auth.session, profile, dbStudent])
  const [tab, setTab] = useState<Tab>('dashboard')
  const [studentFilter, setStudentFilter] = useState<Status | 'All'>('All')
  const [enrollTarget, setEnrollTarget] = useState('')
  const [students, setStudents] = useState<Student[]>(INITIAL_STUDENTS)
  const [courses, setCourses] = useState<Course[]>(INITIAL_COURSES)
  const [studentDocs, setStudentDocs] = useState<StudentDocuments[]>(INITIAL_STUDENT_DOCS)
  const [documentVerifications, setDocumentVerifications] = useState<StudentDocumentVerification[]>(INITIAL_DOCUMENT_VERIFICATIONS)
  const [subjectFeeds, setSubjectFeeds] = useState<Record<string, SubjectFeed>>(createInitialSubjectFeeds)
  const [courseGrades, setCourseGrades] = useState<CourseGradebook>(createInitialGradebook)
  const [gradeReleases, setGradeReleases] = useState<Record<string, boolean>>({
    CS101: true,
    MATH101: true,
    ENG101: true,
  })
  const [schoolAnnouncements, setSchoolAnnouncements] = useState<SchoolAnnouncement[]>(INITIAL_SCHOOL_ANNOUNCEMENTS)
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null)
  const [pageLoading, setPageLoading] = useState(false)
  const transitionTimer = useRef<number | null>(null)

  // Step 2 bridge: the signed-in student comes from Supabase; the other screens still use
  // in-memory data until we connect them in the next steps.
  useEffect(() => {
    if (!profile || profile.role !== 'student' || !dbStudent) return
    const programLabel = dbProgram
      ? (PROGRAMS.includes(dbProgram.code) ? dbProgram.code : PROGRAMS.includes(dbProgram.name) ? dbProgram.name : dbProgram.code)
      : ''
    setStudents(current => {
      const existing = current.find(item => item.id === dbStudent.student_no)
      const real: Student = {
        id: dbStudent.student_no,
        firstName: profile.first_name,
        lastName: profile.last_name,
        email: profile.email,
        phone: profile.phone ?? '',
        program: programLabel,
        yearLevel: dbStudent.year_level,
        status: DB_STATUS[dbStudent.status],
        enrolledCourses: existing?.enrolledCourses ?? [],
        gpa: existing?.gpa ?? 0,
        dateRegistered: dbStudent.created_at.slice(0, 10),
      }
      return existing ? current.map(item => item.id === real.id ? real : item) : [real, ...current]
    })
  }, [profile, dbStudent, dbProgram])

  function signOut() {
    setTab('dashboard')
    auth.signOut()
  }

  function showToast(msg: string, type: 'success' | 'error' | 'info' = 'success') {
    setToast({ msg, type }); setTimeout(() => setToast(null), 3200)
  }

  function navigateTo(t: Tab, filter?: string) {
    if (t === 'admin' && session?.dbRole !== 'super_admin') return
    if (t !== tab) {
      setPageLoading(true)
      if (transitionTimer.current) window.clearTimeout(transitionTimer.current)
      transitionTimer.current = window.setTimeout(() => setPageLoading(false), 180)
    }
    setTab(t)
    if (t === 'students' && filter) setStudentFilter(filter as Status | 'All')
  }

  function handleEnroll(sid: string, code: string) {
    setStudents(prev => prev.map(s =>
      s.id === sid && !s.enrolledCourses.includes(code)
        ? { ...s, enrolledCourses: [...s.enrolledCourses, code], status: 'Enrolled' } : s
    ))
    setCourses(prev => prev.map(c => c.code === code ? { ...c, enrolled: c.enrolled + 1 } : c))
    setCourseGrades(current => ({
      ...current,
      [code]: {
        ...(current[code] ?? {}),
        [sid]: current[code]?.[sid] ?? { prelim: null, midterm: null, final: null },
      },
    }))
    showToast(`Enrolled in ${code} successfully`)
  }

  function handleDrop(sid: string, code: string) {
    setStudents(prev => prev.map(s => {
      if (s.id !== sid) return s
      const nc = s.enrolledCourses.filter(c => c !== code)
      return { ...s, enrolledCourses: nc, status: nc.length > 0 ? 'Enrolled' : 'Active' }
    }))
    setCourses(prev => prev.map(c => c.code === code ? { ...c, enrolled: Math.max(0, c.enrolled - 1) } : c))
    showToast(`Dropped ${code}`, 'info')
  }

  function handleUpdateStatus(id: string, status: Status) {
    setStudents(prev => prev.map(s => s.id === id ? { ...s, status } : s))
    showToast(`Status updated to ${status}`)
  }

  function handleEdit(updated: Student) {
    setStudents(prev => prev.map(s => s.id === updated.id ? updated : s))
    showToast(`${updated.firstName} ${updated.lastName} updated`)
  }

  function handleDelete(id: string) {
    const s = students.find(x => x.id === id)
    if (s) s.enrolledCourses.forEach(code => setCourses(prev => prev.map(c => c.code === code ? { ...c, enrolled: Math.max(0, c.enrolled - 1) } : c)))
    setStudents(prev => prev.filter(x => x.id !== id))
    setStudentDocs(prev => prev.filter(d => d.studentId !== id))
    setDocumentVerifications(prev => prev.filter(item => item.studentId !== id))
    showToast('Student record deleted', 'info')
  }

  function handleAddCourse(c: Course) {
    setCourses(prev => [...prev, c])
    showToast(`${c.code} added`)
  }

  function handleEditCourse(c: Course) {
    setCourses(prev => prev.map(x => x.code === c.code ? c : x))
    showToast(`${c.code} updated`)
  }

  function handleDeleteCourse(code: string) {
    setStudents(prev => prev.map(s => ({ ...s, enrolledCourses: s.enrolledCourses.filter(c => c !== code) })))
    setCourses(prev => prev.filter(c => c.code !== code))
    setCourseGrades(current => {
      const next = { ...current }
      delete next[code]
      return next
    })
    showToast(`Course ${code} deleted`, 'info')
  }

  function handleCreateSubjectPost(courseCode: string, post: SubjectPost, pinned?: SubjectFeed['pinned']) {
    setSubjectFeeds(current => {
      const existing = current[courseCode]
      const fallbackPinned: SubjectFeed['pinned'] = pinned ?? {
        title: post.title,
        description: post.body,
        date: post.date,
      }
      return {
        ...current,
        [courseCode]: {
          pinned: pinned ?? existing?.pinned ?? fallbackPinned,
          posts: [post, ...(existing?.posts ?? [])],
        },
      }
    })
  }

  function handleSaveCourseGrades(courseCode: string, grades: Record<string, StudentCourseGrade>) {
    setCourseGrades(current => ({ ...current, [courseCode]: grades }))
  }

  function handleToggleGradeRelease(courseCode: string, released: boolean) {
    setGradeReleases(current => ({ ...current, [courseCode]: released }))
    showToast(released ? `Grades released for ${courseCode}` : `Grades hidden for ${courseCode}`, 'info')
  }

  function handleToggleReaction(subjectCode: string, postId: string, reaction: ReactionType, userId: string) {
    setSubjectFeeds(current => {
      const feed = current[subjectCode]
      if (!feed) return current
      return {
        ...current,
        [subjectCode]: {
          ...feed,
          posts: feed.posts.map(post => {
            if (post.id !== postId) return post
            const selected = post.reactions[reaction]
            const hasReacted = selected.userIds.includes(userId)
            return {
              ...post,
              reactions: {
                ...post.reactions,
                [reaction]: {
                  count: Math.max(0, selected.count + (hasReacted ? -1 : 1)),
                  userIds: hasReacted
                    ? selected.userIds.filter(id => id !== userId)
                    : [...selected.userIds, userId],
                },
              },
            }
          }),
        },
      }
    })
  }

  function handleToggleSchoolReaction(announcementId: string, reaction: ReactionType, userId: string) {
    setSchoolAnnouncements(current => current.map(announcement => {
      if (announcement.id !== announcementId) return announcement
      const selected = announcement.reactions[reaction]
      const hasReacted = selected.userIds.includes(userId)
      return {
        ...announcement,
        reactions: {
          ...announcement.reactions,
          [reaction]: {
            count: Math.max(0, selected.count + (hasReacted ? -1 : 1)),
            userIds: hasReacted ? selected.userIds.filter(id => id !== userId) : [...selected.userIds, userId],
          },
        },
      }
    }))
  }

  function handleAddSubjectComment(subjectCode: string, postId: string, comment: SubjectComment) {
    setSubjectFeeds(current => {
      const feed = current[subjectCode]
      if (!feed) return current
      return {
        ...current,
        [subjectCode]: {
          ...feed,
          posts: feed.posts.map(post => post.id === postId
            ? { ...post, comments: [...post.comments, comment] }
            : post),
        },
      }
    })
  }

  function handleDeleteSubjectComment(subjectCode: string, postId: string, commentId: string) {
    setSubjectFeeds(current => {
      const feed = current[subjectCode]
      if (!feed) return current
      return {
        ...current,
        [subjectCode]: {
          ...feed,
          posts: feed.posts.map(post => post.id === postId
            ? { ...post, comments: post.comments.filter(comment => comment.id !== commentId) }
            : post),
        },
      }
    })
  }

  const navItems: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'dashboard', label: 'Dashboard',  icon: Ic.dashboard },
    { id: 'enroll',    label: 'Enroll',     icon: Ic.enroll },
    { id: 'students',  label: 'Students',   icon: Ic.students },
    { id: 'courses',   label: 'Courses',    icon: Ic.courses },
    { id: 'documents', label: 'Approvals',  icon: Ic.documents },
    { id: 'announcements', label: 'Announcements', icon: Ic.announcements },
  ]

  const roleNavItems = session?.dbRole === 'teacher' ? navItems.filter(item => item.id !== 'documents') : navItems
  const staffNavItems = session?.dbRole === 'super_admin'
    ? [...roleNavItems, { id: 'admin' as Tab, label: 'Accounts', icon: Ic.admin }]
    : roleNavItems

  // ── Route guards: who sees which portal is decided by the role stored in Supabase ──
  if (auth.loading) return <FullScreenLoader label="Loading your account…" />
  if (!auth.session || !profile || !session) return <AuthScreen />
  if (profile.role === 'student' && !dbStudent) return <StudentOnboarding />
  if (session.role === 'student') {
    const student = students.find(item => item.id === session.studentId)
    if (!student) return <FullScreenLoader label="Opening your student portal…" />
    return (
      <StudentPortal
        session={session}
        student={student}
        students={students}
        courses={courses}
        documents={studentDocs.find(item => item.studentId === student.id)}
        documentVerification={documentVerifications.find(item => item.studentId === student.id)}
        subjectFeeds={subjectFeeds}
        courseGrades={courseGrades}
        gradeReleases={gradeReleases}
        schoolAnnouncements={schoolAnnouncements}
        onSignOut={signOut}
        onEnrollCourse={(studentId, courseCode) => {
          handleEnroll(studentId, courseCode)
        }}
        onSaveDocuments={updated => {
          setStudentDocs(current => {
            const exists = current.some(item => item.studentId === updated.studentId)
            return exists
              ? current.map(item => item.studentId === updated.studentId ? updated : item)
              : [...current, updated]
          })
        }}
        onResetDocumentReview={key => {
          setDocumentVerifications(current => {
            const existing = current.find(item => item.studentId === student.id)
            const fallback: StudentDocumentVerification = {
              studentId: student.id,
              requirements: {
                psa: { status: 'pending' },
                form137: { status: 'pending' },
                goodMoral: { status: 'pending' },
                diploma: { status: 'pending' },
              },
              cleared: false,
            }
            const updated = {
              ...(existing ?? fallback),
              requirements: {
                ...(existing ?? fallback).requirements,
                [key]: { status: 'pending' as const },
              },
              cleared: false,
            }
            return existing
              ? current.map(item => item.studentId === student.id ? updated : item)
              : [...current, updated]
          })
        }}
        onToggleReaction={handleToggleReaction}
        onToggleSchoolReaction={handleToggleSchoolReaction}
        onAddComment={handleAddSubjectComment}
        onDeleteComment={handleDeleteSubjectComment}
      />
    )
  }

  return (
    <div className="min-h-screen bg-[#f6f8f6]">
      {toast && <Toast message={toast.msg} type={toast.type} />}
      <div className="flex min-h-screen">
        {/* Sidebar */}
        <aside className="bg-[#003d00] text-white flex flex-col fixed top-0 left-0 h-full z-30 hidden md:flex" style={{ width: '224px' }}>
          <div className="px-5 py-5 border-b border-white/8 flex items-center gap-3">
            <CmdiLogo size="md" />
            <div>
              <h1 className="text-sm font-bold leading-tight text-white" style={{ fontFamily: 'DM Serif Display, serif' }}>CMDI Portal</h1>
              <p className="text-xs text-green-400 mt-0.5 font-mono">AY 2026–2027</p>
            </div>
          </div>
          <nav className="flex-1 py-3 px-2.5 space-y-0.5">
            {staffNavItems.map(item => (
              <button key={item.id} onClick={() => navigateTo(item.id)}
                className={`w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all flex items-center gap-3 group ${tab === item.id ? 'bg-white text-[#003d00] shadow-sm' : 'text-green-200/80 hover:bg-white/10 hover:text-white'}`}>
                <span className={`transition-transform group-hover:scale-110 ${tab === item.id ? 'text-[#003d00]' : 'text-green-300/70'}`}>{item.icon}</span>
                {item.label}
              </button>
            ))}
          </nav>
          <div className="px-4 py-4 border-t border-white/8">
            <div className="text-xs text-green-500 mb-3 font-mono tabular-nums">{students.length} students · {courses.length} courses</div>
            <div className="flex items-center gap-2 mb-3">
              <Initials name={session.name} size="sm" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white truncate">{session.name}</p>
                <p className="text-[10px] text-green-400">{ROLE_LABELS[session.dbRole]}{profile.department ? ` · ${profile.department}` : ''}</p>
              </div>
            </div>
            <button onClick={signOut}
              className="w-full text-left text-xs text-green-400/70 hover:text-white flex items-center gap-2 transition-colors py-1">
              {Ic.signOut} Sign Out
            </button>
          </div>
        </aside>

        {/* Mobile top nav */}
        <div className="md:hidden fixed top-0 left-0 right-0 z-30 bg-[#003d00] text-white shadow-lg">
          <div className="px-4 py-3 flex items-center gap-3 border-b border-white/10">
            <CmdiLogo size="sm" />
            <h1 className="font-bold text-sm" style={{ fontFamily: 'DM Serif Display, serif' }}>CMDI Portal</h1>
          </div>
          <div className="flex overflow-x-auto px-2 py-2 gap-1 scrollbar-none">
            {staffNavItems.map(item => (
              <button key={item.id} onClick={() => navigateTo(item.id)}
                className={`shrink-0 px-3 py-2 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 ${tab === item.id ? 'bg-white text-[#003d00]' : 'text-green-200/80 hover:bg-white/10'}`}>
                <span className="scale-90">{item.icon}</span>{item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Main */}
        <main className="flex-1 pt-28 md:pt-0 md:ml-56">
          <div className="max-w-5xl mx-auto px-5 md:px-8 py-8">
            {pageLoading ? <PageSkeleton table={tab === 'students' || tab === 'admin' || tab === 'enroll' || tab === 'documents'} /> : (
            <div key={tab} className="page-transition">
            {tab === 'dashboard' && <Dashboard students={students} courses={courses} studentDocs={studentDocs} onNavigate={navigateTo} />}
            {tab === 'admin' && session.dbRole === 'super_admin' && (
              <AccountsAdmin currentUserId={session.userId} currentName={session.name} onNotify={showToast} />
            )}
            {tab === 'enroll'    && <Enrollment students={students} courses={courses} onEnroll={handleEnroll} onDrop={handleDrop} initialStudentId={enrollTarget} />}
            {tab === 'students'  && <StudentList students={students} initialFilter={studentFilter} onUpdateStatus={handleUpdateStatus} onDelete={handleDelete} onEdit={handleEdit} />}
            {tab === 'courses'   && <CoursesView
              courses={courses}
              students={students}
              subjectFeeds={subjectFeeds}
              courseGrades={courseGrades}
              gradeReleases={gradeReleases}
              onAddCourse={handleAddCourse}
              onEditCourse={handleEditCourse}
              onDeleteCourse={handleDeleteCourse}
              onPost={handleCreateSubjectPost}
              onReply={handleAddSubjectComment}
              onSaveGrades={handleSaveCourseGrades}
              onToggleRelease={handleToggleGradeRelease}
              onNotify={message => showToast(message)}
            />}
            {tab === 'documents' && session.dbRole !== 'teacher' && <StaffApprovals myRole={session.dbRole} onNotify={showToast} />}
            {tab === 'announcements' && (
              <SchoolAnnouncementsView announcements={schoolAnnouncements} students={students}
                onSave={announcement => {
                  const isNew = !schoolAnnouncements.some(item => item.id === announcement.id)
                  setSchoolAnnouncements(current => isNew ? [announcement, ...current] : current.map(item => item.id === announcement.id ? announcement : item))
                  showToast(isNew ? 'Announcement published' : 'Announcement updated')
                }}
                onDelete={id => {
                  setSchoolAnnouncements(current => current.filter(item => item.id !== id))
                  showToast('Announcement deleted', 'info')
                }} />
            )}
            </div>
            )}
          </div>
        </main>
      </div>

    </div>
  )
}
