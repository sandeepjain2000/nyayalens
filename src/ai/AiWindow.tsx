import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Container, Disclaimer, Loading, PageHeader } from '../components/ui'
import { useAuth } from '../auth/AuthContext'
import { repo } from '../data'
import { refreshRemote } from '../data/mergedRepository'
import { COURTS, PROVISIONS } from '../data/localRepository'
import { callFunction, friendlyError, requireClient } from '../lib/backend'
import { useAsync, useDocumentTitle } from '../lib/hooks'
import { useRegion } from '../lib/RegionContext'
import { REGION_IDS, REGIONS } from '../lib/regions'
import type { RegionId } from '../types'
import { NeedsBackend, SignInPrompt } from '../community/shared'

// ---------------------------------------------------------------- types returned by the Edge Functions
interface FieldStatus { [k: string]: 'found' | 'not-found' | 'not-checked' }
interface Candidate {
  title: string; shortTitle: string | null; caseNumber: string | null; court: string | null; courtLevel: string | null; decisionDate: string | null; citation: string | null
  petitioners: string[]; respondents: string[]; documentType: string | null; region: RegionId | null; notes: string
  verification: { status: FieldStatus; verified: string[]; unverified: string[]; anyChecked: boolean }
}
interface IdentifyOut { candidates: Candidate[]; questions: string[]; source: { url: string; kind: string; note: string; hasText: boolean; truncated: boolean }; warning: string | null }
interface DraftOut { record: Record<string, unknown> & { id: string; title: string; verification?: { level?: string; unverified?: string[] } }; issues: string[]; verification: Candidate['verification']; source: { url: string; note: string } }
interface AnalyzeOut { observations: { id: string; text: string; kind: string; paragraph: { paras: string } | null; dimension: string }[]; dropped: number; downgraded: number; quotesRemoved: number; model: string; truncated: boolean }

