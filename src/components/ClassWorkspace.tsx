import { useEffect, useMemo, useRef, useState } from 'react'
import { Ic, Initials } from './ui'
import { formatSchedule, type SectionRow } from '../lib/enrollment'
import {
  GRADE_STEPS, POST_TYPES, finalRating, loadGrades, remarkFor, saveGrades, timeAgo, useClassChat, useClassroom,
  type GradeRow, type Post, type PostType, type ReactionKind,
} from '../lib/classes'

type View = 'stream' | 'chat' | 'people' | 'grades'
type Notify = (message: string, type?: 'success' | 'error' | 'info') => void

const TYPE_STYLE: Record<PostType, string> = {
  announcement: 'bg-green-50 text-[#005a00] border-green-100',
  topic: 'bg-blue-50 text-blue-700 border-blue-100',
  reminder: 'bg-amber-50 text-amber-700 border-amber-100',
  activity: 'bg-violet-50 text-violet-700 border-violet-100',
}
const REACTIONS: { kind: ReactionKind; label: string; emoji: string }[] = [
  { kind: 'acknowledge', label: 'Noted', emoji: '✅' },
  { kind: 'like', label: 'Like', emoji: '👍' },
  { kind: 'love', label: 'Love', emoji: '❤️' },
]

function GradeChip({ grade }: { grade: number | null }) {
  let style = 'bg-gray-50 text-gray-400 border-gray-200'
  if (grade !== null) {
    if (grade <= 1.75) style = 'bg-green-50 text-green-700 border-green-200'
    else if (grade <= 2.75) style = 'bg-amber-50 text-amber-700 border-amber-200'
    else if (grade <= 3) style = 'bg-orange-50 text-orange-700 border-orange-200'
    else style = 'bg-red-50 text-red-700 border-red-200'
  }
  return <span className={`inline-flex min-w-14 justify-center px-2.5 py-1.5 rounded-lg border text-xs font-mono font-bold ${style}`}>{grade === null ? '—' : grade.toFixed(2)}</span>
}

/**
 * One class (section). mode="teacher" adds posting, moderation, class link and gradebook.
 * Used by students (My Subjects) and by teachers/staff (My Classes).
 */
