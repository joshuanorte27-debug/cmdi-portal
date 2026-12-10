/**
 * Data mining for the super admin panel: groups students by the burden of the
 * in-person enrollment and clearance process (k-means, checked with Ward
 * clustering), the method described in Chapter III of the manuscript.
 * Everything runs in the browser; uploaded files are not stored anywhere.
 */

export interface BurdenRow {
  year: number; program: string
  travel: number; fare: number; enr: number; clr: number; wait: number
  rejected: 0 | 1; missed: 0 | 1
  /** Optional label from an uploaded file (name), shown only in the panel */
  name?: string
}

/** The 17 CMDI students in the manuscript (Part II answers, December 10, 2026). Names removed. */
export const STUDY_DATA: BurdenRow[] = [
  { year: 4, program: 'BSIS', travel: 15, fare: 25, enr: 2, clr: 2, wait: 20, rejected: 0, missed: 0 },
  { year: 3, program: 'BSIS', travel: 45, fare: 100, enr: 3, clr: 2, wait: 15, rejected: 1, missed: 1 },
  { year: 3, program: 'BSIS', travel: 20, fare: 60, enr: 3, clr: 3, wait: 30, rejected: 0, missed: 1 },
  { year: 3, program: 'BS Entrepreneurship', travel: 35, fare: 160, enr: 3, clr: 2, wait: 30, rejected: 1, missed: 0 },
  { year: 2, program: 'BS Entrepreneurship', travel: 10, fare: 100, enr: 3, clr: 2, wait: 20, rejected: 1, missed: 0 },
  { year: 3, program: 'BSIS', travel: 20, fare: 50, enr: 2, clr: 3, wait: 30, rejected: 1, missed: 0 },
  { year: 3, program: 'BSIS', travel: 7, fare: 15, enr: 2, clr: 1, wait: 30, rejected: 1, missed: 0 },
  { year: 3, program: 'BSIS', travel: 20, fare: 20, enr: 3, clr: 2, wait: 4, rejected: 1, missed: 0 },
  { year: 1, program: 'Tourism Management', travel: 60, fare: 25, enr: 3, clr: 3, wait: 30, rejected: 0, missed: 0 },
  { year: 2, program: 'Tourism Management', travel: 6, fare: 50, enr: 1, clr: 1, wait: 30, rejected: 0, missed: 0 },
  { year: 3, program: 'BSIS', travel: 15, fare: 70, enr: 3, clr: 2, wait: 15, rejected: 0, missed: 0 },
  { year: 1, program: 'BSIS', travel: 40, fare: 100, enr: 9, clr: 4, wait: 40, rejected: 0, missed: 0 },
  { year: 1, program: 'Tourism Management', travel: 50, fare: 140, enr: 7, clr: 7, wait: 10, rejected: 0, missed: 0 },
  { year: 2, program: 'BSIS', travel: 30, fare: 30, enr: 2, clr: 3, wait: 15, rejected: 0, missed: 0 },
  { year: 1, program: 'BSIS', travel: 30, fare: 30, enr: 2, clr: 2, wait: 45, rejected: 1, missed: 1 },
  { year: 1, program: 'Nursing', travel: 40, fare: 90, enr: 2, clr: 2, wait: 50, rejected: 0, missed: 0 },
  { year: 1, program: 'BS Entrepreneurship', travel: 40, fare: 130, enr: 2, clr: 1, wait: 25, rejected: 1, missed: 0 },
]

export const FEATURES = ['One-way travel time', 'Fare per round trip', 'Trips (enrollment + clearance)', 'Longest wait', 'Document rejected', 'Missed class or work'] as const

export const trips = (r: BurdenRow) => r.enr + r.clr
/** Fare for one enrollment and its clearance: round-trip fare times trips */
export const estFare = (r: BurdenRow) => r.fare * trips(r)
/** Hours of travel and waiting: two one-way journeys per trip, plus the longest wait */
export const estHours = (r: BurdenRow) => (r.travel * 2 * trips(r) + r.wait) / 60

const vec = (r: BurdenRow) => [r.travel, r.fare, trips(r), r.wait, r.rejected, r.missed]

