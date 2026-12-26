import { Link, useParams } from 'react-router-dom'
import { repo } from '../data'
import { useEffect } from 'react'
import { useAsync, useDocumentTitle } from '../lib/hooks'
import { useRegion } from '../lib/RegionContext'
import { useCourtMap } from '../lib/useCourts'
import { examinationLevel, formatDate, formatLooseDate } from '../lib/format'
import { appealPath } from '../components/CaseCard'
import { JudgmentDiscussions } from '../community/JudgmentDiscussions'
import { Timeline } from '../components/Timeline'
import { BackLink, Container, DefList, Disclaimer, Empty, LevelChip, Loading, SourceLink, VerificationBadge } from '../components/ui'

export default function CaseDetail() {
  const { id = '' } = useParams()
  const courts = useCourtMap()
  const { data: c, loading } = useAsync(() => repo.getCase(id), [id])
  const { data: judgments } = useAsync(() => repo.listJudgments(id), [id])
  const { data: provisions } = useAsync(() => repo.listProvisions(), [])
  const { data: evaluation } = useAsync(() => repo.getEvaluationForCase(id), [id])
  useDocumentTitle(c?.shortTitle ?? 'Case')
  const { region, setRegion } = useRegion()
  useEffect(() => { if (c && c.region !== region) setRegion(c.region) }, [c, region, setRegion])

  if (loading) return <Container className="py-12"><Loading /></Container>
  if (!c) return <Container className="py-12"><Empty title="Case not found"><Link className="font-semibold text-navy-700" to="/search">Back to search</Link></Empty></Container>

  const provs = (provisions ?? []).filter((p) => c.provisionIds.includes(p.id))

  return (
    <>
      <div className="border-b border-rule bg-paper-2/60">
        <Container className="py-8 sm:py-10">
          <BackLink to="/search">All judgments</BackLink>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="chip">{c.domain}</span><span className="chip">{c.category}</span>
            <VerificationBadge level={c.verification.level} />
            <span className="chip">{c.status}</span>
          </div>
          <h1 className="mt-4 max-w-4xl text-[1.9rem] font-medium leading-tight text-navy-900 sm:text-4xl">{c.title}</h1>
          <p className="mono mt-3 text-muted">{c.caseNumber}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link to={`/tracker/${c.id}`} className="btn">Open case tracker</Link>
            {new Set((judgments ?? []).map((j) => j.courtId)).size >= 2 && <Link to={`/compare/${c.id}`} className="btn btn-ghost">Compare the courts' reasoning</Link>}
            {evaluation
              ? <Link to={`/analysis/${evaluation.id}`} className="btn btn-gold">Read the AI evaluation report</Link>
              : <span className="chip self-center">AI evaluation not yet prepared for this case</span>}
          </div>
        </Container>
      </div>

      <Container className="grid gap-10 py-10 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-10">
          <section>
            <h2 className="text-2xl text-navy-900">Summary</h2>
            <p className="reading mt-3">{c.summary}</p>
            <p className="mt-3 rounded-sm border border-rule bg-white p-3 text-sm text-muted"><strong className="text-navy-800">Status.</strong> {c.statusDetail}</p>
          </section>

          <section>
            <h2 className="text-2xl text-navy-900">Legal issues</h2>
            <ul className="reading mt-3 list-disc space-y-1.5 pl-6">{c.issues.map((i) => <li key={i}>{i}</li>)}</ul>
          </section>

          <section>
            <h2 className="text-2xl text-navy-900">Case numbers by court</h2>
            <div className="card mt-3 overflow-x-auto">
              <table className="w-full min-w-[34rem] text-left text-sm">
                <thead className="border-b border-rule bg-paper-2 text-xs uppercase tracking-wider text-muted">
                  <tr><th className="p-3">Court</th><th className="p-3">Number</th><th className="p-3">Role</th></tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {c.caseNumbers.map((n, i) => (
                    <tr key={i} className="align-top">
                      <td className="p-3">{courts.get(n.courtId)?.shortName ?? n.courtId}</td>
                      <td className="mono p-3">{n.number}</td>
                      <td className="p-3 text-muted">{n.role}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2 className="text-2xl text-navy-900">Key proceedings</h2>
            <p className="mt-1 text-sm text-muted">The interactive version, with court-level filters, is in the <Link to={`/tracker/${c.id}`} className="font-semibold text-navy-700">Case Tracker</Link>.</p>
            <div className="mt-4"><Timeline events={c.timeline} courts={courts} sources={c.sources} region={c.region} /></div>
          </section>

          <section>
            <h2 className="text-2xl text-navy-900">Judgments in this matter</h2>
            <div className="mt-3 space-y-4">
              {(judgments ?? []).map((j) => (
                <article key={j.id} className="card p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    {courts.get(j.courtId) && <LevelChip level={courts.get(j.courtId)!.level}>{courts.get(j.courtId)!.shortName}</LevelChip>}
                    <span className="mono text-[0.8rem] text-muted">{formatDate(j.date, j.datePrecision)}</span>
                    {j.citation && <span className="chip">{j.citation}</span>}
                  </div>
                  <p className={`mt-2 inline-block rounded-sm border bg-white px-2 py-0.5 text-xs font-semibold ${examinationLevel(j).tone === 'ok' ? 'border-ok/50 text-ok' : examinationLevel(j).tone === 'warn' ? 'border-warn/50 text-warn' : 'border-rule text-muted'}`}>{examinationLevel(j).label}</p>
                  <h3 className="mt-2 text-lg font-medium text-navy-900">{j.title}</h3>
                  <p className="mono text-[0.8rem] text-muted">{j.caseNumber}</p>
                  <p className="mt-2 text-sm"><strong>Outcome.</strong> {j.outcome}</p>
                  <p className="mt-1 text-sm"><strong>Bench.</strong> {j.bench.join('; ')}{!j.benchVerified && ' (not fully verified)'}</p>
                  {j.verifiedParagraphs.length > 0 && (
                    <details className="mt-3 rounded-sm border border-rule bg-paper-2/60 p-3 text-sm">
                      <summary className="cursor-pointer font-semibold text-navy-800">Paragraphs read for this record ({j.verifiedParagraphs.length})</summary>
                      <ul className="mt-2 space-y-1.5">
                        {j.verifiedParagraphs.map((p) => <li key={p.para}><span className="mono font-medium">¶ {p.para}</span> {p.note}</li>)}
                      </ul>
                    </details>
                  )}
                  <p className="mt-2 text-xs text-muted">{j.textNote}</p>
                  {j.originalUrl
                    ? <a href={j.originalUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-sm font-semibold text-navy-700 underline decoration-gold-400">{j.originalUrlLabel ?? 'Original source'} ↗<span className="sr-only"> (opens in a new tab)</span></a>
                    : <p className="mt-2 text-xs text-warn">No verified link to the original text in this record.</p>}
                </article>
              ))}
            </div>
          </section>

          <section>
            <h2 className="text-2xl text-navy-900">Legislation and provisions</h2>
            <p className="mt-1 text-sm text-muted">Paraphrases for orientation. Statutory text and amendments must be read on India Code.</p>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2">
              {provs.map((p) => (
                <li key={p.id} className="card p-3">
                  <Link to={`/provision/${p.id}`} className="font-medium text-navy-800 hover:text-navy-600">{p.instrument.length > 60 ? `${p.instrument.slice(0, 58)}…` : p.instrument}, {p.section}</Link>
                  <p className="text-sm text-muted">{p.subject}</p>
                </li>
              ))}
              {provs.length === 0 && <li className="text-sm text-muted">No specific provisions are catalogued for this case. Acts: {c.acts.join('; ')}.</li>}
            </ul>
          </section>

          <JudgmentDiscussions caseId={c.id} />

          <Disclaimer compact />
        </div>

        <aside className="space-y-5 lg:sticky lg:top-24 lg:self-start">
          <div className="card p-4">
            <h2 className="text-lg text-navy-900">At a glance</h2>
            <div className="mt-3"><DefList rows={[
              ['Courts', appealPath(c, courts).join(' → ')],
              ['Latest decision', formatLooseDate(c.decisionDate)],
              ['Bench', c.judges.length ? c.judges.join('; ') : 'Not captured in the sources checked'],
              ['Appellants', c.petitioners.join('; ')],
              ['Respondents', c.respondents.join('; ')],
            ]} /></div>
          </div>
          <div className="card p-4">
            <h2 className="text-lg text-navy-900">What was verified</h2>
            <p className="mt-1 text-xs text-muted">Checked on {formatLooseDate(c.verification.checkedOn)}</p>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm">{c.verification.notes.map((n) => <li key={n}>{n}</li>)}</ul>
            <h3 className="mt-4 text-base text-warn">Not verified</h3>
            <ul className="mt-1 list-disc space-y-1.5 pl-5 text-sm">{c.verification.unverified.map((n) => <li key={n}>{n}</li>)}</ul>
          </div>
          <div className="card p-4">
            <h2 className="text-lg text-navy-900">Sources</h2>
            <ul className="mt-3 space-y-2 text-sm">{c.sources.map((s) => <li key={s.id}><SourceLink source={s} /><span className="block text-xs text-muted">{s.publisher}</span></li>)}</ul>
          </div>
        </aside>
      </Container>
    </>
  )
}
