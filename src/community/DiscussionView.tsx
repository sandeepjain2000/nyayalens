import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { BackLink, Container, Empty, Loading, PageHeader } from '../components/ui'
import { useAuth } from '../auth/AuthContext'
import { repo } from '../data'
import { useAsync, useDocumentTitle } from '../lib/hooks'
import { friendlyError, isBackendConfigured } from '../lib/backend'
import {
  createComment, deleteComment, deleteDiscussion, editComment, editDiscussion, getDiscussion, listComments, myReactions, reportContent, toggleReaction,
  type CommentRow, type Discussion,
} from './api'
import { Captcha, type CaptchaHandle } from './Captcha'
import { NeedsBackend, OPINION_NOTE, SignInPrompt, ago } from './shared'

const REASONS: [string, string][] = [
  ['spam', 'Spam'], ['harassment', 'Harassment'], ['personal-attack', 'Personal attack'], ['misleading-legal-information', 'Misleading legal information'],
  ['inappropriate-content', 'Inappropriate content'], ['other', 'Other'],
]
const STANCES: [string, string][] = [['', 'No stance'], ['support', 'Supports the observation'], ['challenge', 'Challenges the observation'], ['supplement', 'Adds to the observation']]

function ReportBox({ discussionId, commentId, onDone }: { discussionId: string | null; commentId: string | null; onDone: () => void }) {
  const [reason, setReason] = useState('spam')
  const [text, setText] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const send = async () => {
    setBusy(true)
    try { await reportContent(discussionId, commentId, reason, text); setMsg('Thank you. The moderators will review this.'); setTimeout(onDone, 1500) } catch (e) { setMsg(friendlyError(e)) } finally { setBusy(false) }
  }
  return (
    <div className="mt-2 rounded-sm border border-rule bg-paper-2 p-3 text-sm" role="group" aria-label="Report this content">
      <label className="label" htmlFor={`rr-${commentId ?? discussionId}`}>Reason</label>
      <select id={`rr-${commentId ?? discussionId}`} className="field w-full" value={reason} onChange={(e) => setReason(e.target.value)}>{REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <label className="label mt-2" htmlFor={`rt-${commentId ?? discussionId}`}>Details (optional)</label>
      <textarea id={`rt-${commentId ?? discussionId}`} rows={2} maxLength={2000} className="field w-full" value={text} onChange={(e) => setText(e.target.value)} />
      {msg && <p role="status" className="mt-2">{msg}</p>}
      <div className="mt-2 flex gap-2"><button type="button" className="btn" disabled={busy} onClick={() => void send()}>Send report</button><button type="button" className="btn btn-ghost" onClick={onDone}>Cancel</button></div>
    </div>
  )
}

function Reply({ discussionId, parentId, observation, captcha, onPosted, onCancel }: { discussionId: string; parentId: string | null; observation: boolean; captcha: React.RefObject<CaptchaHandle | null>; onPosted: () => void; onCancel?: () => void }) {
  const [body, setBody] = useState('')
  const [stance, setStance] = useState('')
  const [para, setPara] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null)
    try {
      await captcha.current?.ensure()
      await createComment(discussionId, body, parentId, observation && stance ? stance : null, para.trim() || null)
      setBody(''); setStance(''); setPara(''); onPosted()
    } catch (x) { if (/captcha/i.test(String(x))) captcha.current?.invalidate(); setErr(friendlyError(x)) } finally { setBusy(false) }
  }
  return (
    <form onSubmit={send} className="mt-3 space-y-2" aria-label={parentId ? 'Reply' : 'Add a comment'}>
      <label className="sr-only" htmlFor={`cb-${parentId ?? 'top'}`}>Your comment</label>
      <textarea id={`cb-${parentId ?? 'top'}`} required maxLength={5000} rows={parentId ? 3 : 4} className="field w-full" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Add a reasoned comment" />
      <div className="flex flex-wrap gap-3">
        {observation && <select aria-label="Stance on the AI observation" className="field" value={stance} onChange={(e) => setStance(e.target.value)}>{STANCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}
        <input aria-label="Paragraph reference (optional)" className="field w-44" maxLength={60} value={para} onChange={(e) => setPara(e.target.value)} placeholder="¶ reference (optional)" />
      </div>
      {err && <p role="alert" className="text-sm text-warn">{err}</p>}
      <div className="flex gap-2"><button type="submit" className="btn" disabled={busy}>{busy ? 'Posting…' : 'Post comment'}</button>{onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>}</div>
    </form>
  )
}

