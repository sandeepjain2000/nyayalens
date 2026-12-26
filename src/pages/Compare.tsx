import { Link, useParams } from 'react-router-dom'
import { repo } from '../data'
import { useAsync, useDocumentTitle } from '../lib/hooks'
import { useCourtMap } from '../lib/useCourts'
import { examinationLevel, formatDate } from '../lib/format'
import { BackLink, Container, Disclaimer, Empty, LevelChip, Loading, ProvenanceChip } from '../components/ui'
import type { CourtLevel } from '../types'

const ORDER: Record<CourtLevel, number> = { district: 0, high: 1, supreme: 2 }

/** Side-by-side view of how the courts in one matter decided it, built only from the verified records and the evaluation already on file. */
export default function Compare() {
  const { caseId = '' } = useParams()
  const courts = useCourtMap()
  const { data: c, loading } = useAsync(() => repo.getCase(caseId), [caseId])
  const { data: judgments } = useAsync(() => repo.listJudgments(caseId), [caseId])
  const { data: ev } = useAsync(() => repo.getEvaluationForCase(caseId), [caseId])
  const { data: precedents } = useAsync(() => repo.listPrecedents(), [])
  useDocumentTitle(c ? `Compare reasoning: ${c.shortTitle}` : 'Compare reasoning')

  if (loading) return <Container className="py-12"><Loading /></Container>
  if (!c) return <Container className="py-12"><Empty title="Case not found"><Link className="font-semibold text-navy-700" to="/search">Back to search</Link></Empty></Container>

  const cols = [...(judgments ?? [])].sort((a, b) => (ORDER[courts.get(a.courtId)?.level ?? 'district'] - ORDER[courts.get(b.courtId)?.level ?? 'district']) || a.date.localeCompare(b.date))
  const diffs = (ev?.observations ?? []).filter((o) => o.section === 'comparison' || o.section === 'inconsistency')
  const precs = (precedents ?? []).filter((p) => ev?.precedentIds.includes(p.id))

  return (
    <>
      <div className="border-b border-rule bg-paper-2/60">
        <Container className="py-8 sm:py-10">
          <BackLink to={`/case/${c.id}`}>{c.shortTitle}</BackLink>
          <p className="eyebrow mt-4">Compare judicial reasoning</p>
          <h1 className="mt-2 max-w-4xl text-[1.8rem] font-medium leading-tight text-navy-900 sm:text-4xl">{c.title}</h1>
          <p className="mt-3 max-w-3xl text-muted">How each court decided the same matter, what was actually read for each decision, and where the record shows the reasoning differed.</p>
        </Container>
      </div>
      <Container className="space-y-10 py-10">
        {cols.length < 2 ? <Empty title="Only one judgment is recorded for this matter">A comparison needs at least two decisions in the record.</Empty> : (
          <section aria-label="Decisions side by side" className={`grid gap-4 ${cols.length > 2 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}`}>
            {cols.map((j) => {
              const ct = courts.get(j.courtId); const lvl = examinationLevel(j)
              return (
                <article key={j.id} className="card flex flex-col gap-3 p-4">
                  <div className="flex flex-wrap items-center gap-2">{ct && <LevelChip level={ct.level}>{ct.shortName}</LevelChip>}<span className="mono text-[0.8rem] text-muted">{formatDate(j.date, j.datePrecision)}</span></div>
                  <p className={`text-xs font-semibold ${lvl.tone === 'ok' ? 'text-ok' : lvl.tone === 'warn' ? 'text-warn' : 'text-muted'}`}>{lvl.label}</p>
                  <div><p className="label">Conclusion</p><p className="text-sm">{j.outcome}</p></div>
                  <div><p className="label">What the record says</p><p className="text-sm">{j.summary}</p></div>
                  <div><p className="label">Bench</p><p className="text-sm">{j.bench.join('; ')}{!j.benchVerified && ' (not fully verified)'}</p></div>
                  {j.verifiedParagraphs.length > 0 && (
                    <div><p className="label">Paragraphs actually read</p>
                      <ul className="space-y-1 text-sm">{j.verifiedParagraphs.map((p) => <li key={p.para}><span className="mono font-medium">¶ {p.para}</span> {p.note}</li>)}</ul></div>
                  )}
                  {j.originalUrl && <a href={j.originalUrl} target="_blank" rel="noopener noreferrer" className="mt-auto text-sm font-semibold text-navy-700 underline decoration-gold-400">{j.originalUrlLabel ?? 'Source'} ↗<span className="sr-only"> (opens in a new tab)</span></a>}
                </article>
              )
            })}
          </section>
        )}

        <section aria-label="Why the reasoning differs">
          <h2 className="text-2xl text-navy-900">What changed, and why</h2>
          {diffs.length === 0
            ? <p className="mt-2 text-sm text-muted">No comparison or inconsistency observations have been prepared for this matter yet, so NyayaLens does not state a reason for any difference. {!ev && 'No AI evaluation exists for it.'}</p>
            : <div className="mt-3 space-y-3">{diffs.map((o) => (
              <article key={o.id} className={`${o.kind === 'verified-fact' ? 'prov-fact' : o.kind === 'legal-interpretation' ? 'prov-interp' : 'prov-ai'} rounded-sm border border-rule p-4`}>
                <ProvenanceChip kind={o.kind} /><p className="reading mt-2 !text-[1.02rem]">{o.text}</p>
                <p className="mt-2 text-xs text-muted">{o.paragraph ? `¶ ${o.paragraph.paras}` : `No paragraph cited. ${o.paragraphNote ?? ''}`}{ev && <> · <Link className="underline" to={`/analysis/${ev.id}#${o.id}`}>in the full report</Link></>}</p>
              </article>))}</div>}
        </section>

        {precs.length > 0 && (
          <section aria-label="Authorities">
            <h2 className="text-2xl text-navy-900">Authorities in the evaluation</h2>
            <ul className="mt-3 grid gap-3 md:grid-cols-2">{precs.map((p) => <li key={p.id} className="card p-3 text-sm"><em className="font-medium">{p.name}</em> {p.citation && <span className="mono text-muted">{p.citation}</span>}<p className="mt-1 text-muted">{p.principle}</p></li>)}</ul>
          </section>
        )}

        <section className="card p-4 text-sm">
          <p className="label">The question to put to the AI</p>
          <p className="reading !text-[1.02rem]">What exactly changed in the legal reasoning, and what authorities justified the change?</p>
          <p className="mt-2 text-muted">The AI window answers from the structured records on this site. <Link className="font-semibold text-navy-700 underline decoration-gold-400" to="/ask">Open Ask NyayaLens</Link> (needs the backend to be switched on).</p>
        </section>
        <Disclaimer compact />
      </Container>
    </>
  )
}
