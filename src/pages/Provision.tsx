import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { repo } from '../data'
import { useAsync, useDocumentTitle } from '../lib/hooks'
import { formatLooseDate, versionOn } from '../lib/format'
import { BackLink, Container, Disclaimer, Empty, Loading } from '../components/ui'

export default function ProvisionPage() {
  const { id = '' } = useParams()
  const { data: p, loading } = useAsync(() => repo.getProvision(id), [id])
  const { data: cases } = useAsync(() => repo.listCases(), [])
  const [date, setDate] = useState('')
  useDocumentTitle(p ? `${p.section}, ${p.instrument.split(',')[0]}` : 'Provision')

  if (loading) return <Container className="py-12"><Loading /></Container>
  if (!p) return <Container className="py-12"><Empty title="Provision not found"><Link className="font-semibold text-navy-700" to="/search">Back to search</Link></Empty></Container>
  const refs = (cases ?? []).filter((c) => c.provisionIds.includes(p.id))
  const applicable = date ? versionOn(p, date) : undefined

  return (
    <Container className="py-10">
      <BackLink to="/search">Search judgments</BackLink>
      <p className="eyebrow mt-5">{p.instrumentType}</p>
      <h1 className="mt-2 max-w-4xl text-3xl font-medium leading-tight text-navy-900 sm:text-4xl">{p.section}</h1>
      <p className="mt-1 max-w-4xl text-lg text-muted">{p.instrument}</p>

      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-8">
          <section>
            <h2 className="text-2xl text-navy-900">{p.subject}</h2>
            <p className="reading mt-3">{p.summary}</p>
            <p className="mt-3 rounded-sm border border-gold-400/60 bg-gold-100 p-3 text-sm">
              This is NyayaLens's paraphrase for orientation, not statutory text. Read the authoritative text and amendment history on{' '}
              <a className="font-semibold underline" href={p.verifyUrl} target="_blank" rel="noopener noreferrer">India Code ↗<span className="sr-only"> (opens in a new tab)</span></a>.
            </p>
          </section>

          <section>
            <h2 className="text-2xl text-navy-900">Which version applied on a given date?</h2>
            <p className="mt-1 text-sm text-muted">NyayaLens evaluates a judgment against the law in force on the relevant date, not the latest version.</p>
            <div className="mt-3 max-w-xs">
              <label className="label" htmlFor="v-date">Relevant date</label>
              <input id="v-date" type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            {date && (
              <p className="mt-3 rounded-sm border border-rule bg-white p-3 text-sm" aria-live="polite">
                {applicable ? <><strong>On {formatLooseDate(date)}:</strong> {applicable.label}</> : 'No catalogued version covers that date. Dates in this dataset are incomplete: check India Code.'}
              </p>
            )}
            <div className="card mt-4 overflow-x-auto">
              <table className="w-full min-w-[34rem] text-left text-sm">
                <thead className="border-b border-rule bg-paper-2 text-xs uppercase tracking-wider text-muted"><tr><th className="p-3">Version</th><th className="p-3">From</th><th className="p-3">To</th><th className="p-3">Note</th></tr></thead>
                <tbody className="divide-y divide-rule">
                  {p.versions.map((v, i) => (
                    <tr key={i} className={`align-top ${applicable === v ? 'bg-gold-100' : ''}`}>
                      <td className="p-3">{v.label}</td>
                      <td className="mono p-3">{v.effectiveFrom ? formatLooseDate(v.effectiveFrom) : 'not recorded'}</td>
                      <td className="mono p-3">{v.effectiveTo ? formatLooseDate(v.effectiveTo) : 'current / open'}</td>
                      <td className="p-3 text-muted">{v.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <Disclaimer compact />
        </div>

        <aside className="card self-start p-4">
          <h2 className="text-lg text-navy-900">Cases in this dataset that apply it</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {refs.map((c) => <li key={c.id}><Link className="font-medium text-navy-800 hover:text-navy-600" to={`/case/${c.id}`}>{c.shortTitle}</Link></li>)}
            {refs.length === 0 && <li className="text-muted">None.</li>}
          </ul>
        </aside>
      </div>
    </Container>
  )
}
