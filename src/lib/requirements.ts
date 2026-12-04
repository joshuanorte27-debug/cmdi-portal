import { useCallback, useEffect, useState } from 'react'
import { supabase, friendlyError } from './supabase'

export type DocStatus = 'pending' | 'verified' | 'rejected'

export interface RequirementType {
  id: number
  code: string
  label: string
  required: boolean
}

export interface DbDocument {
  id: string
  student_id: string
  school_year_id: number
  requirement_id: number
  file_path: string
  status: DocStatus
  remark: string | null
  reviewed_by: string | null
  reviewed_at: string | null
  uploaded_at: string
}

export interface RequirementItem {
  type: RequirementType
  doc: DbDocument | null
  /** Short-lived signed link to view the private photo */
  url: string | null
}

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
export const ACCEPTED_UPLOAD = 'image/*,application/pdf'

const HELP: Record<string, string> = {
  psa: 'Take a clear photo of the full certificate.',
  form137: 'Attach a readable photo of your school record.',
  good_moral: 'Photograph the signed certificate from your school.',
  diploma: 'Attach a clear photo of your diploma.',
}
export const requirementHelp = (code: string) => HELP[code] ?? 'Attach a clear, readable photo.'

export async function getCurrentSchoolYearId(): Promise<number> {
  const { data, error } = await supabase.from('school_years').select('id').eq('is_current', true).maybeSingle()
  if (error) throw new Error(friendlyError(error))
  if (!data) throw new Error('No current school year is set. Ask the registrar to set one.')
  return data.id as number
}

export async function signedUrls(paths: string[]): Promise<Record<string, string>> {
  if (paths.length === 0) return {}
  const { data } = await supabase.storage.from('requirements').createSignedUrls(paths, 60 * 60)
  const out: Record<string, string> = {}
  for (const item of data ?? []) if (item.path && item.signedUrl) out[item.path] = item.signedUrl
  return out
}

/** Loads all requirement types plus the given student's documents for the current school year. */
export async function loadRequirements(studentId: string, schoolYearId: number): Promise<RequirementItem[]> {
  const [typesRes, docsRes] = await Promise.all([
    supabase.from('requirement_types').select('*').order('id'),
    supabase.from('documents').select('*').eq('student_id', studentId).eq('school_year_id', schoolYearId),
  ])
  if (typesRes.error) throw new Error(friendlyError(typesRes.error))
  if (docsRes.error) throw new Error(friendlyError(docsRes.error))
  const docs = (docsRes.data ?? []) as DbDocument[]
  const urls = await signedUrls(docs.map(d => d.file_path))
  return ((typesRes.data ?? []) as RequirementType[]).map(type => {
    const doc = docs.find(d => d.requirement_id === type.id) ?? null
    return { type, doc, url: doc ? urls[doc.file_path] ?? null : null }
  })
}

export const isPdf = (path: string) => /\.pdf$/i.test(path)

/** Student side: requirements for the signed-in student, with upload. */
export function useMyRequirements(studentId: string | undefined) {
  const [items, setItems] = useState<RequirementItem[]>([])
  const [yearId, setYearId] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState<number | null>(null)

  const reload = useCallback(async () => {
    if (!studentId) return
    try {
      setError('')
      const y = yearId ?? await getCurrentSchoolYearId()
      setYearId(y)
      setItems(await loadRequirements(studentId, y))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [studentId, yearId])

  useEffect(() => { reload() }, [reload])

  /** Uploads a photo/PDF for one requirement. Returns an error message or null. */
  const upload = useCallback(async (type: RequirementType, file: File): Promise<string | null> => {
    if (!studentId || !yearId) return 'Still loading. Try again in a moment.'
    if (!file.type.startsWith('image/') && file.type !== 'application/pdf') return 'Please attach a photo (JPG/PNG) or a PDF.'
    if (file.size > MAX_UPLOAD_BYTES) return 'The file is larger than 10 MB. Please choose a smaller one.'
    const existing = items.find(i => i.type.id === type.id)?.doc
    if (existing?.status === 'verified') return 'This requirement is already verified and can no longer be replaced. Ask the Registrar if it needs changing.'

    setUploading(type.id)
    try {
      const ext = (file.name.split('.').pop() || (file.type === 'application/pdf' ? 'pdf' : 'jpg')).toLowerCase().replace(/[^a-z0-9]/g, '')
      // First folder must be the user id: the storage policy uses it to decide who owns the file.
      const path = `${studentId}/${yearId}/${type.code}-${Date.now()}.${ext}`
      const up = await supabase.storage.from('requirements').upload(path, file, { contentType: file.type, upsert: false })
      if (up.error) return friendlyError(up.error)

      const res = existing
        ? await supabase.from('documents')
            .update({ file_path: path, status: 'pending', remark: null, uploaded_at: new Date().toISOString() })
            .eq('id', existing.id)
        : await supabase.from('documents')
            .insert({ student_id: studentId, school_year_id: yearId, requirement_id: type.id, file_path: path, status: 'pending' })
      if (res.error) {
        await supabase.storage.from('requirements').remove([path])
        return friendlyError(res.error)
      }
      // Replaced: remove the old file so only the latest copy is kept
      if (existing && existing.file_path !== path) await supabase.storage.from('requirements').remove([existing.file_path])
      await reload()
      return null
    } finally {
      setUploading(null)
    }
  }, [studentId, yearId, items, reload])

  const required = items.filter(i => i.type.required)
  return {
    items,
    loading,
    error,
    uploading,
    upload,
    reload,
    requiredCount: required.length,
    submittedCount: required.filter(i => i.doc).length,
    verifiedCount: required.filter(i => i.doc?.status === 'verified').length,
    rejectedCount: required.filter(i => i.doc?.status === 'rejected').length,
  }
}
