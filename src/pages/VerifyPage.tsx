import { useEffect, useState } from 'react'
import { CmdiLogo, Ic } from '../components/ui'
import { supabase } from '../lib/supabase'

interface Result { valid: boolean; student_name: string; student_no: string; program: string | null; school_year: string; term: string; status: string; units: number }

/** Public page opened by scanning a COR QR code. No login needed; shows only minimal info. */
export function VerifyPage({ code }: { code: string }) {
  const [result, setResult] = useState<Result | null | undefined>(undefined)

  useEffect(() => {
    if (!/^[a-f0-9]{6,64}$/i.test(code)) { setResult(null); return }
    supabase.rpc('verify_registration', { p_code: code }).then(({ data, error }) => {
      if (error) return setResult(null)
      const row = Array.isArray(data) ? data[0] : data
      setResult(row ? (row as Result) : null)
    })
  }, [code])

  return (
    <div className="min-h-screen bg-[#f6f8f6] flex items-center justify-center p-5">
      <div className="w-full max-w-md bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="bg-[#003d00] text-white px-6 py-5 flex items-center gap-3">
          <CmdiLogo size="md" />
          <div><p className="text-sm font-bold" style={{ fontFamily: 'DM Serif Display, serif' }}>CMDI Registration Check</p><p className="text-[11px] text-green-300">Certificate of Registration verification</p></div>
        </div>
        <div className="p-6">
          {result === undefined && <p className="text-sm text-gray-400 text-center py-6">Checking…</p>}
          {result === null && (
            <div className="text-center py-4">
              <div className="w-14 h-14 mx-auto rounded-full bg-red-100 text-red-500 flex items-center justify-center mb-3 scale-125">{Ic.x}</div>
              <p className="text-lg font-bold text-red-700">Not valid</p>
              <p className="text-sm text-gray-500 mt-1">This code doesn't match any approved registration. The document may be fake, cancelled, or mistyped.</p>
            </div>
          )}
          {result && (
            <div>
              <div className="text-center mb-5">
                <div className="w-14 h-14 mx-auto rounded-full bg-green-100 text-[#008000] flex items-center justify-center mb-3 scale-125">{Ic.check}</div>
                <p className="text-lg font-bold text-green-700">Valid registration</p>
                <p className="text-xs text-gray-400">Officially enrolled at CARD-MRI Development Institute</p>
              </div>
              <dl className="divide-y divide-gray-100 border border-gray-100 rounded-xl text-sm">
                {[
                  ['Student', result.student_name],
                  ['Student no.', result.student_no],
                  ['Program', result.program ?? '—'],
                  ['School year', result.school_year],
                  ['Term', result.term],
                  ['Units', String(Number(result.units))],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between px-4 py-2.5"><dt className="text-gray-400">{k}</dt><dd className="font-semibold text-gray-800">{v}</dd></div>
                ))}
              </dl>
              <p className="text-[11px] text-gray-400 mt-4 text-center">Only the student's name initial and enrollment facts are shown, to protect their privacy.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