function CommentNode({ c, kids, byParent, ctx }: { c: CommentRow; kids: CommentRow[]; byParent: Map<string | null, CommentRow[]>; ctx: Ctx }) {
  const [replying, setReplying] = useState(false)
  const [editing, setEditing] = useState(false)
  const [reporting, setReporting] = useState(false)
  const [text, setText] = useState(c.body ?? '')
  const [err, setErr] = useState<string | null>(null)
  const mine = ctx.userId === c.author_id
  const gone = c.status !== 'published'
  const act = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); ctx.reload() } catch (e) { setErr(friendlyError(e)) } }

  return (
    <li className={c.depth > 0 ? 'mt-3 border-l-2 border-rule pl-4' : 'mt-4'}>
      <div id={`c-${c.id}`} className="card p-3">
        <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <strong className="text-navy-900">{c.author_name}</strong><span>{ago(c.created_at)}{c.edited ? ' (edited)' : ''}</span>
          {c.stance && <span className="chip">{c.stance === 'support' ? 'Supports' : c.stance === 'challenge' ? 'Challenges' : 'Adds to'} the observation</span>}
          {c.paragraph_ref && <span className="chip">¶ {c.paragraph_ref}</span>}
        </p>
        {gone ? <p className="mt-2 text-sm italic text-muted">{c.status === 'deleted' ? 'Deleted by the author.' : 'Removed by a moderator.'}</p>
          : editing ? (
            <div className="mt-2"><textarea aria-label="Edit comment" className="field w-full" rows={4} maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} />
              <div className="mt-2 flex gap-2"><button type="button" className="btn" onClick={() => void act(async () => { await editComment(c.id, text); setEditing(false) })}>Save</button><button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>Cancel</button></div></div>
          ) : <p className="mt-2 whitespace-pre-wrap break-words text-[0.95rem]">{c.body}</p>}
        {!gone && !editing && (
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
            <button type="button" aria-pressed={ctx.supported.has(c.id)} disabled={!ctx.signedIn} title={ctx.signedIn ? '' : 'Sign in to support'} className={`font-semibold ${ctx.supported.has(c.id) ? 'text-gold-600' : 'text-navy-700'} disabled:opacity-60`}
              onClick={() => void act(() => toggleReaction(null, c.id, 'support'))}>Support ({c.support_count})</button>
            {ctx.signedIn && ctx.open && <button type="button" className="text-navy-700 underline" onClick={() => setReplying((r) => !r)}>Reply</button>}
            {mine && <button type="button" className="text-navy-700 underline" onClick={() => setEditing(true)}>Edit</button>}
            {mine && <button type="button" className="text-warn underline" onClick={() => { if (window.confirm('Delete this comment?')) void act(() => deleteComment(c.id)) }}>Delete</button>}
            {ctx.signedIn && !mine && <button type="button" className="text-muted underline" onClick={() => setReporting((r) => !r)}>Report</button>}
          </div>
        )}
        {err && <p role="alert" className="mt-2 text-sm text-warn">{err}</p>}
        {reporting && <ReportBox discussionId={null} commentId={c.id} onDone={() => setReporting(false)} />}
        {replying && <Reply discussionId={c.discussion_id} parentId={c.id} observation={false} captcha={ctx.captcha} onPosted={() => { setReplying(false); ctx.reload() }} onCancel={() => setReplying(false)} />}
      </div>
      {kids.length > 0 && <ul>{kids.map((k) => <CommentNode key={k.id} c={k} kids={byParent.get(k.id) ?? []} byParent={byParent} ctx={ctx} />)}</ul>}
    </li>
  )
}

