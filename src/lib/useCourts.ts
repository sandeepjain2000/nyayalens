import { useMemo } from 'react'
import { repo } from '../data'
import type { Court } from '../types'
import { useAsync } from './hooks'

/** Court lookup shared by many pages. Returns an empty map while loading. */
export function useCourtMap(): Map<string, Court> {
  const { data } = useAsync(() => repo.listCourts(), [])
  return useMemo(() => new Map((data ?? []).map((c) => [c.id, c])), [data])
}
