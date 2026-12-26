import { useEffect, useState } from 'react'
import { Container, Loading, PageHeader } from '../components/ui'
import { useAuth } from '../auth/AuthContext'
import { friendlyError } from '../lib/backend'
import { useDocumentTitle } from '../lib/hooks'
import { myCounts, setDisplayName } from './api'
import { NeedsBackend, SignInPrompt } from './shared'

function Body() {
  const { state, profile, refreshProfile, signOut } = useAuth()
  const [name, setName] = useState('')
  const [avatar, setAvatar] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [counts, setCounts] = useState<{ discussions: number; comments: number } | null>(null)

  useEffect(() => { if (profile) { setName(profile.display_name_confirmed ? profile.display_name : ''); setAvatar(profile.show_avatar) } }, [profile])
  useEffect(() => { if (profile) myCounts(profile.id).then(setCounts).catch(() => undefined) }, [profile])

  if (state === 'loading') return <Container className="py-10"><Loading /></Container>
  if (state !== 'signedIn' || !profile) return <Container className="py-10"><SignInPrompt what="manage your account" /></Container>

  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null)
    try { await setDisplayName(name.trim(), avatar); await refreshProfile(); setMsg({ ok: true, text: 'Saved.' }) } catch (x) { setMsg({ ok: false, text: friendlyError(x) }) } finally { setBusy(false) }
  }

  return (
    <Container className="grid gap-8 py-10 md:grid-cols-[1fr_16rem]">
      <form onSubmit={save} className="card space-y-4 p-5" aria-label="Profile">
        {!profile.display_name_confirmed && <p className="rounded-sm border border-gold-400/60 bg-gold-100 p-3 text-sm">Choose a public display name to take part. Your Google name and email address are never shown to other users.</p>}
        <div><label className="label" htmlFor="dn">Public display name</label>
          <input id="dn" required minLength={3} maxLength={40} className="field w-full" value={name} onChange={(e) => setName(e.target.value)} />
          <p className="mt-1 text-xs text-muted">3 to 40 characters. Must be unique. A pseudonym is fine.</p></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={avatar} onChange={(e) => setAvatar(e.target.checked)} /> Show my Google profile picture next to my name</label>
        {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-sm ${msg.ok ? 'text-ok' : 'text-warn'}`}>{msg.text}</p>}
        <div className="flex gap-3"><button className="btn btn-gold" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button><button type="button" className="btn btn-ghost" onClick={() => void signOut()}>Sign out</button></div>
      </form>
      <aside className="card p-4 text-sm">
        <p className="label">Your activity</p>
        <p>{counts ? `${counts.discussions} discussions, ${counts.comments} comments` : '…'}</p>
        <p className="label mt-4">Role</p><p className="capitalize">{profile.role}{profile.account_status === 'suspended' ? ' (suspended)' : ''}</p>
        <p className="label mt-4">Member since</p><p>{new Date(profile.created_at).toLocaleDateString('en-GB', { year: 'numeric', month: 'long', day: 'numeric' })}</p>
      </aside>
    </Container>
  )
}

export default function Account() {
  useDocumentTitle('Account')
  return (<><PageHeader eyebrow="Community" title="Your account" /><NeedsBackend feature="Accounts"><Body /></NeedsBackend></>)
}
