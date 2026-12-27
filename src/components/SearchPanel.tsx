import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import type { SearchField } from '../types'
import { useRegion } from '../lib/RegionContext'

export const FIELD_OPTIONS: { value: SearchField; label: string; hint: string }[] = [
  { value: 'any', label: 'Any field', hint: 'e.g. skin-to-skin, cheque dishonour, Article 19(1)(g)' },
  { value: 'caseNumber', label: 'Case number', hint: 'e.g. 1410 of 2021, Criminal Appeal No. 2287' },
  { value: 'title', label: 'Case title', hint: 'e.g. Attorney General v. Satish' },
  { value: 'petitioner', label: 'Petitioner / appellant', hint: 'e.g. National Commission for Women' },
  { value: 'respondent', label: 'Respondent', hint: 'e.g. State of Maharashtra' },
  { value: 'court', label: 'Court', hint: 'e.g. Nagpur Bench, Supreme Court' },
  { value: 'judge', label: 'Judge', hint: 'e.g. Bela Trivedi' },
  { value: 'act', label: 'Act or legislation', hint: 'e.g. Negotiable Instruments Act' },
  { value: 'provision', label: 'Legal provision', hint: 'e.g. Section 138, Article 21' },
  { value: 'date', label: 'Judgment date', hint: 'e.g. 2021-11-18 or 2014' },
  { value: 'keywords', label: 'Keywords', hint: 'e.g. UAPA, sanction, reservation' },
]

export function SearchPanel({ initialQ = '', initialField = 'any' as SearchField }: { initialQ?: string; initialField?: SearchField }) {
  const [q, setQ] = useState(initialQ)
  const [field, setField] = useState<SearchField>(initialField)
  const nav = useNavigate()
  const { info } = useRegion()
  const hint = field === 'any' ? info.searchHint : FIELD_OPTIONS.find((f) => f.value === field)?.hint ?? ''

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const p = new URLSearchParams()
    if (q.trim()) p.set('q', q.trim())
    if (field !== 'any') p.set('field', field)
    nav(`/search${p.toString() ? `?${p}` : ''}`)
  }

  return (
    <form onSubmit={submit} role="search" aria-label="Search judgments" className="card p-4 sm:p-5">
      <div className="grid gap-3 sm:grid-cols-[13rem_1fr_auto]">
        <div>
          <label className="label" htmlFor="sp-field">Search by</label>
          <select id="sp-field" className="field" value={field} onChange={(e) => setField(e.target.value as SearchField)}>
            {FIELD_OPTIONS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="sp-q">Search terms</label>
          <input id="sp-q" className="field" value={q} onChange={(e) => setQ(e.target.value)} placeholder={hint} autoComplete="off" />
        </div>
        <div className="flex items-end">
          <button type="submit" className="btn btn-gold w-full sm:w-auto">Search judgments</button>
        </div>
      </div>
      <p className="mt-3 hidden text-xs text-muted sm:block">
        Searches the bundled research dataset. Court, district, judge, Act, date range and status filters are on the results page.
      </p>
    </form>
  )
}