export function ClassWorkspace({ section, myId, mode, onBack, onNotify, initialView = 'stream' }: {
  section: SectionRow
  myId: string
  mode: 'student' | 'teacher'
  onBack: () => void
  onNotify: Notify
  initialView?: View
}) {
  const room = useClassroom(section.id, myId)
  const [view, setView] = useState<View>(initialView)
  const [editingLink, setEditingLink] = useState(false)
  const [link, setLink] = useState('')
  const teacher = mode === 'teacher'

  const tabs: { id: View; label: string }[] = [
    { id: 'stream', label: 'Stream' },
    { id: 'chat', label: 'Group chat' },
    { id: 'people', label: `People (${room.people.length})` },
    { id: 'grades', label: teacher ? 'Gradebook' : 'My grade' },
  ]

  async function saveLink() {
    const err = await room.saveMeetingUrl(link.trim() || null)
    if (err) return onNotify(err, 'error')
    setEditingLink(false); onNotify(link.trim() ? 'Online class link saved' : 'Online class link removed')
  }

  return (
    <div>
      <button onClick={onBack} className="text-xs font-semibold text-[#005a00] hover:underline mb-4">← {teacher ? 'All my classes' : 'All subjects'}</button>

      <div className="rounded-2xl bg-[#003d00] text-white p-6 mb-5 relative overflow-hidden">
        <div className="absolute -right-12 -top-20 w-64 h-64 rounded-full border-[38px] border-white/5" />
        <div className="relative flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-mono text-green-300">{section.course_code} · {section.section_name}</p>
            <h2 className="text-2xl font-bold mt-1" style={{ fontFamily: 'DM Serif Display, serif' }}>{section.course_title}</h2>
            <p className="text-xs text-green-100/80 mt-2">{section.teacher_name} · {formatSchedule(section)}{section.room ? ` · ${section.room}` : ''} · {section.units} units</p>
          </div>
          <div className="shrink-0 flex flex-col items-start md:items-end gap-2">
            {room.meetingUrl && !editingLink && (
              <a href={room.meetingUrl} target="_blank" rel="noreferrer"
                className="px-4 py-2.5 rounded-xl bg-white text-[#003d00] text-sm font-semibold hover:bg-green-50 inline-flex items-center gap-2">
                Join online class ↗
              </a>
            )}
            {!room.meetingUrl && !teacher && <span className="text-xs text-green-200/70">No online class link yet</span>}
            {teacher && !editingLink && (
              <button onClick={() => { setLink(room.meetingUrl ?? ''); setEditingLink(true) }} className="text-xs text-green-200 hover:text-white underline">
                {room.meetingUrl ? 'Change class link' : 'Add online class link'}
              </button>
            )}
            {teacher && editingLink && (
              <div className="flex gap-2 w-full md:w-96">
                <input autoFocus value={link} onChange={e => setLink(e.target.value)} placeholder="https://meet.google.com/… or Classroom / Zoom"
                  className="flex-1 px-3 py-2 rounded-lg text-sm text-gray-800" />
                <button onClick={saveLink} className="px-3 rounded-lg bg-white text-[#003d00] text-xs font-semibold">Save</button>
                <button onClick={() => setEditingLink(false)} className="px-2 text-xs text-green-200">Cancel</button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex gap-1 border-b border-gray-200 mb-5 overflow-x-auto scrollbar-none">
        {tabs.map(t => (
          <button key={t.id} onClick={() => setView(t.id)}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px whitespace-nowrap ${view === t.id ? 'border-[#008000] text-[#005a00]' : 'border-transparent text-gray-400 hover:text-gray-700'}`}>
            {t.label}
          </button>
        ))}
      </div>

      {room.error && <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}{room.error}</div>}
      {room.loading && <p className="text-sm text-gray-400 text-center py-10">Loading class…</p>}

      {!room.loading && view === 'stream' && <Stream room={room} myId={myId} teacher={teacher} onNotify={onNotify} />}
      {!room.loading && view === 'chat' && <Chat sectionId={section.id} myId={myId} teacher={teacher} nameOf={room.nameOf} isTeacher={room.isTeacher} onNotify={onNotify} />}
      {!room.loading && view === 'people' && <People room={room} />}
      {!room.loading && view === 'grades' && (teacher
        ? <Gradebook sectionId={section.id} students={room.students} onNotify={onNotify} />
        : <MyGrade sectionId={section.id} myId={myId} />)}
    </div>
  )
}

type Room = ReturnType<typeof useClassroom>

function Stream({ room, myId, teacher, onNotify }: { room: Room; myId: string; teacher: boolean; onNotify: Notify }) {
  const [draft, setDraft] = useState({ type: 'announcement' as PostType, title: '', body: '', pinned: false, due: '' })
  const [posting, setPosting] = useState(false)
  const [open, setOpen] = useState(false)

  async function post(e: React.FormEvent) {
    e.preventDefault()
    if (!draft.title.trim() || !draft.body.trim()) return onNotify('Add a title and a message.', 'error')
    setPosting(true)
    const err = await room.createPost({ type: draft.type, title: draft.title.trim(), body: draft.body.trim(), pinned: draft.pinned, due_at: draft.due ? new Date(draft.due).toISOString() : null })
    setPosting(false)
    if (err) return onNotify(err, 'error')
    setDraft({ type: 'announcement', title: '', body: '', pinned: false, due: '' }); setOpen(false)
    onNotify('Posted to the class stream')
  }

  return (
    <div className="space-y-4">
      {teacher && (
        open ? (
          <form onSubmit={post} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-3">
            <div className="flex flex-wrap gap-2">
              {POST_TYPES.map(t => (
                <button key={t} type="button" onClick={() => setDraft({ ...draft, type: t })}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold capitalize ${draft.type === t ? TYPE_STYLE[t] : 'border-gray-200 text-gray-400'}`}>{t}</button>
              ))}
            </div>
            <input value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder="Title"
              className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl" />
            <textarea value={draft.body} onChange={e => setDraft({ ...draft, body: e.target.value })} rows={4} placeholder="Write something to your class…"
              className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl resize-y" />
            <div className="flex flex-wrap items-center gap-4">
              {(draft.type === 'activity' || draft.type === 'reminder') && (
                <label className="text-xs text-gray-500 flex items-center gap-2">Due
                  <input type="datetime-local" value={draft.due} onChange={e => setDraft({ ...draft, due: e.target.value })} className="px-2 py-1.5 border border-gray-200 rounded-lg text-xs" />
                </label>
              )}
              <label className="text-xs text-gray-500 flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={draft.pinned} onChange={e => setDraft({ ...draft, pinned: e.target.checked })} className="accent-[#008000]" /> Pin to top
              </label>
              <div className="ml-auto flex gap-2">
                <button type="button" onClick={() => setOpen(false)} className="px-4 py-2 rounded-xl bg-gray-100 text-gray-600 text-xs font-semibold">Cancel</button>
                <button type="submit" disabled={posting} className="px-4 py-2 rounded-xl bg-[#005a00] hover:bg-[#004000] disabled:opacity-50 text-white text-xs font-semibold">{posting ? 'Posting…' : 'Post'}</button>
              </div>
            </div>
          </form>
        ) : (
          <button onClick={() => setOpen(true)} className="w-full bg-white rounded-2xl border border-dashed border-gray-200 hover:border-[#008000] p-4 text-left text-sm text-gray-400 flex items-center gap-3">
            <span className="w-8 h-8 rounded-lg bg-green-50 text-[#005a00] flex items-center justify-center">{Ic.plus}</span> Post an announcement, topic, reminder, or activity…
          </button>
        )
      )}

      {room.posts.length === 0 && (
        <div className="bg-white rounded-2xl border border-dashed border-gray-200 p-10 text-center">
          <p className="text-sm font-semibold text-gray-600">No posts yet</p>
          <p className="text-xs text-gray-400 mt-1">{teacher ? 'Your first post will appear here for all enrolled students.' : 'Your teacher’s announcements and activities will appear here.'}</p>
        </div>
      )}
      {room.posts.map(p => <PostCard key={p.id} post={p} room={room} myId={myId} teacher={teacher} onNotify={onNotify} />)}
    </div>
  )
}

