import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { CmdiLogo, Ic } from '../components/ui'
import { supabase } from '../lib/supabase'
import { formatSchedule, type MyEnrollment, type SectionRow, type Term } from '../lib/enrollment'

export const verifyUrl = (code: string) => `${window.location.origin}/verify/${code}`

/** Certificate of Registration with a QR code anyone can scan to confirm it's real. */
export function CorPage({ student, enrollment, sections, term, onGoEnroll }: {
  student: { name: string; studentNo: string; program: string; programName?: string; yearLevel: number; email: string }
  enrollment: MyEnrollment | null
  sections: SectionRow[]
  term: Term | null
  onGoEnroll: () => void
}) {
  const [qr, setQr] = useState('')
  const [schoolYear, setSchoolYear] = useState('')
  const code = enrollment?.verification_code

  useEffect(() => {
    if (code) QRCode.toDataURL(verifyUrl(code), { margin: 1, width: 360, color: { dark: '#003d00' } }).then(setQr)
  }, [code])
  useEffect(() => {
    if (term) supabase.from('school_years').select('label').eq('id', term.school_year_id).maybeSingle().then(({ data }) => setSchoolYear(data?.label ?? ''))
  }, [term])

  if (!enrollment || enrollment.status !== 'approved') {
    return (
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-10 text-center max-w-xl mx-auto">
        <div className="w-12 h-12 mx-auto rounded-xl bg-gray-100 text-gray-500 flex items-center justify-center mb-4">{Ic.lock}</div>
        <h3 className="text-lg font-bold text-gray-900" style={{ fontFamily: 'DM Serif Display, serif' }}>Your COR isn't ready yet</h3>
        <p className="text-sm text-gray-500 mt-2">The Certificate of Registration appears once the Registrar approves your enrollment.</p>
        <button onClick={onGoEnroll} className="mt-6 px-5 py-2.5 rounded-xl bg-[#005a00] hover:bg-[#004000] text-white text-sm font-semibold">Go to Enrollment</button>
      </div>
    )
  }

  const units = sections.reduce((a, s) => a + s.units, 0)
  return (
    <div>
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div>
          <h2 className="text-[1.65rem] font-bold text-gray-900" style={{ fontFamily: 'DM Serif Display, serif' }}>Certificate of Registration</h2>
          <p className="text-sm text-gray-400 mt-1">Show the QR code to the guard or any office. Scanning it confirms you're officially enrolled.</p>
        </div>
        <button onClick={() => window.print()} className="px-5 py-2.5 rounded-xl bg-[#005a00] hover:bg-[#004000] text-white text-sm font-semibold self-start">Print / Save as PDF</button>
      </div>

      <div className="print-area bg-white rounded-2xl border border-gray-200 shadow-sm p-6 md:p-10 max-w-4xl mx-auto">
        <div className="flex items-center gap-4 border-b-2 border-[#003d00] pb-5">
          <CmdiLogo size="lg" />
          <div className="flex-1">
            <p className="text-xl font-bold text-[#003d00]" style={{ fontFamily: 'DM Serif Display, serif' }}>CARD-MRI Development Institute</p>
            <p className="text-xs text-gray-500 uppercase tracking-widest mt-0.5">Certificate of Registration</p>
          </div>
          <div className="text-right text-xs text-gray-500">
            <p className="font-semibold text-gray-800">{schoolYear ? `AY ${schoolYear}` : ''}</p>
            <p>{term?.name}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-6 mt-6">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
            <div><dt className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">Student name</dt><dd className="font-semibold text-gray-900">{student.name}</dd></div>
            <div><dt className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">Student number</dt><dd className="font-mono font-semibold text-gray-900">{student.studentNo}</dd></div>
            <div><dt className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">Program</dt><dd className="text-gray-800">{student.programName ?? student.program}</dd></div>
            <div><dt className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">Year level</dt><dd className="text-gray-800">Year {student.yearLevel}</dd></div>
            <div><dt className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">Status</dt><dd className="text-green-700 font-semibold">Officially enrolled</dd></div>
            <div><dt className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">Approved</dt><dd className="text-gray-800">{enrollment.approved_at ? new Date(enrollment.approved_at).toLocaleDateString('en-PH', { dateStyle: 'long' }) : '—'}</dd></div>
          </dl>
          <div className="text-center">
            {qr ? <img src={qr} alt="Verification QR code" className="w-40 h-40 mx-auto" /> : <div className="w-40 h-40 bg-gray-100 rounded-lg" />}
            <p className="text-[10px] text-gray-400 mt-1">Scan to verify</p>
            <p className="text-[10px] font-mono text-gray-500">{code}</p>
          </div>
        </div>

        <table className="w-full text-left mt-8 border border-gray-200">
          <thead><tr className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500">
            <th className="px-3 py-2 border-b border-gray-200">Code</th><th className="px-3 py-2 border-b border-gray-200">Subject</th>
            <th className="px-3 py-2 border-b border-gray-200">Section</th><th className="px-3 py-2 border-b border-gray-200">Schedule</th>
            <th className="px-3 py-2 border-b border-gray-200">Room</th><th className="px-3 py-2 border-b border-gray-200">Teacher</th>
            <th className="px-3 py-2 border-b border-gray-200 text-right">Units</th>
          </tr></thead>
          <tbody className="text-xs">
            {sections.map(s => (
              <tr key={s.id} className="border-b border-gray-100">
                <td className="px-3 py-2 font-mono font-semibold">{s.course_code}</td><td className="px-3 py-2">{s.course_title}</td>
                <td className="px-3 py-2">{s.section_name}</td><td className="px-3 py-2 whitespace-nowrap">{formatSchedule(s)}</td>
                <td className="px-3 py-2">{s.room ?? 'TBA'}</td><td className="px-3 py-2">{s.teacher_name}</td>
                <td className="px-3 py-2 text-right font-semibold">{s.units}</td>
              </tr>
            ))}
            <tr><td colSpan={6} className="px-3 py-2 text-right font-semibold text-gray-600">Total units</td><td className="px-3 py-2 text-right font-bold">{units}</td></tr>
          </tbody>
        </table>

        <p className="text-[10px] text-gray-400 mt-6">This document was generated online by the CMDI Student Portal. Its authenticity can be checked by scanning the QR code or visiting {verifyUrl(code!)}. No signature is required.</p>
      </div>
    </div>
  )
}
