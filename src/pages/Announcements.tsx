import { useCallback, useEffect, useState } from 'react'
import { Ic, SectionHeader, EmptyState, Modal } from '../components/ui'
import { supabase, friendlyError, type DbProgram } from '../lib/supabase'
import { timeAgo } from '../lib/classes'
import type { SectionRow } from '../lib/enrollment'

interface Announcement {
  id: string; author_id: string; title: string; body: string; important: boolean; program_id: number | null
  created_at: string; starts_at: string; ends_at: string | null; image_path: string | null
}

const IMAGE_BUCKET = 'announcement-images'
const MAX_IMAGE_MB = 5

/** Public link to an announcement image (the bucket is readable by anyone signed in). */
export function announcementImageUrl(path: string | null) {
  return path ? supabase.storage.from(IMAGE_BUCKET).getPublicUrl(path).data.publicUrl : null
}

type Phase = 'scheduled' | 'live' | 'ended'
function phaseOf(a: Announcement, now = Date.now()): Phase {
  if (new Date(a.starts_at).getTime() > now) return 'scheduled'
  if (a.ends_at && new Date(a.ends_at).getTime() <= now) return 'ended'
  return 'live'
}
const isLive = (a: Announcement) => phaseOf(a) === 'live'

/** 'YYYY-MM-DDTHH:mm' in the browser's local time, the format of <input type="datetime-local">. */
function toLocalInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const fmt = (iso: string) => new Date(iso).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })

function useAnnouncements() {
  const [items, setItems] = useState<Announcement[]>([])
  const [programs, setPrograms] = useState<DbProgram[]>([])
  const [loading, setLoading] = useState(true)
  const load = useCallback(async () => {
    const [a, p] = await Promise.all([
      supabase.from('announcements').select('*').order('starts_at', { ascending: false }).limit(100),
      supabase.from('programs').select('*').order('code'),
    ])
    setItems((a.data ?? []) as Announcement[]); setPrograms((p.data ?? []) as DbProgram[]); setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])
  return { items, programs, loading, load }
}

function PhasePill({ a }: { a: Announcement }) {
  const p = phaseOf(a)
  if (p === 'scheduled') return <span className="px-2 py-0.5 rounded-md bg-blue-50 border border-blue-100 text-[10px] font-bold uppercase text-blue-600">Scheduled · {fmt(a.starts_at)}</span>
  if (p === 'ended') return <span className="px-2 py-0.5 rounded-md bg-gray-100 border border-gray-200 text-[10px] font-bold uppercase text-gray-500">Ended</span>
  return <span className="px-2 py-0.5 rounded-md bg-green-50 border border-green-100 text-[10px] font-bold uppercase text-[#005a00]">Live{a.ends_at ? ` until ${fmt(a.ends_at)}` : ''}</span>
}

function Card({ a, programs, actions, staff = false }: { a: Announcement; programs: DbProgram[]; actions?: React.ReactNode; staff?: boolean }) {
  const img = announcementImageUrl(a.image_path)
  return (
    <article className={`bg-white rounded-2xl border shadow-sm overflow-hidden ${a.important ? 'border-red-200' : 'border-gray-100'}`}>
      {img && (
        <a href={img} target="_blank" rel="noreferrer" className="block bg-gray-50">
          <img src={img} alt="" loading="lazy" className="w-full max-h-80 object-cover" />
        </a>
      )}
      <div className="p-5 flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {a.important && <span className="px-2 py-0.5 rounded-md bg-red-50 border border-red-100 text-[10px] font-bold uppercase text-red-600">Important</span>}
            <span className="px-2 py-0.5 rounded-md bg-gray-50 border border-gray-100 text-[10px] font-semibold text-gray-500">{a.program_id ? programs.find(p => p.id === a.program_id)?.code ?? 'Program' : 'Everyone'}</span>
            {staff && <PhasePill a={a} />}
            <span className="text-xs text-gray-400">{timeAgo(phaseOf(a) === 'scheduled' ? a.created_at : a.starts_at)}</span>
          </div>
          <h3 className="text-base font-semibold text-gray-900 mt-2">{a.title}</h3>
          <p className="text-sm text-gray-600 mt-1 whitespace-pre-wrap leading-relaxed">{a.body}</p>
        </div>
        {actions}
      </div>
    </article>
  )
}

interface FormState {
  id: string | null; title: string; body: string; important: boolean; program: string
  start: string; end: string; originalStart: string
  /** True while the start is "now" (new form, or "Set to now"), so a form left open a while still publishes */
  startNow: boolean
  imagePath: string | null; newImage: File | null; removeImage: boolean
}

