import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Container, Loading, PageHeader } from '../components/ui'
import { useAuth } from '../auth/AuthContext'
import { repo } from '../data'
import { useAsync, useDocumentTitle } from '../lib/hooks'
import { useCourtMap } from '../lib/useCourts'
import { useRegion } from '../lib/RegionContext'
import { friendlyError } from '../lib/backend'
import { createDiscussion, listCategories } from './api'
import { Captcha, type CaptchaHandle } from './Captcha'
import { NeedsBackend, OPINION_NOTE, SignInPrompt } from './shared'

const splitList = (s: string) => s.split(/[\n;]+/).map((x) => x.trim()).filter(Boolean)

function Form() {
  const [sp] = useSearchParams()
  const caseId = sp.get('case') ?? ''
  const obsId = sp.get('obs') ?? ''
  const reportId = sp.get('report') ?? ''
  const nav = useNavigate()
  const { state, profile } = useAuth()
  const { region } = useRegion()
  const courts = useCourtMap()
  const cats = useAsync(listCategories, [])
  const theCase = useAsync(async () => (caseId ? repo.getCase(caseId) : undefined), [caseId])
  const report = useAsync(async () => (reportId ? repo.getEvaluation(reportId) : undefined), [reportId])
  const obs = report.data?.observations.find((o) => o.id === obsId)
  const captcha = useRef<CaptchaHandle>(null)

  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [category, setCategory] = useState<number | ''>('')
  const [paragraph, setParagraph] = useState('')
  const [provisions, setProvisions] = useState('')
  const [citations, setCitations] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const aiCategory = useMemo(() => (cats.data ?? []).find((c) => /ai/i.test(c.slug) || /ai/i.test(c.name)), [cats.data])
  const effectiveCategory = category === '' ? (obsId && aiCategory ? aiCategory.id : '') : category
  const c = theCase.data
  const courtLabel = c ? courts.get(c.courtIds[c.courtIds.length - 1])?.name : undefined

  if (state === 'unconfigured') return null
  if (state !== 'signedIn') return <Container className="py-8"><SignInPrompt what="start a discussion" /></Container>
  if (profile && !profile.display_name_confirmed) {
    return <Container className="py-8"><p className="rounded-sm border border-rule bg-paper-2 p-4 text-sm">Choose a public display name before posting. <Link className="font-semibold text-navy-700 underline" to="/account">Go to your account</Link></p></Container>
  }
  if (theCase.loading || cats.loading) return <Loading />

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (effectiveCategory === '') { setError('Choose a category.'); return }
    setBusy(true); setError(null)
    try {
      await captcha.current?.ensure()
      const id = await createDiscussion({
        title, body, categoryId: Number(effectiveCategory), region: c?.region ?? region, judgmentRef: c?.id, judgmentTitle: c?.shortTitle ?? c?.title, courtLabel,
        paragraphRef: paragraph.trim() || obs?.paragraph?.paras || undefined, observationRef: obsId && obs ? obsId : undefined, provisions: splitList(provisions), citations: splitList(citations),
      })
      nav(`/community/d/${id}`)
    } catch (err) {
      const m = friendlyError(err)
      if (/captcha/i.test(String(err))) captcha.current?.invalidate()
      setError(m)
    } finally { setBusy(false) }
  }

  return (
    <Container className="py-8">
      <form onSubmit={submit} className="card mx-auto max-w-3xl space-y-4 p-5" aria-label="New discussion">
        {c && <p className="rounded-sm border border-rule bg-paper-2 p-3 text-sm">About: <Link className="font-semibold text-navy-700 underline decoration-gold-400" to={`/case/${c.id}`}>{c.shortTitle}</Link>{courtLabel ? ` (${courtLabel})` : ''}</p>}
        {obs && (
          <div className="prov-ai rounded-sm border border-rule p-3 text-sm">
            <p className="label">The AI observation being discussed (not a court finding)</p>
            <p>{obs.text}</p>
            <p className="mt-1 text-xs text-muted">{obs.paragraph ? `Cited ¶ ${obs.paragraph.paras}` : 'No paragraph cited'} · {report.data?.title}</p>
          </div>
        )}
        <div><label className="label" htmlFor="nt">Title</label><input id="nt" required minLength={5} maxLength={200} className="field w-full" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div><label className="label" htmlFor="nc">Category</label>
          <select id="nc" required className="field w-full" value={effectiveCategory} onChange={(e) => setCategory(e.target.value ? Number(e.target.value) : '')}>
            <option value="">Choose…</option>{(cats.data ?? []).filter((x) => x.is_active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
          {effectiveCategory !== '' && <p className="mt-1 text-xs text-muted">{cats.data?.find((x) => x.id === Number(effectiveCategory))?.description}</p>}</div>
        <div><label className="label" htmlFor="nb">Your discussion</label><textarea id="nb" required minLength={10} maxLength={10000} rows={9} className="field w-full" value={body} onChange={(e) => setBody(e.target.value)} />
          <p className="mt-1 text-xs text-muted">{body.length}/10000. Plain text only. Cite paragraphs and sources where you can.</p></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className="label" htmlFor="np">Paragraph reference (optional)</label><input id="np" maxLength={60} className="field w-full" value={paragraph} onChange={(e) => setParagraph(e.target.value)} placeholder="e.g. 33 or 38-39" /></div>
          <div><label className="label" htmlFor="nl">Provisions (optional, one per line)</label><textarea id="nl" rows={2} className="field w-full" value={provisions} onChange={(e) => setProvisions(e.target.value)} /></div>
        </div>
        <div><label className="label" htmlFor="ni">Other citations (optional, one per line)</label><textarea id="ni" rows={2} className="field w-full" value={citations} onChange={(e) => setCitations(e.target.value)} /></div>
        <p className="text-xs text-muted">{OPINION_NOTE} Do not post personal data of private individuals, confidential material or legal-advice requests.</p>
        <Captcha ref={captcha} />
        {error && <p role="alert" className="rounded-sm border border-warn/50 bg-white p-3 text-sm text-warn">{error}</p>}
        <button type="submit" className="btn btn-gold" disabled={busy}>{busy ? 'Posting…' : 'Post discussion'}</button>
      </form>
    </Container>
  )
}

export default function DiscussionNew() {
  useDocumentTitle('Start a discussion')
  return (
    <>
      <PageHeader eyebrow="Community" title="Start a discussion" />
      <NeedsBackend feature="Discussions"><Form /></NeedsBackend>
    </>
  )
}
