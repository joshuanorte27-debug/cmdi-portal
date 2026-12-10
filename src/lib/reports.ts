import { supabase, friendlyError } from './supabase'

export type ReportType = 'bullying' | 'lost_item' | 'found_item' | 'request' | 'complaint' | 'other'
export type ReportStatus = 'submitted' | 'under_review' | 'resolved' | 'dismissed'

export const REPORT_TYPES: { id: ReportType; label: string; hint: string }[] = [
  { id: 'bullying', label: 'Bullying / harassment', hint: 'Someone is hurting, threatening, or harassing you or others.' },
  { id: 'lost_item', label: 'Lost item', hint: 'You lost something on campus.' },
  { id: 'found_item', label: 'Found item', hint: 'You found something that belongs to someone else.' },
  { id: 'request', label: 'Request', hint: 'Ask the school office for a document, schedule change, or help.' },
  { id: 'complaint', label: 'Complaint', hint: 'Facilities, services, or other concerns.' },
  { id: 'other', label: 'Other', hint: 'Anything else the school should know.' },
]
export const typeLabel = (t: ReportType) => REPORT_TYPES.find(x => x.id === t)?.label ?? t
export const STATUS_LABEL: Record<ReportStatus, string> = { submitted: 'Submitted', under_review: 'Under review', resolved: 'Resolved', dismissed: 'Dismissed' }
export const STATUS_PILL: Record<ReportStatus, string> = {
  submitted: 'bg-amber-50 text-amber-700 border-amber-200',
  under_review: 'bg-blue-50 text-blue-700 border-blue-200',
  resolved: 'bg-green-50 text-green-700 border-green-200',
  dismissed: 'bg-gray-50 text-gray-500 border-gray-200',
}

export interface Report {
  id: string; type: ReportType; title: string; details: string; is_anonymous: boolean; location: string | null
  happened_at: string | null; respondent_student_id: string | null; status: ReportStatus; assigned_to: string | null
  resolution_note: string | null; created_at: string; updated_at: string; reporter_id: string | null
  /** Set when the reporter or staff changed the report after it was sent */
  edited_at?: string | null
}
export interface ThreadMsg { id: string; report_id: string; body: string; created_at: string; from_reporter: boolean; is_mine: boolean; author_name: string }

export const isOpenReport = (r: Pick<Report, 'status'>) => r.status === 'submitted' || r.status === 'under_review'

/** Reporter corrects their own report while it is still open. Returns an error message or null. */
export async function editMyReport(id: string, v: { title: string; details: string; location: string; happened: string }): Promise<string | null> {
  const { error } = await supabase.rpc('edit_my_report', {
    p_report: id, p_title: v.title, p_details: v.details, p_location: v.location || null,
    p_happened_at: v.happened ? new Date(v.happened).toISOString() : null,
  })
  return error ? friendlyError(error) : null
}

/** Staff correct the type and title of a report. Returns an error message or null. */
export async function staffEditReport(id: string, type: ReportType, title: string): Promise<string | null> {
  const { error } = await supabase.rpc('staff_edit_report', { p_report: id, p_type: type, p_title: title })
  return error ? friendlyError(error) : null
}

export async function loadThread(reportId: string): Promise<ThreadMsg[]> {
  const { data, error } = await supabase.from('report_thread').select('*').eq('report_id', reportId).order('created_at')
  if (error) throw new Error(friendlyError(error))
  return (data ?? []) as ThreadMsg[]
}

export async function postReply(reportId: string, authorId: string, body: string): Promise<string | null> {
  const { error } = await supabase.from('report_updates').insert({ report_id: reportId, author_id: authorId, body })
  return error ? friendlyError(error) : null
}

export async function loadAttachmentUrls(reportId: string): Promise<{ path: string; url: string }[]> {
  const { data, error } = await supabase.from('report_attachments').select('file_path').eq('report_id', reportId)
  if (error || !data?.length) return []
  const signed = await supabase.storage.from('report-files').createSignedUrls(data.map(d => d.file_path as string), 3600)
  return (signed.data ?? []).flatMap(s => (s.signedUrl ? [{ path: s.path ?? '', url: s.signedUrl }] : []))
}

export async function uploadAttachments(reportId: string, userId: string, files: File[]): Promise<string | null> {
  for (const file of files) {
    if (file.size > 10 * 1024 * 1024) return `${file.name} is larger than 10 MB.`
    const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '')
    const path = `${userId}/${reportId}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`
    const up = await supabase.storage.from('report-files').upload(path, file, { contentType: file.type })
    if (up.error) return friendlyError(up.error)
    const ins = await supabase.from('report_attachments').insert({ report_id: reportId, file_path: path })
    if (ins.error) return friendlyError(ins.error)
  }
  return null
}
