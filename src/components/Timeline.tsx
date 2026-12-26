import { useMemo, useState } from 'react'
import type { Court, CourtLevel, RegionId, Source, TimelineEvent } from '../types'
import { formatDate, kindLabel, outcomeHelp } from '../lib/format'
import { REGIONS } from '../lib/regions'
import { LevelChip, OutcomeBadge } from './ui'

const railColor: Record<CourtLevel, string> = {
  district: 'bg-paper-3 border-navy-700 text-navy-800',
  high: 'bg-navy-800 border-navy-800 text-white',
  supreme: 'bg-gold-500 border-gold-500 text-navy-950',
}

interface Props {
  events: TimelineEvent[]
  courts: Map<string, Court>
  sources: Source[]
  region: RegionId
  defaultOpenId?: string
}

/** Interactive judicial timeline: filter by court level, expand any event for detail, sources and verification state. */
export function Timeline({ events, courts, sources, region, defaultOpenId }: Props) {
  const levelLabel = REGIONS[region].levelLabels
  const [open, setOpen] = useState<Set<string>>(new Set(defaultOpenId ? [defaultOpenId] : events.length ? [events[events.length - 1].id] : []))
  const [levels, setLevels] = useState<Set<CourtLevel>>(new Set(['district', 'high', 'supreme']))
  const srcMap = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources])

  const levelOf = (id: string): CourtLevel => courts.get(id)?.level ?? 'district'
  const shown = events.filter((e) => levels.has(levelOf(e.courtId)))

  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const toggleLevel = (l: CourtLevel) => setLevels((s) => { const n = new Set(s); if (n.has(l)) n.delete(l); else n.add(l); return n.size ? n : s })

  return (
    <div>
      <div className="no-print mb-5 flex flex-wrap items-center gap-2" role="group" aria-label="Filter timeline by court level">
        {(['district', 'high', 'supreme'] as CourtLevel[]).map((l) => (
          <button key={l} type="button" aria-pressed={levels.has(l)} onClick={() => toggleLevel(l)}
            className={`rounded-sm border px-3 py-1.5 text-sm font-semibold transition-colors ${levels.has(l) ? 'border-navy-900 bg-navy-900 text-white' : 'border-rule bg-white text-muted hover:border-navy-700'}`}>
            {levelLabel[l]}
          </button>
        ))}
        <span className="mx-1 hidden h-5 w-px bg-rule sm:block" />
        <button type="button" className="text-sm font-semibold text-navy-700 hover:text-navy-950" onClick={() => setOpen(new Set(shown.map((e) => e.id)))}>Expand all</button>
        <button type="button" className="text-sm font-semibold text-navy-700 hover:text-navy-950" onClick={() => setOpen(new Set())}>Collapse all</button>
      </div>

      <ol className="relative ml-3 border-l-2 border-navy-900/20 pl-7">
        {shown.map((e) => {
          const court = courts.get(e.courtId)
          const level = levelOf(e.courtId)
          const isOpen = open.has(e.id)
          return (
            <li key={e.id} className="relative pb-6 last:pb-0">
              <span aria-hidden="true" className={`absolute -left-[2.36rem] top-3 grid h-6 w-6 place-items-center rounded-full border-2 text-[0.6rem] font-bold ${railColor[level]} ${e.verified ? '' : '!border-dashed'}`}>
                {level === 'supreme' ? 'SC' : level === 'high' ? 'HC' : 'DC'}
              </span>
              <div className="card">
                <button type="button" aria-expanded={isOpen} aria-controls={`ev-${e.id}`} onClick={() => toggle(e.id)}
                  className="flex w-full flex-col gap-1.5 p-4 text-left sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                  <span>
                    <span className="flex flex-wrap items-center gap-2">
                      <LevelChip level={level}>{court?.shortName ?? e.courtId}</LevelChip>
                      <span className="text-xs font-semibold uppercase tracking-wider text-muted">{kindLabel[e.kind]}</span>
                      {!e.verified && <span className="chip !border-dashed text-warn">Not verified</span>}
                    </span>
                    <span className="mt-1.5 block font-display text-[1.15rem] font-medium leading-snug text-navy-900">{e.title}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-3 sm:flex-col sm:items-end sm:gap-1">
                    <span className="mono whitespace-nowrap text-[0.82rem] text-navy-800">{formatDate(e.date, e.datePrecision)}</span>
                    <span aria-hidden="true" className="text-lg leading-none text-gold-600">{isOpen ? '−' : '+'}</span>
                  </span>
                </button>
                {isOpen && (
                  <div id={`ev-${e.id}`} className="border-t border-rule px-4 pb-4 pt-3">
                    <p className="text-[0.97rem] leading-relaxed">{e.detail}</p>
                    {e.caseNumber && <p className="mono mt-2 text-muted">{e.caseNumber}</p>}
                    {e.outcome && (
                      <div className="mt-3 rounded-sm border border-rule bg-paper-2 p-3">
                        <OutcomeBadge outcome={e.outcome} />
                        {e.outcomeNote && <p className="mt-1.5 text-sm">{e.outcomeNote}</p>}
                        <p className="mt-1 text-xs text-muted">{outcomeHelp[e.outcome]}</p>
                      </div>
                    )}
                    <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm">
                      {e.sourceIds.map((id) => srcMap.get(id)).filter((s): s is Source => Boolean(s)).map((s) => (
                        <a key={s.id} href={s.url} target="_blank" rel="noopener noreferrer" className="text-navy-700 underline decoration-gold-400 hover:text-navy-950">
                          {s.publisher} ↗<span className="sr-only"> (opens in a new tab)</span>
                        </a>
                      ))}
                      {e.sourceIds.length === 0 && <span className="text-warn">No source checked for this entry.</span>}
                    </div>
                  </div>
                )}
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
