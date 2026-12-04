import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase, friendlyError } from './supabase'

export type PostType = 'announcement' | 'topic' | 'reminder' | 'activity'
export type ReactionKind = 'acknowledge' | 'like' | 'love'

export interface Person { user_id: string; kind: 'teacher' | 'student'; first_name: string; last_name: string; student_no: string | null }
export interface Comment { id: string; post_id: string; author_id: string; body: string; created_at: string }
export interface Post {
  id: string; section_id: number; author_id: string; type: PostType; title: string; body: string
  pinned: boolean; due_at: string | null; created_at: string
  comments: Comment[]
  reactions: Record<ReactionKind, string[]> // user ids
}
export interface ChatMessage { id: string; section_id: number; sender_id: string; body: string; created_at: string }
export interface GradeRow { section_id: number; student_id: string; prelim: number | null; midterm: number | null; final: number | null; released: boolean }

export const POST_TYPES: PostType[] = ['announcement', 'topic', 'reminder', 'activity']
export const GRADE_STEPS = ['1.00', '1.25', '1.50', '1.75', '2.00', '2.25', '2.50', '2.75', '3.00', '5.00']

export function finalRating(g?: Pick<GradeRow, 'prelim' | 'midterm' | 'final'> | null): number | null {
  if (!g || g.prelim == null || g.midterm == null || g.final == null) return null
  return Number(((Number(g.prelim) + Number(g.midterm) + Number(g.final)) / 3).toFixed(2))
}
export const remarkFor = (g: number | null) => g == null ? 'Incomplete' : g <= 3 ? 'Passed' : 'Failed'

export function timeAgo(iso: string): string {
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return new Date(iso).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })
}

const toNum = (v: unknown) => (v == null ? null : Number(v))

