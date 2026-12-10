import { useMemo, useRef, useState } from 'react'
import { Ic, SectionHeader } from '../components/ui'
import { STUDY_DATA, analyse, type ClusterProfile, estFare, estHours, parseCsv, rowsFromForm, trips, type BurdenRow } from '../lib/mining'

export const MiningIcon = (
  <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
    <circle cx="7" cy="8" r="2.2" /><circle cx="16.5" cy="6.5" r="2.2" /><circle cx="9" cy="17" r="2.2" /><circle cx="17.5" cy="16" r="2.2" />
    <path d="M3 21h18" />
  </svg>
)

const COLOURS = ['#2a7f62', '#c0392b', '#d4a017', '#4f6d7a', '#8e44ad']
const peso = (v: number) => `₱${Math.round(v).toLocaleString('en-PH')}`

/** Super admin: cluster students by the burden of in-person enrollment and clearance. */
export function DataMiningAdmin() {
  const [source, setSource] = useState<{ label: string; rows: BurdenRow[] }>({ label: 'Study data: 17 CMDI students, December 10, 2026 (names removed)', rows: STUDY_DATA })
  const [excluded, setExcluded] = useState<Set<number>>(new Set())
  const [k, setK] = useState<number | 'auto'>('auto')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const included = useMemo(() => source.rows.filter((_, i) => !excluded.has(i)), [source, excluded])
  const result = useMemo(() => analyse(included, k), [included, k])
  // Map each student in the full list to their group letter
  const groupOf = useMemo(() => {
    const m = new Map<number, number>()
    if (!result) return m
    let j = 0
    source.rows.forEach((_, i) => { if (!excluded.has(i)) m.set(i, result.labels[j++]) })
    return m
  }, [source, excluded, result])

  async function upload(file: File | undefined) {
    if (!file) return
    setError(''); setNotice('')
    try {
      const { rows, skipped } = rowsFromForm(parseCsv(await file.text()))
      if (rows.length < 6) throw new Error(`Only ${rows.length} complete student answers were found. At least 6 are needed.`)
      setSource({ label: `${file.name}: ${rows.length} students`, rows }); setExcluded(new Set()); setK('auto')
      setNotice(`Loaded ${rows.length} student answers${skipped ? `; ${skipped} incomplete answer${skipped > 1 ? 's were' : ' was'} skipped` : ''}. Untick anyone who should not be counted, such as the researchers.`)
    } catch (e) { setError((e as Error).message) }
    if (fileRef.current) fileRef.current.value = ''
  }

  function exportCsv() {
    if (!result) return
    const head = ['group', 'name', 'year', 'program', 'travel_min', 'fare_round_trip', 'enrollment_trips', 'clearance_trips', 'longest_wait_min', 'document_rejected', 'missed_class_or_work', 'est_fare', 'est_hours']
    const lines = result.rows.map((r, i) => [result.clusters[result.labels[i]].letter, r.name ?? '', r.year, r.program, r.travel, r.fare, r.enr, r.clr, r.wait,
      r.rejected ? 'Yes' : 'No', r.missed ? 'Yes' : 'No', Math.round(estFare(r)), estHours(r).toFixed(1)]
      .map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'enrollment-burden-clusters.csv'; a.click()
    URL.revokeObjectURL(a.href)
  }

  const heaviest = result ? [...result.clusters].sort((a, b) => b.estFare - a.estFare)[0] : null
  const lightest = result ? [...result.clusters].sort((a, b) => a.estFare - b.estFare)[0] : null

  return (
    <div>
      <SectionHeader title="Data Mining" subtitle="Groups students by how much in-person enrollment and clearance costs them (k-means clustering, CRISP-DM)."
        action={
          <div className="flex gap-2">
            <label className="px-4 py-2.5 bg-[#005a00] hover:bg-[#004000] text-white text-sm font-semibold rounded-xl flex items-center gap-2 cursor-pointer">
              {Ic.upload} Upload responses (CSV)
              <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={e => upload(e.target.files?.[0])} />
            </label>
            {result && <button onClick={exportCsv} className="px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold text-gray-600 hover:bg-white">Export results</button>}
          </div>
        } />

      <div className="bg-green-50 border border-green-100 rounded-2xl p-4 mb-5 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
        <div className="flex gap-3">
          <span className="text-[#008000] shrink-0 mt-0.5">{Ic.info}</span>
          <div>
            <p className="text-sm font-semibold text-green-900">{source.label}</p>
            <p className="text-xs text-green-800 mt-0.5">To update, download the questionnaire responses from Google Sheets (File → Download → CSV) and upload the file here. The file is read in this browser only; it is not saved.</p>
          </div>
        </div>
        {source.rows !== STUDY_DATA && (
          <button onClick={() => { setSource({ label: 'Study data: 17 CMDI students, December 10, 2026 (names removed)', rows: STUDY_DATA }); setExcluded(new Set()); setNotice(''); setError('') }}
            className="shrink-0 px-3 py-2 rounded-xl border border-green-200 bg-white text-xs font-semibold text-[#005a00]">Back to study data</button>
        )}
      </div>
      {notice && <div className="mb-4 px-4 py-3 bg-blue-50 border border-blue-100 rounded-xl text-sm text-blue-800">{notice}</div>}
      {error && <div className="mb-4 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 flex gap-2">{Ic.warn}{error}</div>}

      {!result && <div className="bg-white rounded-2xl border border-dashed border-gray-200 p-10 text-center text-sm text-gray-500">At least 6 students are needed to form groups. Tick more students below.</div>}

      {result && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            {[
              { label: 'Students analysed', value: String(result.rows.length), sub: `${source.rows.length - result.rows.length} left out` },
              { label: 'Trips per student', value: result.overall.trips.toFixed(1), sub: 'one enrollment and its clearance' },
              { label: 'Estimated fare', value: peso(result.overall.estFare), sub: `about ${result.overall.estHours.toFixed(1)} hours of travel and waiting` },
              { label: 'Document rejected', value: `${Math.round(result.overall.rejectedPct)}%`, sub: `${Math.round(result.overall.missedPct)}% missed class or work` },
            ].map(c => (
              <div key={c.label} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                <p className="text-2xl font-bold text-gray-900 tabular-nums">{c.value}</p>
                <p className="text-sm font-semibold text-gray-700 mt-1">{c.label}</p>
                <p className="text-xs text-gray-400 mt-0.5">{c.sub}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-semibold text-gray-800 text-sm uppercase tracking-wide">Number of groups</h3>
                <select value={String(k)} onChange={e => setK(e.target.value === 'auto' ? 'auto' : Number(e.target.value))} aria-label="Number of groups" className="px-2.5 py-1.5 text-xs border border-gray-200 rounded-lg bg-white">
                  <option value="auto">Automatic</option>
                  {result.silhouettes.map(s => <option key={s.k} value={s.k}>{s.k} groups</option>)}
                </select>
              </div>
              <div className="space-y-2.5">
                {result.silhouettes.map(s => (
                  <div key={s.k}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className={s.k === result.k ? 'font-bold text-[#005a00]' : 'text-gray-600'}>{s.k} groups{s.smallest < 3 ? ` · a group of ${s.smallest}` : ''}</span>
                      <span className="tabular-nums text-gray-500">{s.score.toFixed(2)}</span>
                    </div>
                    <div className="relative h-2 bg-gray-100 rounded-full">
                      <div className="h-full rounded-full" style={{ width: `${Math.max(0, s.score) / 0.5 * 100}%`, background: s.k === result.k ? '#008000' : '#9ca3af' }} />
                      <div className="absolute top-[-3px] bottom-[-3px] border-l-2 border-dashed border-gray-400" style={{ left: '50%' }} />
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-gray-400 mt-3">Average silhouette (dashed line = 0.25). Automatic picks the fewest groups that reach 0.25 with at least 3 students in every group.</p>
              <p className="text-xs text-gray-600 mt-3">Ward's method found {result.agreement >= 0.999 ? 'exactly the same' : 'similar'} groups (agreement {result.agreement.toFixed(2)}).</p>
            </div>

            <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
              <h3 className="font-semibold text-gray-800 text-sm uppercase tracking-wide mb-3">Travel time and trips to campus</h3>
              <Scatter rows={result.rows} labels={result.labels} />
              <div className="flex flex-wrap gap-3 mt-2">
                {result.clusters.map((c, j) => <span key={c.letter} className="flex items-center gap-1.5 text-xs text-gray-600"><span className="w-2.5 h-2.5 rounded-full" style={{ background: COLOURS[j] }} />Group {c.letter}: {c.tags.join(', ')}</span>)}
              </div>
            </div>
          </div>

          <div className={`grid grid-cols-1 gap-4 mb-6 ${result.clusters.length === 2 ? 'md:grid-cols-2' : 'md:grid-cols-3'}`}>
            {result.clusters.map((c, j) => (
              <div key={c.letter} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5" style={{ borderTop: `4px solid ${COLOURS[j]}` }}>
                <div className="flex items-baseline justify-between">
                  <h3 className="text-lg font-bold text-gray-900">Group {c.letter}</h3>
                  <span className="text-xs text-gray-400">{c.n} student{c.n > 1 ? 's' : ''} · {c.firstYear} first-year</span>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-2">{c.tags.map(t => <span key={t} className="px-2 py-0.5 rounded-md bg-gray-50 border border-gray-100 text-[11px] font-semibold text-gray-600">{t}</span>)}</div>
                <div className="grid grid-cols-3 gap-2 mt-4 text-center">
                  <div><p className="text-lg font-bold text-gray-900 tabular-nums">{c.trips.toFixed(1)}</p><p className="text-[11px] text-gray-400">trips</p></div>
                  <div><p className="text-lg font-bold text-gray-900 tabular-nums">{peso(c.estFare)}</p><p className="text-[11px] text-gray-400">fare</p></div>
                  <div><p className="text-lg font-bold text-gray-900 tabular-nums">{c.estHours.toFixed(1)}</p><p className="text-[11px] text-gray-400">hours</p></div>
                </div>
              </div>
            ))}
          </div>

          {heaviest && lightest && heaviest !== lightest && (
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-6">
              <h3 className="font-semibold text-gray-800 text-sm uppercase tracking-wide">What this means</h3>
              <p className="text-sm text-gray-700 mt-2 leading-relaxed">
                Group {heaviest.letter} ({heaviest.tags.join(', ').toLowerCase()}) carries the heaviest burden: about {peso(heaviest.estFare)} and {heaviest.estHours.toFixed(1)} hours for one enrollment and its clearance,
                {' '}{(heaviest.estFare / Math.max(lightest.estFare, 1)).toFixed(1)} times the fare of Group {lightest.letter}. Roll out online submission to this group first and make sure their documents are reviewed quickly, because a rejected document is what sends students back to campus.
              </p>
              <p className="text-[11px] text-gray-400 mt-2">Fare and hours are estimates from the students' own answers. With a silhouette near 0.25 the groups overlap, so read them as tendencies.</p>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden mb-6">
            <div className="px-5 py-4 border-b border-gray-50"><h3 className="font-semibold text-gray-800 text-sm uppercase tracking-wide">Group profiles (averages)</h3></div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="bg-gray-50 text-xs text-gray-500">
                  <th className="text-left px-5 py-2.5 font-semibold">Attribute</th>
                  {result.clusters.map(c => <th key={c.letter} className="px-4 py-2.5 font-semibold text-center">Group {c.letter}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-gray-50">
                  {([
                    ['Students', c => String(c.n)], ['First-year students', c => String(c.firstYear)],
                    ['One-way travel (minutes)', c => c.travel.toFixed(0)], ['Fare per round trip', c => peso(c.fare)],
                    ['Trips for enrollment / clearance', c => `${c.enr.toFixed(1)} / ${c.clr.toFixed(1)}`], ['Longest wait (minutes)', c => c.wait.toFixed(0)],
                    ['Had a document rejected', c => `${c.rejected} of ${c.n}`], ['Missed class or work', c => `${c.missed} of ${c.n}`],
                    ['Estimated fare', c => peso(c.estFare)], ['Estimated hours', c => c.estHours.toFixed(1)],
                  ] as [string, (c: ClusterProfile) => string][]).map(([label, f]) => (
                    <tr key={label}><td className="px-5 py-2.5 text-gray-600">{label}</td>{result.clusters.map(c => <td key={c.letter} className="px-4 py-2.5 text-center tabular-nums text-gray-800">{f(c)}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-50">
          <h3 className="font-semibold text-gray-800 text-sm uppercase tracking-wide">Students in the analysis</h3>
          <p className="text-xs text-gray-400 mt-0.5">Untick a student to leave them out; the groups update at once.</p>
        </div>
        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-gray-50"><tr className="text-gray-500">
              {['Use', 'Group', source.rows.some(r => r.name) ? 'Name' : 'No.', 'Year', 'Program', 'Travel', 'Fare', 'Trips', 'Wait', 'Rejected', 'Missed'].map(h => <th key={h} className="px-3 py-2 text-left font-semibold">{h}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-gray-50">
              {source.rows.map((r, i) => {
                const g = groupOf.get(i)
                return (
                  <tr key={i} className={excluded.has(i) ? 'text-gray-300' : 'text-gray-700'}>
                    <td className="px-3 py-2"><input type="checkbox" checked={!excluded.has(i)} className="accent-[#008000]" aria-label={`Include student ${i + 1}`}
                      onChange={() => setExcluded(cur => { const n = new Set(cur); if (n.has(i)) n.delete(i); else n.add(i); return n })} /></td>
                    <td className="px-3 py-2 font-bold" style={{ color: g !== undefined ? COLOURS[g] : undefined }}>{g !== undefined && result ? result.clusters[g].letter : '–'}</td>
                    <td className="px-3 py-2">{r.name ?? i + 1}</td>
                    <td className="px-3 py-2">{r.year}</td><td className="px-3 py-2">{r.program}</td>
                    <td className="px-3 py-2 tabular-nums">{r.travel} min</td><td className="px-3 py-2 tabular-nums">{peso(r.fare)}</td>
                    <td className="px-3 py-2 tabular-nums">{trips(r)}</td><td className="px-3 py-2 tabular-nums">{r.wait} min</td>
                    <td className="px-3 py-2">{r.rejected ? 'Yes' : 'No'}</td><td className="px-3 py-2">{r.missed ? 'Yes' : 'No'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/** Each student as a dot: travel time across, trips up; colour = group, size = fare. */
function Scatter({ rows, labels }: { rows: BurdenRow[]; labels: number[] }) {
  const W = 560, H = 260, P = { l: 40, r: 12, t: 10, b: 34 }
  const maxX = Math.max(...rows.map(r => r.travel), 10), maxY = Math.max(...rows.map(trips), 4)
  const maxF = Math.max(...rows.map(r => r.fare), 1)
  const x = (v: number) => P.l + (v / (maxX * 1.05)) * (W - P.l - P.r)
  const y = (v: number) => H - P.b - (v / (maxY * 1.1)) * (H - P.t - P.b)
  const nice = (max: number) => { const step = Math.max(1, Math.ceil(max / 4 / (max > 20 ? 5 : 1)) * (max > 20 ? 5 : 1)); return Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step) }
  const ticksX = nice(maxX)
  const ticksY = nice(maxY)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Scatter chart of travel time against trips to campus, coloured by group">
      {ticksY.map(t => <g key={'y' + t}><line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} stroke="#f1f1f1" /><text x={P.l - 6} y={y(t) + 3} textAnchor="end" fontSize="10" fill="#9ca3af">{t}</text></g>)}
      {ticksX.map(t => <text key={'x' + t} x={x(t)} y={H - P.b + 14} textAnchor="middle" fontSize="10" fill="#9ca3af">{t}</text>)}
      <text x={(W + P.l) / 2} y={H - 4} textAnchor="middle" fontSize="11" fill="#6b7280">One-way travel time (minutes)</text>
      <text x={12} y={(H - P.b) / 2} textAnchor="middle" fontSize="11" fill="#6b7280" transform={`rotate(-90 12 ${(H - P.b) / 2})`}>Trips</text>
      {rows.map((r, i) => (
        <circle key={i} cx={x(r.travel)} cy={y(trips(r))} r={4 + (r.fare / maxF) * 7} fill={COLOURS[labels[i]]} fillOpacity={0.7} stroke="#fff" strokeWidth={1}>
          <title>{`${r.name ? r.name + ': ' : ''}${r.travel} min, ${trips(r)} trips, ₱${r.fare} per round trip`}</title>
        </circle>
      ))}
    </svg>
  )
}
