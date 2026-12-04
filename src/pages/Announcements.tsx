import { useCallback, useEffect, useState } from 'react'
import { Ic, SectionHeader, EmptyState, Modal } from '../components/ui'
import { supabase, friendlyError, type DbProgram } from '../lib/supabase'
import { timeAgo } from '../lib/classes'
import type { SectionRow } from '../lib/enrollment'

interface Announcement { id: string; author_id: string; title: string; body: string; important: boolean; program_id: number | null; created_at: string }

function useAnnouncements() {
  const [items, setItems] = useState<Announcement[]>([])
  const [programs, setPrograms] = useState<DbProgram[]>([])
  const [loading, setLoading] = useState(true)
  const load = useCallback(async () => {
    const [a, p] = await Promise.all([
      supabase.from('announcements').select('*').order('created_at', { ascending: false }).limit(100),
      supabase.from('programs').select('*').order('code'),
    ])
    setItems((a.data ?? []) as Announcement[]); setPrograms((p.data ?? []) as DbProgram[]); setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])
  return { items, programs, loading, load }
}

function Card({ a, programs, actions }: { a: Announcement; programs: DbProgram[]; actions?: React.ReactNode }) {
  return (
    <article className={`bg-white rounded-2xl border shadow-sm p-5 ${a.important ? 'border-red-200' : 'border-gray-100'}`}>
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {a.important && <span className="px-2 py-0.5 rounded-md bg-red-50 border border-red-100 text-[10px] font-bold uppercase text-red-600">Important</span>}
            <span className="px-2 py-0.5 rounded-md bg-gray-50 border border-gray-100 text-[10px] font-semibold text-gray-500">{a.program_id ? programs.find(p => p.id === a.program_id)?.code ?? 'Program' : 'Everyone'}</span>
            <span className="text-xs text-gray-400">{timeAgo(a.created_at)}</span>
          </div>
          <h3 className="text-base font-semibold text-gray-900 mt-2">{a.title}</h3>
          <p className="text-sm text-gray-600 mt-1 whitespace-pre-wrap leading-relaxed">{a.body}</p>
        </div>
        {actions}
      </div>
    </article>
  )
}

