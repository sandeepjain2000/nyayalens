import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { GoogleButton } from '../auth/AuthButton'
import { isBackendConfigured } from '../lib/backend'
import type { Discussion } from './api'
import { Container, Empty } from '../components/ui'

export const OPINION_NOTE = 'Discussions are individual opinions. They are not official judicial findings and not legal advice.'

export function ago(iso: string): string {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} d ago`
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Wraps any page that needs the backend. Shows an honest "not configured" state instead of fake data. */
export function NeedsBackend({ children, feature = 'This feature' }: { children: ReactNode; feature?: string }) {
  if (isBackendConfigured) return <>{children}</>
  return (
    <Container className="py-16">
      <Empty title={`${feature} is not switched on for this deployment`}>
        <p className="mx-auto max-w-xl text-left">
          Community discussions, sign-in and the AI window need the NyayaLens API (a Cloudflare Worker with a Turso database), which has not been configured for this site. The rest of NyayaLens works without it.
          The administrator can switch these features on by following <strong>docs/SETUP.md</strong>. Nothing here is simulated: no discussions or accounts exist until the backend is connected.
        </p>
      </Empty>
    </Container>
  )
}

/** Shown in place of a write form when the visitor is not signed in. Reading never requires an account. */
export function SignInPrompt({ what }: { what: string }) {
  const { state, notice, clearNotice } = useAuth()
  const loc = useLocation()
  if (state === 'signedIn') return null
  return (
    <div className="rounded-sm border border-rule bg-paper-2 p-4 text-sm" role="note">
      <p className="font-medium text-navy-900">Sign in to {what}.</p>
      <p className="mt-1 text-muted">Reading is open to everyone. Posting needs a Google account; NyayaLens never sees your Google password and has no password of its own.</p>
      {notice && <p className="mt-2 text-warn" role="status">{notice} <button type="button" className="underline" onClick={clearNotice}>Dismiss</button></p>}
      <div className="mt-3"><GoogleButton next={loc.pathname + loc.search} /></div>
    </div>
  )
}

export function DiscussionCard({ d }: { d: Discussion }) {
  return (
    <article className="card card-hover p-4">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="chip">{d.category_name}</span>
        {d.observation_ref && <span className="chip border-gold-500 bg-gold-100 text-gold-600">On an AI observation</span>}
        {d.status === 'locked' && <span className="chip">Locked</span>}
        {d.court_label && <span className="chip">{d.court_label}</span>}
      </div>
      <h3 className="mt-2 text-[1.2rem] font-medium leading-snug text-navy-900"><Link to={`/community/d/${d.id}`} className="hover:text-navy-600">{d.title}</Link></h3>
      {d.judgment_title && <p className="mt-1 text-sm text-muted">On: <Link className="text-navy-700 underline decoration-gold-400" to={`/case/${d.judgment_ref}`}>{d.judgment_title}</Link>{d.paragraph_ref ? ` · ¶ ${d.paragraph_ref}` : ''}</p>}
      <p className="mt-2 line-clamp-2 text-sm text-ink/80">{d.body}</p>
      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span>{d.author_name}</span><span>{d.comment_count} {d.comment_count === 1 ? 'comment' : 'comments'}</span><span>{d.support_count} support</span><span>Last activity {ago(d.last_activity_at)}</span>
      </p>
    </article>
  )
}
