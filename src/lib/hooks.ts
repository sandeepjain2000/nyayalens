import { useEffect, useState } from 'react'

export interface AsyncState<T> { data: T | undefined; loading: boolean; error: string | null }

/** Minimal data hook: runs `fn` whenever `deps` change. Works the same for local JSON or a future HTTP backend. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): AsyncState<T> {
  const [state, setState] = useState<AsyncState<T>>({ data: undefined, loading: true, error: null })
  useEffect(() => {
    let live = true
    setState((s) => ({ ...s, loading: true, error: null }))
    fn().then(
      (data) => { if (live) setState({ data, loading: false, error: null }) },
      (e: unknown) => { if (live) setState({ data: undefined, loading: false, error: e instanceof Error ? e.message : String(e) }) },
    )
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return state
}

export function useDocumentTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} | NyayaLens` : 'NyayaLens | Independent judicial analysis'
  }, [title])
}
