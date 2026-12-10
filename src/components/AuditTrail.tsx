import { useCallback, useEffect, useState } from 'react'
import { Ic } from './ui'
import { supabase, friendlyError } from '../lib/supabase'
import { timeAgo } from '../lib/classes'

interface AuditRow {
  id: number; action: string; target_table: string | null; target_id: string | null
  detail: Record<string, unknown> | null; created_at: string; actor_name: string; actor_role: string | null
}

type Group = 'all' | 'admission' | 'enrollment' | 'announcement' | 'report' | 'clearance' | 'account' | 'section'
const GROUPS: { id: Group; label: string }[] = [
  { id: 'all', label: 'All activity' }, { id: 'admission', label: 'Admission' }, { id: 'enrollment', label: 'Enrollment' },
  { id: 'announcement', label: 'Announcements' }, { id: 'report', label: 'Reports' }, { id: 'clearance', label: 'Clearance' },
  { id: 'account', label: 'Accounts' }, { id: 'section', label: 'Sections' },
]
const PAGE = 15

/** Which database actions belong to each filter. */
function matches(group: Group): string | null {
  switch (group) {
    case 'admission': return 'admission_%'
    case 'enrollment': return 'enrollment_%'
    case 'announcement': return 'announcement_%'
    case 'report': return 'report_%'
    case 'clearance': return 'clearance_%'
    case 'section': return 'section_%'
    default: return null
  }
}

const LABEL: Record<string, string> = {
  admission_approved: 'approved an admission', admission_rejected: 'sent back an admission',
  status_changed: 'changed a student status',
  enrollment_approved: 'approved an enrollment', enrollment_rejected: 'returned an enrollment',
  announcement_published: 'published an announcement', announcement_scheduled: 'scheduled an announcement',
  announcement_edited: 'edited an announcement', announcement_deleted: 'deleted an announcement',
  report_submitted: 'reopened a report', report_under_review: 'started reviewing a report', report_resolved: 'resolved a report',
  report_dismissed: 'dismissed a report', report_edited: 'edited a report',
  clearance_cleared: 'cleared a student', clearance_blocked: 'put a clearance on hold', clearance_pending: 'reset a clearance sign-off',
  role_changed: 'changed a role', account_activated: 'activated an account', account_deactivated: 'deactivated an account',
  section_created: 'created a section', section_updated: 'updated a section', section_deleted: 'deleted a section',
}

function tone(action: string) {
  if (/rejected|deleted|dismissed|blocked|deactivated/.test(action)) return 'bg-red-50 text-red-600'
  if (/approved|cleared|resolved|published|activated|created/.test(action)) return 'bg-green-50 text-[#005a00]'
  if (/scheduled|review|edited|updated|changed/.test(action)) return 'bg-blue-50 text-blue-600'
  return 'bg-gray-100 text-gray-500'
}

/** One short line describing what the action was about, built from the stored detail. */
function summary(r: AuditRow): string {
  const d = r.detail ?? {}
  const s = (k: string) => (typeof d[k] === 'string' && d[k] ? String(d[k]) : '')
  if (r.action === 'role_changed') return `${s('name')}: ${s('from')} → ${s('to')}`.replace(/_/g, ' ')
  if (r.action.startsWith('account_')) return s('name')
  if (r.action.startsWith('clearance_')) return [s('student'), s('office'), s('remark')].filter(Boolean).join(' · ')
  if (r.action.startsWith('section_')) return s('section')
  if (r.action === 'announcement_scheduled' && s('starts_at'))
    return `${s('title')} · goes live ${new Date(s('starts_at')).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })}`
  if (s('title')) return s('title')
  if (s('remark')) return s('remark')
  if (s('status')) return `Status: ${s('status')}`
  return ''
}

/** Staff dashboard: the latest actions recorded in the audit log. */
export function AuditTrail() {
  const [rows, setRows] = useState<AuditRow[]>([])
  const [group, setGroup] = useState<Group>('all')
  const [loading, setLoading] = useState(true)
  const [more, setMore] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async (g: Group, offset: number) => {
    setLoading(true); setError('')
    let q = supabase.from('audit_trail').select('*').order('created_at', { ascending: false }).range(offset, offset + PAGE)
    const like = matches(g)
    if (like) q = q.like('action', like)
    else if (g === 'account') q = q.in('action', ['role_changed', 'account_activated', 'account_deactivated'])
    const { data, error: err } = await q
    setLoading(false)
    if (err) return setError(friendlyError(err))
    const list = (data ?? []) as AuditRow[]
    setMore(list.length > PAGE)
    setRows(cur => (offset === 0 ? list.slice(0, PAGE) : [...cur, ...list.slice(0, PAGE)]))
  }, [])

  useEffect(() => { load(group, 0) }, [group, load])

  return (
    <div className="mt-6 bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold text-gray-800 text-sm uppercase tracking-wide">Activity Log</h3>
          <p className="text-xs text-gray-400 mt-0.5">Who did what in the portal. Entries cannot be edited or deleted.</p>
        </div>
        <div className="flex gap-2">
          <select value={group} onChange={e => setGroup(e.target.value as Group)} aria-label="Filter activity"
            className="px-3 py-2 text-xs border border-gray-200 rounded-xl bg-white">
            {GROUPS.map(g => <option key={g.id} value={g.id}>{g.label}</option>)}
          </select>
          <button onClick={() => load(group, 0)} className="px-3 rounded-xl border border-gray-200 text-xs font-semibold text-gray-500 hover:bg-gray-50">Refresh</button>
        </div>
      </div>
      {error && <div className="m-5 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}{error}</div>}
      <ul className="divide-y divide-gray-50">
        {rows.map(r => (
          <li key={r.id} className="px-5 py-3.5 flex items-start gap-3">
            <span className={`mt-0.5 shrink-0 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide ${tone(r.action)}`}>{r.action.split('_')[0]}</span>
            <div className="flex-1 min-w-0">
              <p className="text-sm text-gray-700">
                <span className="font-semibold text-gray-900">{r.actor_name}</span>
                {r.actor_role && r.actor_role !== 'student' && <span className="text-xs text-gray-400"> ({r.actor_role.replace('_', ' ')})</span>}
                {' '}{LABEL[r.action] ?? r.action.replace(/_/g, ' ')}
              </p>
              {summary(r) && <p className="text-xs text-gray-500 truncate mt-0.5">{summary(r)}</p>}
            </div>
            <time className="text-xs text-gray-400 shrink-0 text-right" dateTime={r.created_at} title={new Date(r.created_at).toLocaleString('en-PH')}>
              {timeAgo(r.created_at)}
              <span className="block text-[10px] text-gray-300">{new Date(r.created_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })}</span>
            </time>
          </li>
        ))}
      </ul>
      {!loading && rows.length === 0 && !error && <p className="px-5 py-8 text-sm text-gray-400 text-center">No activity recorded yet.</p>}
      {loading && <p className="px-5 py-6 text-sm text-gray-400 text-center">Loading activity…</p>}
      {more && !loading && (
        <div className="px-5 py-3 border-t border-gray-50 text-center">
          <button onClick={() => load(group, rows.length)} className="text-xs font-semibold text-[#005a00] hover:underline">Show older activity</button>
        </div>
      )}
    </div>
  )
}
