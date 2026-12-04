import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { supabase, friendlyError, openedFromRecoveryLink, type DbProfile, type DbStudent, type DbProgram } from '../lib/supabase'

interface SignUpInput {
  firstName: string
  lastName: string
  email: string
  phone: string
  password: string
}

interface AuthValue {
  session: Session | null
  /** Supabase Auth user (verified phone, pending new email, etc.) */
  user: User | null
  /** True while the user must choose a new password (opened a reset link, or verified an SMS code) */
  recovery: boolean
  startRecovery: () => void
  finishRecovery: () => void
  profile: DbProfile | null
  /** The student's row in public.students. null = has not finished onboarding (or is not a student). */
  student: DbStudent | null
  program: DbProgram | null
  loading: boolean
  /** Message to show on the login screen (for example, "account deactivated"). */
  notice: string
  signIn: (email: string, password: string) => Promise<string | null>
  /** Returns { error } or { needsConfirmation: true } when Supabase requires an email link first. */
  signUp: (input: SignUpInput) => Promise<{ error: string | null; needsConfirmation: boolean }>
  signOut: () => Promise<void>
  /** Re-reads the profile and student rows (call after onboarding or a role change). */
  refresh: () => Promise<void>
}

const AuthContext = createContext<AuthValue | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<DbProfile | null>(null)
  const [student, setStudent] = useState<DbStudent | null>(null)
  const [program, setProgram] = useState<DbProgram | null>(null)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState('')
  const [recovery, setRecovery] = useState(openedFromRecoveryLink)
  const loadedFor = useRef<string | null>(null)

  const loadUser = useCallback(async (userId: string) => {
    const { data: prof, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle()
    if (error || !prof) {
      // The signup trigger creates the profile; if it is missing the SQL was not run correctly.
      setNotice(error ? friendlyError(error) : 'Your account profile was not found. Ask the registrar for help.')
      await supabase.auth.signOut()
      setProfile(null); setStudent(null); setProgram(null)
      return
    }
    if (!prof.is_active) {
      setNotice('This account has been deactivated. Please contact the registrar.')
      await supabase.auth.signOut()
      setProfile(null); setStudent(null); setProgram(null)
      return
    }
    setProfile(prof as DbProfile)

    if (prof.role === 'student') {
      const { data: st } = await supabase.from('students').select('*').eq('id', userId).maybeSingle()
      setStudent((st as DbStudent) ?? null)
      if (st?.program_id) {
        const { data: pr } = await supabase.from('programs').select('*').eq('id', st.program_id).maybeSingle()
        setProgram((pr as DbProgram) ?? null)
      } else {
        setProgram(null)
      }
    } else {
      setStudent(null); setProgram(null)
    }
  }, [])

  useEffect(() => {
    let active = true
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return
      setSession(data.session)
      if (data.session) {
        loadedFor.current = data.session.user.id
        await loadUser(data.session.user.id)
      }
      if (active) setLoading(false)
    })

    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      setSession(next)
      if (!next) {
        loadedFor.current = null
        setProfile(null); setStudent(null); setProgram(null)
        return
      }
      if (loadedFor.current !== next.user.id) {
        loadedFor.current = next.user.id
        // Run outside the auth callback (Supabase recommends not awaiting inside it).
        setLoading(true)
        setTimeout(() => { loadUser(next.user.id).finally(() => setLoading(false)) }, 0)
      }
    })
    return () => { active = false; sub.subscription.unsubscribe() }
  }, [loadUser])

  const signIn = useCallback(async (email: string, password: string) => {
    setNotice('')
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    return error ? friendlyError(error) : null
  }, [])

  const signUp = useCallback(async (input: SignUpInput) => {
    setNotice('')
    const email = input.email.trim().toLowerCase()
    // One email = one account. If someone started a sign-up with this email but never confirmed it,
    // remove that abandoned attempt so the real owner can register. Confirmed accounts are never removed.
    await supabase.rpc('clear_unconfirmed_signup', { p_email: email })
    const { data, error } = await supabase.auth.signUp({
      email,
      password: input.password,
      options: {
        // Only names and phone are sent. The role is ALWAYS set to 'student' by the database trigger.
        data: { first_name: input.firstName.trim(), last_name: input.lastName.trim(), phone: input.phone.trim() },
        emailRedirectTo: window.location.origin,
      },
    })
    if (error) return { error: friendlyError(error), needsConfirmation: false }
    // Supabase returns a user with no identities when the email is already registered.
    if (data.user && data.user.identities && data.user.identities.length === 0) {
      return { error: 'An account with this email already exists. Sign in instead.', needsConfirmation: false }
    }
    return { error: null, needsConfirmation: !data.session }
  }, [])

  const signOut = useCallback(async () => {
    setRecovery(false)
    await supabase.auth.signOut()
  }, [])

  const startRecovery = useCallback(() => setRecovery(true), [])
  const finishRecovery = useCallback(() => {
    setRecovery(false)
    if (window.location.pathname.startsWith('/reset-password') || window.location.hash) window.history.replaceState(null, '', '/')
  }, [])

  const refresh = useCallback(async () => {
    if (session) await loadUser(session.user.id)
  }, [session, loadUser])

  return (
    <AuthContext.Provider value={{ session, user: session?.user ?? null, recovery, startRecovery, finishRecovery, profile, student, program, loading, notice, signIn, signUp, signOut, refresh }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
