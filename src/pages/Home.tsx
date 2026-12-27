import { Link } from 'react-router-dom'
import { repo } from '../data'
import { useAsync, useDocumentTitle } from '../lib/hooks'
import { useCourtMap } from '../lib/useCourts'
import { useRegion } from '../lib/RegionContext'
import { dimensionLabel, dimensionLetter, dimensionOrder, formatLooseDate } from '../lib/format'
import { CaseLadder } from '../components/CaseLadder'
import { ProgressionDiagram } from '../components/ProgressionDiagram'
import { SearchPanel } from '../components/SearchPanel'
import { Container, Disclaimer, SectionTitle } from '../components/ui'
import type { Dimension } from '../types'

const CARDS: Record<Dimension, string> = {
  constitutional: 'Tests the reasoning against Fundamental Rights, Directive Principles, separation of powers and judicial review.',
  legislation: 'Checks the Act, section, definitions, provisos, amendments and the version in force on the relevant date.',
  precedent: 'Separates binding from persuasive authority and notes whether precedents were followed, distinguished or superseded.',
  reasoning: 'Asks whether the issues were framed, the material questions answered and the conclusion follows from the reasons.',
  procedure: 'Considers CPC, CrPC, BNSS and other procedural law, with commencement and transitional provisions.',
  consistency: 'Compares what changed between the trial court, High Court and Supreme Court: reversals, modifications, new rules.',
  'natural-justice': 'Looks for hearing, reasons, fairness and impartiality where the record supports it.',
  contradictions: 'Flags tensions within a judgment or between decisions, without calling every disagreement a contradiction.',
}

export default function Home() {
  useDocumentTitle('')
  const courts = useCourtMap()
  const { region, info } = useRegion()
  const { data: cases } = useAsync(() => repo.listCases(region), [region])
  const { data: research } = useAsync(() => repo.listResearch(region), [region])
  const { data: provisions } = useAsync(() => repo.listProvisions(region), [region])
  const { data: evals } = useAsync(() => repo.listEvaluations(region), [region])

  const featured = cases?.find((c) => c.id === info.featuredCaseId)
  // count only courts the sources actually name (not the "unspecified" placeholders)
  const courtCount = new Set((cases ?? []).flatMap((c) => c.courtIds).filter((id) => !id.endsWith('unspecified'))).size

  return (
    <>
      <section className="paper grain relative overflow-hidden border-b border-rule">
        <Container className="relative z-10 grid gap-10 py-6 sm:py-16 lg:grid-cols-[1.35fr_1fr] lg:items-center">
          <div>
            <p className="eyebrow rise">{info.eyebrow}</p>
            <h1 className="rise rise-2 mt-2 text-[1.9rem] font-medium leading-[1.1] text-navy-900 sm:mt-4 sm:text-[3.6rem]">
              Understanding Justice Through <span className="italic text-gold-600">Independent</span> Legal Analysis
            </h1>
            <p className="rise rise-3 mt-3 hidden max-w-2xl text-lg sm:mt-5 sm:block leading-relaxed text-muted">
              NyayaLens uses Artificial Intelligence to examine judicial decisions against constitutional provisions, applicable legislation, legal precedents and established principles of jurisprudence.
            </p>
            <div className="rise rise-4 mt-4 sm:mt-8"><SearchPanel /></div>
            <ul className="mt-5 hidden flex-wrap gap-x-6 sm:flex gap-y-1 text-sm text-muted">
              <li><span className="font-semibold text-navy-800">{cases?.length ?? '…'}</span> real cases tracked in {info.short}</li>
              <li><span className="font-semibold text-navy-800">{courtCount || '…'}</span> courts across 3 levels</li>
              <li><span className="font-semibold text-navy-800">{evals?.length ?? '…'}</span> AI evaluations</li>
              <li><span className="font-semibold text-navy-800">{provisions?.length ?? '…'}</span> provisions with version dates</li>
            </ul>
          </div>
          <div className="rise rise-3">
            {featured && courts.size > 0 ? <CaseLadder c={featured} courts={courts} /> : <div className="h-72 rounded-sm bg-navy-900/90" />}
          </div>
        </Container>
      </section>

      <Container className="py-16">
        <SectionTitle eyebrow="Judicial analysis" title="Six lenses on a judgment">
          NyayaLens evaluates a decision, it does not summarise it. Every observation is typed as a verified fact, a legal interpretation or an AI observation. Many cite a paragraph and a quotation from the judgment; those that do not are broader AI opinion.
        </SectionTitle>
        <div className="grid gap-px overflow-hidden rounded-sm border border-rule bg-rule sm:grid-cols-2 lg:grid-cols-3">
          {([
            ['constitutional', 'A'], ['legislation', 'B'], ['precedent', 'C'], ['reasoning', 'D'], ['procedure', 'E'], ['contradictions', 'H'],
          ] as [Dimension, string][]).map(([d, l]) => (
            <Link key={d} to={`/analysis#dim-${d}`} className="group bg-[#fffdf8] p-6 transition-colors hover:bg-gold-100">
              <span className="font-mono text-xs text-gold-600">{l}</span>
              <h3 className="mt-1 text-[1.35rem] font-medium text-navy-900">
                {d === 'contradictions' ? 'Legal contradictions and inconsistencies' : dimensionLabel[d]}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{CARDS[d]}</p>
              <span className="mt-3 inline-block text-sm font-semibold text-navy-700 group-hover:text-navy-950">How it is assessed →</span>
            </Link>
          ))}
        </div>
        <p className="mt-3 text-sm text-muted">
          The full framework has eight dimensions ({dimensionOrder.map((d) => `${dimensionLetter[d]} ${dimensionLabel[d].toLowerCase()}`).join('; ')}).
        </p>
      </Container>

      <section className="border-y border-rule bg-paper-2/70 py-16">
        <Container>
          <SectionTitle eyebrow="Case progression" title="How a matter climbs the courts">
            {info.progression.map((s) => s.title).join(', then ')}.
          </SectionTitle>
          <ProgressionDiagram region={region} />
          <p className="mt-6"><Link to="/tracker" className="btn">Open the Case Tracker</Link></p>
        </Container>
      </section>

      <Container className="py-16">
        <SectionTitle eyebrow="Latest research" title="Recent analysis and decisions">
          Real judgments with source links. Anything not verified against a source is labelled as such on its page.
        </SectionTitle>
        <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <div className="space-y-4">
            {(research ?? []).slice(0, 3).map((r) => (
              <article key={r.id} className="card card-hover p-5">
                <p className="eyebrow">{r.type} · {r.year}</p>
                <h3 className="mt-2 text-[1.3rem] font-medium leading-snug text-navy-900"><Link to={`/research#${r.id}`} className="hover:text-navy-600">{r.title}</Link></h3>
                <p className="mt-2 text-sm text-muted">{r.summary}</p>
              </article>
            ))}
            <Link to="/research" className="text-sm font-semibold text-navy-700 hover:text-navy-950">All research and insights →</Link>
          </div>
          <div className="card p-5">
            <h3 className="text-xl text-navy-900">Recently decided in the dataset</h3>
            <ul className="mt-3 divide-y divide-rule">
              {(cases ?? []).slice(0, 6).map((c) => (
                <li key={c.id} className="py-3">
                  <Link to={`/case/${c.id}`} className="font-medium text-navy-800 hover:text-navy-600">{c.shortTitle}</Link>
                  <p className="mono text-[0.78rem] text-muted">{formatLooseDate(c.decisionDate)}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="mt-12"><Disclaimer /></div>
      </Container>
    </>
  )
}
