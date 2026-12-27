import { Link } from 'react-router-dom'
import { REGIONS, REGION_IDS } from '../lib/regions'
import { useDocumentTitle } from '../lib/hooks'
import { Container, Disclaimer, PageHeader, SectionTitle } from '../components/ui'

const STATUS: { feature: string; state: 'Works today' | 'Works on sample data' | 'Needs configuration' | 'Needs a backend' | 'Coming soon'; note: string }[] = [
  { feature: 'Navigation, responsive layout, accessibility basics', state: 'Works today', note: 'All pages work on desktop, tablet and mobile widths.' },
  { feature: 'Judgment search and filters', state: 'Works on sample data', note: 'Runs in the browser over 13 real, source-linked cases (8 in Maharashtra, 5 in California), each with an AI evaluation. It is not an index of all judgments.' },
  { feature: 'Case detail pages', state: 'Works on sample data', note: 'Every page lists what was verified and what was not.' },
  { feature: 'Interactive case tracker and timelines', state: 'Works on sample data', note: 'Filter by court level; expand entries; unverified entries are marked.' },
  { feature: 'Provision pages with version dates', state: 'Works on sample data', note: 'Paraphrases and dates for the provisions the cases rely on. Not a statute database.' },
  { feature: 'AI evaluation reports', state: 'Works on sample data', note: 'Reports drafted ahead of time with AI. Two are labelled worked examples, whose paragraph references were read against the judgment by hand. The others are AI-generated: the code confirms that a cited paragraph number or quotation exists in the judgment text, not that it supports the point made. No lawyer has reviewed them, and they are not generated live.' },
  { feature: 'Sign-in with Google, community discussions, moderation', state: 'Coming soon', note: 'Coming soon. These features are not open to the public yet.' },
  { feature: 'Ask NyayaLens and administrator case ingestion (DeepSeek)', state: 'Coming soon', note: 'Coming soon. Not open to the public yet.' },
  { feature: 'Private Google Drive archive of source documents', state: 'Needs configuration', note: 'Apps Script automation is written but has not been run against a Google account yet.' },
  { feature: 'Retrieval from eCourts / Supreme Court sources', state: 'Needs a backend', note: 'Only from allow-listed public hosts and only where the sources\' access policies permit. No bulk crawling.' },
  { feature: 'Vector search, saved research, server-side PDF export', state: 'Needs a backend', note: 'The data layer is already separated from the interface to allow this. Print-to-PDF works today on report pages.' },]

const tone = { 'Works today': 'border-ok text-ok', 'Works on sample data': 'border-gold-600 text-gold-600', 'Coming soon': 'border-navy-700 text-navy-700', 'Needs configuration': 'border-navy-700 text-navy-700', 'Needs a backend': 'border-muted text-muted' } as const

export default function About() {
  useDocumentTitle('About NyayaLens')
  return (
    <>
      <PageHeader eyebrow="About NyayaLens" title="An independent platform for examining judicial decisions">
        Not a judgment portal and not a summariser. The question it asks is whether AI can independently examine a decision against the Constitution, the applicable legislation, established principles and earlier precedent.
      </PageHeader>
      <Container className="space-y-16 py-12">
        <section className="grid gap-8 md:grid-cols-2">
          <div>
            <SectionTitle eyebrow="Purpose" title="Who it is for" />
            <p className="reading">Lawyers, law students, researchers, journalists and citizens who want to understand a judicial decision more deeply: how the courts reasoned, how legislation was read, which precedents applied and how the result changed from one court to the next.</p>
          </div>
          <div>
            <SectionTitle eyebrow="Scope" title="Two jurisdictions" />
            {REGION_IDS.map((id) => (
              <div key={id} className="mb-5">
                <h3 className="text-xl font-medium text-navy-900">{REGIONS[id].country}: {REGIONS[id].short}</h3>
                <ul className="reading mt-1 list-disc space-y-1 pl-6 !text-[1rem]">{REGIONS[id].scope.map((s) => <li key={s}>{s}</li>)}</ul>
                <p className="mt-1 text-sm text-muted">{REGIONS[id].scopeNote}</p>
              </div>
            ))}
            <p className="text-sm text-muted">Other states and countries are out of scope for this release.</p>
          </div>
        </section>

        <section id="status" className="scroll-mt-28">
          <SectionTitle eyebrow="Honest status" title="What works today and what needs a backend">
            GitHub Pages serves static files only, so nothing here calls an AI service or a database.
          </SectionTitle>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead className="border-b border-rule bg-paper-2 text-xs uppercase tracking-wider text-muted"><tr><th className="p-3">Feature</th><th className="p-3">Status</th><th className="p-3">Notes</th></tr></thead>
              <tbody className="divide-y divide-rule">
                {STATUS.map((s) => (
                  <tr key={s.feature} className="align-top">
                    <td className="p-3 font-medium text-navy-900">{s.feature}</td>
                    <td className="p-3"><span className={`inline-flex rounded-sm border bg-white px-2 py-0.5 text-xs font-semibold ${tone[s.state]}`}>{s.state}</span></td>
                    <td className="p-3 text-muted">{s.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="grid gap-8 md:grid-cols-2">
          <div>
            <SectionTitle eyebrow="Method" title="How the data is built" />
            <ul className="reading list-disc space-y-1.5 pl-6 !text-[1rem]">
              <li>Only real judgments, linked to their public sources. No quotations are reproduced and no judgments are republished.</li>
              <li>Each case page lists what was checked against a source and what was not. Entries not checked are marked on the timeline.</li>
              <li>Court names, case numbers, dates and benches appear only where a source states them; otherwise the record says “not captured”.</li>
              <li>Statutory entries are paraphrases with a link to India Code. Mappings from the Code of Criminal Procedure and Indian Penal Code to the BNSS and BNS are marked indicative.</li>
              <li>Observations in evaluation reports are labelled verified fact, legal interpretation or AI observation. Some carry a paragraph reference and quotation; others are broader AI opinion without one. "Checked" means only that the cited paragraph number or quotation exists in the judgment text, not that it supports the AI's point. Verify against the original judgment.</li>
            </ul>
          </div>
          <div>
            <SectionTitle eyebrow="Principles" title="What NyayaLens will not do" />
            <ul className="reading list-disc space-y-1.5 pl-6 !text-[1rem]">
              <li>Fabricate citations, quotations or paragraph numbers.</li>
              <li>Declare a judgment invalid or illegal. It presents reasoned observations for independent examination.</li>
              <li>Rate or rank judges.</li>
              <li>Treat dismissal of a special leave petition as approval of every finding below.</li>
              <li>Imply any affiliation with, or endorsement by, a court or government body.</li>
            </ul>
          </div>
        </section>

        <section>
          <SectionTitle eyebrow="Roadmap" title="Designed for what comes next" />
          <p className="reading max-w-3xl">
            The interface reads from a repository interface, not from files. The same code can later talk to a backend with LLM services, retrieval-augmented generation, a vector database, OCR of judgments, automated retrieval from government databases (where permitted), PostgreSQL, user accounts with saved research, and PDF report generation. The release works as a demonstration without any of them.
          </p>
          <p className="mt-4 text-sm"><Link to="/analysis" className="font-semibold text-navy-700 hover:text-navy-950">See the evaluation framework →</Link></p>
        </section>
        <Disclaimer />
      </Container>
    </>
  )
}

