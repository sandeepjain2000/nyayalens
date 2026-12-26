import { useMemo } from 'react'
import type { CaseRecord, Court, Domain, SearchQuery } from '../types'
import { emptyQuery } from '../data/search'

interface Props {
  query: SearchQuery
  onChange: (q: SearchQuery) => void
  cases: CaseRecord[]
  courts: Court[]
}

const uniq = (xs: string[]) => [...new Set(xs)].filter(Boolean).sort((a, b) => a.localeCompare(b))

export function FilterPanel({ query, onChange, cases, courts }: Props) {
  const opts = useMemo(() => ({
    courts: courts.filter((c) => cases.some((k) => k.courtIds.includes(c.id))),
    districts: uniq(cases.flatMap((c) => c.districts)),
    categories: uniq(cases.map((c) => c.category)),
    acts: uniq(cases.flatMap((c) => c.acts)),
    statuses: uniq(cases.map((c) => c.status)),
    states: uniq(cases.map((c) => c.state)),
  }), [cases, courts])

  const set = <K extends keyof SearchQuery>(k: K, v: SearchQuery[K]) => onChange({ ...query, [k]: v })
  const toggleCourt = (id: string) =>
    set('courts', query.courts.includes(id) ? query.courts.filter((c) => c !== id) : [...query.courts, id])

  return (
    <form className="space-y-5" onSubmit={(e) => e.preventDefault()} aria-label="Filter judgments">
      <fieldset>
        <legend className="label">Court</legend>
        <div className="space-y-1.5">
          {opts.courts.map((c) => (
            <label key={c.id} className="flex cursor-pointer items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1 accent-[#0a1530]" checked={query.courts.includes(c.id)} onChange={() => toggleCourt(c.id)} />
              <span>{c.shortName}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <label className="label" htmlFor="f-state">State</label>
        <select id="f-state" className="field" value={query.state} onChange={(e) => set('state', e.target.value)}>
          <option value="">All</option>
          {opts.states.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="f-district">District</label>
        <select id="f-district" className="field" value={query.district} onChange={(e) => set('district', e.target.value)}>
          <option value="">All</option>
          {opts.districts.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="f-category">Case category</label>
        <select id="f-category" className="field" value={query.category} onChange={(e) => set('category', e.target.value)}>
          <option value="">All</option>
          {opts.categories.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      <fieldset>
        <legend className="label">Civil or criminal</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {(['', 'Criminal', 'Civil', 'Constitutional', 'Tax'] as ('' | Domain)[]).map((d) => (
            <label key={d || 'all'} className="flex cursor-pointer items-center gap-1.5">
              <input type="radio" name="domain" className="accent-[#0a1530]" checked={query.domain === d} onChange={() => set('domain', d)} />
              {d || 'All'}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="label">Latest decision between</legend>
        <div className="grid grid-cols-2 gap-2">
          <input aria-label="From date" type="date" className="field" value={query.from} onChange={(e) => set('from', e.target.value)} />
          <input aria-label="To date" type="date" className="field" value={query.to} onChange={(e) => set('to', e.target.value)} />
        </div>
      </fieldset>
      <div>
        <label className="label" htmlFor="f-judge">Judge</label>
        <input id="f-judge" className="field" value={query.judge} onChange={(e) => set('judge', e.target.value)} placeholder="e.g. Bhat" />
      </div>
      <div>
        <label className="label" htmlFor="f-act">Act</label>
        <select id="f-act" className="field" value={query.act} onChange={(e) => set('act', e.target.value)}>
          <option value="">All</option>
          {opts.acts.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="f-section">Statutory section</label>
        <input id="f-section" className="field" value={query.section} onChange={(e) => set('section', e.target.value)} placeholder="e.g. Section 138, Article 21" />
      </div>
      <div>
        <label className="label" htmlFor="f-status">Case status</label>
        <select id="f-status" className="field" value={query.status} onChange={(e) => set('status', e.target.value)}>
          <option value="">All</option>
          {opts.statuses.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" className="accent-[#0a1530]" checked={query.hasAnalysis} onChange={(e) => set('hasAnalysis', e.target.checked)} />
        Only cases with an AI evaluation report
      </label>
      <button type="button" className="btn btn-ghost w-full" onClick={() => onChange({ ...emptyQuery, q: query.q, field: query.field, sort: query.sort })}>Clear filters</button>
    </form>
  )
}