// ---------------------------------------------------------------- public research assistant
function Chat() {
  const { state } = useAuth()
  const { region, info } = useRegion()
  const cases = useAsync(() => repo.listCases(region), [region])
  const [q, setQ] = useState('')
  const [turns, setTurns] = useState<{ q: string; a: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  if (state !== 'signedIn') return <SignInPrompt what="ask the research assistant" />
  const ask = async (e: React.FormEvent) => {
    e.preventDefault(); const question = q.trim(); if (!question) return
    setBusy(true); setErr(null)
    try {
      const context = (cases.data ?? []).map((c) => ({ id: c.id, title: c.title, decided: c.decisionDate, status: c.status, summary: c.summary.slice(0, 400), acts: c.acts.slice(0, 4) }))
      const r = await callFunction<{ answer: string }>('ai-chat', { action: 'chat', question, context })
      setTurns((t) => [...t, { q: question, a: r.answer }]); setQ('')
    } catch (x) { setErr(friendlyError(x)) } finally { setBusy(false) }
  }
  return (
    <div className="space-y-4">
      <p className="rounded-sm border border-rule bg-paper-2 p-3 text-sm">Ask about the {info.short} cases in the catalogue. The assistant answers only from the catalogue summaries sent with your question. It can be wrong: check every answer against the linked case and the original judgment.</p>
      <ul className="space-y-3" aria-live="polite">{turns.map((t, i) => (
        <li key={i} className="card p-4 text-sm"><p className="font-semibold text-navy-900">{t.q}</p><p className="reading mt-2 whitespace-pre-wrap !text-[0.98rem]">{t.a}</p><p className="mt-2 text-xs text-muted">AI-generated, not legal advice.</p></li>))}</ul>
      <form onSubmit={ask} className="space-y-2" aria-label="Ask NyayaLens">
        <label className="label" htmlFor="aq">Your question</label>
        <textarea id="aq" required minLength={3} maxLength={800} rows={3} className="field w-full" value={q} onChange={(e) => setQ(e.target.value)} placeholder="For example: which cases here deal with the right to privacy?" />
        {err && <p role="alert" className="text-sm text-warn">{err}</p>}
        <button className="btn btn-gold" disabled={busy || cases.loading}>{busy ? 'Thinking…' : 'Ask'}</button>
      </form>
    </div>
  )
}

// ---------------------------------------------------------------- admin: curated ingestion
type Step = 'input' | 'candidates' | 'preview' | 'saved'

const field: Record<string, string> = { title: 'Title', caseNumber: 'Case number', court: 'Court', decisionDate: 'Decision date', citation: 'Citation' }

function VerChips({ s }: { s: FieldStatus }) {
  return (
    <ul className="flex flex-wrap gap-1.5 text-xs">{Object.entries(s).map(([k, v]) => (
      <li key={k} className={`chip ${v === 'found' ? 'border-ok/60 text-ok' : v === 'not-found' ? 'border-warn/60 text-warn' : 'text-muted'}`}>{field[k] ?? k}: {v === 'found' ? 'found in source' : v === 'not-found' ? 'NOT in source' : 'not checked'}</li>))}</ul>
  )
}

function Admin() {
  const [step, setStep] = useState<Step>('input')
  const [region, setRegion] = useState<RegionId>('IN-MH')
  const [query, setQuery] = useState('')
  const [url, setUrl] = useState('')
  const [pasted, setPasted] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [ident, setIdent] = useState<IdentifyOut | null>(null)
  const [draft, setDraft] = useState<DraftOut | null>(null)
  const [json, setJson] = useState('')
  const [savedId, setSavedId] = useState<string | null>(null)
  const [log, setLog] = useState<string[]>([])
  const [analysis, setAnalysis] = useState<AnalyzeOut | null>(null)
  const [analysisSaved, setAnalysisSaved] = useState(false)
  const note = (s: string) => setLog((l) => [...l, s])
  const run = async (label: string, fn: () => Promise<void>) => { setBusy(label); setErr(null); try { await fn() } catch (e) { setErr(friendlyError(e)) } finally { setBusy(null) } }
  const src = { url: url.trim() || undefined, pastedText: pasted.trim() || undefined }

  const identify = () => run('Identifying', async () => {
    const r = await callFunction<IdentifyOut>('ai-chat', { action: 'identify', query, region, ...src })
    setIdent(r); setStep('candidates')
  })
  const makeDraft = (c: Candidate) => run('Drafting', async () => {
    const r = await callFunction<DraftOut>('ai-chat', {
      action: 'draft', candidate: c, region: c.region ?? region, ...src,
      knownCourtIds: COURTS.filter((x) => x.region === (c.region ?? region)).map((x) => x.id), knownProvisionIds: PROVISIONS.filter((x) => x.region === (c.region ?? region)).map((x) => x.id),
    })
    setDraft(r); setJson(JSON.stringify(r.record, null, 2)); setStep('preview')
  })
  const save = (status: 'draft' | 'published') => run('Saving', async () => {
    let record: unknown
    try { record = JSON.parse(json) } catch { throw new Error('The record is not valid JSON.') }
    const { data, error } = await requireClient().rpc('admin_upsert_case', { p_record: record, p_status: status })
    if (error) throw new Error(error.message)
    refreshRemote(); setSavedId(String(data)); setStep('saved'); note(`Case ${String(data)} saved as ${status}.`)
  })
  const store = () => run('Storing in Drive', async () => {
    const rec = draft?.record as Record<string, unknown> | undefined
    const r = await callFunction<{ ok: boolean; error?: string; duplicate?: boolean }>('drive-request', { action: 'store_from_url', url: url.trim(), caseId: savedId, caseTitle: rec?.title, caseNumber: rec?.caseNumber, judgmentDate: rec?.decisionDate, court: ident?.candidates[0]?.court, documentType: 'final-judgment', region })
    note(r.ok ? (r.duplicate ? 'Document was already stored in Drive (not duplicated).' : 'Document stored in Drive and recorded in the catalogue.') : `Drive storage failed: ${r.error ?? 'unknown error'}`)
  })
  const analyze = () => run('Analysing', async () => {
    const r = await callFunction<AnalyzeOut>('ai-chat', { action: 'analyze', label: draft?.record.title, region, ...src })
    setAnalysis(r); note(`Analysis returned ${r.observations.length} observations (${r.dropped} dropped, ${r.quotesRemoved} unsupported quotes removed).`)
  })
  const saveAnalysis = () => run('Saving analysis', async () => {
    if (!analysis || !savedId) return
    const { error } = await requireClient().rpc('admin_save_analysis', { p_case_id: savedId, p_document_id: null, p_model: analysis.model, p_content: { observations: analysis.observations }, p_refs: [], p_dropped: analysis.dropped })
    if (error) throw new Error(error.message)
    setAnalysisSaved(true); note('Analysis saved as a DRAFT. Publish it from the Case library after reading it.')
  })
  const reset = () => { setStep('input'); setIdent(null); setDraft(null); setJson(''); setSavedId(null); setLog([]); setAnalysis(null); setAnalysisSaved(false); setErr(null) }

  return (
    <div className="space-y-5">
      <p className="rounded-sm border border-gold-400/60 bg-gold-100 p-3 text-sm">Administrator tools. One case at a time: identify, preview, confirm, store, analyse. Nothing is published until you confirm it, and AI-written fields are never marked verified automatically. <Link className="font-semibold underline" to="/admin/cases">Case library</Link></p>
      {busy && <p role="status" className="text-sm text-muted">{busy}…</p>}
      {err && <p role="alert" className="rounded-sm border border-warn/50 bg-white p-3 text-sm text-warn">{err}</p>}

      {step === 'input' && (
        <form className="card space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); void identify() }} aria-label="Find a case">
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className="label" htmlFor="ar">Jurisdiction</label><select id="ar" className="field w-full" value={region} onChange={(e) => setRegion(e.target.value as RegionId)}>{REGION_IDS.map((r) => <option key={r} value={r}>{REGIONS[r].label}</option>)}</select></div>
            <div><label className="label" htmlFor="au">Official source URL (https)</label><input id="au" type="url" className="field w-full" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" /></div>
          </div>
          <div><label className="label" htmlFor="aqq">Case name, number or instruction</label><input id="aqq" className="field w-full" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. Dashrath Rupsingh Rathod v State of Maharashtra" /></div>
          <div><label className="label" htmlFor="ap">Or paste the judgment text</label><textarea id="ap" rows={6} className="field w-full" value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Paste the text of the judgment here when the source is a PDF or cannot be fetched." /></div>
          <p className="text-xs text-muted">Only allow-listed court and government hosts can be fetched. With no URL and no pasted text the model can only suggest candidates from memory, and everything it says is unverified.</p>
          <button className="btn btn-gold" disabled={!!busy || (!query.trim() && !url.trim() && !pasted.trim())}>Identify</button>
        </form>
      )}

      {step === 'candidates' && ident && (
        <div className="space-y-3">
          <p className="text-sm">Source: {ident.source.note}{ident.source.truncated ? ' (truncated)' : ''}</p>
          {ident.warning && <p role="alert" className="rounded-sm border border-warn/50 bg-white p-3 text-sm text-warn">{ident.warning}</p>}
          {ident.candidates.length === 0 && <p className="text-sm text-muted">No candidate was identified.</p>}
          {ident.candidates.map((c, i) => (
            <article key={i} className="card space-y-2 p-4 text-sm">
              <h3 className="text-lg text-navy-900">{c.title}</h3>
              <p className="text-muted">{[c.court, c.caseNumber, c.decisionDate, c.citation].filter(Boolean).join(' · ') || 'No details stated'}</p>
              <VerChips s={c.verification.status} />
              {c.notes && <p className="text-xs text-muted">{c.notes}</p>}
              <button type="button" className="btn" disabled={!!busy} onClick={() => void makeDraft(c)}>Draft a record from this</button>
            </article>))}
          {ident.questions.length > 0 && <ul className="list-disc pl-5 text-sm">{ident.questions.map((q) => <li key={q}>{q}</li>)}</ul>}
          <button type="button" className="btn btn-ghost" onClick={reset}>Start over</button>
        </div>
      )}

      {step === 'preview' && draft && (
        <div className="space-y-3">
          <h3 className="text-xl text-navy-900">Preview and confirm</h3>
          <p className="text-sm">Case id <span className="mono">{draft.record.id}</span>. Level: <strong>{draft.record.verification?.level ?? 'partly-verified'}</strong>. Edit anything below before saving; the database re-validates the record.</p>
          <VerChips s={draft.verification.status} />
          {draft.issues.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm text-warn">{draft.issues.map((i) => <li key={i}>{i}</li>)}</ul>}
          <label className="label" htmlFor="aj">Case record (JSON)</label>
          <textarea id="aj" rows={18} spellCheck={false} className="field mono w-full" value={json} onChange={(e) => setJson(e.target.value)} />
          <div className="flex flex-wrap gap-2"><button type="button" className="btn" disabled={!!busy} onClick={() => void save('draft')}>Save as draft</button><button type="button" className="btn btn-gold" disabled={!!busy} onClick={() => { if (window.confirm('Publish this case to the public catalogue now?')) void save('published') }}>Confirm and publish</button><button type="button" className="btn btn-ghost" onClick={reset}>Discard</button></div>
        </div>
      )}

      {step === 'saved' && savedId && (
        <div className="space-y-3">
          <p className="text-sm">Saved case <span className="mono">{savedId}</span>. <Link className="font-semibold text-navy-700 underline" to="/admin/cases">Open the Case library</Link> to publish, link related cases or archive.</p>
          <div className="flex flex-wrap gap-2">
            {url.trim() && <button type="button" className="btn btn-ghost" disabled={!!busy} onClick={() => void store()}>Store source document in Drive</button>}
            {(url.trim() || pasted.trim()) && <button type="button" className="btn btn-ghost" disabled={!!busy} onClick={() => void analyze()}>Run AI analysis</button>}
            <button type="button" className="btn btn-ghost" onClick={reset}>Add another case</button>
          </div>
          {analysis && (
            <div className="card space-y-2 p-4 text-sm">
              <p>{analysis.observations.length} observations. {analysis.observations.filter((o) => o.paragraph).length} with paragraph references confirmed in the text; {analysis.dropped} discarded; {analysis.downgraded} downgraded from "verified fact".</p>
              <ul className="max-h-72 space-y-2 overflow-auto">{analysis.observations.map((o) => <li key={o.id} className="border-l-2 border-rule pl-3"><span className="chip">{o.kind}</span> {o.paragraph ? `¶ ${o.paragraph.paras}` : 'no paragraph'}<p>{o.text}</p></li>)}</ul>
              <button type="button" className="btn" disabled={!!busy || analysisSaved} onClick={() => void saveAnalysis()}>{analysisSaved ? 'Saved as draft' : 'Save analysis as draft'}</button>
            </div>
          )}
        </div>
      )}
      {log.length > 0 && <ul className="rounded-sm border border-rule bg-white p-3 text-sm" aria-label="Activity">{log.map((l, i) => <li key={i}>{l}</li>)}</ul>}
    </div>
  )
}

function Body() {
  const { state, isAdmin } = useAuth()
  const [tab, setTab] = useState<'ask' | 'admin'>('ask')
  if (state === 'loading') return <Container className="py-10"><Loading /></Container>
  return (
    <Container className="py-8">
      {isAdmin && <div className="mb-5 flex gap-2" role="tablist" aria-label="AI window sections"><button role="tab" aria-selected={tab === 'ask'} className={`btn ${tab === 'ask' ? '' : 'btn-ghost'}`} onClick={() => setTab('ask')}>Ask</button><button role="tab" aria-selected={tab === 'admin'} className={`btn ${tab === 'admin' ? '' : 'btn-ghost'}`} onClick={() => setTab('admin')}>Add a case (admin)</button></div>}
      {tab === 'ask' || !isAdmin ? <Chat /> : <Admin />}
      <div className="mt-8"><Disclaimer compact /></div>
    </Container>
  )
}

export default function AiWindow() {
  useDocumentTitle('Ask NyayaLens')
  return (
    <>
      <PageHeader eyebrow="AI window" title="Ask NyayaLens">A research assistant over the curated catalogue. Cases are added one at a time by an administrator, never crawled in bulk.</PageHeader>
      <NeedsBackend feature="The AI window"><Body /></NeedsBackend>
    </>
  )
}
