import { outcomeHelp, outcomeLabel } from '../lib/format'
import { REGIONS } from '../lib/regions'
import type { RegionId } from '../types'

const TONES = ['bg-paper-3 text-navy-900', 'bg-paper-3 text-navy-900', 'bg-navy-800 text-white', 'bg-gold-500 text-navy-950']

export function ProgressionDiagram({ region }: { region: RegionId }) {
  const r = REGIONS[region]
  const steps = r.progression
  return (
    <div>
      <ol className="grid gap-px overflow-hidden rounded-sm border border-rule bg-rule md:grid-cols-4">
        {steps.map((s, i) => (
          <li key={s.title} className={`relative p-5 ${TONES[i]}`}>
            <span className="font-mono text-xs opacity-70">STAGE {i + 1}</span>
            <p className="mt-1 font-display text-xl font-medium leading-tight">{s.title}</p>
            <p className="mt-2 text-sm leading-relaxed opacity-90">{s.body}</p>
            {i < steps.length - 1 && <span aria-hidden="true" className="absolute -right-3 top-1/2 z-10 hidden h-6 w-6 -translate-y-1/2 place-items-center rounded-full border border-rule bg-paper text-navy-900 md:grid">→</span>}
          </li>
        ))}
      </ol>
      <p className="mt-3 text-sm text-muted">{r.progressionNote}</p>

      <div className="mt-8 grid gap-6 md:grid-cols-[1fr_1.1fr]">
        <div>
          <h3 className="text-xl text-navy-900">{r.outcomeHeading}</h3>
          <p className="mt-2 text-sm text-muted">
            {r.outcomeBlurb}
          </p>
        </div>
        <ul className="divide-y divide-rule rounded-sm border border-rule bg-white">
          {r.outcomes.map((o) => (
            <li key={o} className="p-3">
              <p className="text-sm font-semibold text-navy-900">{outcomeLabel[o]}</p>
              <p className="text-[0.82rem] text-muted">{outcomeHelp[o]}</p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
