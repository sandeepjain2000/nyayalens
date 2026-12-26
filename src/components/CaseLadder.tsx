import { Link } from 'react-router-dom'
import type { CaseRecord, Court, CourtLevel } from '../types'
import { formatDate } from '../lib/format'
import { REGIONS } from '../lib/regions'
import { OutcomeBadge } from './ui'

const LEVELS: CourtLevel[] = ['district', 'high', 'supreme']

/** Hero visual: a real tracked case climbing district -> High Court -> Supreme Court. All text comes from the case record. */
export function CaseLadder({ c, courts }: { c: CaseRecord; courts: Map<string, Court> }) {
  const levelLabel = REGIONS[c.region].levelLabels
  const rungs = LEVELS.map((level) => {
    const evs = c.timeline.filter((e) => courts.get(e.courtId)?.level === level && (e.kind === 'trial-judgment' || e.kind === 'final-judgment'))
    // trial level: the case's own first trial judgment (linked matters come later); appellate levels: the latest judgment
    return { level, ev: level === 'district' ? evs[0] : evs[evs.length - 1] }
  })
  return (
    <div className="relative rounded-sm border border-navy-700/40 bg-navy-900 p-5 text-gold-100 shadow-[0_30px_60px_-30px_rgba(7,15,34,0.7)] sm:p-6">
      <p className="eyebrow !text-gold-300">Tracked example</p>
      <p className="mt-1 font-display text-xl text-white">{c.shortTitle}</p>
      <ol className="relative mt-5 space-y-0">
        {rungs.map(({ level, ev }, i) => (
          <li key={level} className="relative pl-9 pb-6 last:pb-0">
            {i < rungs.length - 1 && <span aria-hidden="true" className="absolute left-[0.8rem] top-7 h-full w-px bg-gold-400/50" />}
            <span aria-hidden="true" className={`absolute left-0 top-1 grid h-[1.65rem] w-[1.65rem] place-items-center rounded-full border text-[0.6rem] font-bold ${level === 'supreme' ? 'border-gold-400 bg-gold-400 text-navy-950' : 'border-gold-300 bg-navy-900 text-gold-200'}`}>{i + 1}</span>
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.14em] text-gold-300">{levelLabel[level]}</p>
            {ev ? (
              <>
                <p className="mt-0.5 text-[0.95rem] font-medium text-white">{ev.title}</p>
                <p className="mono text-[0.78rem] text-gold-200/80">{formatDate(ev.date, ev.datePrecision)}</p>
                {ev.outcome && <div className="mt-1.5"><OutcomeBadge outcome={ev.outcome} /></div>}
              </>
            ) : <p className="mt-0.5 text-sm text-gold-200/70">No judgment recorded at this level</p>}
          </li>
        ))}
      </ol>
      <Link to={`/tracker/${c.id}`} className="mt-5 inline-block text-sm font-semibold text-gold-300 underline decoration-gold-400/60 hover:text-white">Open the full timeline →</Link>
    </div>
  )
}
