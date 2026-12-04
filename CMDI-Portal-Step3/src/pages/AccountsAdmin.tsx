import { useCallback, useEffect, useMemo, useState } from 'react'
import { Ic, Initials, SectionHeader, EmptyState, Modal, BtnPrimary, BtnSecondary } from '../components/ui'
import { supabase, friendlyError, ROLE_LABELS, type DbProfile, type DbRole } from '../lib/supabase'

type Filter = 'staff' | 'student' | 'all'

const ROLE_PILL: Record<DbRole, string> = {
  student: 'bg-gray-50 border-gray-200 text-gray-600',
  teacher: 'bg-blue-50 border-blue-100 text-blue-700',
  staff: 'bg-green-50 border-green-100 text-[#005a00]',
  super_admin: 'bg-violet-50 border-violet-100 text-violet-700',
}

/**
 * Super admin only. Every account starts as a student; this page promotes accounts to
 * teacher / staff / super admin and activates or deactivates them. It never creates users.
 */
export function AccountsAdmin({ currentUserId, currentName, onNotify }: {
  currentUserId: string
  currentName: string
  onNotify: (message: string, type?: 'success' | 'error' | 'info') => void
}) {
  const [profiles, setProfiles] = useState<DbProfile[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<Filter>('staff')
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<DbProfile | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const { data, error: err } = await supabase.from('profiles').select('*').order('created_at', { ascending: false })
    if (err) setError(friendlyError(err))
    else setProfiles((data as DbProfile[]) ?? [])
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return profiles.filter(p => {
      if (filter === 'staff' && p.role === 'student') return false
      if (filter === 'student' && p.role !== 'student') return false
      if (!q) return true
      return `${p.first_name} ${p.last_name}`.toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q) ||
        (p.department ?? '').toLowerCase().includes(q)
    })
  }, [profiles, filter, search])

  const counts = {
    active: profiles.filter(p => p.is_active).length,
    staff: profiles.filter(p => p.role !== 'student' && p.is_active).length,
    students: profiles.filter(p => p.role === 'student').length,
  }

  async function toggleActive(p: DbProfile) {
    setBusyId(p.id)
    const { error: err } = await supabase.rpc('admin_set_active', { target: p.id, active: !p.is_active })
    setBusyId(null)
    if (err) return onNotify(friendlyError(err), 'error')
    setProfiles(current => current.map(x => x.id === p.id ? { ...x, is_active: !p.is_active } : x))
    onNotify(`${p.first_name} ${p.last_name} ${p.is_active ? 'deactivated' : 'reactivated'}`, 'info')
  }

  return (
    <div>
      <SectionHeader title="Accounts & Roles" subtitle="Everyone signs up as a student. Promote teachers and staff here." />

      <div className="rounded-2xl bg-[#003d00] text-white p-5 md:p-6 mb-6 overflow-hidden relative">
        <div className="absolute -right-8 -top-16 w-44 h-44 rounded-full border-[28px] border-white/5" />
        <div className="relative flex flex-col md:flex-row md:items-center gap-4">
          <div className="w-11 h-11 rounded-xl bg-white/10 flex items-center justify-center text-green-200 shrink-0">{Ic.admin}</div>
          <div className="flex-1">
            <p className="text-xs text-green-300 uppercase tracking-widest font-semibold">Super admin workspace</p>
            <h3 className="text-lg font-semibold mt-1">Signed in as {currentName}</h3>
            <p className="text-sm text-green-200/70 mt-1">To add a teacher or staff member, ask them to create an account first, then find them here and change their role.</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        {[
          { label: 'Active accounts', value: counts.active, icon: Ic.users, detail: `${profiles.length} total` },
          { label: 'Teachers & staff', value: counts.staff, icon: Ic.lock, detail: 'Can open the staff portal' },
          { label: 'Students', value: counts.students, icon: Ic.students, detail: 'Signed up online' },
        ].map(item => (
          <div key={item.label} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
            <div className="flex items-center justify-between">
              <div className="w-9 h-9 rounded-xl bg-green-50 text-[#005a00] flex items-center justify-center">{item.icon}</div>
              <span className="text-2xl font-bold text-gray-900 tabular-nums">{item.value}</span>
            </div>
            <p className="text-sm font-semibold text-gray-700 mt-3">{item.label}</p>
            <p className="text-xs text-gray-400 mt-0.5">{item.detail}</p>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-gray-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex gap-1 p-1 bg-gray-100 rounded-xl self-start">
            {([['staff', 'Teachers & staff'], ['student', 'Students'], ['all', 'All']] as [Filter, string][]).map(([id, label]) => (
              <button key={id} onClick={() => setFilter(id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${filter === id ? 'bg-white text-[#005a00] shadow-sm' : 'text-gray-400 hover:text-gray-600'}`}>
                {label}
              </button>
            ))}
          </div>
          <div className="flex gap-2 w-full lg:w-auto">
            <div className="relative flex-1 lg:w-72">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">{Ic.search}</span>
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, email, or department"
                className="w-full pl-9 pr-3 py-2.5 text-sm border border-gray-200 rounded-xl bg-gray-50" />
            </div>
            <button onClick={load} title="Reload" className="px-3 rounded-xl border border-gray-200 text-xs font-semibold text-gray-500 hover:bg-gray-50">Reload</button>
          </div>
        </div>

        {error && <div className="m-5 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}{error}</div>}

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-gray-50/80 text-xs uppercase tracking-wider text-gray-400">
                <th className="px-5 py-3 font-semibold">Account</th>
                <th className="px-5 py-3 font-semibold">Department</th>
                <th className="px-5 py-3 font-semibold">Role</th>
                <th className="px-5 py-3 font-semibold">Joined</th>
                <th className="px-5 py-3 font-semibold text-right">Active</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {!loading && filtered.map(p => {
                const isMe = p.id === currentUserId
                const name = `${p.first_name} ${p.last_name}`.trim() || p.email
                return (
                  <tr key={p.id} className="hover:bg-gray-50/60 transition-colors">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3 min-w-56">
                        <Initials name={name} size="sm" />
                        <div>
                          <p className="text-sm font-semibold text-gray-800">{name} {isMe && <span className="text-xs text-[#008000] font-medium">(You)</span>}</p>
                          <p className="text-xs text-gray-400">{p.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-sm text-gray-600">{p.department || <span className="text-gray-300">—</span>}</td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2">
                        <span className={`inline-flex px-2.5 py-1 rounded-full border text-xs font-medium ${ROLE_PILL[p.role]}`}>{ROLE_LABELS[p.role]}</span>
                        {!isMe && (
                          <button onClick={() => setEditing(p)} className="text-gray-400 hover:text-[#005a00] p-1" title="Change role">{Ic.edit}</button>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-4 text-xs text-gray-400 whitespace-nowrap">{new Date(p.created_at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })}</td>
                    <td className="px-5 py-4 text-right">
                      <button onClick={() => toggleActive(p)} disabled={isMe || busyId === p.id}
                        title={isMe ? 'You cannot deactivate your own account' : `${p.is_active ? 'Deactivate' : 'Reactivate'} account`}
                        className={`relative inline-flex w-10 h-6 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${p.is_active ? 'bg-[#008000]' : 'bg-gray-200'}`}>
                        <span className={`absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-transform ${p.is_active ? 'translate-x-5' : 'translate-x-1'}`} />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {loading && <p className="px-5 py-8 text-sm text-gray-400 text-center">Loading accounts…</p>}
          {!loading && filtered.length === 0 && (
            <EmptyState className="m-5" icon={Ic.admin} title="No accounts found"
              message={filter === 'staff' ? 'No teachers or staff yet. Switch to Students to find someone to promote.' : 'Try a different name or email.'} />
          )}
        </div>
      </div>

      {editing && (
        <RoleModal
          profile={editing}
          onClose={() => setEditing(null)}
          onSaved={(role, department) => {
            setProfiles(current => current.map(x => x.id === editing.id ? { ...x, role, department: department ?? x.department } : x))
            onNotify(`${editing.first_name} ${editing.last_name} is now ${ROLE_LABELS[role]}`)
            setEditing(null)
          }}
        />
      )}
    </div>
  )
}

function RoleModal({ profile, onClose, onSaved }: {
  profile: DbProfile
  onClose: () => void
  onSaved: (role: DbRole, department: string | null) => void
}) {
  const [role, setRole] = useState<DbRole>(profile.role)
  const [department, setDepartment] = useState(profile.department ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault(); setError('')
    if (role === 'super_admin' && !window.confirm(`Give ${profile.first_name} full super admin access? They will be able to change everyone's role.`)) return
    setSaving(true)
    const dept = department.trim() || null
    const { error: err } = await supabase.rpc('admin_set_role', { target: profile.id, new_role: role, new_department: dept })
    setSaving(false)
    if (err) return setError(friendlyError(err))
    onSaved(role, dept)
  }

  return (
    <Modal title={`Change role: ${profile.first_name} ${profile.last_name}`} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        {error && <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}{error}</div>}
        <p className="text-xs text-gray-400">{profile.email}</p>
        <div>
          <label htmlFor="role-select" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Role</label>
          <select id="role-select" value={role} onChange={e => setRole(e.target.value as DbRole)}
            className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl bg-white">
            <option value="student">Student</option>
            <option value="teacher">Teacher — posts, grades, group chat for own subjects</option>
            <option value="staff">Staff — registrar, approvals, documents, clearance</option>
            <option value="super_admin">Super Admin — everything, including roles</option>
          </select>
        </div>
        {role !== 'student' && (
          <div>
            <label htmlFor="role-dept" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Department / office</label>
            <input id="role-dept" value={department} onChange={e => setDepartment(e.target.value)} placeholder="e.g. Registrar, IT Department, Guidance"
              className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl bg-white hover:border-[#008000] transition-colors" />
          </div>
        )}
        {profile.role === 'student' && role !== 'student' && (
          <div className="rounded-xl bg-amber-50 border border-amber-100 px-4 py-3 text-xs text-amber-700">
            Only promote people you have confirmed are CMDI teachers or staff.
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <BtnSecondary onClick={onClose}>Cancel</BtnSecondary>
          <BtnPrimary type="submit" disabled={saving || (role === profile.role && (department.trim() || null) === profile.department)}>
            {saving ? 'Saving…' : 'Save role'}
          </BtnPrimary>
        </div>
      </form>
    </Modal>
  )
}
