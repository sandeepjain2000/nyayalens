import { Link } from 'react-router-dom'
import { repo } from '../data'
import { useAsync, useDocumentTitle } from '../lib/hooks'
import { useRegion } from '../lib/RegionContext'
import { dimensionLabel, dimensionLetter, dimensionOrder, kindOfObservation } from '../lib/format'
import { Container, Disclaimer, PageHeader, ProvenanceChip, SectionTitle } from '../components/ui'
import type { Dimension, ObservationKind } from '../types'

const DETAIL: Record<Dimension, { asks: string[]; note: string }> = {
  constitutional: {
    asks: ['Which Fundamental Rights, Directive Principles or structural principles are engaged?', 'Does the reasoning respect separation of powers and the limits of judicial review?', 'Which constitutional decisions support or cut against it?'],
    note: 'Constitutional observations name the Article and the supporting decision, and say when a court did not address a provision.',
  },
  legislation: {
    asks: ['Did the court identify the right Act, section, definition, exception and proviso?', 'Which version of the law applied on the relevant date, taking amendments, repeals and commencement into account?', 'Is the interpretive method explained?'],
    note: 'The version in force on the relevant date is used, not the latest version. Provision pages show each version and its dates.',
  },
  precedent: {
    asks: ['Were binding Supreme Court decisions considered?', 'Was each precedent followed, distinguished, or treated as overruled?', 'Are persuasive authorities (other High Courts, foreign courts) labelled as such?'],
    note: 'Binding and persuasive authority are always distinguished.',
  },
  reasoning: {
    asks: ['Were the issues clearly framed?', 'Do the conclusions follow from the reasons?', 'Were material arguments addressed?'],
    note: 'Observations of this kind are flagged as questions for independent examination.',
  },
  procedure: {
    asks: ['Which procedural code applied (CPC, CrPC, BNSS, others) and what do commencement and transitional provisions say?', 'Was the procedural route (appeal, revision, writ, SLP) correct?'],
    note: 'The Bharatiya Nagarik Suraksha Sanhita replaced the CrPC from 1 July 2024; earlier matters are read under the CrPC.',
  },
  consistency: {
    asks: ['What changed between the trial court, High Court and Supreme Court?', 'Were findings reversed, modified or left unaddressed?', 'Did an appellate court introduce a new rule?'],
    note: 'Drawn directly from the case timeline and the judgments.',
  },
  'natural-justice': {
    asks: ['Was a fair hearing given?', 'Were reasons recorded?', 'Is there anything on the record about bias or impartiality?'],
    note: 'Stated only where the record supports it. Otherwise reported as insufficient information.',
  },
  contradictions: {
    asks: ['Do different paragraphs of one judgment conflict?', 'Do findings and conclusions, or reasoning and operative order, diverge?', 'Does the decision conflict with an earlier or later one?'],
    note: 'A difference of interpretation is not automatically a contradiction, and is not labelled as one.',
  },
}

const KINDS: ObservationKind[] = ['verified-fact', 'legal-interpretation', 'ai-observation']