interface Ctx { userId: string | null; signedIn: boolean; open: boolean; supported: Set<string>; reload: () => void; captcha: React.RefObject<CaptchaHandle | null> }

function Body({ id }: { id: string }) {
  const { state, session } = useAuth()
  const nav = useNavigate()
  const captcha = useRef<CaptchaHandle>(null)
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick((t) => t + 1), [])
  const [d, setD] = useState<Discussion | null | undefined>(undefined)
  const [comments, setComments] = useState<CommentRow[]>([])
  const [supported, setSupported] = useState<{ discussion: boolean; comments: Set<string> }>({ discussion: false, comments: new Set() })
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [reporting, setReporting] = useState(false)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const signedIn = state === 'signedIn'

  useEffect(() => {
    let live = true
    Promise.all([getDiscussion(id), listComments(id)]).then(([disc, cs]) => { if (!live) return; setD(disc); setComments(cs); if (disc) { setTitle(disc.title); setBody(disc.body) } }).catch((e) => live && setError(friendlyError(e)))
    return () => { live = false }
  }, [id, tick])
  useEffect(() => {
    if (!signedIn) { setSupported({ discussion: false, comments: new Set() }); return }
    myReactions(id).then(setSupported).catch(() => undefined)
  }, [id, signedIn, tick])

  const evaluation = useAsync(async () => (d?.observation_ref && d.judgment_ref ? repo.getEvaluationForCase(d.judgment_ref) : undefined), [d?.judgment_ref, d?.observation_ref])
  const obs = evaluation.data?.observations.find((o) => o.id === d?.observation_ref)
  useDocumentTitle(d?.title ?? 'Discussion')

  const byParent = useMemo(() => {
    const m = new Map<string | null, CommentRow[]>()
    comments.forEach((c) => { const k = c.parent_id; m.set(k, [...(m.get(k) ?? []), c]) })
    return m
  }, [comments])

  if (error) return <Container className="py-10"><p role="alert" className="text-warn">{error}</p></Container>
  if (d === undefined) return <Container className="py-10"><Loading /></Container>
  if (d === null) return <Container className="py-10"><Empty title="Discussion not found"><Link className="font-semibold text-navy-700" to="/community">Back to discussions</Link></Empty></Container>

  const mine = session?.user.id === d.author_id
  const open = d.status === 'published'
  const ctx: Ctx = { userId: session?.user.id ?? null, signedIn, open, supported: supported.comments, reload, captcha }
  const run = async (fn: () => Promise<unknown>) => { setError(null); try { await fn(); reload() } catch (e) { setError(friendlyError(e)) } }

  return (
    <>
      <div className="border-b border-rule bg-paper-2/60">
        <Container className="py-8">
          <BackLink to="/community">All discussions</BackLink>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs"><span className="chip">{d.category_name}</span>{d.status === 'locked' && <span className="chip">Locked: no new comments</span>}{d.court_label && <span className="chip">{d.court_label}</span>}</div>
          {editing ? (
            <div className="mt-3 max-w-3xl space-y-2">
              <input aria-label="Title" className="field w-full" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
              <textarea aria-label="Body" className="field w-full" rows={8} maxLength={10000} value={body} onChange={(e) => setBody(e.target.value)} />
              <div className="flex gap-2"><button type="button" className="btn" onClick={() => void run(async () => { await editDiscussion(d.id, title, body); setEditing(false) })}>Save</button><button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>Cancel</button></div>
            </div>
          ) : (
            <>
              <h1 className="mt-3 max-w-4xl text-[1.8rem] font-medium leading-tight text-navy-900 sm:text-4xl">{d.title}</h1>
              <p className="mt-2 text-sm text-muted">{d.author_name} · {ago(d.created_at)} · {d.comment_count} comments · {d.support_count} support</p>
            </>
          )}
        </Container>
      </div>
      <Container className="grid gap-8 py-8 lg:grid-cols-[1fr_18rem]">
        <div className="min-w-0">
          {d.observation_ref && (
            <div className="prov-ai mb-5 rounded-sm border border-rule p-4 text-sm">
              <p className="label">About an AI observation. This is not a court finding.</p>
              {obs ? <p className="reading !text-[1rem]">{obs.text}</p> : <p className="text-muted">The observation text is not available in this catalogue.</p>}
              {evaluation.data && <p className="mt-2"><Link className="font-semibold text-navy-700 underline decoration-gold-400" to={`/analysis/${evaluation.data.id}#${d.observation_ref}`}>Open the full report</Link></p>}
            </div>
          )}
          {!editing && <div className="reading whitespace-pre-wrap break-words !text-[1.02rem]">{d.body}</div>}
          {(d.provisions.length > 0 || d.citations.length > 0 || d.paragraph_ref) && (
            <dl className="mt-4 grid gap-1 text-sm sm:grid-cols-[8rem_1fr]">
              {d.paragraph_ref && <><dt className="label !mb-0">Paragraph</dt><dd>¶ {d.paragraph_ref}</dd></>}
              {d.provisions.length > 0 && <><dt className="label !mb-0">Provisions</dt><dd>{d.provisions.join('; ')}</dd></>}
              {d.citations.length > 0 && <><dt className="label !mb-0">Citations</dt><dd>{d.citations.join('; ')}</dd></>}
            </dl>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
            <button type="button" disabled={!signedIn} aria-pressed={supported.discussion} className={`btn btn-ghost ${supported.discussion ? '!bg-gold-100 !text-navy-900' : ''}`} onClick={() => void run(() => toggleReaction(d.id, null, 'support'))}>Support ({d.support_count})</button>
            {mine && !editing && <button type="button" className="text-navy-700 underline" onClick={() => setEditing(true)}>Edit</button>}
            {mine && <button type="button" className="text-warn underline" onClick={() => { if (window.confirm('Delete this discussion and its place in the list?')) void run(async () => { await deleteDiscussion(d.id); nav('/community') }) }}>Delete</button>}
            {signedIn && !mine && <button type="button" className="text-muted underline" onClick={() => setReporting((r) => !r)}>Report</button>}
          </div>
          {reporting && <ReportBox discussionId={d.id} commentId={null} onDone={() => setReporting(false)} />}

          <h2 className="mt-10 text-2xl text-navy-900">Comments</h2>
          <ul>{(byParent.get(null) ?? []).map((c) => <CommentNode key={c.id} c={c} kids={byParent.get(c.id) ?? []} byParent={byParent} ctx={ctx} />)}</ul>
          {comments.length === 0 && <p className="mt-3 text-sm text-muted">No comments yet.</p>}

          <div className="mt-8">
            {open && signedIn && <><h3 className="text-lg text-navy-900">Add a comment</h3><Reply discussionId={d.id} parentId={null} observation={!!d.observation_ref} captcha={captcha} onPosted={reload} /><div className="mt-3"><Captcha ref={captcha} /></div></>}
            {open && !signedIn && <SignInPrompt what="comment" />}
            {!open && <p className="text-sm text-muted">This discussion is {d.status}; new comments are not accepted.</p>}
          </div>
        </div>
        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          {d.judgment_ref && <div className="card p-4 text-sm"><p className="label">Linked judgment</p><Link className="font-semibold text-navy-700 underline decoration-gold-400" to={`/case/${d.judgment_ref}`}>{d.judgment_title ?? d.judgment_ref}</Link></div>}
          <p className="rounded-sm border border-gold-400/60 bg-gold-100 p-3 text-xs">{OPINION_NOTE}</p>
        </aside>
      </Container>
    </>
  )
}

export default function DiscussionView() {
  const { id = '' } = useParams()
  return isBackendConfigured ? <Body id={id} /> : <><PageHeader eyebrow="Community" title="Discussion" /><NeedsBackend feature="Discussions"><Body id={id} /></NeedsBackend></>
}