/** z-scores per column (population standard deviation, like scikit-learn's StandardScaler) */
export function standardise(rows: BurdenRow[]): number[][] {
  const X = rows.map(vec)
  const d = X[0]?.length ?? 0
  const mean = Array.from({ length: d }, (_, j) => X.reduce((s, x) => s + x[j], 0) / X.length)
  const sd = Array.from({ length: d }, (_, j) => Math.sqrt(X.reduce((s, x) => s + (x[j] - mean[j]) ** 2, 0) / X.length) || 1)
  return X.map(x => x.map((v, j) => (v - mean[j]) / sd[j]))
}

const sq = (a: number[], b: number[]) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0)

/** Small seeded random number generator so results are the same every time */
function rng(seed: number) {
  let t = seed >>> 0
  return () => {
    t += 0x6d2b79f5
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

/** k-means with k-means++ starts; keeps the best of nInit runs (lowest within-cluster sum of squares). */
export function kmeans(X: number[][], k: number, nInit = 300, seed = 42): { labels: number[]; inertia: number } {
  const rand = rng(seed)
  let best = { labels: [] as number[], inertia: Infinity }
  for (let run = 0; run < nInit; run++) {
    const centres: number[][] = [X[Math.floor(rand() * X.length)]]
    while (centres.length < k) {
      const d = X.map(x => Math.min(...centres.map(c => sq(x, c))))
      const total = d.reduce((a, b) => a + b, 0)
      let pick = rand() * total, i = 0
      while (i < d.length - 1 && pick > d[i]) { pick -= d[i]; i++ }
      centres.push(X[i])
    }
    let labels = new Array(X.length).fill(-1)
    let cs = centres.map(c => [...c])
    for (let iter = 0; iter < 300; iter++) {
      const next = X.map(x => { let bi = 0, bd = Infinity; cs.forEach((c, j) => { const v = sq(x, c); if (v < bd) { bd = v; bi = j } }); return bi })
      const moved = next.some((l, i) => l !== labels[i])
      labels = next
      cs = cs.map((c, j) => {
        const members = X.filter((_, i) => labels[i] === j)
        return members.length ? c.map((_, f) => members.reduce((s, m) => s + m[f], 0) / members.length) : c
      })
      if (!moved) break
    }
    const inertia = X.reduce((s, x, i) => s + sq(x, cs[labels[i]]), 0)
    if (inertia < best.inertia - 1e-9) best = { labels, inertia }
  }
  return best
}

/** Average silhouette: how well each student fits their own group versus the nearest other group (-1 to 1). */
export function silhouette(X: number[][], labels: number[]): number {
  const ks = [...new Set(labels)]
  if (ks.length < 2) return 0
  const dist = (a: number[], b: number[]) => Math.sqrt(sq(a, b))
  let total = 0
  X.forEach((x, i) => {
    const own = X.filter((_, j) => j !== i && labels[j] === labels[i])
    if (own.length === 0) return   // a group of one scores 0
    const a = own.reduce((s, y) => s + dist(x, y), 0) / own.length
    const b = Math.min(...ks.filter(k => k !== labels[i]).map(k => {
      const other = X.filter((_, j) => labels[j] === k)
      return other.reduce((s, y) => s + dist(x, y), 0) / other.length
    }))
    total += (b - a) / Math.max(a, b)
  })
  return total / X.length
}

/** Ward's hierarchical clustering, used to check that k-means found real groups. */
export function ward(X: number[][], k: number): number[] {
  let clusters = X.map((x, i) => ({ members: [i], centre: [...x] }))
  while (clusters.length > k) {
    let bi = 0, bj = 1, bc = Infinity
    for (let i = 0; i < clusters.length; i++) for (let j = i + 1; j < clusters.length; j++) {
      const a = clusters[i], b = clusters[j]
      const cost = (a.members.length * b.members.length) / (a.members.length + b.members.length) * sq(a.centre, b.centre)
      if (cost < bc) { bc = cost; bi = i; bj = j }
    }
    const a = clusters[bi], b = clusters[bj], n = a.members.length + b.members.length
    const merged = { members: [...a.members, ...b.members], centre: a.centre.map((v, f) => (v * a.members.length + b.centre[f] * b.members.length) / n) }
    clusters = clusters.filter((_, i) => i !== bi && i !== bj).concat(merged)
  }
  const labels = new Array(X.length).fill(0)
  clusters.forEach((c, j) => c.members.forEach(i => { labels[i] = j }))
  return labels
}

/** Adjusted Rand index: 1 means two groupings are identical, about 0 means unrelated. */
export function adjustedRand(a: number[], b: number[]): number {
  const n = a.length
  const c2 = (x: number) => (x * (x - 1)) / 2
  const table = new Map<string, number>(), ra = new Map<number, number>(), rb = new Map<number, number>()
  a.forEach((x, i) => {
    const key = x + ':' + b[i]
    table.set(key, (table.get(key) ?? 0) + 1)
    ra.set(x, (ra.get(x) ?? 0) + 1); rb.set(b[i], (rb.get(b[i]) ?? 0) + 1)
  })
  const sumIJ = [...table.values()].reduce((s, v) => s + c2(v), 0)
  const sumA = [...ra.values()].reduce((s, v) => s + c2(v), 0)
  const sumB = [...rb.values()].reduce((s, v) => s + c2(v), 0)
  const expected = (sumA * sumB) / c2(n)
  const max = (sumA + sumB) / 2
  return max === expected ? 1 : (sumIJ - expected) / (max - expected)
}

export interface ClusterProfile {
  letter: string; members: number[]; n: number; firstYear: number
  travel: number; fare: number; enr: number; clr: number; trips: number; wait: number
  rejected: number; missed: number; estFare: number; estHours: number; tags: string[]
}

export interface MiningResult {
  rows: BurdenRow[]; k: number; labels: number[]
  silhouettes: { k: number; score: number; smallest: number }[]
  silhouette: number; agreement: number; clusters: ClusterProfile[]
  overall: { trips: number; estFare: number; estHours: number; rejectedPct: number; missedPct: number; medianFare: number }
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1)
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }

/**
 * Runs the whole analysis. With chosenK = 'auto', k is the smallest number of
 * clusters that reaches a silhouette of 0.25 while every cluster has at least
 * 3 students; otherwise the best-scoring k with clusters of 3 or more.
 */
export function analyse(rows: BurdenRow[], chosenK: number | 'auto' = 'auto'): MiningResult | null {
  if (rows.length < 6) return null
  const X = standardise(rows)
  const maxK = Math.min(5, rows.length - 1)
  const runs = new Map<number, number[]>()
  const silhouettes: MiningResult['silhouettes'] = []
  for (let k = 2; k <= maxK; k++) {
    const { labels } = kmeans(X, k)
    runs.set(k, labels)
    const sizes = Array.from({ length: k }, (_, j) => labels.filter(l => l === j).length)
    silhouettes.push({ k, score: silhouette(X, labels), smallest: Math.min(...sizes) })
  }
  let k: number
  if (chosenK !== 'auto') k = Math.min(Math.max(2, chosenK), maxK)
  else {
    const ok = silhouettes.filter(s => s.smallest >= 3)
    k = ok.find(s => s.score >= 0.25)?.k ?? (ok.length ? ok.reduce((a, b) => (b.score > a.score ? b : a)).k : 2)
  }
  const raw = runs.get(k)!

  // Name groups A, B, C… from largest to smallest so the letters stay stable
  const order = Array.from({ length: k }, (_, j) => j).sort((a, b) => {
    const na = raw.filter(l => l === a).length, nb = raw.filter(l => l === b).length
    if (nb !== na) return nb - na
    return mean(rows.filter((_, i) => raw[i] === a).map(estFare)) - mean(rows.filter((_, i) => raw[i] === b).map(estFare))
  })
  const labels = raw.map(l => order.indexOf(l))

  const all = {
    travel: mean(rows.map(r => r.travel)), trips: mean(rows.map(trips)), fare: mean(rows.map(r => r.fare)),
    sdTravel: Math.sqrt(mean(rows.map(r => (r.travel - mean(rows.map(x => x.travel))) ** 2))),
  }
  const clusters: ClusterProfile[] = Array.from({ length: k }, (_, j) => {
    const idx = labels.flatMap((l, i) => (l === j ? [i] : []))
    const rs = idx.map(i => rows[i])
    const p: ClusterProfile = {
      letter: String.fromCharCode(65 + j), members: idx, n: rs.length, firstYear: rs.filter(r => r.year === 1).length,
      travel: mean(rs.map(r => r.travel)), fare: mean(rs.map(r => r.fare)), enr: mean(rs.map(r => r.enr)), clr: mean(rs.map(r => r.clr)),
      trips: mean(rs.map(trips)), wait: mean(rs.map(r => r.wait)), rejected: rs.filter(r => r.rejected).length, missed: rs.filter(r => r.missed).length,
      estFare: mean(rs.map(estFare)), estHours: mean(rs.map(estHours)), tags: [],
    }
    if (p.travel <= all.travel - 0.4 * all.sdTravel) p.tags.push('Nearby')
    if (p.travel >= all.travel + 0.4 * all.sdTravel) p.tags.push('Distant')
    if (p.firstYear / p.n >= 0.6) p.tags.push('Mostly first-year')
    if (p.trips >= all.trips * 1.25) p.tags.push('Many trips')
    if (p.missed / p.n >= 0.67) p.tags.push('Missed class or work')
    if (p.rejected / p.n >= 0.67) p.tags.push('Documents rejected')
    if (!p.tags.length) p.tags.push('Typical burden')
    return p
  })

  return {
    rows, k, labels, silhouettes,
    silhouette: silhouettes.find(s => s.k === k)!.score,
    agreement: adjustedRand(labels, ward(X, k)),
    clusters,
    overall: {
      trips: mean(rows.map(trips)), estFare: mean(rows.map(estFare)), estHours: mean(rows.map(estHours)),
      rejectedPct: (rows.filter(r => r.rejected).length / rows.length) * 100,
      missedPct: (rows.filter(r => r.missed).length / rows.length) * 100,
      medianFare: median(rows.map(r => r.fare)),
    },
  }
}

// ── Reading the Google Forms export ─────────────────────────────────────────

/** Minimal CSV reader that handles quoted fields, commas and line breaks inside quotes. */
export function parseCsv(text: string): string[][] {
  const out: string[][] = []
  let row: string[] = [], field = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++ }
      else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field); field = ''
      if (row.some(v => v.trim() !== '')) out.push(row)
      row = []
    } else field += c
  }
  row.push(field)
  if (row.some(v => v.trim() !== '')) out.push(row)
  return out
}

