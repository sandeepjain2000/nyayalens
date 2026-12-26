import { useCallback, useEffect, useState } from 'react'
import { Container, Empty, Loading, PageHeader } from '../components/ui'
import { useAuth } from '../auth/AuthContext'
import { callFunction, friendlyError, requireClient } from '../lib/backend'
import { useDocumentTitle } from '../lib/hooks'
import { NeedsBackend, SignInPrompt, ago } from '../community/shared'

interface Config { root_folder_id: string | null; owner_label: string | null; apps_script_status: string; last_collection_at: string | null; last_sync_at: string | null; notes: string | null }
interface Job { id: string; kind: string; status: string; attempts: number; last_error: string | null; created_at: string }
interface Doc { id: string; case_title: string | null; court: string | null; document_type: string | null; drive_file_id: string | null; created_at: string }

function Body() {
  const { state, isAdmin } = useAuth()
  const [cfg, setCfg] = useState<Config | null>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [docs, setDocs] = useState<Doc[]>([])
  const [root, setRoot] = useState('')
  const [owner, setOwner] = useState('')
  const [notes, setNotes] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const sb = requireClient()
      const { data, error } = await sb.rpc('admin_get_storage_config')
      if (error) throw new Error(error.message)
      const c = data as Config; setCfg(c); setRoot(c.root_folder_id ?? ''); setOwner(c.owner_label ?? ''); setNotes(c.notes ?? '')
      const [j, d] = await Promise.all([
        sb.from('processing_jobs').select('id,kind,status,attempts,last_error,created_at').order('created_at', { ascending: false }).limit(20),
        sb.from('documents').select('id,case_title,court,document_type,drive_file_id,created_at').order('created_at', { ascending: false }).limit(20),
      ])
      setJobs((j.data ?? []) as Job[]); setDocs((d.data ?? []) as Doc[])
    } catch (e) { setMsg({ ok: false, text: friendlyError(e) }) }
  }, [])
  useEffect(() => { if (isAdmin) void load() }, [isAdmin, load])

  if (state === 'loading') return <Container className="py-10"><Loading /></Container>
  if (state !== 'signedIn') return <Container className="py-10"><SignInPrompt what="manage document storage" /></Container>
  if (!isAdmin) return <Container className="py-10"><Empty title="Administrators only" /></Container>

  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg(null)
    const { error } = await requireClient().rpc('admin_set_storage_config', { p_root_folder_id: root.trim() || null, p_owner_label: owner.trim() || null, p_notes: notes.trim() || null })
    setMsg(error ? { ok: false, text: friendlyError(error) } : { ok: true, text: 'Saved.' }); await load()
  }
  const call = async (action: 'ping' | 'init_folders') => {
    setBusy(action); setMsg(null)
    try {
      const r = await callFunction<{ ok: boolean; error?: string }>('drive-request', { action })
      setMsg(r.ok ? { ok: true, text: action === 'ping' ? 'Apps Script answered and is authorised.' : 'Folder structure created or confirmed (existing folders are reused).' } : { ok: false, text: r.error ?? 'Apps Script reported an error.' })
    } catch (e) { setMsg({ ok: false, text: friendlyError(e) }) } finally { setBusy(null); await load() }
  }

  return (
    <Container className="space-y-8 py-8">
      <p className="rounded-sm border border-rule bg-paper-2 p-3 text-sm">Documents live in a <strong>private</strong> Google Drive folder owned by whichever Google account deployed the Apps Script. Nothing here is a credential: the shared secret and the Apps Script URL are Supabase secrets. To move to another account, redeploy the script there, update the two secrets, set the new root folder id below and run the connection test. See docs/SETUP.md.</p>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-sm ${msg.ok ? 'text-ok' : 'text-warn'}`}>{msg.text}</p>}
      {!cfg ? <Loading /> : (
        <form onSubmit={save} className="card grid gap-3 p-4 sm:grid-cols-2" aria-label="Storage configuration">
          <div><label className="label" htmlFor="sr">Root folder id</label><input id="sr" className="field mono w-full" value={root} onChange={(e) => setRoot(e.target.value)} placeholder="Drive folder id" /></div>
          <div><label className="label" htmlFor="so">Owner label (not an email or password)</label><input id="so" className="field w-full" value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="e.g. personal account A" /></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="sn">Notes</label><textarea id="sn" rows={2} className="field w-full" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
          <p className="text-sm sm:col-span-2">Apps Script status: <span className="chip">{cfg.apps_script_status}</span> Last collection: {cfg.last_collection_at ? ago(cfg.last_collection_at) : 'never'} · Last sync: {cfg.last_sync_at ? ago(cfg.last_sync_at) : 'never'}</p>
          <div className="flex flex-wrap gap-2 sm:col-span-2"><button className="btn">Save</button><button type="button" className="btn btn-ghost" disabled={!!busy} onClick={() => void call('ping')}>{busy === 'ping' ? 'Testing…' : 'Test connection'}</button><button type="button" className="btn btn-ghost" disabled={!!busy} onClick={() => void call('init_folders')}>{busy === 'init_folders' ? 'Creating…' : 'Create folder structure'}</button></div>
        </form>
      )}
      <section><h2 className="text-xl text-navy-900">Stored documents</h2>
        {docs.length === 0 ? <p className="mt-2 text-sm text-muted">None yet.</p> : <ul className="mt-3 space-y-2 text-sm">{docs.map((d) => <li key={d.id} className="card p-3">{d.case_title ?? 'Untitled'} · {d.court ?? '—'} · {d.document_type ?? '—'} · {ago(d.created_at)}</li>)}</ul>}</section>
      <section><h2 className="text-xl text-navy-900">Recent jobs</h2>
        {jobs.length === 0 ? <p className="mt-2 text-sm text-muted">None yet.</p> : <ul className="mt-3 space-y-2 text-sm">{jobs.map((j) => <li key={j.id} className="card p-3">{j.kind} · <span className="chip">{j.status}</span> · attempts {j.attempts} · {ago(j.created_at)}{j.last_error ? <span className="block text-warn">{j.last_error}</span> : null}</li>)}</ul>}</section>
    </Container>
  )
}

export default function Storage() {
  useDocumentTitle('Document storage')
  return (<><PageHeader eyebrow="Administration" title="Document storage" /><NeedsBackend feature="Document storage"><Body /></NeedsBackend></>)
}
