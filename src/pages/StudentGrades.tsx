import { useEffect, useState } from 'react'
import { SectionHeader } from '../components/ui'
import { finalRating, loadGrades, remarkFor, type GradeRow } from '../lib/classes'
import type { SectionRow } from '../lib/enrollment'

function Chip({ grade }: { grade: number | null }) {
  let style = 'bg-gray-50 text-gray-400 border-gray-200'
  if (grade !== null) style = grade <= 1.75 ? 'bg-green-50 text-green-700 border-green-200' : grade <= 2.75 ? 'bg-amber-50 text-amber-700 border-amber-200' : grade <= 3 ? 'bg-orange-50 text-orange-700 border-orange-200' : 'bg-red-50 text-red-700 border-red-200'
  return <span className={`inline-flex min-w-14 justify-center px-2.5 py-1.5 rounded-lg border text-xs font-mono font-bold ${style}`}>{grade === null ? '—' : grade.toFixed(2)}</span>
}

/** Student: released grades for every subject in the approved enrollment. */
export function StudentGrades({ sections, myId, termName }: { sections: SectionRow[]; myId: string; termName: string }) {
  const [grades, setGrades] = useState<GradeRow[] | null>(null)
  const ids = sections.map(s => s.id).join(',')

  useEffect(() => {
    loadGrades(sections.map(s => s.id), myId).then(setGrades).catch(() => setGrades([]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, myId])

  const rows = sections.map(s => ({ s, g: grades?.find(x => x.section_id === s.id) ?? null }))
  const finals = rows.map(r => finalRating(r.g)).filter((x): x is number => x !== null)
  const units = rows.filter(r => finalRating(r.g) !== null).reduce((a, r) => a + r.s.units, 0)
  const gwa = units ? (rows.reduce((a, r) => { const f = finalRating(r.g); return f === null ? a : a + f * r.s.units }, 0) / units).toFixed(2) : '—'

  return (
    <div>
      <SectionHeader title="Grades" subtitle={`${termName} · grades appear when your teacher releases them.`} />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        {[
          { label: 'General weighted average', value: gwa },
          { label: 'Subjects with final rating', value: `${finals.length} / ${sections.length}` },
          { label: 'Units graded', value: units },
        ].map(c => (
          <div key={c.label} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
            <p className="text-2xl font-bold text-gray-900 tabular-nums">{c.value}</p>
            <p className="text-xs text-gray-400 mt-1">{c.label}</p>
          </div>
        ))}
      </div>
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-x-auto">
        <table className="w-full text-left">
          <thead><tr className="bg-gray-50 text-xs uppercase tracking-wider text-gray-400">
            <th className="px-5 py-3 font-semibold">Subject</th><th className="px-3 py-3 font-semibold">Units</th>
            <th className="px-3 py-3 font-semibold">Prelim</th><th className="px-3 py-3 font-semibold">Midterm</th><th className="px-3 py-3 font-semibold">Final</th>
            <th className="px-5 py-3 font-semibold">Rating</th>
          </tr></thead>
          <tbody className="divide-y divide-gray-50">
            {rows.map(({ s, g }) => {
              const fr = finalRating(g)
              return (
                <tr key={s.id}>
                  <td className="px-5 py-4"><p className="text-xs font-mono font-bold text-[#005a00]">{s.course_code}</p><p className="text-sm text-gray-800">{s.course_title}</p><p className="text-xs text-gray-400">{s.teacher_name}</p></td>
                  <td className="px-3 py-4 text-sm text-gray-600">{s.units}</td>
                  <td className="px-3 py-4"><Chip grade={g?.prelim ?? null} /></td>
                  <td className="px-3 py-4"><Chip grade={g?.midterm ?? null} /></td>
                  <td className="px-3 py-4"><Chip grade={g?.final ?? null} /></td>
                  <td className="px-5 py-4"><div className="flex items-center gap-2"><Chip grade={fr} /><span className="text-xs text-gray-400">{g ? remarkFor(fr) : 'Not released'}</span></div></td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {sections.length === 0 && <p className="px-5 py-10 text-sm text-gray-400 text-center">Your grades appear here after your enrollment is approved.</p>}
      </div>
    </div>
  )
}
