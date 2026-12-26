import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Container, Empty, Loading, PageHeader } from '../components/ui'
import { useAuth } from '../auth/AuthContext'
import { friendlyError } from '../lib/backend'
import { useDocumentTitle } from '../lib/hooks'
import {
  listReports, modAllCategories, modGetComments, modGetDiscussions, modLog, modRecentDiscussions, modResolveReport, modSetAccount, modSetComment, modSetDiscussion, modUpsertCategory,
  type Category, type LogRow, type ReportRow,
} from './api'
import { NeedsBackend, SignInPrompt, ago } from './shared'

type Tab = 'reports' | 'discussions' | 'categories' | 'accounts' | 'log'
const TABS: [Tab, string][] = [['reports', 'Reports'], ['discussions', 'Discussions'], ['categories', 'Categories'], ['accounts', 'Accounts'], ['log', 'Log']]

function Reports() {
  const [status, setStatus] = useState<'open' | 'resolved' | 'dismissed'>('open')
  const [rows, setRows] = useState<ReportRow[] | null>(null)
  const [targets, setTargets] = useState<Map<string, { text: string; status: string; discussion: string | null; author: string }>>(new Map())
  const [err, setErr] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const load = useCallback(async () => {
    setRows(null); setErr(null)
    try {
      const r = await listReports(status); setRows(r)
      const [ds, cs] = await Promise.all([modGetDiscussions(r.flatMap((x) => (x.discussion_id ? [x.discussion_id] : []))), modGetComments(r.flatMap((x) => (x.comment_id ? [x.comment_id] : [])))])
      const m = new Map<string, { text: string; status: string; discussion: string | null; author: string }>()
      ds.forEach((d) => m.set(d.id, { text: `${d.title}: ${d.body}`, status: d.status, discussion: d.id, author: d.author_id }))
      cs.forEach((c) => m.set(c.id, { text: c.body, status: c.status, discussion: c.discussion_id, author: c.author_id }))
      setTargets(m)
    } catch (e) { setErr(friendlyError(e)) }
  }, [status])
  useEffect(() => { void load() }, [load])
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); setNote(''); await load() } catch (e) { setErr(friendlyError(e)) } }
  return (
    <div>
      <div className="flex gap-2" role="group" aria-label="Report status">{(['open', 'resolved', 'dismissed'] as const).map((s) => <button key={s} type="button" aria-pressed={status === s} className={`btn ${status === s ? '' : 'btn-ghost'}`} onClick={() => setStatus(s)}>{s}</button>)}</div>
      {err && <p role="alert" className="mt-3 text-warn">{err}</p>}
      {!rows && !err && <Loading />}
      {rows?.length === 0 && <div className="mt-4"><Empty title={`No ${status} reports`} /></div>}
      <ul className="mt-4 space-y-3">
        {rows?.map((r) => {
          const t = targets.get(r.comment_id ?? r.discussion_id ?? '')
          return (
            <li key={r.id} className="card p-4 text-sm">
              <p className="flex flex-wrap gap-2"><span className="chip">{r.reason}</span><span className="text-xs text-muted">{ago(r.created_at)}</span>{t && <span className="chip">content: {t.status}</span>}</p>
              {r.description && <p className="mt-2">Reporter: {r.description}</p>}
              <blockquote className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap border-l-2 border-rule pl-3 text-muted">{t?.text ?? 'Content not found.'}</blockquote>
              {t?.discussion && <p className="mt-2"><Link className="underline" to={`/community/d/${t.discussion}`}>Open discussion</Link></p>}
              {r.status === 'open' && (
                <div className="mt-3 space-y-2">
                  <input aria-label="Moderator note" className="field w-full" placeholder="Note (logged)" value={note} onChange={(e) => setNote(e.target.value)} />
                  <div className="flex flex-wrap gap-2">
                    {t && r.comment_id && <button type="button" className="btn" onClick={() => void act(async () => { await modSetComment(r.comment_id!, 'removed', note); await modResolveReport(r.id, 'resolved', note) })}>Remove comment and resolve</button>}
                    {t && !r.comment_id && r.discussion_id && <button type="button" className="btn" onClick={() => void act(async () => { await modSetDiscussion(r.discussion_id!, 'hidden', note); await modResolveReport(r.id, 'resolved', note) })}>Hide discussion and resolve</button>}
                    <button type="button" className="btn btn-ghost" onClick={() => void act(() => modResolveReport(r.id, 'resolved', note))}>Resolve</button>
                    <button type="button" className="btn btn-ghost" onClick={() => void act(() => modResolveReport(r.id, 'dismissed', note))}>Dismiss</button>
                    {t && <button type="button" className="btn btn-ghost" onClick={() => { if (window.confirm('Suspend the author of this content?')) void act(() => modSetAccount(t.author, 'suspended', note)) }}>Suspend author</button>}
                  </div>
                </div>
              )}
              {r.resolution_note && <p className="mt-2 text-xs text-muted">Note: {r.resolution_note}</p>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function Discussions() {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof modRecentDiscussions>> | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(() => { modRecentDiscussions().then(setRows).catch((e) => setErr(friendlyError(e))) }, [])
  useEffect(load, [load])
  const set = async (id: string, s: 'published' | 'hidden' | 'locked') => { try { await modSetDiscussion(id, s); load() } catch (e) { setErr(friendlyError(e)) } }
  return (
    <div>
      {err && <p role="alert" className="text-warn">{err}</p>}{!rows && !err && <Loading />}
      <ul className="space-y-2">{rows?.map((d) => (
        <li key={d.id} className="card flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
          <span><Link className="font-semibold text-navy-800" to={`/community/d/${d.id}`}>{d.title}</Link> <span className="chip">{d.status}</span> <span className="text-xs text-muted">{d.comment_count} comments · {ago(d.created_at)}</span></span>
          <span className="flex gap-2">{(['published', 'locked', 'hidden'] as const).filter((s) => s !== d.status).map((s) => <button key={s} type="button" className="btn btn-ghost" onClick={() => void set(d.id, s)}>{s === 'published' ? 'Restore' : s === 'locked' ? 'Lock' : 'Hide'}</button>)}</span>
        </li>))}</ul>
    </div>
  )
}

function Categories() {
  const [rows, setRows] = useState<Category[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [draft, setDraft] = useState({ slug: '', name: '', description: '', order: 100 })
  const load = useCallback(() => { modAllCategories().then(setRows).catch((e) => setErr(friendlyError(e))) }, [])
  useEffect(load, [load])
  const save = async (c: { id?: number | null; slug: string; name: string; description: string; order: number; active: boolean }) => { try { await modUpsertCategory(c); load() } catch (e) { setErr(friendlyError(e)) } }
  return (
    <div>
      {err && <p role="alert" className="text-warn">{err}</p>}{!rows && !err && <Loading />}
      <ul className="space-y-2">{rows?.map((c) => (
        <li key={c.id} className="card flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
          <span><strong>{c.name}</strong> <span className="text-xs text-muted">{c.slug} · {c.is_active ? 'active' : 'inactive'}</span></span>
          <button type="button" className="btn btn-ghost" onClick={() => void save({ id: c.id, slug: c.slug, name: c.name, description: c.description, order: c.display_order, active: !c.is_active })}>{c.is_active ? 'Deactivate' : 'Activate'}</button>
        </li>))}</ul>
      <form className="card mt-5 grid gap-3 p-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void save({ ...draft, active: true }); setDraft({ slug: '', name: '', description: '', order: 100 }) }}>
        <p className="label sm:col-span-2">Add a category</p>
        <input required aria-label="Slug" className="field" placeholder="slug-like-this" pattern="[a-z0-9-]+" value={draft.slug} onChange={(e) => setDraft({ ...draft, slug: e.target.value })} />
        <input required aria-label="Name" className="field" placeholder="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        <input required aria-label="Description" className="field sm:col-span-2" placeholder="Description" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
        <button className="btn sm:col-span-2">Add category</button>
      </form>
    </div>
  )
}

function Accounts() {
  const [id, setId] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const go = async (s: 'active' | 'suspended') => { try { await modSetAccount(id.trim(), s); setMsg(`Account is now ${s}.`) } catch (e) { setMsg(friendlyError(e)) } }
  return (
    <div className="card max-w-xl space-y-3 p-4 text-sm">
      <p>Suspend or restore an account by its user id (shown in the report). Suspended users can still read but cannot post. Every change is logged.</p>
      <input aria-label="User id" className="field w-full" placeholder="user uuid" value={id} onChange={(e) => setId(e.target.value)} />
      <div className="flex gap-2"><button type="button" className="btn" disabled={!id.trim()} onClick={() => void go('suspended')}>Suspend</button><button type="button" className="btn btn-ghost" disabled={!id.trim()} onClick={() => void go('active')}>Restore</button></div>
      {msg && <p role="status">{msg}</p>}
    </div>
  )
}

function Log() {
  const [rows, setRows] = useState<LogRow[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { modLog().then(setRows).catch((e) => setErr(friendlyError(e))) }, [])
  return (
    <div className="card overflow-x-auto">
      {err && <p role="alert" className="p-3 text-warn">{err}</p>}{!rows && !err && <Loading />}
      <table className="w-full min-w-[34rem] text-left text-sm"><thead className="border-b border-rule bg-paper-2 text-xs uppercase text-muted"><tr><th className="p-2">When</th><th className="p-2">Action</th><th className="p-2">Target</th><th className="p-2">Note</th></tr></thead>
        <tbody className="divide-y divide-rule">{rows?.map((r) => <tr key={r.id}><td className="p-2">{ago(r.created_at)}</td><td className="p-2">{r.action}</td><td className="mono p-2">{r.target_type}:{r.target_id.slice(0, 8)}</td><td className="p-2 text-muted">{r.note}</td></tr>)}</tbody></table>
    </div>
  )
}

function Body() {
  const { state, isModerator } = useAuth()
  const [tab, setTab] = useState<Tab>('reports')
  if (state === 'loading') return <Container className="py-10"><Loading /></Container>
  if (state !== 'signedIn') return <Container className="py-10"><SignInPrompt what="moderate" /></Container>
  if (!isModerator) return <Container className="py-10"><Empty title="Moderators only">This area is for moderators and administrators. The database enforces this independently of what the page shows.</Empty></Container>
  return (
    <Container className="py-8">
      <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Moderation sections">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} type="button" className={`btn ${tab === k ? '' : 'btn-ghost'}`} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'reports' && <Reports />}{tab === 'discussions' && <Discussions />}{tab === 'categories' && <Categories />}{tab === 'accounts' && <Accounts />}{tab === 'log' && <Log />}
    </Container>
  )
}

export default function Moderation() {
  useDocumentTitle('Moderation')
  return (<><PageHeader eyebrow="Community" title="Moderation" /><NeedsBackend feature="Moderation"><Body /></NeedsBackend></>)
}
