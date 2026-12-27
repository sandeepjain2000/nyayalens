import { Link } from 'react-router-dom'
import { REGIONS, REGION_IDS } from '../lib/regions'
import { useDocumentTitle } from '../lib/hooks'
import { Container, Disclaimer, PageHeader, SectionTitle } from '../components/ui'

type State = 'Works today' | 'Administrators only' | 'Coming soon' | 'Not built yet'

const STATUS: { feature: string; state: State; note: string }[] = [
  { feature: 'Judgment search and filters', state: 'Works today', note: 'Searches the cases on this site: 13 bundled with it (8 in Maharashtra, 5 in California) plus any an administrator has published. It is not an index of all judgments.' },
  { feature: 'Case pages', state: 'Works today', note: 'Each page lists what was checked against a source and what was not.' },
  { feature: 'Case tracker and timelines', state: 'Works today', note: 'Filter by court level and expand entries. Unverified entries are drawn dashed.' },
  { feature: 'Compare the courts', state: 'Works today', note: 'Sets out what changed between the courts, built from the case records and the evaluation.' },
  { feature: 'Provision pages with version dates', state: 'Works today', note: 'Paraphrases and dates for the provisions the cases rely on. Not a statute database.' },
  { feature: 'AI evaluation reports', state: 'Works today', note: 'Prepared ahead of time, not generated when you open a page. Two are hand-checked worked examples; the rest are AI-generated and not reviewed by a lawyer.' },
  { feature: 'Adding cases and the private document archive', state: 'Administrators only', note: 'Cases are added one at a time after a preview. Original documents are kept in a private Google Drive archive; visitors are linked to the public source instead.' },
  { feature: 'Google sign-in and Community Discussions', state: 'Coming soon', note: 'Built, but not open to the public yet.' },
  { feature: 'Ask NyayaLens (AI research assistant)', state: 'Coming soon', note: 'Built, but not open to the public yet.' },
  { feature: 'Automatic collection from court portals', state: 'Not built yet', note: 'Would fetch only from permitted public sources and never bulk-crawl. Today documents are added by an administrator.' },
  { feature: 'Saved research and PDF export', state: 'Not built yet', note: 'Print-to-PDF from your browser works on report pages today.' },
]

const tone: Record<State, string> = { 'Works today': 'border-ok text-ok', 'Administrators only': 'border-gold-600 text-gold-600', 'Coming soon': 'border-navy-700 text-navy-700', 'Not built yet': 'border-muted text-muted' }

const FEATURES: [string, string, string][] = [
  ['Search judgments', '/search', 'By case number, title, party, court, judge, Act, provision, date or keyword, with filters for court, domain, date and status.'],
  ['Follow a case through the courts', '/tracker', 'A timeline from the trial court to the High Court or Court of Appeal and the Supreme Court, with unverified steps marked.'],
  ['Read an AI evaluation', '/analysis', 'A judgment examined against the Constitution, legislation, precedent, reasoning, procedure, consistency, natural justice and contradictions.'],
  ['See what changed between courts', '/search', 'For cases decided at several levels: what each court held and what authority it relied on. Open it from a case page.'],
]

