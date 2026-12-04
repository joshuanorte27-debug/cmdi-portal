import { useCallback, useEffect, useRef, useState } from 'react'
import { loadAttachmentUrls, loadThread, postReply, type ThreadMsg } from '../lib/reports'
import { timeAgo } from '../lib/classes'

/** Conversation between the reporter and the school office, plus attached photos. */
export function ReportThread({ reportId, myId, closed, onError }: {
  reportId: string; myId: string; closed: boolean; onError: (message: string) => void
}) {
  const [msgs, setMsgs] = useState<ThreadMsg[]>([])
  const [files, setFiles] = useState<{ path: string; url: string }[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const errRef = useRef(onError)
  errRef.current = onError

  const load = useCallback(async () => {
    try { setMsgs(await loadThread(reportId)) } catch (e) { errRef.current((e as Error).message) }
  }, [reportId])

  useEffect(() => { load(); loadAttachmentUrls(reportId).then(setFiles) }, [reportId, load])

  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (!text.trim()) return
    setBusy(true)
    const err = await postReply(reportId, myId, text.trim())
    setBusy(false)
    if (err) return onError(err)
    setText(''); load()
  }

  return (
    <div className="space-y-4">
      {files.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">Attachments</p>
          <div className="flex flex-wrap gap-2">
            {files.map(f => (
              <a key={f.path} href={f.url} target="_blank" rel="noreferrer" className="w-20 h-20 rounded-lg overflow-hidden bg-gray-100 border border-gray-200 hover:ring-2 ring-[#008000]">
                {/\.pdf$/i.test(f.path) ? <span className="w-full h-full flex items-center justify-center text-xs text-gray-500">PDF</span> : <img src={f.url} alt="Attachment" className="w-full h-full object-cover" />}
              </a>
            ))}
          </div>
        </div>
      )}
      <div>
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">Conversation</p>
        <div className="space-y-2.5">
          {msgs.length === 0 && <p className="text-xs text-gray-400">No replies yet.</p>}
          {msgs.map(m => (
            <div key={m.id} className={`flex ${m.is_mine ? 'justify-end' : ''}`}>
              <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 ${m.is_mine ? 'bg-[#005a00] text-white rounded-br-md' : m.from_reporter ? 'bg-gray-100 text-gray-800 rounded-bl-md' : 'bg-green-50 text-gray-800 border border-green-100 rounded-bl-md'}`}>
                <p className={`text-[11px] font-semibold ${m.is_mine ? 'text-green-200' : 'text-gray-500'}`}>{m.author_name}{!m.from_reporter && !m.is_mine && ' · School office'} · {timeAgo(m.created_at)}</p>
                <p className="text-sm whitespace-pre-wrap mt-0.5">{m.body}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
      {!closed && (
        <form onSubmit={send} className="flex gap-2">
          <input value={text} onChange={e => setText(e.target.value)} placeholder="Write a reply…" className="flex-1 px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl" />
          <button type="submit" disabled={busy || !text.trim()} className="px-4 rounded-xl bg-[#005a00] disabled:opacity-40 text-white text-xs font-semibold">Send</button>
        </form>
      )}
    </div>
  )
}
