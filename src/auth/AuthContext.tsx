import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { apiBase, call, clearToken, getToken, isBackendConfigured, setToken } from '../lib/backend'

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
  /** Present only while signed in. Shaped like a minimal session so pages can read session?.user.id. */
  session: { user: { id: string } } | null
  profile: MyProfile | null
  /** A message to show once about how the last sign-in attempt ended (cancelled, failed, expired). */
  notice: string | null
  clearNotice: () => void
  signInWithGoogle: (next?: string) => Promise<void>
  /** Finishes sign-in on the /auth/callback page. Returns the in-app path to go to, or null on failure. */
  completeSignIn: (code: string, next: string | null) => Promise<string | null>
  reportSignInError: (code: string) => void
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
  isModerator: boolean
  isAdmin: boolean
}

const AuthCtx = createContext<Ctx | null>(null)
const VERIFIER_KEY = 'nyayalens.verifier'

/** Only same-site in-app paths may be used as a post-login destination: prevents open redirects. */
export function safeNext(p: string | null | undefined): string | null {
  if (!p || p.length > 300) return null
  if (!p.startsWith('/') || p.startsWith('//') || p.includes('\\') || /^\/[a-z][a-z0-9+.-]*:/i.test(p)) return null
  return /^\/[A-Za-z0-9\-._~/?=&%#:,@+]*$/.test(p) ? p : null
}

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const sha256Hex = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((x) => x.toString(16).padStart(2, '0')).join('')

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(isBackendConfigured ? 'loading' : 'unconfigured')
  const [profile, setProfile] = useState<MyProfile | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const intentionalSignOut = useRef(false)

  const loadProfile = useCallback(async () => {
    if (!getToken()) return
    setProfile(await call<MyProfile>('me.get'))
  }, [])

  useEffect(() => {
    if (!isBackendConfigured) return
    let live = true
    if (!getToken()) { setState('signedOut'); return }
    loadProfile().then(() => live && setState('signedIn')).catch(() => { if (live) { clearToken(); setProfile(null); setState('signedOut') } })
    return () => { live = false }
  }, [loadProfile])

  // The API tells us (via this event) when a stored token is no longer accepted: expired, signed out elsewhere, or account suspended.
  useEffect(() => {
    const h = () => {
      clearToken(); setProfile(null); setState('signedOut')
      if (!intentionalSignOut.current) setNotice('Your session has expired. Sign in again to continue.')
      intentionalSignOut.current = false
    }
    window.addEventListener('nyayalens:unauthorized', h)
    return () => window.removeEventListener('nyayalens:unauthorized', h)
  }, [])

  const signInWithGoogle = useCallback(async (next?: string) => {
    if (!isBackendConfigured) return
    setState('signingIn'); setNotice(null)
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)))
    window.sessionStorage.setItem(VERIFIER_KEY, verifier)           // only this browser tab can finish the sign-in it started
    const n = safeNext(next ?? window.location.hash.replace(/^#/, '')) ?? '/'
    const q = new URLSearchParams({ next: n, challenge: await sha256Hex(verifier) })
    window.location.assign(`${apiBase}/auth/google/start?${q}`)
  }, [])

  const completeSignIn = useCallback(async (code: string, next: string | null) => {
    const verifier = window.sessionStorage.getItem(VERIFIER_KEY) ?? ''
    window.sessionStorage.removeItem(VERIFIER_KEY)
    try {
      if (!verifier) throw new Error('missing verifier')
      const r = await call<{ token: string; profile: MyProfile }>('auth.exchange', { code, verifier })
      setToken(r.token); setProfile(r.profile); setState('signedIn'); setNotice(null)
      return safeNext(next) ?? '/'
    } catch {
      setState((s) => (s === 'unconfigured' ? s : 'signedOut')); setNotice('Google sign-in did not complete. Please try again.')
      return null
    }
  }, [])

  const reportSignInError = useCallback((code: string) => {
    setState((s) => (s === 'unconfigured' ? s : getToken() ? 'signedIn' : 'signedOut'))
    setNotice(code === 'access_denied' ? 'Sign-in was cancelled. You can try again whenever you like.' : 'Google sign-in did not complete. Please try again.')
  }, [])

  const signOut = useCallback(async () => {
    intentionalSignOut.current = true
    try { await call('auth.logout') } catch { /* the local sign-out below still happens */ }
    clearToken(); setProfile(null); setState('signedOut'); intentionalSignOut.current = false
  }, [])

  const value = useMemo<Ctx>(() => ({
    state, session: profile ? { user: { id: profile.id } } : null, profile, notice, clearNotice: () => setNotice(null),
    signInWithGoogle, completeSignIn, reportSignInError, signOut, refreshProfile: loadProfile,
    isModerator: profile?.account_status === 'active' && (profile.role === 'moderator' || profile.role === 'admin'),
    isAdmin: profile?.account_status === 'active' && profile.role === 'admin',
  }), [state, profile, notice, signInWithGoogle, completeSignIn, reportSignInError, signOut, loadProfile])

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}

export function useAuth(): Ctx {
  const c = useContext(AuthCtx)
  if (!c) throw new Error('useAuth must be used inside AuthProvider')
  return c
}