type StaffFilter = 'all' | Phase

/** Staff: publish school-wide or per-program announcements, now or on a schedule, with an optional image. */
export function StaffAnnouncements({ myId, onNotify }: { myId: string; onNotify: (message: string, type?: 'success' | 'error' | 'info') => void }) {
  const { items, programs, loading, load } = useAnnouncements()
  const [form, setForm] = useState<FormState | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [filter, setFilter] = useState<StaffFilter>('all')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // Show a preview of a newly picked image, and free it when it changes
  useEffect(() => {
    if (!form?.newImage) { setPreview(null); return }
    const url = URL.createObjectURL(form.newImage)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [form?.newImage])

  function openNew() {
    const now = toLocalInput(new Date())
    setForm({ id: null, title: '', body: '', important: false, program: '', start: now, end: '', originalStart: '', startNow: true, imagePath: null, newImage: null, removeImage: false })
    setError('')
  }
  function openEdit(a: Announcement) {
    const start = toLocalInput(new Date(a.starts_at))
    setForm({ id: a.id, title: a.title, body: a.body, important: a.important, program: a.program_id ? String(a.program_id) : '',
      start, end: a.ends_at ? toLocalInput(new Date(a.ends_at)) : '', originalStart: start, startNow: false,
      imagePath: a.image_path, newImage: null, removeImage: false })
    setError('')
  }

  function pickImage(file: File | undefined) {
    if (!form || !file) return
    if (!file.type.startsWith('image/')) return setError('Choose an image file (JPG, PNG, or WebP).')
    if (file.size > MAX_IMAGE_MB * 1024 * 1024) return setError(`The image must be ${MAX_IMAGE_MB} MB or smaller.`)
    setError(''); setForm({ ...form, newImage: file, removeImage: false })
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!form) return
    if (!form.title.trim() || !form.body.trim()) return setError('Add a title and a message.')
    if (!form.start) return setError('Choose when the announcement goes live.')
    const start = form.startNow ? new Date() : new Date(form.start)
    const startChanged = !form.id || form.startNow || form.start !== form.originalStart
    // One minute of slack for a date picked by hand
    if (startChanged && !form.startNow && start.getTime() < Date.now() - 60_000) return setError('The start date and time cannot be in the past.')
    const end = form.end ? new Date(form.end) : null
    if (end && end <= start) return setError('The end date and time must be after the start.')
    if (end && end.getTime() <= Date.now()) return setError('The end date and time cannot be in the past.')

    setSaving(true); setError('')
    // Upload a new image first, so the announcement never points to a missing file
    let imagePath = form.removeImage ? null : form.imagePath
    if (form.newImage) {
      const ext = (form.newImage.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '')
      const path = `${myId}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`
      const up = await supabase.storage.from(IMAGE_BUCKET).upload(path, form.newImage, { contentType: form.newImage.type })
      if (up.error) { setSaving(false); return setError(friendlyError(up.error)) }
      imagePath = path
    }

    const row: Record<string, unknown> = {
      title: form.title.trim(), body: form.body.trim(), important: form.important,
      program_id: form.program ? Number(form.program) : null,
      ends_at: end ? end.toISOString() : null, image_path: imagePath,
    }
    // Send the start only when it changed, so editing a live announcement keeps its original start
    if (startChanged) row.starts_at = (start.getTime() < Date.now() ? new Date() : start).toISOString()

    const { error: err } = form.id
      ? await supabase.from('announcements').update(row).eq('id', form.id)
      : await supabase.from('announcements').insert({ ...row, author_id: myId })
    setSaving(false)
    if (err) return setError(friendlyError(err))

    // Remove the old file if it was replaced or removed (best effort)
    if (form.imagePath && form.imagePath !== imagePath) await supabase.storage.from(IMAGE_BUCKET).remove([form.imagePath])

    const scheduled = !form.startNow && start.getTime() > Date.now() + 60_000
    onNotify(form.id ? 'Announcement updated'
      : scheduled ? `Announcement scheduled for ${fmt(start.toISOString())}. Students will be notified then.`
      : 'Announcement published. Students were notified.')
    setForm(null); load()
  }

  async function remove(a: Announcement) {
    if (!window.confirm(`Delete “${a.title}”?`)) return
    const { error: err } = await supabase.from('announcements').delete().eq('id', a.id)
    if (err) return onNotify(friendlyError(err), 'error')
    if (a.image_path) await supabase.storage.from(IMAGE_BUCKET).remove([a.image_path])
    onNotify('Announcement deleted', 'info'); load()
  }

  const counts = { all: items.length, live: 0, scheduled: 0, ended: 0 } as Record<StaffFilter, number>
  for (const a of items) counts[phaseOf(a)]++
  const shown = items.filter(a => filter === 'all' || phaseOf(a) === filter)
  const minStart = toLocalInput(new Date())
  const currentImage = form && !form.removeImage ? preview ?? announcementImageUrl(form.imagePath) : null

  return (
    <div>
      <SectionHeader title="School Announcements" subtitle="Publish now or schedule for later, for all students or one program. Students are notified when it goes live."
        action={<button onClick={openNew} className="px-5 py-2.5 bg-[#005a00] hover:bg-[#004000] text-white text-sm font-semibold rounded-xl flex items-center gap-2">{Ic.plus} New announcement</button>} />

      <div className="flex gap-1 p-1 bg-gray-100 rounded-xl self-start overflow-x-auto mb-4 w-fit">
        {(['all', 'live', 'scheduled', 'ended'] as StaffFilter[]).map(f => (
          <button key={f} onClick={() => setFilter(f)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${filter === f ? 'bg-white text-[#005a00] shadow-sm' : 'text-gray-400 hover:text-gray-600'}`}>
            {f === 'all' ? 'All' : f[0].toUpperCase() + f.slice(1)} <span className="tabular-nums">({counts[f]})</span>
          </button>
        ))}
      </div>

      {loading && <p className="text-sm text-gray-400 text-center py-10">Loading…</p>}
      {!loading && shown.length === 0 && <EmptyState icon={Ic.announcements} title="No announcements here" message={filter === 'all' ? 'Your first announcement will appear here.' : 'Try another filter.'} />}
      <div className="space-y-3">
        {shown.map(a => (
          <Card key={a.id} a={a} programs={programs} staff actions={
            <div className="flex shrink-0">
              <button onClick={() => openEdit(a)} className="p-2 text-gray-300 hover:text-[#005a00]" title="Edit" aria-label="Edit">{Ic.edit}</button>
              <button onClick={() => remove(a)} className="p-2 text-gray-300 hover:text-red-500" title="Delete" aria-label="Delete">{Ic.trash}</button>
            </div>
          } />
        ))}
      </div>

      {form && (
        <Modal title={form.id ? 'Edit announcement' : 'New announcement'} onClose={() => setForm(null)} size="lg">
          <form onSubmit={save} className="space-y-4">
            {error && <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}{error}</div>}
            <input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="Title" className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl" />
            <textarea value={form.body} onChange={e => setForm({ ...form, body: e.target.value })} rows={5} placeholder="Message" className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl resize-y" />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="an-start" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Goes live</label>
                <input id="an-start" type="datetime-local" value={form.start} min={form.start === form.originalStart ? undefined : minStart}
                  onChange={e => setForm({ ...form, start: e.target.value, startNow: false })} className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white" />
                <button type="button" onClick={() => setForm({ ...form, start: toLocalInput(new Date()), startNow: true })} className="text-[11px] font-semibold text-[#005a00] hover:underline mt-1">Set to now</button>
              </div>
              <div>
                <label htmlFor="an-end" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Ends (optional)</label>
                <input id="an-end" type="datetime-local" value={form.end} min={form.start || minStart}
                  onChange={e => setForm({ ...form, end: e.target.value })} className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white" />
                {form.end
                  ? <button type="button" onClick={() => setForm({ ...form, end: '' })} className="text-[11px] font-semibold text-gray-500 hover:underline mt-1">No end date</button>
                  : <p className="text-[11px] text-gray-400 mt-1">Leave blank to keep it up until you delete it.</p>}
              </div>
            </div>

            <div>
              <p className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Image (optional)</p>
              {currentImage ? (
                <div className="relative rounded-xl overflow-hidden border border-gray-200 bg-gray-50">
                  <img src={currentImage} alt="Announcement image preview" className="w-full max-h-56 object-cover" />
                  <div className="absolute top-2 right-2 flex gap-2">
                    <label className="px-3 py-1.5 bg-white/90 hover:bg-white rounded-lg text-xs font-semibold text-gray-700 cursor-pointer shadow-sm">
                      Replace<input type="file" accept="image/*" className="hidden" onChange={e => pickImage(e.target.files?.[0])} />
                    </label>
                    <button type="button" onClick={() => setForm({ ...form, newImage: null, removeImage: true })} className="px-3 py-1.5 bg-white/90 hover:bg-white rounded-lg text-xs font-semibold text-red-600 shadow-sm">Remove</button>
                  </div>
                </div>
              ) : (
                <label className="flex items-center justify-center gap-2 px-4 py-6 border-2 border-dashed border-gray-200 rounded-xl text-sm text-gray-500 hover:border-[#008000] cursor-pointer">
                  {Ic.image} Add a photo or poster (up to {MAX_IMAGE_MB} MB)
                  <input type="file" accept="image/*" className="hidden" onChange={e => pickImage(e.target.files?.[0])} />
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <select value={form.program} onChange={e => setForm({ ...form, program: e.target.value })} className="px-3 py-2 text-sm border border-gray-200 rounded-xl bg-white">
                <option value="">Everyone</option>
                {programs.map(p => <option key={p.id} value={p.id}>{p.code} only</option>)}
              </select>
              <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer"><input type="checkbox" checked={form.important} onChange={e => setForm({ ...form, important: e.target.checked })} className="accent-red-600" /> Mark as important</label>
            </div>
            {!form.id && <p className="text-[11px] text-gray-400">Every student in the audience is notified when the announcement goes live. It disappears from their portal after the end date.</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setForm(null)} className="px-5 py-2.5 bg-gray-100 text-gray-700 text-sm font-semibold rounded-xl">Cancel</button>
              <button type="submit" disabled={saving} className="px-5 py-2.5 bg-[#005a00] hover:bg-[#004000] disabled:opacity-50 text-white text-sm font-semibold rounded-xl">
                {saving ? 'Saving…' : form.id ? 'Save' : !form.startNow && new Date(form.start).getTime() > Date.now() + 60_000 ? 'Schedule' : 'Publish now'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}

/** Student home: the newest live announcements, important ones first, right after signing in. */
export function DashboardAnnouncements({ programId, onViewAll }: { programId: number | null; onViewAll: () => void }) {
  const { items, programs, loading } = useAnnouncements()
  const live = items
    .filter(a => isLive(a) && (a.program_id === null || a.program_id === programId))
    .sort((a, b) => Number(b.important) - Number(a.important) || new Date(b.starts_at).getTime() - new Date(a.starts_at).getTime())
  if (loading || live.length === 0) return null
  const top = live.slice(0, 3)
  return (
    <section aria-labelledby="home-announcements" className="mb-6">
      <div className="flex items-center justify-between mb-3">
        <h3 id="home-announcements" className="font-semibold text-gray-900 flex items-center gap-2"><span className="text-[#005a00]">{Ic.announcements}</span> School Announcements</h3>
        {live.length > top.length
          ? <button onClick={onViewAll} className="text-xs font-semibold text-[#005a00] hover:underline">View all {live.length} →</button>
          : <button onClick={onViewAll} className="text-xs font-semibold text-[#005a00] hover:underline">View all →</button>}
      </div>
      <div className={`grid gap-4 ${top.length > 1 ? 'md:grid-cols-2' : ''} ${top.length > 2 ? 'lg:grid-cols-3' : ''}`}>
        {top.map(a => {
          const img = announcementImageUrl(a.image_path)
          return (
            <article key={a.id} className={`bg-white rounded-2xl border shadow-sm overflow-hidden flex flex-col ${a.important ? 'border-red-200' : 'border-gray-100'}`}>
              {img && <img src={img} alt="" loading="lazy" className="w-full h-36 object-cover" />}
              <div className="p-4 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {a.important && <span className="px-2 py-0.5 rounded-md bg-red-50 border border-red-100 text-[10px] font-bold uppercase text-red-600">Important</span>}
                  <span className="text-xs text-gray-400">{timeAgo(a.starts_at)}</span>
                  {a.program_id && <span className="text-[10px] font-semibold text-gray-500">{programs.find(p => p.id === a.program_id)?.code}</span>}
                </div>
                <h4 className="text-sm font-semibold text-gray-900 mt-1.5">{a.title}</h4>
                <p className="text-xs text-gray-600 mt-1 line-clamp-3 whitespace-pre-wrap">{a.body}</p>
                {a.ends_at && <p className="text-[11px] text-gray-400 mt-2">Until {fmt(a.ends_at)}</p>}
              </div>
            </article>
          )
        })}
      </div>
    </section>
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

  const mine = items.filter(a => isLive(a) && (a.program_id === null || a.program_id === programId))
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
