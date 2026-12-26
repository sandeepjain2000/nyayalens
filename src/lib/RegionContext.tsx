import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import type { RegionId } from '../types'
import { DEFAULT_REGION, REGIONS, type RegionInfo } from './regions'

interface Ctx { region: RegionId; info: RegionInfo; setRegion: (r: RegionId) => void }
const RegionCtx = createContext<Ctx | null>(null)
const KEY = 'nyayalens.region'

function initial(): RegionId {
  try {
    const q = new URLSearchParams(window.location.search).get('region')
    if (q && q in REGIONS) return q as RegionId
    const s = window.localStorage.getItem(KEY)
    if (s && s in REGIONS) return s as RegionId
  } catch { /* storage may be unavailable (private mode) */ }
  return DEFAULT_REGION
}

export function RegionProvider({ children }: { children: ReactNode }) {
  const [region, set] = useState<RegionId>(initial)
  const setRegion = useCallback((r: RegionId) => {
    set(r)
    try { window.localStorage.setItem(KEY, r) } catch { /* ignore */ }
  }, [])
  const value = useMemo(() => ({ region, info: REGIONS[region], setRegion }), [region, setRegion])
  return <RegionCtx.Provider value={value}>{children}</RegionCtx.Provider>
}

export function useRegion(): Ctx {
  const c = useContext(RegionCtx)
  if (!c) throw new Error('useRegion must be used inside RegionProvider')
  return c
}
