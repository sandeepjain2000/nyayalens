import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { repo } from '../data'
import { useAsync, useDocumentTitle } from '../lib/hooks'
import { useCourtMap } from '../lib/useCourts'
import { dimensionLabel, dimensionLetter, dimensionOrder, formatDate, formatLooseDate } from '../lib/format'
import { BackLink, Container, DefList, Disclaimer, Empty, Loading, ProvenanceChip, SourceLink } from '../components/ui'
import type { Dimension, Evaluation, Observation, Precedent, Provision, Source } from '../types'

function ObservationCard({ o, evalo, provisions, precedents, sources, judgmentTitle }: {
  o: Observation; evalo: Evaluation; provisions: Map<string, Provision>; precedents: Map<string, Precedent>; sources: Map<string, Source>
  judgmentTitle: (id: string) => string
}) {
  const cls = o.kind === 'verified-fact' ? 'prov-fact' : o.kind === 'legal-interpretation' ? 'prov-interp' : 'prov-ai'
  return (
    <article id={o.id} className={`${cls} scroll-mt-28 rounded-sm border border-rule p-4`}>
      <div className="flex flex-wrap items-center gap-2">
        <ProvenanceChip kind={o.kind} />
        <span className="chip">{dimensionLetter[o.dimension]} · {dimensionLabel[o.dimension]}</span>
        {o.confidence && <span className="chip">Confidence: {o.confidence}</span>}
      </div>
      <p className="reading mt-3 !text-[1.02rem]">{o.text}</p>
      {o.quote && <blockquote className="mt-2 border-l-2 border-gold-400 pl-3 text-sm italic text-muted">“{o.quote}” <span className="not-italic">(quoted from the judgment text; confirmed verbatim)</span></blockquote>}
      <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[8.5rem_1fr]">
        <dt className="label !mb-0 pt-0.5">Paragraph</dt>
        <dd>
          {o.paragraph
            ? <><span className="mono font-medium">¶ {o.paragraph.paras}</span> <span className="text-muted">of {judgmentTitle(o.paragraph.judgmentId)}</span>{o.paragraph.via && <span className="block text-xs text-muted">{o.paragraph.via}</span>}</>
            : <span className="text-warn">No paragraph cited. {o.paragraphNote}</span>}
        </dd>
        {o.provisionIds.length > 0 && (<><dt className="label !mb-0 pt-0.5">Provision</dt><dd className="flex flex-wrap gap-1.5">
          {o.provisionIds.map((id) => { const p = provisions.get(id); return p ? <Link key={id} className="chip hover:border-gold-500" to={`/provision/${id}`}>{p.instrument.split(',')[0].replace(/\(.*$/, '').trim()}, {p.section}</Link> : null })}
        </dd></>)}
        {o.precedentIds.length > 0 && (<><dt className="label !mb-0 pt-0.5">Precedent</dt><dd className="space-y-0.5">
          {o.precedentIds.map((id) => { const p = precedents.get(id); return p ? <span key={id} className="block"><em>{p.name}</em> {p.citation && <span className="mono text-muted">{p.citation}</span>} <span className="text-xs text-muted">({p.authority === 'persuasive' ? 'persuasive' : p.authority === 'binding-on-HC' ? 'binding on lower courts' : 'cited in the judgment'})</span></span> : null })}
        </dd></>)}
        <dt className="label !mb-0 pt-0.5">Source</dt>
        <dd className="space-y-0.5">{o.sourceIds.map((id) => { const s = sources.get(id); return s ? <span key={id} className="block"><SourceLink source={s} /></span> : null })}</dd>
        {o.limitation && (<><dt className="label !mb-0 pt-0.5">Limitation</dt><dd className="text-muted">{o.limitation}</dd></>)}
      </dl>
      <p className="mt-3 text-sm">
        <Link className="font-semibold text-navy-700 underline decoration-gold-400" to={`/community/new?case=${encodeURIComponent(evalo.caseId)}&obs=${encodeURIComponent(o.id)}&report=${encodeURIComponent(evalo.id)}`}>Discuss this observation</Link>
        <span className="text-muted"> (a community discussion, kept separate from this analysis)</span>
      </p>
      <p className="sr-only">Observation {o.id} of report {evalo.id}</p>
    </article>
  )
}

export default function Report() {
  const { id = '' } = useParams()
  const courts = useCourtMap()
  const { data: ev, loading } = useAsync(() => repo.getEvaluation(id), [id])
  const { data: c } = useAsync(async () => (ev ? repo.getCase(ev.caseId) : undefined), [ev?.caseId])
  const { data: judgments } = useAsync(() => repo.listJudgments(), [])
  const { data: provisions } = useAsync(() => repo.listProvisions(), [])
  const { data: precedents } = useAsync(() => repo.listPrecedents(), [])
  const [dim, setDim] = useState<Dimension | 'all'>('all')
  useDocumentTitle(ev ? 'AI evaluation: ' + (c?.shortTitle ?? ev.title) : 'AI evaluation')

  const provMap = useMemo(() => new Map((provisions ?? []).map((p) => [p.id, p])), [provisions])
  const precMap = useMemo(() => new Map((precedents ?? []).map((p) => [p.id, p])), [precedents])
  const srcMap = useMemo(() => new Map((c?.sources ?? []).map((s) => [s.id, s])), [c])
  const jMap = useMemo(() => new Map((judgments ?? []).map((j) => [j.id, j])), [judgments])
  const judgmentTitle = (jid: string) => { if (!jid) return 'the source judgment text'; const j = jMap.get(jid); return j ? `${courts.get(j.courtId)?.shortName ?? ''}, ${formatDate(j.date, j.datePrecision)}` : jid }

  if (loading) return <Container className="py-12"><Loading /></Container>
  if (!ev || !c) return <Container className="py-12"><Empty title="Report not found"><Link className="font-semibold text-navy-700" to="/analysis">Back to AI Analysis</Link></Empty></Container>

  const bySection = (s: Observation['section']) => ev.observations.filter((o) => o.section === s)
  const analysis = bySection('analysis').filter((o) => dim === 'all' || o.dimension === dim)
  const dimsPresent = dimensionOrder.filter((d) => bySection('analysis').some((o) => o.dimension === d))
  const card = (o: Observation) => <ObservationCard key={o.id} o={o} evalo={ev} provisions={provMap} precedents={precMap} sources={srcMap} judgmentTitle={judgmentTitle} />
  const reportJudgments = ev.judgmentIds.map((j) => jMap.get(j)).filter((j) => j !== undefined)

  const TOC: [string, string][] = [
    ['s1', '1. Case identification'], ['s2', '2. Background'], ['s3', '3. Legal issues'], ['s4', '4. Statutory provisions'], ['s5', '5. Constitutional provisions'],
    ['s6', '6. Important precedents'], ['s7', "7. The court's reasoning"], ['s8', "8. NyayaLens's independent analysis"], ['s9', '9. Potential inconsistencies'],
    ['s10', '10. Potentially overlooked principles'], ['s11', '11. Comparison across decisions'], ['s12', '12. Where information is insufficient'], ['s13', '13. References'],
  ]
  const H = ({ n, t }: { n: string; t: string }) => <h2 id={n} className="scroll-mt-28 border-b border-rule pb-2 text-2xl text-navy-900">{t}</h2>

  return (
    <>
      <div className="border-b border-rule bg-paper-2/60">
        <Container className="py-8 sm:py-10">
          <BackLink to="/analysis">AI Analysis</BackLink>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="chip border-gold-500 bg-gold-100 text-gold-600">{ev.status === 'ai-generated' ? (ev.id.startsWith('eval-ai-') ? 'AI-generated · references machine-checked · not reviewed by a lawyer' : 'AI-generated, administrator-reviewed draft') : 'Worked example, not a live AI output'}</span>
            <span className="chip">Prepared {formatLooseDate(ev.preparedOn)}</span>
          </div>
          <h1 className="mt-4 max-w-4xl text-[1.8rem] font-medium leading-tight text-navy-900 sm:text-4xl">{ev.title}</h1>
          <p className="mt-3 max-w-3xl text-sm text-muted">{ev.preparedBy}</p>
          <div className="no-print mt-5 flex flex-wrap gap-3">
            <Link to={`/case/${c.id}`} className="btn btn-ghost">Case page</Link>
            <Link to={`/tracker/${c.id}`} className="btn btn-ghost">Case tracker</Link>
            <button type="button" className="btn btn-ghost" onClick={() => window.print()}>Print this report</button>
          </div>
        </Container>
      </div>

      <Container className="grid gap-10 py-10 lg:grid-cols-[15rem_1fr]">
        <nav aria-label="Report sections" className="no-print hidden lg:block">
          <ol className="sticky top-24 space-y-1 text-sm">
            {TOC.map(([a, t]) => <li key={a}><a className="block rounded-sm px-2 py-1 text-navy-800 hover:bg-paper-3" href={`#${a}`} onClick={(e) => { e.preventDefault(); document.getElementById(a)?.scrollIntoView({ behavior: 'smooth' }) }}>{t}</a></li>)}
          </ol>
        </nav>

        <div className="min-w-0 space-y-12">
          <div className="rounded-sm border border-rule bg-white p-4 text-sm">
            <p><strong className="text-navy-900">Method.</strong> {ev.method}</p>
            <p className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-muted">Labels:</span> <ProvenanceChip kind="verified-fact" /> <ProvenanceChip kind="legal-interpretation" /> <ProvenanceChip kind="ai-observation" />
            </p>
          </div>

          <section className="space-y-4"><H n="s1" t="1. Case identification" />
            <DefList rows={[
              ['Case', c.title],
              ['Lead number', <span key="n" className="mono">{c.caseNumber}</span>],
              ['Judgments evaluated', <ul key="j" className="space-y-1">{reportJudgments.map((j) => <li key={j.id}>{courts.get(j.courtId)?.shortName}, {formatDate(j.date, j.datePrecision)}: <span className="mono">{j.caseNumber}</span>{j.originalUrl && <> · <a className="underline decoration-gold-400" href={j.originalUrl} target="_blank" rel="noopener noreferrer">source ↗</a></>}</li>)}</ul>],
              ['Bench', reportJudgments.map((j) => `${courts.get(j.courtId)?.shortName}: ${j.bench.join(', ')}`).join(' | ')],
              ['Verification', c.verification.level === 'verified' ? 'Source-verified record' : 'Partly verified record (see case page)'],
            ]} />
          </section>

          <section className="space-y-4"><H n="s2" t="2. Case background" />
            <div className="reading space-y-3">{ev.background.map((b) => <p key={b}>{b}</p>)}</div>
          </section>

          <section className="space-y-3"><H n="s3" t="3. Legal issues involved" />
            <ol className="reading list-decimal space-y-1.5 pl-6">{ev.issues.map((i) => <li key={i}>{i}</li>)}</ol>
          </section>

          <section className="space-y-3"><H n="s4" t="4. Statutory provisions considered" />
            <ul className="grid gap-2 sm:grid-cols-2">{ev.statuteIds.map((pid) => { const p = provMap.get(pid); return p ? <li key={pid} className="card p-3 text-sm"><Link className="font-medium text-navy-800 hover:text-navy-600" to={`/provision/${pid}`}>{p.instrument.replace(/\(.*$/, '')}, {p.section}</Link><span className="block text-muted">{p.subject}</span></li> : null })}</ul>
          </section>

          <section className="space-y-3"><H n="s5" t="5. Constitutional provisions considered" />
            {ev.constitutionalIds.length ? <ul className="grid gap-2 sm:grid-cols-2">{ev.constitutionalIds.map((pid) => { const p = provMap.get(pid); return p ? <li key={pid} className="card p-3 text-sm"><Link className="font-medium text-navy-800 hover:text-navy-600" to={`/provision/${pid}`}>{p.section}</Link><span className="block text-muted">{p.subject}</span></li> : null })}</ul>
              : <p className="text-muted">No constitutional provision was identified in the passages reviewed.</p>}
          </section>

          <section className="space-y-3"><H n="s6" t="6. Important precedents" />
            <ul className="space-y-2">{ev.precedentIds.map((pid) => { const p = precMap.get(pid); return p ? <li key={pid} className="card p-3 text-sm"><p><em className="font-medium">{p.name}</em> {p.citation && <span className="mono text-muted">{p.citation}</span>}</p><p className="mt-1 text-muted">{p.court}. {p.authority === 'persuasive' ? 'Persuasive authority.' : p.authority === 'binding-on-HC' ? 'Binding on lower courts.' : 'Cited in argument or in the judgment.'}</p><p className="mt-1">{p.principle}</p><p className="mt-1 text-xs text-muted">{p.sourceNote}</p></li> : null })}</ul>
          </section>

          <section className="space-y-4"><H n="s7" t="7. The court's reasoning (as reported)" />
            <div className="space-y-3">{bySection('reasoning').map(card)}</div>
          </section>

          <section className="space-y-4"><H n="s8" t="8. NyayaLens's independent legal analysis" />
            <div className="no-print flex flex-wrap gap-2" role="group" aria-label="Filter by dimension">
              <button type="button" aria-pressed={dim === 'all'} onClick={() => setDim('all')} className={`rounded-sm border px-3 py-1 text-sm font-semibold ${dim === 'all' ? 'border-navy-900 bg-navy-900 text-white' : 'border-rule bg-white'}`}>All</button>
              {dimsPresent.map((d) => <button key={d} type="button" aria-pressed={dim === d} onClick={() => setDim(d)} className={`rounded-sm border px-3 py-1 text-sm font-semibold ${dim === d ? 'border-navy-900 bg-navy-900 text-white' : 'border-rule bg-white'}`}>{dimensionLetter[d]} {dimensionLabel[d]}</button>)}
            </div>
            <div className="space-y-3">{analysis.map(card)}</div>
            <p className="text-sm text-muted">These are reasoned observations for independent legal examination. They are not a declaration that any judgment is invalid or illegal.</p>
          </section>

          <section className="space-y-4"><H n="s9" t="9. Potential inconsistencies" />
            {bySection('inconsistency').length ? <div className="space-y-3">{bySection('inconsistency').map(card)}</div> : <p className="text-muted">None identified in the material reviewed.</p>}
          </section>

          <section className="space-y-4"><H n="s10" t="10. Potentially overlooked legal principles" />
            {bySection('overlooked').length ? <div className="space-y-3">{bySection('overlooked').map(card)}</div> : <p className="text-muted">None identified in the material reviewed.</p>}
          </section>

          <section className="space-y-4"><H n="s11" t="11. Comparison with subsequent judicial decisions" />
            <div className="space-y-3">{bySection('comparison').map(card)}</div>
          </section>

          <section className="space-y-3"><H n="s12" t="12. Areas where information is insufficient" />
            <ul className="reading list-disc space-y-1.5 pl-6 !text-[1rem]">{ev.insufficient.map((i) => <li key={i}>{i}</li>)}</ul>
          </section>

          <section className="space-y-3"><H n="s13" t="13. References to original documents" />
            <ul className="space-y-2 text-sm">{ev.sourceIds.map((sid) => { const s = srcMap.get(sid); return s ? <li key={sid}><SourceLink source={s} /><span className="block text-xs text-muted">{s.publisher}</span></li> : null })}</ul>
            <p className="text-sm text-muted">Provisions are linked to their pages here and to India Code for authoritative text.</p>
          </section>

          <Disclaimer />
        </div>
      </Container>
    </>
  )
}
