import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Container, Empty, Loading, PageHeader } from '../components/ui'
import { useAsync, useDocumentTitle } from '../lib/hooks'
import { friendlyError } from '../lib/backend'
import { REGION_IDS, REGIONS } from '../lib/regions'
import type { RegionId } from '../types'
import { categoryCounts, listCategories, listDiscussions, searchDiscussions, type Discussion } from './api'
import { DiscussionCard, NeedsBackend, OPINION_NOTE } from './shared'

const PAGE = 10

function Strip({ title, rows, empty }: { title: string; rows: Discussion[] | undefined; empty: string }) {
  return (
    <section aria-label={title}>
      <h3 className="text-xl text-navy-900">{title}</h3>
      <div className="mt-3 space-y-3">
        {!rows && <p className="text-sm text-muted">Loading…</p>}
        {rows?.length === 0 && <p className="text-sm text-muted">{empty}</p>}
        {rows?.map((d) => <DiscussionCard key={d.id} d={d} />)}
      </div>
    </section>
  )
}

function Body() {
  const [q, setQ] = useState('')
  const [category, setCategory] = useState<number | null>(null)
  const [region, setRegion] = useState<RegionId | ''>('')
  const [court, setCourt] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [sort, setSort] = useState<'newest' | 'active' | 'supported'>('newest')
  const [page, setPage] = useState(0)
  const [results, setResults] = useState<Discussion[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const cats = useAsync(listCategories, [])
  const counts = useAsync(categoryCounts, [])
  const latest = useAsync(() => listDiscussions({ order: 'created_at', limit: 4 }), [])
  const active = useAsync(() => listDiscussions({ order: 'last_activity_at', limit: 4, commented: true }), [])
  const supported = useAsync(() => listDiscussions({ order: 'support_count', limit: 4 }), [])
  const sc = useAsync(() => listDiscussions({ order: 'last_activity_at', limit: 3, courtLike: 'Supreme' }), [])
  const hc = useAsync(() => listDiscussions({ order: 'last_activity_at', limit: 3, courtLike: 'High Court' }), [])

  useEffect(() => {
    let live = true
    setResults(null); setError(null)
    searchDiscussions({ q, category, region: region || null, court, from, to, sort, limit: PAGE + 1, offset: page * PAGE })
      .then((r) => live && setResults(r)).catch((e) => live && setError(friendlyError(e)))
    return () => { live = false }
  }, [q, category, region, court, from, to, sort, page])

  const reset = () => { setQ(''); setCategory(null); setRegion(''); setCourt(''); setFrom(''); setTo(''); setSort('newest'); setPage(0) }
  const upd = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(0) }
  const noFilters = !q && category === null && !region && !court && !from && !to

  return (
    <>
      <Container className="py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-2xl text-sm text-muted">{OPINION_NOTE} <Link className="font-semibold text-navy-700 underline decoration-gold-400" to="/community/guidelines">Community guidelines</Link></p>
          <Link to="/community/new" className="btn btn-gold">Start a discussion</Link>
        </div>

        <form className="card mt-6 grid gap-3 p-4 md:grid-cols-4" role="search" aria-label="Search discussions" onSubmit={(e) => e.preventDefault()}>
          <div className="md:col-span-2"><label className="label" htmlFor="dq">Search discussions</label>
            <input id="dq" className="field w-full" value={q} onChange={(e) => upd(setQ)(e.target.value)} placeholder="Title, text, case, provision or citation" /></div>
          <div><label className="label" htmlFor="dc">Category</label>
            <select id="dc" className="field w-full" value={category ?? ''} onChange={(e) => upd(setCategory)(e.target.value ? Number(e.target.value) : null)}>
              <option value="">All categories</option>
              {(cats.data ?? []).filter((c) => c.is_active).map((c) => <option key={c.id} value={c.id}>{c.name}{counts.data ? ` (${counts.data[c.id] ?? 0})` : ''}</option>)}
            </select></div>
          <div><label className="label" htmlFor="dr">Jurisdiction</label>
            <select id="dr" className="field w-full" value={region} onChange={(e) => upd(setRegion)(e.target.value as RegionId | '')}>
              <option value="">Both</option>{REGION_IDS.map((r) => <option key={r} value={r}>{REGIONS[r].label}</option>)}
            </select></div>
          <div><label className="label" htmlFor="dco">Court contains</label><input id="dco" className="field w-full" value={court} onChange={(e) => upd(setCourt)(e.target.value)} placeholder="e.g. Supreme" /></div>
          <div><label className="label" htmlFor="df">Posted from</label><input id="df" type="date" className="field w-full" value={from} onChange={(e) => upd(setFrom)(e.target.value)} /></div>
          <div><label className="label" htmlFor="dt">Posted to</label><input id="dt" type="date" className="field w-full" value={to} onChange={(e) => upd(setTo)(e.target.value)} /></div>
          <div><label className="label" htmlFor="ds">Sort by</label>
            <select id="ds" className="field w-full" value={sort} onChange={(e) => upd(setSort)(e.target.value as typeof sort)}>
              <option value="newest">Newest</option><option value="active">Most active</option><option value="supported">Most supported</option>
            </select></div>
        </form>

        {!noFilters && <p className="mt-3 text-sm"><button type="button" className="font-semibold text-navy-700 underline" onClick={reset}>Clear filters</button></p>}

        <section className="mt-6" aria-live="polite" aria-label="Search results">
          {error && <p role="alert" className="rounded-sm border border-warn/50 bg-white p-3 text-sm text-warn">{error}</p>}
          {!error && !results && <Loading label="Loading discussions" />}
          {results && results.length === 0 && <Empty title={noFilters ? 'No discussions yet' : 'No discussions match'}>{noFilters ? 'Be the first to start one.' : 'Try fewer filters.'}</Empty>}
          <div className="space-y-3">{results?.slice(0, PAGE).map((d) => <DiscussionCard key={d.id} d={d} />)}</div>
          {results && (page > 0 || results.length > PAGE) && (
            <div className="mt-4 flex items-center justify-between">
              <button type="button" className="btn btn-ghost" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</button>
              <span className="text-sm text-muted">Page {page + 1}</span>
              <button type="button" className="btn btn-ghost" disabled={results.length <= PAGE} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          )}
        </section>
      </Container>

      {noFilters && (
        <Container className="grid gap-10 pb-10 lg:grid-cols-2">
          <Strip title="Latest discussions" rows={latest.data} empty="Nothing yet." />
          <Strip title="Most active" rows={active.data} empty="No commented discussions yet." />
          <Strip title="Most supported" rows={supported.data} empty="Nothing yet." />
          <div className="space-y-8">
            <Strip title="Linked to Supreme Court judgments" rows={sc.data} empty="None yet." />
            <Strip title="Linked to High Court judgments" rows={hc.data} empty="None yet." />
          </div>
        </Container>
      )}
    </>
  )
}

export default function CommunityHome() {
  useDocumentTitle('Community Discussions')
  return (
    <>
      <PageHeader eyebrow="Community" title="Community Discussions">
        A place for lawyers, students and researchers to discuss judgments and the AI observations about them. Anyone can read. Posting needs a Google sign-in.
      </PageHeader>
      <NeedsBackend feature="Community Discussions"><Body /></NeedsBackend>
    </>
  )
}
