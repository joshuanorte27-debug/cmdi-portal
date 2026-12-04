// Supabase Edge Function: "Send SMS" Auth Hook → Semaphore (Philippine SMS provider)
//
// Supabase Auth calls this whenever it needs to text a 6-digit code:
//   • verifying a mobile number in My Account (phone change)
//   • "Forgot password → Text me a code"
// It sends the text through Semaphore (https://semaphore.co), which delivers to PH networks.
//
// Secrets to set (Supabase → Edge Functions → Secrets):
//   SEND_SMS_HOOK_SECRET   the secret Supabase shows when you enable the Send SMS hook (v1,whsec_...)
//   SEMAPHORE_API_KEY      from your Semaphore dashboard
//   SEMAPHORE_SENDER_NAME  optional: your approved sender name (leave unset to use Semaphore's default)
//
// Deploy with "Verify JWT" turned OFF: Supabase Auth signs the request with the hook secret instead.

import { Webhook } from 'npm:standardwebhooks@1.0.0'

const SEMAPHORE_URL = Deno.env.get('SEMAPHORE_URL') ?? 'https://api.semaphore.co/api/v4/messages'

interface HookPayload {
  user?: { id?: string; phone?: string; new_phone?: string; phone_change?: string }
  sms?: { otp?: string; sms_type?: string }
}

function reply(status: number, message?: string): Response {
  // Supabase Auth reads { error: { http_code, message } } and shows the message to the app.
  const body = message ? { error: { http_code: status, message } } : {}
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

/** "639171234567" / "+639171234567" / "09171234567" -> "09171234567" (Semaphore's local format) */
function toLocalPH(raw: string): string | null {
  const m = raw.replace(/[^\d]/g, '').match(/^(?:63|0)?(9\d{9})$/)
  return m ? `0${m[1]}` : null
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') return reply(405, 'Method not allowed')

  const secret = (Deno.env.get('SEND_SMS_HOOK_SECRET') ?? '').replace(/^v1,whsec_/, '')
  const apiKey = Deno.env.get('SEMAPHORE_API_KEY') ?? ''
  if (!secret || !apiKey) return reply(500, 'Text messages are not configured yet (missing hook secret or Semaphore API key).')

  // 1. Only accept requests signed by our own Supabase project.
  const payload = await req.text()
  let data: HookPayload
  try {
    data = new Webhook(secret).verify(payload, Object.fromEntries(req.headers)) as HookPayload
  } catch {
    return reply(401, 'Invalid hook signature')
  }

  const otp = data.sms?.otp ?? ''
  // When verifying a NEW number, the code must go to the new number, not the old one.
  const isPhoneChange = data.sms?.sms_type === 'phone_change' || Boolean(data.user?.new_phone || data.user?.phone_change)
  const target = (isPhoneChange ? (data.user?.new_phone || data.user?.phone_change) : data.user?.phone) || data.user?.phone || ''
  const number = toLocalPH(target)
  if (!/^\d{4,10}$/.test(otp)) return reply(400, 'Missing verification code')
  if (!number) return reply(400, 'Only Philippine mobile numbers (09XX XXX XXXX) are supported.')

  // 2. Send the text through Semaphore.
  const form = new URLSearchParams({
    apikey: apiKey,
    number,
    message: `CMDI Portal: your verification code is ${otp}. It expires in a few minutes. Never share this code with anyone, including school staff.`,
  })
  const sender = Deno.env.get('SEMAPHORE_SENDER_NAME')
  if (sender) form.set('sendername', sender)

  try {
    const res = await fetch(SEMAPHORE_URL, { method: 'POST', body: form })
    const text = await res.text()
    let parsed: unknown = null
    try { parsed = JSON.parse(text) } catch { /* not JSON */ }
    // Semaphore answers with a list of queued messages on success, or an object of field errors.
    if (!res.ok || !Array.isArray(parsed) || parsed.length === 0) {
      console.error('Semaphore rejected the message', res.status, text.slice(0, 300))
      return reply(502, 'The SMS provider could not send the code. Please try again or use email instead.')
    }
    const status = String((parsed[0] as { status?: string }).status ?? '').toLowerCase()
    if (status === 'failed' || status === 'refunded') {
      console.error('Semaphore message failed', text.slice(0, 300))
      return reply(502, 'The text message could not be delivered. Check the number or use email instead.')
    }
  } catch (err) {
    console.error('Could not reach Semaphore', err)
    return reply(502, 'Could not reach the SMS provider. Please try again later.')
  }

  return reply(200)
})
