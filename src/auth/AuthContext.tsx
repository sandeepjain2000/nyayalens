import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { isBackendConfigured, requireClient, supabase } from '../lib/backend'

export interface MyProfile {
  id: string
  display_name: string
  display_name_confirmed: boolean
  avatar_url: string | null
  show_avatar: boolean
  role: 'user' | 'moderator' | 'admin'
  account_status: 'active' | 'suspended'
  created_at: string
}

export type AuthState = 'unconfigured' | 'loading' | 'signedOut' | 'signingIn' | 'signedIn'

interface Ctx {
  state: AuthState
  session: Session | null
  profile: MyProfile | null
  /** A message to show once about how the last sign-in attempt ended (cancelled, failed, expired). */
  notice: string | null
  clearNotice: () => void
  signInWithGoogle: (next?: string) => Promise<void>
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
  isModerator: boolean
  isAdmin: boolean
}

const AuthCtx = createContext<Ctx | null>(null)
const NEXT_KEY = 'nyayalens.next'

/** Only same-site in-app paths may be used as a post-login destination: prevents open redirects. */
export function safeNext(p: string | null | undefined): string | null {
  if (!p || p.length > 300) return null
  if (!p.startsWith('/') || p.startsWith('//') || p.includes('\\') || /^\/[a-z][a-z0-9+.-]*:/i.test(p)) return null
  return /^\/[A-Za-z0-9\-._~/?=&%#:,@+]*$/.test(p) ? p : null
}

function readUrlAuthError(): string | null {
  try {
    const q = new URLSearchParams(window.location.search)
    const err = q.get('error') ?? q.get('error_code')
    if (!err) return null
    const clean = new URL(window.location.href)
    ;['error', 'error_code', 'error_description'].forEach((k) => clean.searchParams.delete(k))
    window.history.replaceState({}, document.title, clean.toString())
    return err === 'access_denied' ? 'Sign-in was cancelled. You can try again whenever you like.' : 'Google sign-in did not complete. Please try again.'
  } catch { return null }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(isBackendConfigured ? 'loading' : 'unconfigured')
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<MyProfile | null>(null)
  const [notice, setNotice] = useState<string | null>(() => readUrlAuthError())
  const intentionalSignOut = useRef(false)

  const loadProfile = useCallback(async () => {
    if (!supabase) return
    // ensure_profile is idempotent: it is a safety net in case the database trigger has not created the row yet
    const { data, error } = await supabase.rpc('ensure_profile')
    if (!error && data) setProfile(data as MyProfile)
  }, [])

  useEffect(() => {
    if (!supabase) return
    let live = true
    supabase.auth.getSession().then(async ({ data }) => {
      if (!live) return
      setSession(data.session)
      if (data.session) { await loadProfile(); if (live) setState('signedIn') } else setState('signedOut')
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'SIGNED_OUT') {
        setProfile(null); setState('signedOut')
        if (!intentionalSignOut.current) setNotice('Your session has expired. Sign in again to continue.')
        intentionalSignOut.current = false
      } else if (s) {
        // do not call Supabase inside this callback directly (it can deadlock); defer
        setTimeout(async () => {
          await loadProfile()
          setState('signedIn')
          if (event === 'SIGNED_IN') {
            const next = safeNext(window.sessionStorage.getItem(NEXT_KEY))
            window.sessionStorage.removeItem(NEXT_KEY)
            if (next) window.location.hash = '#' + next
          }
        }, 0)
      }
    })
    return () => { live = false; sub.subscription.unsubscribe() }
  }, [loadProfile])

  const signInWithGoogle = useCallback(async (next?: string) => {
    const sb = requireClient()
    const n = safeNext(next ?? window.location.hash.replace(/^#/, ''))
    if (n) window.sessionStorage.setItem(NEXT_KEY, n); else window.sessionStorage.removeItem(NEXT_KEY)
    setState('signingIn'); setNotice(null)
    // Google is the ONLY provider. The redirect URL must be listed under Authentication > URL configuration in Supabase.
    const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${window.location.origin}${import.meta.env.BASE_URL}` } })
    if (error) { setState('signedOut'); setNotice('Google sign-in could not start. Please try again.') }
  }, [])

  const signOut = useCallback(async () => {
    intentionalSignOut.current = true
    await supabase?.auth.signOut()
    setProfile(null); setSession(null); setState('signedOut')
  }, [])

  const value = useMemo<Ctx>(() => ({
    state, session, profile, notice, clearNotice: () => setNotice(null), signInWithGoogle, signOut, refreshProfile: loadProfile,
    isModerator: profile?.account_status === 'active' && (profile.role === 'moderator' || profile.role === 'admin'),
    isAdmin: profile?.account_status === 'active' && profile.role === 'admin',
  }), [state, session, profile, notice, signInWithGoogle, signOut, loadProfile])

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}

export function useAuth(): Ctx {
  const c = useContext(AuthCtx)
  if (!c) throw new Error('useAuth must be used inside AuthProvider')
  return c
}