export default function About() {
  useDocumentTitle('About NyayaLens')
  return (
    <>
      <PageHeader eyebrow="About NyayaLens" title="An independent platform for examining judicial decisions">
        Not a judgment portal and not a summariser. NyayaLens asks whether AI can examine a decision against the Constitution, the applicable legislation, established principles and earlier precedent, and it is open about how far each answer was checked.
      </PageHeader>
      <Container className="space-y-16 py-12">
        <section className="grid gap-8 md:grid-cols-2">
          <div>
            <SectionTitle eyebrow="Purpose" title="Who it is for" />
            <p className="reading">Lawyers, law students, researchers, journalists and citizens who want to understand a judicial decision more deeply: how the courts reasoned, how legislation was read, which precedents applied and how the result changed from one court to the next.</p>
            <p className="reading mt-4">NyayaLens is an independent personal project. It is not affiliated with any court, government body or law firm.</p>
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

        <section>
          <SectionTitle eyebrow="What you can do" title="Main features" />
          <div className="grid gap-px overflow-hidden rounded-sm border border-rule bg-rule sm:grid-cols-2">
            {FEATURES.map(([title, to, text]) => (
              <Link key={title} to={to} className="bg-[#fffdf8] p-5 transition-colors hover:bg-gold-100">
                <h3 className="text-[1.2rem] font-medium text-navy-900">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted">{text}</p>
              </Link>
            ))}
          </div>
        </section>

        <section id="checking" className="scroll-mt-28">
          <SectionTitle eyebrow="How the AI is checked" title="What “checked” means here">
            Every observation in a report is labelled verified fact, legal interpretation or AI observation, so you can tell what is established from what is judgement.
          </SectionTitle>
          <ul className="reading max-w-3xl list-disc space-y-2 pl-6 !text-[1rem]">
            <li>A cited paragraph is kept only if that numbered paragraph exists in the judgment text. If the observation quotes the judgment, the quotation must appear word for word inside that paragraph. Observations that fail are removed.</li>
            <li><strong>These checks confirm that a paragraph or quotation exists. They do not confirm that it supports the AI’s point.</strong></li>
            <li>Not every observation cites a paragraph. Those without one are broader AI opinion and should be read that way.</li>
            <li>Very long judgments are read only in part (the opening and closing portions). Each report says how much was read.</li>
            <li>No lawyer has reviewed the AI-generated reports. Verify anything that matters against the original judgment.</li>
          </ul>
        </section>

        <section id="status" className="scroll-mt-28">
          <SectionTitle eyebrow="Honest status" title="What works today and what does not" />
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead className="border-b border-rule bg-paper-2 text-xs uppercase tracking-wider text-muted"><tr><th className="p-3">Feature</th><th className="p-3">Status</th><th className="p-3">Notes</th></tr></thead>
              <tbody className="divide-y divide-rule">
                {STATUS.map((s) => (
                  <tr key={s.feature} className="align-top">
                    <td className="p-3 font-medium text-navy-900">{s.feature}</td>
                    <td className="p-3"><span className={`inline-flex whitespace-nowrap rounded-sm border bg-white px-2 py-0.5 text-xs font-semibold ${tone[s.state]}`}>{s.state}</span></td>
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
              <li>Only real judgments, linked to their public sources. Judgments are not republished.</li>
              <li>Each case page lists what was checked against a source and what was not. Entries not checked are marked on the timeline.</li>
              <li>Court names, case numbers, dates and benches appear only where a source states them; otherwise the record says “not captured”.</li>
              <li>Statutory entries are paraphrases with a link to the official text. Mappings from the Code of Criminal Procedure and Indian Penal Code to the BNSS and BNS are marked indicative.</li>
              <li>AI-written fields in a case record are never marked verified automatically. An administrator reviews each case before it is published.</li>
            </ul>
          </div>
          <div>
            <SectionTitle eyebrow="Principles" title="What NyayaLens will not do" />
            <ul className="reading list-disc space-y-1.5 pl-6 !text-[1rem]">
              <li>Fabricate citations, quotations or paragraph numbers.</li>
              <li>Declare a judgment invalid or illegal. It presents reasoned observations for independent examination.</li>
              <li>Rate or rank judges.</li>
              <li>Treat dismissal of a special leave petition as approval of every finding below.</li>
              <li>Get past a court site’s login, CAPTCHA or download restrictions.</li>
              <li>Imply any affiliation with, or endorsement by, a court or government body.</li>
            </ul>
          </div>
        </section>

        <section className="grid gap-8 md:grid-cols-2">
          <div>
            <SectionTitle eyebrow="Behind the site" title="How it is built" />
            <ul className="reading list-disc space-y-1.5 pl-6 !text-[1rem]">
              <li>The website is a static site on GitHub Pages.</li>
              <li>A small API on Cloudflare Workers handles sign-in, the AI calls and the case database. AI keys and database credentials stay on the server and never reach your browser.</li>
              <li>Original documents are archived privately in Google Drive, organised by court.</li>
              <li>The AI evaluations are produced with the DeepSeek language model.</li>
            </ul>
          </div>
          <div>
            <SectionTitle eyebrow="Next" title="Known limits and plans" />
            <ul className="reading list-disc space-y-1.5 pl-6 !text-[1rem]">
              <li>Review of the AI reports by a legal professional.</li>
              <li>A second AI check marking each observation as supported, partly supported or unsupported.</li>
              <li>Reading long judgments in full, section by section.</li>
              <li>Page or section references for opinions without numbered paragraphs, which many US opinions lack.</li>
            </ul>
            <p className="mt-4 text-sm"><Link to="/analysis" className="font-semibold text-navy-700 hover:text-navy-950">See the evaluation framework →</Link></p>
          </div>
        </section>
        <Disclaimer />
      </Container>
    </>
  )
}