/** Staff: publish school-wide or per-program announcements (students get a notification). */
export function StaffAnnouncements({ myId, onNotify }: { myId: string; onNotify: (message: string, type?: 'success' | 'error' | 'info') => void }) {
  const { items, programs, loading, load } = useAnnouncements()
  const [form, setForm] = useState<{ id: string | null; title: string; body: string; important: boolean; program: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!form) return
    if (!form.title.trim() || !form.body.trim()) return setError('Add a title and a message.')
    setSaving(true); setError('')
    const row = { title: form.title.trim(), body: form.body.trim(), important: form.important, program_id: form.program ? Number(form.program) : null }
    const { error: err } = form.id
      ? await supabase.from('announcements').update(row).eq('id', form.id)
      : await supabase.from('announcements').insert({ ...row, author_id: myId })
    setSaving(false)
    if (err) return setError(friendlyError(err))
    onNotify(form.id ? 'Announcement updated' : 'Announcement published. Students were notified.')
    setForm(null); load()
  }

  async function remove(a: Announcement) {
    if (!window.confirm(`Delete “${a.title}”?`)) return
    const { error: err } = await supabase.from('announcements').delete().eq('id', a.id)
    if (err) return onNotify(friendlyError(err), 'error')
    onNotify('Announcement deleted', 'info'); load()
  }

  return (
    <div>
      <SectionHeader title="School Announcements" subtitle="Publish notices to all students or one program. Each student gets a notification."
        action={<button onClick={() => { setForm({ id: null, title: '', body: '', important: false, program: '' }); setError('') }} className="px-5 py-2.5 bg-[#005a00] hover:bg-[#004000] text-white text-sm font-semibold rounded-xl flex items-center gap-2">{Ic.plus} New announcement</button>} />
      {loading && <p className="text-sm text-gray-400 text-center py-10">Loading…</p>}
      {!loading && items.length === 0 && <EmptyState icon={Ic.announcements} title="No announcements yet" message="Your first announcement will appear here." />}
      <div className="space-y-3">
        {items.map(a => (
          <Card key={a.id} a={a} programs={programs} actions={
            <div className="flex shrink-0">
              <button onClick={() => setForm({ id: a.id, title: a.title, body: a.body, important: a.important, program: a.program_id ? String(a.program_id) : '' })} className="p-2 text-gray-300 hover:text-[#005a00]" title="Edit">{Ic.edit}</button>
              <button onClick={() => remove(a)} className="p-2 text-gray-300 hover:text-red-500" title="Delete">{Ic.trash}</button>
            </div>
          } />
        ))}
      </div>
      {form && (
        <Modal title={form.id ? 'Edit announcement' : 'New announcement'} onClose={() => setForm(null)}>
          <form onSubmit={save} className="space-y-4">
            {error && <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}{error}</div>}
            <input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="Title" className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl" />
            <textarea value={form.body} onChange={e => setForm({ ...form, body: e.target.value })} rows={6} placeholder="Message" className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl resize-y" />
            <div className="flex flex-wrap items-center gap-4">
              <select value={form.program} onChange={e => setForm({ ...form, program: e.target.value })} className="px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white">
                <option value="">Everyone</option>
                {programs.map(p => <option key={p.id} value={p.id}>{p.code} only</option>)}
              </select>
              <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer"><input type="checkbox" checked={form.important} onChange={e => setForm({ ...form, important: e.target.checked })} className="accent-red-600" /> Mark as important</label>
            </div>
            {!form.id && <p className="text-[11px] text-gray-400">Publishing sends a notification to every student in the audience.</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setForm(null)} className="px-5 py-2.5 bg-gray-100 text-gray-700 text-sm font-semibold rounded-xl">Cancel</button>
              <button type="submit" disabled={saving} className="px-5 py-2.5 bg-[#005a00] hover:bg-[#004000] disabled:opacity-50 text-white text-sm font-semibold rounded-xl">{saving ? 'Saving…' : form.id ? 'Save' : 'Publish'}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}

interface SubjectPost { id: string; section_id: number; title: string; body: string; type: string; created_at: string }

/** Student: school announcements for them + recent posts from their subjects. */
export function StudentAnnouncements({ programId, sections, onOpenSubject }: {
  programId: number | null
  sections: SectionRow[]
  onOpenSubject: (courseCode: string) => void
}) {
  const { items, programs, loading } = useAnnouncements()
  const [view, setView] = useState<'school' | 'subjects'>('school')
  const [posts, setPosts] = useState<SubjectPost[]>([])
  const ids = sections.map(s => s.id).join(',')

  useEffect(() => {
    if (!sections.length) { setPosts([]); return }
    supabase.from('posts').select('id, section_id, title, body, type, created_at').in('section_id', sections.map(s => s.id))
      .order('created_at', { ascending: false }).limit(50).then(({ data }) => setPosts((data ?? []) as SubjectPost[]))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids])

  const mine = items.filter(a => a.program_id === null || a.program_id === programId)
  return (
    <div>
      <SectionHeader title="Announcements" subtitle="School notices and updates from your enrolled subjects."
        action={
          <div className="grid grid-cols-2 gap-1 p-1 bg-gray-100 rounded-xl">
            {(['school', 'subjects'] as const).map(v => (
              <button key={v} onClick={() => setView(v)} className={`py-2 px-3 rounded-lg text-xs font-semibold whitespace-nowrap ${view === v ? 'bg-white text-[#005a00] shadow-sm' : 'text-gray-400'}`}>{v === 'school' ? 'School-wide' : 'My subjects'}</button>
            ))}
          </div>
        } />
      {view === 'school' && (
        <div className="space-y-3">
          {loading && <p className="text-sm text-gray-400 text-center py-10">Loading…</p>}
          {!loading && mine.length === 0 && <EmptyState icon={Ic.bell} title="No announcements yet" message="School notices will appear here." />}
          {mine.map(a => <Card key={a.id} a={a} programs={programs} />)}
        </div>
      )}
      {view === 'subjects' && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm divide-y divide-gray-50">
          {posts.length === 0 && <p className="px-5 py-10 text-sm text-gray-400 text-center">No posts from your subjects yet.</p>}
          {posts.map(p => {
            const s = sections.find(x => x.id === p.section_id)
            return (
              <button key={p.id} onClick={() => s && onOpenSubject(s.course_code)} className="w-full text-left px-5 py-4 hover:bg-gray-50 flex items-start gap-3">
                <span className="px-2.5 py-1 rounded-lg bg-green-50 text-[#005a00] text-xs font-mono font-bold shrink-0">{s?.course_code}</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold text-gray-800">{p.title}</span>
                  <span className="block text-xs text-gray-500 truncate">{p.body}</span>
                </span>
                <span className="text-xs text-gray-400 shrink-0">{timeAgo(p.created_at)}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
