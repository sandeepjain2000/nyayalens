import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Container, Empty, Loading, PageHeader } from '../components/ui'
import { useAuth } from '../auth/AuthContext'
import { refreshRemote } from '../data/mergedRepository'
import { friendlyError, requireClient } from '../lib/backend'
import { useDocumentTitle } from '../lib/hooks'
import { NeedsBackend, SignInPrompt, ago } from '../community/shared'

interface CaseRow { id: string; region: string; title: string; status: 'draft' | 'published' | 'archived'; updated_at: string }
interface AnalysisRow { id: string; case_id: string; model: string; status: 'draft' | 'published'; dropped_count: number; created_at: string; content: { observations?: unknown[] } }
interface LinkRow { id: string; from_case: string; to_case: string; relation: string; status: string; note: string | null }

const rpc = async (fn: string, args: Record<string, unknown>) => { const { error } = await requireClient().rpc(fn, args); if (error) throw new Error(error.message) }

function Body() {
  const { state, isAdmin } = useAuth()
  const [cases, setCases] = useState<CaseRow[] | null>(null)
  const [analyses, setAnalyses] = useState<AnalysisRow[]>([])
  const [links, setLinks] = useState<LinkRow[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [relation, setRelation] = useState('appeal-from')
  const [lstatus, setLstatus] = useState('suggested')

  const load = useCallback(async () => {
    try {
      const sb = requireClient()
      const [c, a, l] = await Promise.all([
        sb.from('cases').select('id,region,title,status,updated_at').order('updated_at', { ascending: false }).limit(300),
        sb.from('analyses').select('id,case_id,model,status,dropped_count,created_at,content').order('created_at', { ascending: false }).limit(300),
        sb.from('case_links').select('id,from_case,to_case,relation,status,note').limit(300),
      ])
      if (c.error) throw new Error(c.error.message)
      setCases(c.data as CaseRow[]); setAnalyses((a.data ?? []) as AnalysisRow[]); setLinks((l.data ?? []) as LinkRow[])
    } catch (e) { setErr(friendlyError(e)) }
  }, [])
  useEffect(() => { if (isAdmin) void load() }, [isAdmin, load])

  const act = async (fn: () => Promise<void>) => { setErr(null); try { await fn(); refreshRemote(); await load() } catch (e) { setErr(friendlyError(e)) } }

  if (state === 'loading') return <Container className="py-10"><Loading /></Container>
  if (state !== 'signedIn') return <Container className="py-10"><SignInPrompt what="manage the case library" /></Container>
  if (!isAdmin) return <Container className="py-10"><Empty title="Administrators only">The database refuses these actions to everyone else.</Empty></Container>

  return (
    <Container className="space-y-10 py-8">
      <p className="text-sm"><Link className="font-semibold text-navy-700 underline" to="/ask">Add a case in the AI window</Link>. Bundled cases (shipped with the site) are not listed here.</p>
      {err && <p role="alert" className="rounded-sm border border-warn/50 bg-white p-3 text-sm text-warn">{err}</p>}
      <section><h2 className="text-2xl text-navy-900">Cases</h2>
        {!cases && !err && <Loading />}{cases?.length === 0 && <Empty title="No curated cases yet" />}
        <ul className="mt-3 space-y-2">{cases?.map((c) => (
          <li key={c.id} className="card flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
            <span><Link className="font-semibold text-navy-800" to={`/case/${c.id}`}>{c.title}</Link> <span className="chip">{c.region}</span> <span className="chip">{c.status}</span> <span className="text-xs text-muted">{ago(c.updated_at)}</span></span>
            <span className="flex flex-wrap gap-2">
              {c.status !== 'published' && <button type="button" className="btn" onClick={() => void act(() => rpc('admin_set_case_status', { p_id: c.id, p_status: 'published' }))}>Publish</button>}
              {c.status === 'published' && <button type="button" className="btn btn-ghost" onClick={() => void act(() => rpc('admin_set_case_status', { p_id: c.id, p_status: 'draft' }))}>Unpublish</button>}
              {c.status !== 'archived' && <button type="button" className="btn btn-ghost" onClick={() => void act(() => rpc('admin_set_case_status', { p_id: c.id, p_status: 'archived' }))}>Archive</button>}
              <button type="button" className="btn btn-ghost" onClick={() => { const t = window.prompt(`Type the case id to permanently delete it:\n${c.id}`); if (t) void act(() => rpc('admin_delete_case', { p_id: c.id, p_confirm: t })) }}>Delete</button>
            </span>
          </li>))}</ul>
      </section>

      <section><h2 className="text-2xl text-navy-900">AI analyses</h2>
        {analyses.length === 0 && <p className="mt-2 text-sm text-muted">None saved.</p>}
        <ul className="mt-3 space-y-2">{analyses.map((a) => (
          <li key={a.id} className="card flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
            <span><span className="mono">{a.case_id}</span> · {Array.isArray(a.content?.observations) ? a.content.observations.length : 0} observations · {a.model} · {a.dropped_count} dropped <span className="chip">{a.status}</span></span>
            <button type="button" className="btn" onClick={() => void act(() => rpc('admin_set_analysis_status', { p_id: a.id, p_status: a.status === 'published' ? 'draft' : 'published' }))}>{a.status === 'published' ? 'Unpublish' : 'Publish'}</button>
          </li>))}</ul>
        <p className="mt-2 text-xs text-muted">Publishing makes the analysis visible only if its case is also published. Read the observations in the report page before publishing.</p>
      </section>

      <section><h2 className="text-2xl text-navy-900">Linked proceedings</h2>
        <p className="mt-1 text-sm text-muted">Only "verified" or "admin-confirmed" links are shown to the public. Suggested links are never shown as fact.</p>
        <ul className="mt-3 space-y-2">{links.map((l) => <li key={l.id} className="card p-3 text-sm"><span className="mono">{l.from_case}</span> → {l.relation} → <span className="mono">{l.to_case}</span> <span className="chip">{l.status}</span></li>)}</ul>
        <form className="card mt-4 grid gap-3 p-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void act(async () => { await rpc('admin_link_cases', { p_from: from, p_to: to, p_relation: relation, p_status: lstatus }); setFrom(''); setTo('') }) }}>
          <select required aria-label="From case" className="field" value={from} onChange={(e) => setFrom(e.target.value)}><option value="">From case…</option>{cases?.map((c) => <option key={c.id} value={c.id}>{c.id}</option>)}</select>
          <select required aria-label="To case" className="field" value={to} onChange={(e) => setTo(e.target.value)}><option value="">To case…</option>{cases?.map((c) => <option key={c.id} value={c.id}>{c.id}</option>)}</select>
          <select aria-label="Relation" className="field" value={relation} onChange={(e) => setRelation(e.target.value)}><option value="appeal-from">appeal-from</option><option value="same-matter">same-matter</option><option value="related">related</option></select>
          <select aria-label="Link status" className="field" value={lstatus} onChange={(e) => setLstatus(e.target.value)}><option value="suggested">suggested</option><option value="verified">verified</option><option value="admin-confirmed">admin-confirmed</option></select>
          <button className="btn sm:col-span-2">Add link</button>
        </form>
      </section>
    </Container>
  )
}

export default function CaseLibrary() {
  useDocumentTitle('Case library')
  return (<><PageHeader eyebrow="Administration" title="Case library" /><NeedsBackend feature="The case library"><Body /></NeedsBackend></>)
}
