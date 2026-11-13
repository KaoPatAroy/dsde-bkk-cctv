const jsonPromises = new Map<string, Promise<unknown>>()

export function fetchJsonCached<T>(path: string): Promise<T> {
  const cached = jsonPromises.get(path)
  if (cached) return cached as Promise<T>

  const request = fetch(path)
    .then((response) => {
      if (!response.ok) throw new Error(`Unable to load data (${response.status})`)
      return response.json() as Promise<T>
    })
    .catch((error: unknown) => {
      jsonPromises.delete(path)
      throw error
    })

  jsonPromises.set(path, request)
  return request
}