function PostCard({ post, room, myId, teacher, onNotify }: { post: Post; room: Room; myId: string; teacher: boolean; onNotify: Notify }) {
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)

  async function act(p: Promise<string | null>) {
    setBusy(true); const err = await p; setBusy(false)
    if (err) onNotify(err, 'error')
    return err
  }

  return (
    <article className={`bg-white rounded-2xl border shadow-sm overflow-hidden ${post.pinned ? 'border-[#008000]/30' : 'border-gray-100'}`}>
      <div className="p-5">
        <div className="flex items-start gap-3">
          <Initials name={room.nameOf(post.author_id)} size="sm" />
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-gray-800">{room.nameOf(post.author_id)}</p>
              <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold uppercase tracking-wide ${TYPE_STYLE[post.type]}`}>{post.type}</span>
              {post.pinned && <span className="text-[10px] font-semibold text-[#005a00]">📌 Pinned</span>}
              <span className="text-xs text-gray-400">{timeAgo(post.created_at)}</span>
            </div>
            <h3 className="text-base font-semibold text-gray-900 mt-2">{post.title}</h3>
            <p className="text-sm text-gray-600 mt-1 whitespace-pre-wrap leading-relaxed">{post.body}</p>
            {post.due_at && <p className="text-xs font-semibold text-amber-700 mt-2">Due {new Date(post.due_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })}</p>}
          </div>
          {teacher && (
            <div className="flex shrink-0">
              <button disabled={busy} onClick={() => act(room.togglePin(post))} title={post.pinned ? 'Unpin' : 'Pin'} className="p-1.5 text-gray-300 hover:text-[#005a00] text-xs">📌</button>
              <button disabled={busy} onClick={() => window.confirm('Delete this post and its comments?') && act(room.deletePost(post.id))} title="Delete" className="p-1.5 text-gray-300 hover:text-red-500">{Ic.trash}</button>
            </div>
          )}
        </div>
        <div className="flex gap-2 mt-4">
          {REACTIONS.map(r => {
            const mine = post.reactions[r.kind].includes(myId)
            const n = post.reactions[r.kind].length
            return (
              <button key={r.kind} disabled={busy} onClick={() => act(room.toggleReaction(post, r.kind))}
                className={`px-3 py-1.5 rounded-full border text-xs font-medium transition-colors ${mine ? 'bg-green-50 border-[#008000]/40 text-[#005a00]' : 'border-gray-200 text-gray-500 hover:bg-gray-50'}`}>
                {r.emoji} {r.label}{n > 0 && <span className="ml-1 font-semibold">{n}</span>}
              </button>
            )
          })}
        </div>
      </div>
      <div className="bg-gray-50/70 border-t border-gray-100 px-5 py-3 space-y-3">
        {post.comments.map(c => (
          <div key={c.id} className="flex items-start gap-2.5 group">
            <Initials name={room.nameOf(c.author_id)} size="sm" />
            <div className="flex-1 min-w-0">
              <p className="text-xs"><span className="font-semibold text-gray-800">{room.nameOf(c.author_id)}</span>
                {room.isTeacher(c.author_id) && <span className="ml-1.5 text-[10px] font-semibold text-[#005a00]">Teacher</span>}
                <span className="text-gray-400 ml-1.5">{timeAgo(c.created_at)}</span></p>
              <p className="text-sm text-gray-700 whitespace-pre-wrap">{c.body}</p>
            </div>
            {(c.author_id === myId || teacher) && (
              <button onClick={() => act(room.deleteComment(c.id))} className="opacity-0 group-hover:opacity-100 text-gray-300 hover:text-red-500 p-1" title="Delete comment">{Ic.trash}</button>
            )}
          </div>
        ))}
        <form onSubmit={async e => { e.preventDefault(); if (!reply.trim()) return; if (!(await act(room.addComment(post.id, reply.trim())))) setReply('') }} className="flex gap-2">
          <input value={reply} onChange={e => setReply(e.target.value)} maxLength={2000} placeholder="Write a class comment…"
            className="flex-1 px-3.5 py-2 text-sm border border-gray-200 rounded-xl bg-white" />
          <button type="submit" disabled={busy || !reply.trim()} className="px-4 rounded-xl bg-[#005a00] disabled:opacity-40 text-white text-xs font-semibold">Send</button>
        </form>
      </div>
    </article>
  )
}

function Chat({ sectionId, myId, teacher, nameOf, isTeacher, onNotify }: {
  sectionId: number; myId: string; teacher: boolean
  nameOf: (id: string) => string; isTeacher: (id: string) => boolean; onNotify: Notify
}) {
  const chat = useClassChat(sectionId, myId)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const bottom = useRef<HTMLDivElement>(null)
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }) }, [chat.messages.length])

  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (!text.trim()) return
    setSending(true)
    const err = await chat.send(text.trim())
    setSending(false)
    if (err) onNotify(err, 'error'); else setText('')
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm flex flex-col h-[60vh] min-h-96">
      <div className="px-5 py-3 border-b border-gray-100 text-xs text-gray-400">Only enrolled students and the teacher of this class can see these messages. Be respectful.</div>
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
        {chat.error && <p className="text-xs text-red-500">{chat.error}</p>}
        {chat.messages.length === 0 && <p className="text-sm text-gray-400 text-center py-10">No messages yet. Say hi to your classmates!</p>}
        {chat.messages.map(m => {
          const mine = m.sender_id === myId
          return (
            <div key={m.id} className={`flex gap-2 group ${mine ? 'flex-row-reverse' : ''}`}>
              {!mine && <Initials name={nameOf(m.sender_id)} size="sm" />}
              <div className={`max-w-[75%] ${mine ? 'items-end' : ''} flex flex-col`}>
                {!mine && <p className="text-[11px] text-gray-500 mb-0.5">{nameOf(m.sender_id)}{isTeacher(m.sender_id) && <span className="ml-1 font-semibold text-[#005a00]">Teacher</span>}</p>}
                <div className={`px-3.5 py-2 rounded-2xl text-sm whitespace-pre-wrap break-words ${mine ? 'bg-[#005a00] text-white rounded-br-md' : 'bg-gray-100 text-gray-800 rounded-bl-md'}`}>{m.body}</div>
                <p className="text-[10px] text-gray-400 mt-0.5">{timeAgo(m.created_at)}</p>
              </div>
              {(mine || teacher) && (
                <button onClick={async () => { const err = await chat.remove(m.id); if (err) onNotify(err, 'error') }}
                  className="opacity-0 group-hover:opacity-100 self-center text-gray-300 hover:text-red-500 p-1" title="Delete message">{Ic.trash}</button>
              )}
            </div>
          )
        })}
        <div ref={bottom} />
      </div>
      <form onSubmit={send} className="p-3 border-t border-gray-100 flex gap-2">
        <input value={text} onChange={e => setText(e.target.value)} maxLength={1000} placeholder="Message the class…"
          className="flex-1 px-4 py-2.5 text-sm border border-gray-200 rounded-xl" />
        <button type="submit" disabled={sending || !text.trim()} className="px-5 rounded-xl bg-[#005a00] hover:bg-[#004000] disabled:opacity-40 text-white text-sm font-semibold">Send</button>
      </form>
    </div>
  )
}

function People({ room }: { room: Room }) {
  const teachers = room.people.filter(p => p.kind === 'teacher')
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
        <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Teacher</h3>
        {teachers.length === 0 && <p className="text-sm text-gray-400">To be announced</p>}
        {teachers.map(t => (
          <div key={t.user_id} className="flex items-center gap-3"><Initials name={`${t.first_name} ${t.last_name}`} size="sm" /><p className="text-sm font-semibold text-gray-800">{t.first_name} {t.last_name}</p></div>
        ))}
      </div>
      <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <h3 className="px-5 pt-5 pb-3 text-xs font-semibold text-gray-500 uppercase tracking-wider">Classmates ({room.students.length})</h3>
        <div className="divide-y divide-gray-50">
          {room.students.map(s => (
            <div key={s.user_id} className="px-5 py-3 flex items-center gap-3">
              <Initials name={`${s.first_name} ${s.last_name}`} size="sm" />
              <p className="text-sm text-gray-800 flex-1">{s.last_name}, {s.first_name}</p>
              <span className="text-xs font-mono text-gray-400">{s.student_no}</span>
            </div>
          ))}
          {room.students.length === 0 && <p className="px-5 pb-5 text-sm text-gray-400">No officially enrolled students yet.</p>}
        </div>
      </div>
    </div>
  )
}

function MyGrade({ sectionId, myId }: { sectionId: number; myId: string }) {
  const [g, setG] = useState<GradeRow | null | undefined>(undefined)
  useEffect(() => { loadGrades([sectionId], myId).then(r => setG(r[0] ?? null)).catch(() => setG(null)) }, [sectionId, myId])
  if (g === undefined) return <p className="text-sm text-gray-400 text-center py-10">Loading…</p>
  if (!g) return (
    <div className="bg-white rounded-2xl border border-dashed border-gray-200 p-10 text-center">
      <p className="text-sm font-semibold text-gray-600">Grades not released yet</p>
      <p className="text-xs text-gray-400 mt-1">Your teacher will release grades when they are final.</p>
    </div>
  )
  const fr = finalRating(g)
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 grid grid-cols-2 sm:grid-cols-4 gap-5">
      {(['prelim', 'midterm', 'final'] as const).map(k => (
        <div key={k}><p className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold capitalize">{k}</p><div className="mt-2"><GradeChip grade={g[k]} /></div></div>
      ))}
      <div><p className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">Final rating</p><div className="mt-2 flex items-center gap-2"><GradeChip grade={fr} /><span className="text-xs text-gray-500">{remarkFor(fr)}</span></div></div>
    </div>
  )
}

function Gradebook({ sectionId, students, onNotify }: { sectionId: number; students: Room['students']; onNotify: Notify }) {
  const [rows, setRows] = useState<Record<string, GradeRow>>({})
  const [released, setReleased] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const notifyRef = useRef(onNotify)
  notifyRef.current = onNotify

  useEffect(() => {
    loadGrades([sectionId]).then(list => {
      setRows(Object.fromEntries(list.map(g => [g.student_id, g])))
      setReleased(list.length > 0 && list.every(g => g.released))
    }).catch(e => notifyRef.current((e as Error).message, 'error'))
  }, [sectionId])

  const rowFor = (id: string): GradeRow => rows[id] ?? { section_id: sectionId, student_id: id, prelim: null, midterm: null, final: null, released }
  function set(id: string, key: 'prelim' | 'midterm' | 'final', value: string) {
    setRows(cur => ({ ...cur, [id]: { ...rowFor(id), [key]: value === '' ? null : Number(value) } })); setDirty(true)
  }

  async function save(nextReleased = released) {
    setSaving(true)
    const list = students.map(s => ({ ...rowFor(s.user_id), released: nextReleased }))
    const err = await saveGrades(list)
    setSaving(false)
    if (err) return onNotify(err, 'error')
    setReleased(nextReleased); setDirty(false)
    setRows(Object.fromEntries(list.map(g => [g.student_id, g])))
    onNotify(nextReleased !== released ? (nextReleased ? 'Grades released to students' : 'Grades hidden from students') : 'Grades saved')
  }

  const avg = useMemo(() => {
    const finals = students.map(s => finalRating(rows[s.user_id])).filter((x): x is number => x !== null)
    return finals.length ? (finals.reduce((a, b) => a + b, 0) / finals.length).toFixed(2) : '—'
  }, [rows, students])

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
      <div className="p-5 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-gray-800">{students.length} {students.length === 1 ? 'student' : 'students'} · class average {avg}</p>
          <p className="text-xs text-gray-400 mt-0.5">1.00 is highest, 3.00 passing, 5.00 failed. Students only see grades after you release them.</p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-semibold text-gray-600 cursor-pointer">
            <button type="button" onClick={() => save(!released)} disabled={saving || students.length === 0}
              className={`relative inline-flex w-10 h-6 rounded-full transition-colors disabled:opacity-50 ${released ? 'bg-[#008000]' : 'bg-gray-200'}`}>
              <span className={`absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-transform ${released ? 'translate-x-5' : 'translate-x-1'}`} />
            </button>
            {released ? 'Released' : 'Hidden'}
          </label>
          <button onClick={() => save()} disabled={saving || !dirty} className="px-4 py-2 rounded-xl bg-[#005a00] hover:bg-[#004000] disabled:opacity-40 text-white text-xs font-semibold">{saving ? 'Saving…' : 'Save grades'}</button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead><tr className="bg-gray-50/80 text-xs uppercase tracking-wider text-gray-400">
            <th className="px-5 py-3 font-semibold">Student</th>
            <th className="px-3 py-3 font-semibold">Prelim</th><th className="px-3 py-3 font-semibold">Midterm</th><th className="px-3 py-3 font-semibold">Final</th>
            <th className="px-5 py-3 font-semibold">Rating</th>
          </tr></thead>
          <tbody className="divide-y divide-gray-50">
            {students.map(s => {
              const g = rowFor(s.user_id)
              const fr = finalRating(g)
              return (
                <tr key={s.user_id}>
                  <td className="px-5 py-3"><p className="text-sm font-medium text-gray-800">{s.last_name}, {s.first_name}</p><p className="text-xs font-mono text-gray-400">{s.student_no}</p></td>
                  {(['prelim', 'midterm', 'final'] as const).map(k => (
                    <td key={k} className="px-3 py-3">
                      <select value={g[k] == null ? '' : Number(g[k]).toFixed(2)} onChange={e => set(s.user_id, k, e.target.value)}
                        aria-label={`${k} grade for ${s.first_name} ${s.last_name}`}
                        className="px-2 py-1.5 text-sm font-mono border border-gray-200 rounded-lg bg-white">
                        <option value="">—</option>
                        {GRADE_STEPS.map(v => <option key={v} value={v}>{v}</option>)}
                      </select>
                    </td>
                  ))}
                  <td className="px-5 py-3"><div className="flex items-center gap-2"><GradeChip grade={fr} /><span className="text-xs text-gray-400">{remarkFor(fr)}</span></div></td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {students.length === 0 && <p className="px-5 py-8 text-sm text-gray-400 text-center">No officially enrolled students yet.</p>}
      </div>
    </div>
  )
}
