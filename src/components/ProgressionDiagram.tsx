import { outcomeHelp, outcomeLabel } from '../lib/format'
import type { OutcomeType } from '../types'

const steps = [
  { tag: '1', title: 'District and Sessions Courts', body: 'Trial, or first appeal from Magistrates. Includes Special Courts such as MCOCA and POCSO courts.', tone: 'bg-paper-3 text-navy-900' },
  { tag: '2', title: 'Appellate court, where applicable', body: 'Appeals from a Magistrate to Sessions, or civil first appeals. Skipped where the High Court hears the first appeal.', tone: 'bg-paper-3 text-navy-900' },
  { tag: '3', title: 'Bombay High Court', body: 'Principal Seat, Nagpur Bench, Aurangabad Bench. Appeals, confirmation of sentences and writs under Article 226.', tone: 'bg-navy-800 text-white' },
  { tag: '4', title: 'Supreme Court of India', body: 'Special leave petitions and appeals. Original writ jurisdiction under Article 32.', tone: 'bg-gold-500 text-navy-950' },
]

const OUTCOMES: OutcomeType[] = [
  'slp-dismissed-no-reasons', 'slp-dismissed-with-reasons', 'leave-granted-appeal-decided', 'appeal-allowed', 'appeal-dismissed', 'modified-or-remanded',
]

export function ProgressionDiagram() {
  return (
    <div>
      <ol className="grid gap-px overflow-hidden rounded-sm border border-rule bg-rule md:grid-cols-4">
        {steps.map((s, i) => (
          <li key={s.tag} className={`relative p-5 ${s.tone}`}>
            <span className="font-mono text-xs opacity-70">STAGE {s.tag}</span>
            <p className="mt-1 font-display text-xl font-medium leading-tight">{s.title}</p>
            <p className="mt-2 text-sm leading-relaxed opacity-90">{s.body}</p>
            {i < steps.length - 1 && <span aria-hidden="true" className="absolute -right-3 top-1/2 z-10 hidden h-6 w-6 -translate-y-1/2 place-items-center rounded-full border border-rule bg-paper text-navy-900 md:grid">→</span>}
          </li>
        ))}
      </ol>
      <p className="mt-3 text-sm text-muted">A matter can also begin in the High Court (writ petitions, original side), as with the Vodafone tax dispute.</p>

      <div className="mt-8 grid gap-6 md:grid-cols-[1fr_1.1fr]">
        <div>
          <h3 className="text-xl text-navy-900">A Supreme Court order is not one thing</h3>
          <p className="mt-2 text-sm text-muted">
            NyayaLens never treats the dismissal of a special leave petition as approval of every finding in the High Court judgment. Each Supreme Court event is tagged with one of these outcomes.
          </p>
        </div>
        <ul className="divide-y divide-rule rounded-sm border border-rule bg-white">
          {OUTCOMES.map((o) => (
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
