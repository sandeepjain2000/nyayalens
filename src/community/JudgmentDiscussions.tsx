import { Link } from 'react-router-dom'
import { isBackendConfigured } from '../lib/backend'
import { useAsync } from '../lib/hooks'
import { discussionsForJudgment } from './api'
import { DiscussionCard, OPINION_NOTE } from './shared'

/** The "Discussion" section of a judgment page. Shows an honest "not configured" note when the backend is off. */
export function JudgmentDiscussions({ caseId }: { caseId: string }) {
  const { data, loading, error } = useAsync(async () => (isBackendConfigured ? discussionsForJudgment(caseId) : []), [caseId])
  return (
    <section id="discussion" aria-label="Discussion" className="scroll-mt-28">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl text-navy-900">Discussion</h2>
        {isBackendConfigured && <Link to={`/community/new?case=${encodeURIComponent(caseId)}`} className="btn btn-gold">Start a discussion on this judgment</Link>}
      </div>
      <p className="mt-1 text-sm text-muted">{OPINION_NOTE}</p>
      {!isBackendConfigured && <p className="mt-3 rounded-sm border border-rule bg-white p-3 text-sm text-muted">Discussions are not switched on for this deployment, so none can be shown or posted.</p>}
      {isBackendConfigured && loading && <p className="mt-3 text-sm text-muted">Loading…</p>}
      {error && <p role="alert" className="mt-3 text-sm text-warn">Discussions could not be loaded. Try again later.</p>}
      {data && data.length === 0 && <p className="mt-3 text-sm text-muted">No discussions about this judgment yet.</p>}
      <div className="mt-3 space-y-3">{data?.map((d) => <DiscussionCard key={d.id} d={d} />)}</div>
    </section>
  )
}
