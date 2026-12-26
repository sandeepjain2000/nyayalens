import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { repo } from '../data'
import { useAsync, useDocumentTitle } from '../lib/hooks'
import { useCourtMap } from '../lib/useCourts'
import { useRegion } from '../lib/RegionContext'
import { formatLooseDate, outcomeHelp, outcomeLabel } from '../lib/format'
import { Timeline } from '../components/Timeline'
import { Container, DefList, Empty, Loading, OutcomeBadge, PageHeader, VerificationBadge } from '../components/ui'

export default function Tracker() {
  useDocumentTitle('Case Tracker')
  const { caseId } = useParams()
  const nav = useNavigate()
  const courts = useCourtMap()
  const { region, info, setRegion } = useRegion()
  const { data: cases, loading } = useAsync(() => repo.listCases(region), [region])
  const { data: linked } = useAsync(() => (caseId ? repo.getCase(caseId) : Promise.resolve(undefined)), [caseId])
  // opening a case from the other jurisdiction switches the jurisdiction with it
  useEffect(() => { if (linked && linked.region !== region) setRegion(linked.region) }, [linked, region, setRegion])
  const [filter, setFilter] = useState('')

  const selected = linked && linked.region === region ? linked : cases?.find((c) => c.id === caseId)
  const list = useMemo(() => {
    const f = filter.trim().toLowerCase()
    return (cases ?? []).filter((c) => !f || `${c.title} ${c.caseNumber} ${c.caseNumbers.map((n) => n.number).join(' ')}`.toLowerCase().includes(f))
  }, [cases, filter])

  return (
    <>
      <PageHeader eyebrow="Case tracker" title="Follow a matter from the trial court to the Supreme Court">
        Every proceeding is on one timeline, with its court, number, date, outcome type and source. Entries not checked against a source are marked, and are drawn with a dashed marker.
      </PageHeader>
      <Container className="grid gap-8 py-10 lg:grid-cols-[19rem_1fr]">
        <aside aria-label="Choose a case" className="lg:sticky lg:top-24 lg:self-start">
          <label className="label" htmlFor="t-filter">Find a case by title or number</label>
          <input id="t-filter" className="field" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="e.g. 2287 of 2009, Satish" />
          <ul className="mt-3 max-h-[28rem] divide-y divide-rule overflow-auto rounded-sm border border-rule bg-white">
            {list.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => nav(`/tracker/${c.id}`)} aria-current={c.id === caseId ? 'true' : undefined}
                  className={`w-full p-3 text-left text-sm transition-colors ${c.id === caseId ? 'bg-gold-100' : 'hover:bg-paper-2'}`}>
                  <span className="block font-medium text-navy-900">{c.shortTitle}</span>
                  <span className="mono block text-[0.74rem] text-muted">{formatLooseDate(c.decisionDate)}</span>
                </button>
              </li>
            ))}
            {list.length === 0 && <li className="p-3 text-sm text-muted">No case matches.</li>}
          </ul>
        </aside>

        <section className="min-w-0">
          {loading ? <Loading /> : selected ? (
            <>
              <div className="mb-6">
                <div className="flex flex-wrap items-center gap-2"><VerificationBadge level={selected.verification.level} /><span className="chip">{selected.status}</span></div>
                <h2 className="mt-3 text-3xl font-medium leading-tight text-navy-900">{selected.title}</h2>
                <p className="mt-2"><Link to={`/case/${selected.id}`} className="text-sm font-semibold text-navy-700 hover:text-navy-950">Open the case page →</Link></p>
              </div>

              <div className="card mb-8 p-5">
                <h3 className="text-lg text-navy-900">Case linkage</h3>
                <p className="mt-1 text-sm text-muted">Proceedings are linked using case numbers, party names, dates, citations and appeal references recorded in the judgments.</p>
                <div className="mt-4"><DefList rows={[
                  ['Original court', courts.get(selected.originCourtId)?.name ?? selected.originCourtId],
                  ['Case numbers', <ul key="n" className="space-y-1">{selected.caseNumbers.map((n, i) => <li key={i}><span className="text-muted">{courts.get(n.courtId)?.shortName}:</span> <span className="mono">{n.number}</span></li>)}</ul>],
                  ['Parties', <>{selected.petitioners.join('; ')} <span className="text-muted">v.</span> {selected.respondents.join('; ')}</>],
                  ['Current known status', <><strong>{selected.status}.</strong> {selected.statusDetail}</>],
                ]} /></div>
              </div>

              <h3 className="mb-4 text-2xl text-navy-900">Timeline</h3>
              <Timeline key={selected.id} events={selected.timeline} courts={courts} sources={selected.sources} region={selected.region} />
            </>
          ) : (
            <Empty title="Choose a case to see its timeline">Select any of the {cases?.length ?? 0} cases on the left.</Empty>
          )}

          <div className="mt-12 grid gap-6 lg:grid-cols-2">
            <div className="card border-gold-400 bg-gold-100 p-5">
              <h3 className="text-lg text-navy-900">Reading Supreme Court outcomes carefully</h3>
              <p className="mt-2 text-sm leading-relaxed">
                The dismissal of a special leave petition is not an approval of every legal finding in the High Court judgment. A non-speaking dismissal decides only that leave to appeal is refused. A decision on the merits needs a reasoned judgment. NyayaLens records which of these happened, and never infers the second from the first.
              </p>
            </div>
            <div className="card p-5">
              <h3 className="text-lg text-navy-900">Outcome types</h3>
              <ul className="mt-3 space-y-2.5">
                {info.outcomes.map((o) => (
                  <li key={o}><OutcomeBadge outcome={o} /><p className="mt-1 text-xs text-muted">{outcomeHelp[o]}</p></li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-muted">Interim stays, writ or state-law rulings and legislative steps are tagged “{outcomeLabel.other}”.</p>
            </div>
          </div>
        </section>
      </Container>
    </>
  )
}
