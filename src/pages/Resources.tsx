import { repo } from '../data'
import { useAsync, useDocumentTitle } from '../lib/hooks'
import { useRegion } from '../lib/RegionContext'
import { Container, Disclaimer, PageHeader } from '../components/ui'

export default function Resources() {
  useDocumentTitle('Legal Resources')
  const { region } = useRegion()
  const { data } = useAsync(() => repo.listResources(region), [region])
  return (
    <>
      <PageHeader eyebrow="Legal resources" title="The public sources behind the analysis">
        NyayaLens links to the principal public legal information sources. Always confirm a judgment, a case status or a statutory text at the source.
      </PageHeader>
      <Container className="py-12">
        <ul className="grid gap-5 md:grid-cols-2">
          {(data ?? []).map((r) => (
            <li key={r.id} className="card card-hover flex flex-col p-5">
              <p className="eyebrow">{r.publisher}</p>
              <h2 className="mt-2 text-2xl font-medium text-navy-900">{r.name}</h2>
              <p className="mt-2 text-[0.95rem]">{r.description}</p>
              <p className="mt-2 text-sm text-muted"><strong className="text-navy-800">Why it matters here.</strong> {r.relevance}</p>
              <p className="mt-2 text-xs text-muted"><strong>Access note.</strong> {r.accessNote}</p>
              <a href={r.url} target="_blank" rel="noopener noreferrer" className="btn btn-ghost mt-4 self-start">Visit {r.name} ↗<span className="sr-only"> (opens in a new tab)</span></a>
              <p className="mono mt-2 break-all text-[0.74rem] text-muted">{r.url}</p>
            </li>
          ))}
        </ul>
        <div className="mt-10 rounded-sm border border-rule bg-white p-5 text-sm">
          <h2 className="text-lg text-navy-900">On automated retrieval</h2>
          <p className="mt-2 text-muted">
            NyayaLens is designed to retrieve information from public sources where their access policies permit. A website being publicly accessible does not by itself make bulk downloading or automated scraping permitted. This release performs no retrieval: it ships a small, hand-verified dataset with links.
          </p>
        </div>
        <div className="mt-8"><Disclaimer compact /></div>
      </Container>
    </>
  )
}
