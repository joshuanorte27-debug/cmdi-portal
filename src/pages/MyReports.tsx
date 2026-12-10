import { useCallback, useEffect, useState } from 'react'
import { Ic, SectionHeader, Modal } from '../components/ui'
import { ReportThread } from '../components/ReportThread'
import { supabase, friendlyError } from '../lib/supabase'
import { timeAgo } from '../lib/classes'
import { REPORT_TYPES, STATUS_LABEL, STATUS_PILL, typeLabel, uploadAttachments, editMyReport, isOpenReport, type Report, type ReportType } from '../lib/reports'

/** 'YYYY-MM-DDTHH:mm' in local time for <input type="datetime-local"> */
function toLocalInput(iso: string | null) {
  if (!iso) return ''
  const d = new Date(iso); const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const EMPTY = { type: 'bullying' as ReportType, title: '', details: '', location: '', happened: '', respondent: '', anonymous: false }

/** Students and teachers: file a report and follow up with the school office. */
export function MyReports({ myId, onNotify }: { myId: string; onNotify: (message: string, type?: 'success' | 'error') => void }) {
  const [reports, setReports] = useState<Report[]>([])
  const [loading, setLoading] = useState(true)
  const [form, setForm] = useState<typeof EMPTY | null>(null)
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [open, setOpen] = useState<Report | null>(null)
  const [edit, setEdit] = useState<{ title: string; details: string; location: string; happened: string } | null>(null)
  const [editError, setEditError] = useState('')
  const [editSaving, setEditSaving] = useState(false)

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault()
    if (!open || !edit) return
    setEditError('')
    if (edit.title.trim().length < 3) return setEditError('Give your report a short title (at least 3 characters).')
    if (edit.details.trim().length < 10) return setEditError('Please describe what happened in at least 10 characters.')
    setEditSaving(true)
    const err = await editMyReport(open.id, edit)
    setEditSaving(false)
    if (err) return setEditError(err)
    const now = new Date().toISOString()
    setOpen({ ...open, title: edit.title.trim(), details: edit.details.trim(), location: edit.location.trim() || null,
      happened_at: edit.happened ? new Date(edit.happened).toISOString() : null, edited_at: now, updated_at: now })
    setEdit(null)
    onNotify('Report updated. The school office sees your changes.')
    load()
  }

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.from('reports').select('*').eq('reporter_id', myId).order('created_at', { ascending: false })
    if (err) onNotify(friendlyError(err), 'error')
    setReports((data ?? []) as Report[]); setLoading(false)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myId])
  useEffect(() => { load() }, [load])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form) return
    setError('')
    if (form.title.trim().length < 3) return setError('Give your report a short title (at least 3 characters).')
    if (form.details.trim().length < 10) return setError('Please describe what happened in at least 10 characters.')
    setSaving(true)
    const { data, error: err } = await supabase.rpc('submit_report', {
      p_type: form.type, p_title: form.title, p_details: form.details, p_anonymous: form.anonymous,
      p_location: form.location || null, p_happened_at: form.happened ? new Date(form.happened).toISOString() : null,
      p_respondent_no: form.respondent || null,
    })
    if (err) { setSaving(false); return setError(friendlyError(err)) }
    if (files.length) {
      const upErr = await uploadAttachments(data as string, myId, files)
      if (upErr) onNotify(`Report sent, but an attachment failed: ${upErr}`, 'error')
    }
    setSaving(false); setForm(null); setFiles([])
    onNotify('Report sent. The school office will review it.')
    load()
  }

  const showRespondent = form && (form.type === 'bullying' || form.type === 'complaint')
  const input = 'w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl bg-white hover:border-[#008000] transition-colors'
  const label = 'block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5'

  return (
    <div>
      <SectionHeader title="Reports & Requests" subtitle="Report bullying, lost or found items, or send a request to the school office."
        action={<button onClick={() => { setForm({ ...EMPTY }); setFiles([]); setError('') }} className="px-5 py-2.5 bg-[#005a00] hover:bg-[#004000] text-white text-sm font-semibold rounded-xl flex items-center gap-2">{Ic.plus} New report</button>} />

      <div className="bg-green-50 border border-green-100 rounded-2xl p-4 mb-5 flex gap-3">
        <span className="text-[#008000] shrink-0 mt-0.5">{Ic.info}</span>
        <p className="text-xs text-green-800">If someone is in immediate danger, go to the Guidance Office or call a teacher right away. Anonymous reports hide your name from staff. Only the super admin can see it, for safety.</p>
      </div>

      {loading && <p className="text-sm text-gray-400 text-center py-10">Loading…</p>}
      {!loading && reports.length === 0 && (
        <div className="bg-white rounded-2xl border border-dashed border-gray-200 p-10 text-center">
          <p className="text-sm font-semibold text-gray-600">No reports yet</p>
          <p className="text-xs text-gray-400 mt-1">Use “New report” whenever you need help from the school.</p>
        </div>
      )}
      <div className="space-y-3">
        {reports.map(r => (
          <button key={r.id} onClick={() => setOpen(r)} className="w-full text-left bg-white rounded-2xl border border-gray-100 shadow-sm p-5 hover:border-[#008000]/30">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-gray-500">{typeLabel(r.type)}</span>
              {r.is_anonymous && <span className="text-[10px] font-semibold uppercase text-gray-400">Anonymous</span>}
              <span className={`ml-auto inline-flex px-2.5 py-1 rounded-full border text-xs font-medium ${STATUS_PILL[r.status]}`}>{STATUS_LABEL[r.status]}</span>
            </div>
            <p className="text-sm font-semibold text-gray-900 mt-1.5">{r.title}</p>
            <p className="text-xs text-gray-400 mt-1">Sent {timeAgo(r.created_at)}{r.updated_at !== r.created_at ? ` · updated ${timeAgo(r.updated_at)}` : ''}{r.edited_at ? ' · edited' : ''}</p>
          </button>
        ))}
      </div>

      {form && (
        <Modal title="New report" onClose={() => setForm(null)} size="lg">
          <form onSubmit={submit} className="space-y-4">
            {error && <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}{error}</div>}
            <div>
              <p className={label}>What is this about?</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {REPORT_TYPES.map(t => (
                  <button key={t.id} type="button" onClick={() => setForm({ ...form, type: t.id })}
                    className={`px-3 py-2.5 rounded-xl border text-xs font-semibold text-left ${form.type === t.id ? 'border-[#008000] bg-green-50 text-[#005a00]' : 'border-gray-200 text-gray-600 hover:border-gray-300'}`}>{t.label}</button>
                ))}
              </div>
              <p className="text-[11px] text-gray-400 mt-1.5">{REPORT_TYPES.find(t => t.id === form.type)?.hint}</p>
            </div>
            <div><label className={label} htmlFor="rp-title">Title</label>
              <input id="rp-title" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} maxLength={150} placeholder="e.g. Lost black wallet near the canteen" className={input} /></div>
            <div><label className={label} htmlFor="rp-details">Details</label>
              <textarea id="rp-details" value={form.details} onChange={e => setForm({ ...form, details: e.target.value })} rows={5} placeholder="What happened? Who, when, and where?" className={`${input} resize-y`} /></div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div><label className={label} htmlFor="rp-loc">Where (optional)</label><input id="rp-loc" value={form.location} onChange={e => setForm({ ...form, location: e.target.value })} placeholder="Room, building, area" className={input} /></div>
              <div><label className={label} htmlFor="rp-when">When (optional)</label><input id="rp-when" type="datetime-local" value={form.happened} onChange={e => setForm({ ...form, happened: e.target.value })} className={input} /></div>
            </div>
            {showRespondent && (
              <div><label className={label} htmlFor="rp-resp">Student number of the person involved (optional)</label>
                <input id="rp-resp" value={form.respondent} onChange={e => setForm({ ...form, respondent: e.target.value })} placeholder="e.g. 2026-00012" className={input} />
                <p className="text-[11px] text-gray-400 mt-1">Leave blank if you don't know it. Staff can still follow up.</p></div>
            )}
            <div><label className={label} htmlFor="rp-files">Photos or evidence (optional)</label>
              <input id="rp-files" type="file" accept="image/*,application/pdf" multiple onChange={e => setFiles(Array.from(e.target.files ?? []).slice(0, 5))} className="text-xs" />
              {files.length > 0 && <p className="text-[11px] text-gray-400 mt-1">{files.length} file(s) selected · up to 5, 10 MB each</p>}</div>
            <label className="flex items-start gap-2.5 text-sm text-gray-700 cursor-pointer bg-gray-50 rounded-xl p-3">
              <input type="checkbox" checked={form.anonymous} onChange={e => setForm({ ...form, anonymous: e.target.checked })} className="mt-0.5 accent-[#008000]" />
              <span><span className="font-semibold">Send anonymously</span><span className="block text-xs text-gray-500 mt-0.5">Staff won't see your name. You can still follow the status and reply here.</span></span>
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setForm(null)} className="px-5 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm font-semibold rounded-xl">Cancel</button>
              <button type="submit" disabled={saving} className="px-5 py-2.5 bg-[#005a00] hover:bg-[#004000] disabled:opacity-50 text-white text-sm font-semibold rounded-xl">{saving ? 'Sending…' : 'Send report'}</button>
            </div>
          </form>
        </Modal>
      )}

      {open && (
        <Modal title={open.title} onClose={() => { setOpen(null); setEdit(null); load() }} size="lg">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
              <span>{typeLabel(open.type)}</span><span>·</span><span>{new Date(open.created_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })}</span>
              <span className={`inline-flex px-2.5 py-1 rounded-full border font-medium ${STATUS_PILL[open.status]}`}>{STATUS_LABEL[open.status]}</span>
              {open.is_anonymous && <span className="font-semibold">Anonymous</span>}
              {open.edited_at && <span className="text-gray-400">Edited {timeAgo(open.edited_at)}</span>}
              {isOpenReport(open) && !edit && (
                <button type="button" onClick={() => { setEditError(''); setEdit({ title: open.title, details: open.details, location: open.location ?? '', happened: toLocalInput(open.happened_at) }) }}
                  className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold text-gray-600 hover:border-[#008000] hover:text-[#005a00]">{Ic.edit} Edit report</button>
              )}
            </div>
            {edit ? (
              <form onSubmit={saveEdit} className="space-y-3 bg-gray-50 rounded-xl p-4">
                {editError && <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}{editError}</div>}
                <div><label className={label} htmlFor="ed-title">Title</label>
                  <input id="ed-title" value={edit.title} onChange={e => setEdit({ ...edit, title: e.target.value })} maxLength={150} className={input} /></div>
                <div><label className={label} htmlFor="ed-details">Details</label>
                  <textarea id="ed-details" value={edit.details} onChange={e => setEdit({ ...edit, details: e.target.value })} rows={5} className={`${input} resize-y`} /></div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div><label className={label} htmlFor="ed-loc">Where (optional)</label><input id="ed-loc" value={edit.location} onChange={e => setEdit({ ...edit, location: e.target.value })} className={input} /></div>
                  <div><label className={label} htmlFor="ed-when">When (optional)</label><input id="ed-when" type="datetime-local" value={edit.happened} onChange={e => setEdit({ ...edit, happened: e.target.value })} className={input} /></div>
                </div>
                <p className="text-[11px] text-gray-400">You can edit a report until the school office resolves or dismisses it.</p>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setEdit(null)} className="px-4 py-2 bg-white border border-gray-200 text-gray-700 text-sm font-semibold rounded-xl">Cancel</button>
                  <button type="submit" disabled={editSaving} className="px-4 py-2 bg-[#005a00] hover:bg-[#004000] disabled:opacity-50 text-white text-sm font-semibold rounded-xl">{editSaving ? 'Saving…' : 'Save changes'}</button>
                </div>
              </form>
            ) : (
              <>
                <p className="text-sm text-gray-700 whitespace-pre-wrap bg-gray-50 rounded-xl p-4">{open.details}</p>
                {(open.location || open.happened_at) && <p className="text-xs text-gray-500">{[open.location, open.happened_at && new Date(open.happened_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })].filter(Boolean).join(' · ')}</p>}
              </>
            )}
            {open.resolution_note && <div className="rounded-xl bg-green-50 border border-green-100 p-3"><p className="text-[10px] uppercase tracking-wider font-semibold text-green-700">Resolution</p><p className="text-sm text-green-900 mt-1">{open.resolution_note}</p></div>}
            <ReportThread reportId={open.id} myId={myId} closed={open.status === 'resolved' || open.status === 'dismissed'} onError={m => onNotify(m, 'error')} />
          </div>
        </Modal>
      )}
    </div>
  )
}
