/** Place suggestions for the From and To fields: GET /api/places/ (README "API"). */

export interface PlaceOption {
  name: string // what picking it fills in, e.g. "Denver, CO"
  also: string[] // other ways to write it that typing may follow, e.g. "Denver, Colorado"
}

const SEARCH_WAIT_MS = 8_000 // by then the user has typed on, or doesn't need the list

/** Cities whose names start with `text`, best match first. Any failure throws: callers treat it as
 * no suggestions, since the field works without them. */
export async function searchPlaces(text: string, signal: AbortSignal): Promise<PlaceOption[]> {
  const response = await fetch(`/api/places/?${new URLSearchParams({ q: text })}`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.any([signal, AbortSignal.timeout(SEARCH_WAIT_MS)]),
  })
  if (!response.ok) throw new Error(`Place suggestions failed: HTTP ${response.status}`)
  const places: unknown = ((await response.json()) as { places?: unknown } | null)?.places
  return Array.isArray(places) ? places.filter(isPlaceOption).map(({ name, also }) => ({ name, also })) : []
}

function isPlaceOption(value: unknown): value is PlaceOption {
  const { name, also } = (value ?? {}) as Partial<PlaceOption>
  return typeof name === 'string' && Array.isArray(also) && also.every(spelling => typeof spelling === 'string')
}