/** Everything for one class: people, stream (posts + comments + reactions), meeting link. */
export function useClassroom(sectionId: number, myId: string) {
  const [people, setPeople] = useState<Person[]>([])
  const [posts, setPosts] = useState<Post[]>([])
  const [meetingUrl, setMeetingUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const reload = useCallback(async () => {
    setError('')
    const [pp, ps, link] = await Promise.all([
      supabase.from('section_people').select('*').eq('section_id', sectionId),
      supabase.from('posts').select('*').eq('section_id', sectionId).order('pinned', { ascending: false }).order('created_at', { ascending: false }),
      supabase.rpc('class_meeting_url', { p_section: sectionId }),
    ])
    if (pp.error || ps.error) { setError(friendlyError(pp.error ?? ps.error)); setLoading(false); return }
    const ids = (ps.data ?? []).map(p => p.id as string)
    const [cm, rx] = ids.length
      ? await Promise.all([
          supabase.from('comments').select('*').in('post_id', ids).order('created_at'),
          supabase.from('reactions').select('*').in('post_id', ids),
        ])
      : [{ data: [], error: null }, { data: [], error: null }]
    if (cm.error || rx.error) { setError(friendlyError(cm.error ?? rx.error)); setLoading(false); return }
    setPeople((pp.data ?? []) as Person[])
    setPosts((ps.data ?? []).map(p => ({
      ...(p as Omit<Post, 'comments' | 'reactions'>),
      comments: ((cm.data ?? []) as Comment[]).filter(c => c.post_id === p.id),
      reactions: {
        acknowledge: (rx.data ?? []).filter(r => r.post_id === p.id && r.kind === 'acknowledge').map(r => r.user_id as string),
        like: (rx.data ?? []).filter(r => r.post_id === p.id && r.kind === 'like').map(r => r.user_id as string),
        love: (rx.data ?? []).filter(r => r.post_id === p.id && r.kind === 'love').map(r => r.user_id as string),
      },
    })))
    setMeetingUrl((link.data as string | null) ?? null)
    setLoading(false)
  }, [sectionId])

  useEffect(() => { reload() }, [reload])

  // New posts from the teacher appear without refreshing
  useEffect(() => {
    const ch = supabase.channel(`posts-${sectionId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'posts', filter: `section_id=eq.${sectionId}` }, () => reload())
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [sectionId, reload])

  const nameOf = useCallback((id: string) => {
    const p = people.find(x => x.user_id === id)
    if (p) return `${p.first_name} ${p.last_name}`.trim()
    return id === myId ? 'You' : 'Staff'
  }, [people, myId])
  const isTeacher = useCallback((id: string) => people.some(x => x.user_id === id && x.kind === 'teacher'), [people])

  async function run(promise: PromiseLike<{ error: { message?: string } | null }>): Promise<string | null> {
    const { error: err } = await promise
    if (err) return friendlyError(err)
    await reload()
    return null
  }

  const actions = {
    createPost: (p: { type: PostType; title: string; body: string; pinned: boolean; due_at: string | null }) =>
      run(supabase.from('posts').insert({ ...p, section_id: sectionId, author_id: myId })),
    deletePost: (id: string) => run(supabase.from('posts').delete().eq('id', id)),
    togglePin: (post: Post) => run(supabase.from('posts').update({ pinned: !post.pinned }).eq('id', post.id)),
    addComment: (postId: string, body: string) => run(supabase.from('comments').insert({ post_id: postId, author_id: myId, body })),
    deleteComment: (id: string) => run(supabase.from('comments').delete().eq('id', id)),
    toggleReaction: (post: Post, kind: ReactionKind) => post.reactions[kind].includes(myId)
      ? run(supabase.from('reactions').delete().match({ post_id: post.id, user_id: myId, kind }))
      : run(supabase.from('reactions').insert({ post_id: post.id, user_id: myId, kind })),
    saveMeetingUrl: async (url: string | null) => {
      const err = await run(supabase.from('sections').update({ meeting_url: url }).eq('id', sectionId))
      if (!err) setMeetingUrl(url)
      return err
    },
  }

  const students = useMemo(() => people.filter(p => p.kind === 'student').sort((a, b) => a.last_name.localeCompare(b.last_name)), [people])
  return { people, students, posts, meetingUrl, loading, error, reload, nameOf, isTeacher, ...actions }
}

/** Group chat for one class, live via Supabase Realtime. */
export function useClassChat(sectionId: number, myId: string) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [error, setError] = useState('')
  const seen = useRef(new Set<string>())

  useEffect(() => {
    let alive = true
    seen.current = new Set()
    supabase.from('chat_messages').select('*').eq('section_id', sectionId).order('created_at', { ascending: false }).limit(200)
      .then(({ data, error: err }) => {
        if (!alive) return
        if (err) return setError(friendlyError(err))
        const list = ((data ?? []) as ChatMessage[]).reverse()
        list.forEach(m => seen.current.add(m.id))
        setMessages(list)
      })
    const ch = supabase.channel(`chat-${sectionId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `section_id=eq.${sectionId}` }, payload => {
        const m = payload.new as ChatMessage
        if (seen.current.has(m.id)) return
        seen.current.add(m.id)
        setMessages(cur => [...cur, m])
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'chat_messages' }, payload => {
        const id = (payload.old as { id?: string }).id
        if (id) setMessages(cur => cur.filter(m => m.id !== id))
      })
      .subscribe()
    return () => { alive = false; supabase.removeChannel(ch) }
  }, [sectionId])

  const send = useCallback(async (body: string): Promise<string | null> => {
    const { data, error: err } = await supabase.from('chat_messages').insert({ section_id: sectionId, sender_id: myId, body }).select().single()
    if (err) return friendlyError(err)
    const m = data as ChatMessage
    if (!seen.current.has(m.id)) { seen.current.add(m.id); setMessages(cur => [...cur, m]) }
    return null
  }, [sectionId, myId])

  const remove = useCallback(async (id: string): Promise<string | null> => {
    const { error: err } = await supabase.from('chat_messages').delete().eq('id', id)
    if (err) return friendlyError(err)
    setMessages(cur => cur.filter(m => m.id !== id))
    return null
  }, [])

  return { messages, error, send, remove }
}

export async function loadGrades(sectionIds: number[], studentId?: string): Promise<GradeRow[]> {
  if (sectionIds.length === 0) return []
  let q = supabase.from('grades').select('*').in('section_id', sectionIds)
  if (studentId) q = q.eq('student_id', studentId)
  const { data, error } = await q
  if (error) throw new Error(friendlyError(error))
  return (data ?? []).map(g => ({ ...g, prelim: toNum(g.prelim), midterm: toNum(g.midterm), final: toNum(g.final) })) as GradeRow[]
}

export async function saveGrades(rows: GradeRow[]): Promise<string | null> {
  if (rows.length === 0) return null
  const { error } = await supabase.from('grades').upsert(rows, { onConflict: 'section_id,student_id' })
  return error ? friendlyError(error) : null
}

export interface LatestPost { id: string; section_id: number; title: string; type: PostType; created_at: string }

/** Newest posts across the student's classes, for the Home page. */
export async function loadLatestPosts(sectionIds: number[], limit = 5): Promise<LatestPost[]> {
  if (sectionIds.length === 0) return []
  const { data, error } = await supabase.from('posts').select('id, section_id, title, type, created_at')
    .in('section_id', sectionIds).order('created_at', { ascending: false }).limit(limit)
  if (error) throw new Error(friendlyError(error))
  return (data ?? []) as LatestPost[]
}
