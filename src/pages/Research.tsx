import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { repo } from '../data'
import { useAsync, useDocumentTitle } from '../lib/hooks'
import { useCourtMap } from '../lib/useCourts'
import { useRegion } from '../lib/RegionContext'
import { Container, Disclaimer, Empty, PageHeader } from '../components/ui'

const uniq = (xs: string[]) => [...new Set(xs)].sort((a, b) => a.localeCompare(b))

export default function Research() {
  useDocumentTitle('Research & Insights')
  const { region } = useRegion()
  const { data } = useAsync(() => repo.listResearch(region), [region])
  const { data: cases } = useAsync(() => repo.listCases(region), [region])
  const courts = useCourtMap()
  const { hash } = useLocation()
  const [subject, setSubject] = useState('')
  const [legislation, setLegislation] = useState('')
  const [court, setCourt] = useState('')
  const [year, setYear] = useState('')

  const items = data ?? []
  const filtered = useMemo(() => items.filter((r) =>
    (!subject || r.subjects.includes(subject)) && (!legislation || r.legislation.includes(legislation)) &&
    (!court || r.courtIds.includes(court)) && (!year || String(r.year) === year)), [items, subject, legislation, court, year])

  useEffect(() => { if (hash && data) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth' }) }, [hash, data])

  const sel = (id: string, label: string, v: string, set: (s: string) => void, opts: [string, string][]) => (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <select id={id} className="field" value={v} onChange={(e) => set(e.target.value)}>
        <option value="">All</option>
        {opts.map(([val, text]) => <option key={val} value={val}>{text}</option>)}
      </select>
    </div>
  )

  return (
    <>
      <PageHeader eyebrow="Research and insights" title="Comparative notes on how courts read the law">
        Short analyses built only from the tracked judgments. Each states what it is based on and what has not been verified.
      </PageHeader>
      <Container className="py-10">
        <form className="card mb-8 grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Filter research" onSubmit={(e) => e.preventDefault()}>
          {sel('r-sub', 'Subject', subject, setSubject, uniq(items.flatMap((r) => r.subjects)).map((s) => [s, s]))}
          {sel('r-leg', 'Legislation', legislation, setLegislation, uniq(items.flatMap((r) => r.legislation)).map((s) => [s, s]))}
          {sel('r-court', 'Court', court, setCourt, uniq(items.flatMap((r) => r.courtIds)).map((id) => [id, courts.get(id)?.shortName ?? id]))}
          {sel('r-year', 'Year', year, setYear, uniq(items.map((r) => String(r.year))).reverse().map((y) => [y, y]))}
        </form>
        <p className="mb-4 text-sm text-muted" aria-live="polite">{filtered.length} of {items.length} items</p>

        <div className="space-y-6">
          {filtered.map((r) => (
            <article key={r.id} id={r.id} className="card scroll-mt-28 p-6">
              <p className="eyebrow">{r.type} · {r.year}</p>
              <h2 className="mt-2 text-[1.6rem] font-medium leading-snug text-navy-900">{r.title}</h2>
              <p className="mt-2 font-medium text-navy-800">{r.summary}</p>
              <div className="reading mt-4 space-y-3 !text-[1.02rem]">{r.body.map((b) => <p key={b}>{b}</p>)}</div>
              <div className="mt-4 flex flex-wrap gap-1.5">{[...r.subjects, ...r.legislation].map((t) => <span key={t} className="chip">{t}</span>)}</div>
              <div className="mt-4 grid gap-4 border-t border-rule pt-4 text-sm sm:grid-cols-2">
                <div><p className="label">Cases</p><ul className="space-y-1">{r.caseIds.map((id) => <li key={id}><Link className="font-medium text-navy-700 hover:text-navy-950" to={`/case/${id}`}>{cases?.find((c) => c.id === id)?.shortTitle ?? id}</Link></li>)}</ul></div>
                <div><p className="label">Based on</p><ul className="list-disc space-y-1 pl-4 text-muted">{r.basis.map((b) => <li key={b}>{b}</li>)}</ul></div>
              </div>
            </article>
          ))}
          {filtered.length === 0 && <Empty title="No research items match these filters" />}
        </div>
        <div className="mt-10"><Disclaimer compact /></div>
      </Container>
    </>
  )
}
