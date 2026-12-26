import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from './AuthContext'
import { unreadCount } from '../community/api'

/** Google's multicolour "G" (brand mark). The button text follows Google's "Continue with Google" wording. */
export function GoogleG({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  )
}

export function GoogleButton({ next, label = 'Continue with Google', className = '' }: { next?: string; label?: string; className?: string }) {
  const { signInWithGoogle, state } = useAuth()
  const busy = state === 'signingIn' || state === 'loading'
  return (
    <button type="button" disabled={busy} onClick={() => void signInWithGoogle(next)}
      className={`inline-flex items-center justify-center gap-2.5 rounded-sm border border-[#747775] bg-white px-3.5 py-2 text-[0.88rem] font-semibold text-[#1f1f1f] transition-colors hover:bg-[#f2f2f2] disabled:opacity-60 ${className}`}>
      <GoogleG />
      {state === 'signingIn' ? 'Opening Google…' : label}
    </button>
  )
}

export function AuthButton() {
  const { state, profile, signOut, isModerator, isAdmin } = useAuth()
  const [open, setOpen] = useState(false)
  const [unread, setUnread] = useState(0)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  useEffect(() => {
    if (state !== 'signedIn') return
    let live = true
    const load = () => unreadCount().then((n) => live && setUnread(n)).catch(() => undefined)
    load()
    const t = window.setInterval(load, 60000)
    return () => { live = false; window.clearInterval(t) }
  }, [state])

  if (state === 'unconfigured') return <span className="hidden text-xs text-muted xl:inline" title="Community sign-in needs the backend to be configured">Sign-in not configured</span>
  if (state === 'loading') return <span className="text-xs text-muted">Checking sign-in…</span>
  if (state !== 'signedIn' || !profile) return <GoogleButton />

  const initial = profile.display_name.slice(0, 1).toUpperCase()
  return (
    <div className="relative" ref={ref}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-sm border border-rule bg-white px-2 py-1.5 text-sm font-semibold text-navy-900 hover:border-navy-700">
        {profile.show_avatar && profile.avatar_url
          ? <img src={profile.avatar_url} alt="" referrerPolicy="no-referrer" className="h-6 w-6 rounded-full" />
          : <span className="grid h-6 w-6 place-items-center rounded-full bg-navy-900 text-xs text-white">{initial}</span>}
        <span className="max-w-[9rem] truncate">{profile.display_name}</span>
        {unread > 0 && <span aria-label={`${unread} unread notifications`} className="rounded-full bg-gold-500 px-1.5 text-[0.7rem] text-navy-950">{unread}</span>}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-50 mt-1 w-52 rounded-sm border border-rule bg-white p-1 text-sm shadow-lg">
          <Link role="menuitem" onClick={() => setOpen(false)} className="block rounded-sm px-3 py-2 hover:bg-paper-2" to="/account">Account</Link>
          <Link role="menuitem" onClick={() => setOpen(false)} className="block rounded-sm px-3 py-2 hover:bg-paper-2" to="/notifications">Notifications{unread > 0 ? ` (${unread})` : ''}</Link>
          {isModerator && <Link role="menuitem" onClick={() => setOpen(false)} className="block rounded-sm px-3 py-2 hover:bg-paper-2" to="/moderation">Moderation</Link>}
          {isAdmin && <Link role="menuitem" onClick={() => setOpen(false)} className="block rounded-sm px-3 py-2 hover:bg-paper-2" to="/admin/cases">Case library</Link>}
          {isAdmin && <Link role="menuitem" onClick={() => setOpen(false)} className="block rounded-sm px-3 py-2 hover:bg-paper-2" to="/admin/storage">Document storage</Link>}
          <button role="menuitem" type="button" onClick={() => { setOpen(false); void signOut() }} className="block w-full rounded-sm px-3 py-2 text-left hover:bg-paper-2">Sign out</button>
        </div>
      )}
    </div>
  )
}
