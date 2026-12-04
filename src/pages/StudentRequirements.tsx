import { Ic, SectionHeader } from '../components/ui'
import { ACCEPTED_UPLOAD, isPdf, requirementHelp, type useMyRequirements } from '../lib/requirements'

type Reqs = ReturnType<typeof useMyRequirements>

const PILL = {
  none: { label: 'Not submitted', cls: 'border-gray-200 bg-gray-50 text-gray-500' },
  pending: { label: 'Under review', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  verified: { label: 'Verified', cls: 'bg-green-50 text-green-700 border-green-200' },
  rejected: { label: 'Needs re-upload', cls: 'bg-red-50 text-red-700 border-red-200' },
}

export function StudentRequirements({ reqs, onNotice }: {
  reqs: Reqs
  onNotice: (message: string, type: 'success' | 'error') => void
}) {
  const { items, loading, error, uploading, upload, requiredCount, submittedCount, verifiedCount } = reqs
  const pct = requiredCount ? Math.round((verifiedCount / requiredCount) * 100) : 0

  return (
    <div>
      <SectionHeader title="Enrollment Requirements" subtitle="Attach one clear photo for each requirement. No Registrar visit is needed." />

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-5">
        <div className="flex items-center justify-between gap-4 mb-3">
          <div>
            <p className="text-sm font-semibold text-gray-800">{verifiedCount} of {requiredCount} verified · {submittedCount} submitted</p>
            <p className="text-xs text-gray-400 mt-0.5">The Registrar reviews each requirement. You'll see the result here.</p>
          </div>
          <span className="text-sm font-bold text-[#005a00] tabular-nums">{pct}%</span>
        </div>
        <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
          <div className="h-full bg-[#008000] rounded-full transition-all" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className="bg-green-50 border border-green-100 rounded-2xl p-4 mb-5 flex items-start gap-3">
        <div className="w-8 h-8 rounded-lg bg-white text-[#008000] flex items-center justify-center shrink-0">{Ic.upload}</div>
        <div>
          <p className="text-sm font-semibold text-green-900">Submit requirements online</p>
          <p className="text-xs text-green-700/70 mt-0.5">Use your phone camera or gallery, or attach a PDF. Make sure the whole document is visible and readable. Max 10 MB.</p>
        </div>
      </div>

      {error && <div className="mb-5 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}{error}</div>}
      {loading && <p className="text-sm text-gray-400 py-10 text-center">Loading your requirements…</p>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {items.map((item, index) => {
          const { type, doc, url } = item
          const state = doc ? doc.status : 'none'
          const pill = PILL[state]
          const canUpload = !doc || doc.status === 'rejected'
          const canReplace = doc?.status === 'pending'
          const busy = uploading === type.id
          return (
            <div key={type.id} className={`bg-white rounded-2xl border shadow-sm overflow-hidden ${state === 'rejected' ? 'border-red-200' : state === 'verified' ? 'border-green-200' : 'border-gray-100'}`}>
              {doc && url ? (
                <a href={url} target="_blank" rel="noreferrer" className="block h-40 bg-gray-100 relative overflow-hidden group">
                  {isPdf(doc.file_path)
                    ? <div className="w-full h-full flex flex-col items-center justify-center text-gray-400 gap-2">{Ic.pdf}<span className="text-xs">PDF · tap to open</span></div>
                    : <img src={url} alt={`Uploaded ${type.label}`} className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform" />}
                  <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/60 to-transparent" />
                  <span className={`absolute left-3 bottom-3 inline-flex px-2.5 py-1 rounded-full border text-[11px] font-semibold ${pill.cls}`}>{pill.label}</span>
                </a>
              ) : (
                <div className="h-28 bg-gray-50 flex items-center justify-center text-gray-300">{Ic.image}</div>
              )}
              <div className="p-4">
                <div className="flex items-start gap-3">
                  <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${state === 'verified' ? 'bg-green-100 text-[#005a00]' : 'bg-gray-100 text-gray-500'}`}>
                    {state === 'verified' ? Ic.check : index + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-800">{type.label}{!type.required && <span className="text-xs text-gray-400 font-normal"> (optional)</span>}</p>
                    <p className="text-xs text-gray-400 mt-1">
                      {doc ? `Submitted ${new Date(doc.uploaded_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })}` : requirementHelp(type.code)}
                    </p>
                  </div>
                  {!doc && <span className={`inline-flex px-2.5 py-1 rounded-full border text-[11px] font-semibold whitespace-nowrap ${pill.cls}`}>{pill.label}</span>}
                </div>
                {state === 'rejected' && (
                  <div className="mt-4 rounded-xl border border-red-100 bg-red-50 px-3.5 py-3">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-red-500">Registrar remark</p>
                    <p className="text-xs text-red-700 mt-1">{doc?.remark || 'Please upload a clearer copy.'}</p>
                  </div>
                )}
                <div className="mt-4">
                  {canUpload ? (
                    <label className={`block py-2.5 px-3 rounded-xl text-white text-xs font-semibold text-center transition-colors ${busy ? 'bg-gray-400 cursor-wait' : 'bg-[#005a00] hover:bg-[#004000] cursor-pointer'}`}>
                      {busy ? 'Uploading…' : state === 'rejected' ? 'Re-upload' : 'Attach Photo or PDF'}
                      <input type="file" accept={ACCEPTED_UPLOAD} className="hidden" disabled={busy}
                        onChange={async event => {
                          const selected = event.target.files?.[0]
                          event.target.value = ''
                          if (!selected) return
                          const err = await upload(type, selected)
                          onNotice(err ?? `${type.label} uploaded. The Registrar will review it.`, err ? 'error' : 'success')
                        }} />
                    </label>
                  ) : canReplace ? (
                    <div className="space-y-2">
                      <p className="py-2 px-3 rounded-xl text-xs font-semibold text-center bg-amber-50 text-amber-700">Waiting for the Registrar to review</p>
                      <label className={`block py-2.5 px-3 rounded-xl border text-xs font-semibold text-center transition-colors ${busy ? 'border-gray-200 text-gray-400 cursor-wait' : 'border-[#008000]/40 text-[#005a00] hover:bg-green-50 cursor-pointer'}`}>
                        {busy ? 'Uploading…' : 'Re-upload (replace file)'}
                        <input type="file" accept={ACCEPTED_UPLOAD} className="hidden" disabled={busy}
                          onChange={async event => {
                            const selected = event.target.files?.[0]
                            event.target.value = ''
                            if (!selected) return
                            if (!window.confirm(`Replace your ${type.label}? The Registrar will review the new file instead.`)) return
                            const err = await upload(type, selected)
                            onNotice(err ?? `${type.label} replaced. The Registrar will review the new file.`, err ? 'error' : 'success')
                          }} />
                      </label>
                    </div>
                  ) : (
                    <p className="py-2.5 px-3 rounded-xl text-xs font-semibold text-center bg-green-50 text-[#005a00]">Verified by the Registrar</p>
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
