import { useEffect, useState } from 'react'

const jsonPromises = new Map<string, Promise<unknown>>()

/** Data files live in `../dashboard/public/data` (Vite publicDir); paths resolve next to index.html. */
export function dataUrl(path: string): string {
  return `${import.meta.env.BASE_URL}${path}`
}

/** One request per path for the page's lifetime (ported from ui/82-atlas-redesign `dataClient.ts`). */
export function fetchJsonCached<T>(path: string): Promise<T> {
  const cached = jsonPromises.get(path)
  if (cached) return cached as Promise<T>

  const request = fetch(dataUrl(path))
    .then((response) => {
      if (!response.ok) throw new Error(`Unable to load ${path} (${response.status})`)
      return response.json() as Promise<T>
    })
    .catch((error: unknown) => {
      jsonPromises.delete(path)
      throw error
    })

  jsonPromises.set(path, request)
  return request
}

export type Resource<T> =
  | { status: 'loading'; data: null; error: null }
  | { status: 'ready'; data: T; error: null }
  /** File missing or unreadable: the section was not computed (never shown as 0). */
  | { status: 'absent'; data: null; error: string }

const mapped = new Map<string, unknown>()

/**
 * Load a JSON file once and map it Raw → camel once; remounts get the mapped value synchronously, so
 * drilling back up never flashes a loading state.
 */
export type RetryableResource<T> = Resource<T> & { retry: () => void }

export function useResource<Raw, T>(path: string, mapper: (raw: Raw) => T): RetryableResource<T> {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<Resource<T>>(() =>
    mapped.has(path) ? { status: 'ready', data: mapped.get(path) as T, error: null } : { status: 'loading', data: null, error: null },
  )

  useEffect(() => {
    if (mapped.has(path)) {
      setState((current) => (current.status === 'ready' ? current : { status: 'ready', data: mapped.get(path) as T, error: null }))
      return
    }
    let cancelled = false
    fetchJsonCached<Raw>(path)
      .then((raw) => {
        const value = mapper(raw)
        mapped.set(path, value)
        if (!cancelled) setState({ status: 'ready', data: value, error: null })
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ status: 'absent', data: null, error: error instanceof Error ? error.message : String(error) })
      })
    return () => { cancelled = true }
    // The mapper is a module-level function per file; the path identifies the resource.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, attempt])

  // A failed fetch is not cached (fetchJsonCached drops it), so a retry asks the server again.
  const retry = () => {
    setState({ status: 'loading', data: null, error: null })
    setAttempt((value) => value + 1)
  }
  return { ...state, retry } as RetryableResource<T>
}

export function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}
