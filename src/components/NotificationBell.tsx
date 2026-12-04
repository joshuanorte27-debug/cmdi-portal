import { useCallback, useEffect, useRef, useState } from 'react'
import { Ic } from './ui'
import { supabase } from '../lib/supabase'
import { timeAgo } from '../lib/classes'

interface Notification { id: string; user_id: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string }

/** Bell with live notifications (Supabase Realtime). `onOpenLink` receives paths like "/reports". */
export function NotificationBell({ userId, onOpenLink, tone = 'dark', placement = 'down' }: {
  userId: string
  onOpenLink: (link: string) => void
  tone?: 'dark' | 'light'
  placement?: 'down' | 'up'
}) {
  const [items, setItems] = useState<Notification[]>([])
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('notifications').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(30)
    setItems((data ?? []) as Notification[])
  }, [userId])

  useEffect(() => {
    load()
    const ch = supabase.channel(`notif-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
        payload => setItems(cur => cur.some(n => n.id === (payload.new as Notification).id) ? cur : [payload.new as Notification, ...cur].slice(0, 30)))
      .subscribe()
    const onFocus = () => load()
    window.addEventListener('focus', onFocus)
    return () => { supabase.removeChannel(ch); window.removeEventListener('focus', onFocus) }
  }, [userId, load])

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  const unread = items.filter(n => !n.read_at).length

  async function markAll() {
    const ids = items.filter(n => !n.read_at).map(n => n.id)
    if (!ids.length) return
    const now = new Date().toISOString()
    setItems(cur => cur.map(n => ids.includes(n.id) ? { ...n, read_at: now } : n))
    await supabase.from('notifications').update({ read_at: now }).in('id', ids)
  }

  async function openItem(n: Notification) {
    if (!n.read_at) {
      const now = new Date().toISOString()
      setItems(cur => cur.map(x => x.id === n.id ? { ...x, read_at: now } : x))
      supabase.from('notifications').update({ read_at: now }).eq('id', n.id).then(() => {})
    }
    setOpen(false)
    if (n.link) onOpenLink(n.link)
  }

  const btn = tone === 'dark' ? 'text-green-300 hover:text-white hover:bg-white/10' : 'text-gray-500 hover:text-[#005a00] hover:bg-green-50'
  return (
    <div className="relative" ref={box}>
      <button onClick={() => setOpen(v => !v)} className={`relative w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${btn}`}
        aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
        {Ic.bell}
        {unread > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className={`absolute ${placement === 'up' ? 'bottom-10 left-0' : 'top-10 right-0'} z-50 w-80 max-w-[90vw] bg-white rounded-2xl shadow-2xl border border-gray-100 overflow-hidden text-left`}>
          <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
            <p className="text-sm font-semibold text-gray-900">Notifications</p>
            <button onClick={markAll} disabled={!unread} className="text-xs font-semibold text-[#005a00] disabled:text-gray-300">Mark all read</button>
          </div>
          <div className="max-h-96 overflow-y-auto divide-y divide-gray-50">
            {items.length === 0 && <p className="px-4 py-8 text-sm text-gray-400 text-center">You're all caught up.</p>}
            {items.map(n => (
              <button key={n.id} onClick={() => openItem(n)} className={`w-full px-4 py-3 text-left hover:bg-gray-50 flex gap-3 ${n.read_at ? '' : 'bg-green-50/50'}`}>
                <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${n.read_at ? 'bg-transparent' : 'bg-[#008000]'}`} />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-gray-800">{n.title}</span>
                  {n.body && <span className="block text-xs text-gray-500 mt-0.5 line-clamp-2">{n.body}</span>}
                  <span className="block text-[11px] text-gray-400 mt-1">{timeAgo(n.created_at)}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