export default function Analysis() {
  useDocumentTitle('AI Analysis')
  const { region, info } = useRegion()
  const { data: evals } = useAsync(() => repo.listEvaluations(region), [region])
  const { data: cases } = useAsync(() => repo.listCases(region), [region])
  const caseOf = (id: string) => cases?.find((c) => c.id === id)

  return (
    <>
      <PageHeader eyebrow="AI judicial evaluation" title="Evaluating a decision, not summarising it">
        Each evaluation examines a judgment against the Constitution, the applicable legislation, precedent and the court's own reasoning, and says what it could not check.
      </PageHeader>

      <Container className="py-12">
        <div className="mb-10 rounded-sm border border-gold-400/70 bg-gold-100 p-5 text-sm leading-relaxed">
          <p className="font-semibold text-navy-900">What exists today</p>
          <p className="mt-1">
            Reports labelled <strong>Worked example</strong> were drafted with AI assistance, and their paragraph references were read against the judgment by hand. Reports labelled <strong>AI-generated, machine-checked</strong> were produced by the NyayaLens AI pipeline from the real judgment text: every cited paragraph number and quotation was checked mechanically to confirm it exists in that text (this does <strong>not</strong> confirm that the passage supports the AI's point, and some observations cite no paragraph at all), and <strong>no lawyer has reviewed them</strong>, and for very long judgments only the opening and closing portions were read (each report says so). The AI is not run live when you open a page; reports are generated ahead of time and published. Reports an administrator publishes through the AI window are labelled separately.
          </p>
        </div>

        <SectionTitle eyebrow="Available reports" title="Available evaluations" />
        <div className="grid gap-5 md:grid-cols-2">
          {(evals ?? []).map((e) => {
            const c = caseOf(e.caseId)
            return (
              <article key={e.id} className="card card-hover flex flex-col p-5">
                <p className="eyebrow">{e.status === 'ai-generated' ? (e.id.startsWith('eval-ai-') ? 'AI-generated, machine-checked' : 'AI-generated draft, reviewed') : 'Worked example'} · {e.observations.length} observations</p>
                <h3 className="mt-2 text-xl font-medium leading-snug text-navy-900">{e.title}</h3>
                <p className="mt-2 flex-1 text-sm text-muted">{c?.summary}</p>
                <p className="mt-3 text-xs text-muted">Prepared {e.preparedOn}. Limits listed in the report: {e.insufficient.length}.</p>
                <Link to={`/analysis/${e.id}`} className="btn mt-4 self-start">Read the report</Link>
              </article>
            )
          })}
        </div>
        <p className="mt-4 text-sm text-muted">
          {(evals?.length ?? 0) === 0 && <>No evaluation reports exist yet for {info.short}. </>}
          The other {Math.max(0, (cases?.length ?? 0) - (evals?.length ?? 0))} tracked {info.short} cases show “AI analysis not yet prepared”. NyayaLens does not display an evaluation unless its paragraph references have been checked.
        </p>

        <div className="mt-16">
          <SectionTitle eyebrow="How observations are labelled" title="Fact, interpretation, or AI observation">
            Every observation carries one of three labels so a reader can tell what is established from what is judgment.
          </SectionTitle>
          <ul className="grid gap-4 md:grid-cols-3">
            {KINDS.map((k) => (
              <li key={k} className={`p-4 ${k === 'verified-fact' ? 'prov-fact' : k === 'legal-interpretation' ? 'prov-interp' : 'prov-ai'} rounded-sm border border-rule`}>
                <ProvenanceChip kind={k} />
                <p className="mt-2 text-sm">{kindOfObservation[k].help}</p>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-16">
          <SectionTitle eyebrow="The framework" title="Eight dimensions of evaluation" />
          <div className="space-y-4">
            {dimensionOrder.map((d) => (
              <section key={d} id={`dim-${d}`} className="card scroll-mt-28 p-5">
                <div className="flex items-baseline gap-3">
                  <span className="font-mono text-sm text-gold-600">{dimensionLetter[d]}</span>
                  <h3 className="text-2xl font-medium text-navy-900">{dimensionLabel[d]}</h3>
                </div>
                <ul className="reading mt-3 list-disc space-y-1 pl-6 !text-[1rem]">{DETAIL[d].asks.map((a) => <li key={a}>{a}</li>)}</ul>
                <p className="mt-3 text-sm text-muted">{DETAIL[d].note}</p>
              </section>
            ))}
          </div>
        </div>

        <div className="mt-16 grid gap-6 lg:grid-cols-2">
          <div className="card p-5">
            <h3 className="text-xl text-navy-900">What every report must include</h3>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
              <li>The judgment paragraph, the applicable provision, any supporting precedent and a source link for every important observation.</li>
              <li>A statement of what could not be checked.</li>
              <li>No fabricated citations or paragraph numbers. Where a number was not captured, the report says so.</li>
              <li>No declaration that a judgment is invalid or illegal, and no rating of judges.</li>
            </ul>
          </div>
          <div className="card p-5">
            <h3 className="text-xl text-navy-900">Planned backend integration</h3>
            <p className="mt-2 text-sm text-muted">
              Not part of this release. The design keeps keys out of the browser: the website will call an external service that performs retrieval from the judgment text and statutes (RAG), runs the evaluation, and returns observations in the structure shown in these reports.
            </p>
          </div>
        </div>
        <div className="mt-10"><Disclaimer /></div>
      </Container>
    </>
  )
}

