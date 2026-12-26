import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { repo } from '../data'
import { paramsFromQuery, queryFromParams } from '../data/search'
import { useAsync, useDocumentTitle } from '../lib/hooks'
import { useCourtMap } from '../lib/useCourts'
import { useRegion } from '../lib/RegionContext'
import { CaseCard } from '../components/CaseCard'
import { FilterPanel } from '../components/FilterPanel'
import { FIELD_OPTIONS } from '../components/SearchPanel'
import { Container, Empty, Loading, PageHeader } from '../components/ui'
import type { SearchField, SearchQuery, SortKey } from '../types'

export default function Search() {
  useDocumentTitle('Search Judgments')
  const [params, setParams] = useSearchParams()
  const query = useMemo(() => queryFromParams(params), [params])
  const [draft, setDraft] = useState(query.q)
  const [filtersOpen, setFiltersOpen] = useState(false)
  useEffect(() => { setDraft(query.q) }, [query.q])

  const courtMap = useCourtMap()
  const { region, info } = useRegion()
  const { data: courts } = useAsync(() => repo.listCourts(region), [region])
  const { data: allCases } = useAsync(() => repo.listCases(region), [region])
  const key = params.toString()
  const { data: hits, loading } = useAsync(() => repo.searchCases(query, region), [key, region])

  const update = (q: SearchQuery) => setParams(paramsFromQuery(q), { replace: true })

  return (
    <>
      <PageHeader eyebrow="Search judgments" title="Find a judgment and follow it up the courts">
        Search the {info.short} research dataset by case number, parties, court, judge, legislation, provision, date or keyword. Each result links to its original public source.
      </PageHeader>
      <Container className="py-10">
        <form role="search" aria-label="Search judgments" className="mb-8 grid gap-3 sm:grid-cols-[13rem_1fr_auto]"
          onSubmit={(e) => { e.preventDefault(); update({ ...query, q: draft.trim() }) }}>
          <div>
            <label className="label" htmlFor="s-field">Search by</label>
            <select id="s-field" className="field" value={query.field} onChange={(e) => update({ ...query, field: e.target.value as SearchField })}>
              {FIELD_OPTIONS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="s-q">Search terms</label>
            <input id="s-q" className="field" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Every word you type must match" />
          </div>
          <div className="flex items-end"><button type="submit" className="btn w-full sm:w-auto">Search</button></div>
        </form>

        <div className="grid gap-8 lg:grid-cols-[17rem_1fr]">
          <aside aria-label="Filters" className="lg:sticky lg:top-24 lg:self-start">
            <button type="button" className="btn btn-ghost mb-4 w-full lg:hidden" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((o) => !o)}>
              {filtersOpen ? 'Hide filters' : 'Show filters'}
            </button>
            <div className={`${filtersOpen ? 'block' : 'hidden'} card p-4 lg:block`}>
              {courts && allCases && <FilterPanel query={query} onChange={update} cases={allCases} courts={courts} />}
            </div>
          </aside>

          <section aria-live="polite">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3 border-b border-rule pb-3">
              <p className="text-sm text-muted">
                <span className="font-semibold text-navy-900">{hits?.length ?? 0}</span> {hits?.length === 1 ? 'judgment record' : 'judgment records'}
                {query.q && <> for “{query.q}”</>}
              </p>
              <div className="flex items-center gap-2">
                <label className="label !mb-0" htmlFor="s-sort">Sort</label>
                <select id="s-sort" className="field !w-auto !py-1.5" value={query.sort} onChange={(e) => update({ ...query, sort: e.target.value as SortKey })}>
                  <option value="relevance">Relevance</option>
                  <option value="date-desc">Date, newest first</option>
                  <option value="date-asc">Date, oldest first</option>
                </select>
              </div>
            </div>
            {loading && !hits ? <Loading /> : hits && hits.length ? (
              <div className="space-y-4">
                {hits.map((h) => <CaseCard key={h.case.id} c={h.case} courts={courtMap} matched={query.q ? h.matched : undefined} />)}
              </div>
            ) : (
              <Empty title="No judgments match these terms and filters">
                Try fewer words, a different “Search by” field, or clear the filters. The dataset is a curated research sample, not a complete index of Maharashtra judgments.
              </Empty>
            )}
          </section>
        </div>
      </Container>
    </>
  )
}
