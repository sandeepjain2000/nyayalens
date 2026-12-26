import { useRegion } from '../lib/RegionContext'
import { REGIONS, REGION_IDS } from '../lib/regions'
import type { RegionId } from '../types'

/** Two-option segmented control. The choice is remembered in this browser only. */
export function RegionSwitcher({ className = '' }: { className?: string }) {
  const { region, setRegion } = useRegion()
  return (
    <div role="group" aria-label="Jurisdiction" className={`inline-flex rounded-sm border border-navy-900/30 bg-white p-0.5 ${className}`}>
      {REGION_IDS.map((id: RegionId) => (
        <button key={id} type="button" aria-pressed={region === id} onClick={() => setRegion(id)}
          className={`rounded-[2px] px-2.5 py-1 text-[0.78rem] font-semibold transition-colors ${region === id ? 'bg-navy-900 text-white' : 'text-navy-800 hover:bg-paper-3'}`}>
          {REGIONS[id].label}
        </button>
      ))}
    </div>
  )
}