/** Turns the response sheet of the questionnaire into rows; skips non-students and incomplete answers. */
export function rowsFromForm(table: string[][]): { rows: BurdenRow[]; skipped: number } {
  const [head, ...body] = table
  if (!head) return { rows: [], skipped: 0 }
  const h = head.map(x => x.toLowerCase())
  const col = (...keys: string[]) => h.findIndex(x => keys.every(k => x.includes(k)))
  const c = {
    name: col('name'), role: col('role'), year: col('year level'), program: col('program'),
    travel: col('travel time'), fare: col('fare'), enr: col('last enrollment'), clr: col('last clearance'),
    wait: col('longest'), rejected: col('rejected'), missed: col('miss'),
  }
  if ([c.travel, c.fare, c.enr, c.clr, c.wait].some(i => i < 0)) throw new Error('This file does not look like the questionnaire responses: the travel, fare, trips, or waiting columns are missing.')
  const num = (v: string | undefined) => { const n = Number(String(v ?? '').replace(/[^0-9.]/g, '')); return String(v ?? '').trim() === '' || Number.isNaN(n) ? null : n }
  const yes = (v: string | undefined) => (/^\s*yes/i.test(v ?? '') ? 1 : 0) as 0 | 1
  const rows: BurdenRow[] = []
  let skipped = 0
  for (const r of body) {
    if (c.role >= 0 && !/student/i.test(r[c.role] ?? '')) continue
    const v = { travel: num(r[c.travel]), fare: num(r[c.fare]), enr: num(r[c.enr]), clr: num(r[c.clr]), wait: num(r[c.wait]) }
    if (Object.values(v).some(x => x === null)) { skipped++; continue }
    rows.push({
      name: c.name >= 0 ? (r[c.name] ?? '').trim() || undefined : undefined,
      year: Number((r[c.year] ?? '').match(/\d/)?.[0] ?? 1), program: c.program >= 0 ? (r[c.program] ?? '').trim() : '',
      travel: v.travel!, fare: v.fare!, enr: v.enr!, clr: v.clr!, wait: v.wait!,
      rejected: yes(r[c.rejected]), missed: yes(r[c.missed]),
    })
  }
  return { rows, skipped }
}
