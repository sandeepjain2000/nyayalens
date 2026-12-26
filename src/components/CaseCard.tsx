import { Link } from 'react-router-dom'
import type { CaseRecord, Court } from '../types'
import { formatLooseDate } from '../lib/format'
import { VerificationBadge } from './ui'

export function appealPath(c: CaseRecord, courts: Map<string, Court>): string[] {
  return c.courtIds.map((id) => courts.get(id)?.shortName ?? id)
}

export function originalLink(c: CaseRecord) {
  return c.sources.find((s) => s.kind === 'official') ?? c.sources.find((s) => s.kind === 'repository')
}

export function CaseCard({ c, courts, matched }: { c: CaseRecord; courts: Map<string, Court>; matched?: string[] }) {
  const orig = originalLink(c)
  return (
    <article className="card card-hover p-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="chip">{c.domain}</span>
        <span className="chip">{c.category}</span>
        <VerificationBadge level={c.verification.level} />
        {c.hasAnalysis
          ? <span className="chip border-gold-500 bg-gold-100 text-gold-600">AI analysis available</span>
          : <span className="chip text-muted">AI analysis not yet prepared</span>}
      </div>
      <h3 className="mt-3 text-[1.35rem] font-medium leading-snug text-navy-900">
        <Link to={`/case/${c.id}`} className="hover:text-navy-600">{c.title}</Link>
      </h3>
      <p className="mono mt-1.5 text-muted">{c.caseNumber}</p>

      <dl className="mt-4 grid gap-x-6 gap-y-2 text-[0.9rem] sm:grid-cols-2">
        <div><dt className="label !mb-0">Latest decision in record</dt><dd>{formatLooseDate(c.decisionDate)}</dd></div>
        <div><dt className="label !mb-0">Bench</dt><dd>{c.judges.length ? c.judges.join('; ') : 'Not captured in the sources checked'}</dd></div>
        <div className="sm:col-span-2"><dt className="label !mb-0">Appeal history</dt>
          <dd>{appealPath(c, courts).join('  →  ')}</dd></div>
        <div className="sm:col-span-2"><dt className="label !mb-0">Relevant legislation</dt><dd>{c.acts.join('; ')}</dd></div>
      </dl>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-3 text-sm">
        <div className="flex flex-wrap gap-4">
          <Link className="font-semibold text-navy-700 hover:text-navy-950" to={`/case/${c.id}`}>Case page</Link>
          <Link className="font-semibold text-navy-700 hover:text-navy-950" to={`/tracker/${c.id}`}>Track progression</Link>
          {c.hasAnalysis && <Link className="font-semibold text-navy-700 hover:text-navy-950" to={`/analysis/eval-${c.id}`}>Read AI evaluation</Link>}
        </div>
        {orig && (
          <a className="text-navy-700 underline decoration-gold-400 hover:text-navy-950" href={orig.url} target="_blank" rel="noopener noreferrer">
            Original judgment source ↗<span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
      </div>
      {matched && matched.length > 0 && <p className="mt-2 text-xs text-muted">Matched: {matched.join(', ')}</p>}
    </article>
  )
}
