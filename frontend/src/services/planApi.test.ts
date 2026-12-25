import { afterEach, describe, expect, it, vi } from 'vitest'
import { TripPlanError, TOOK_TOO_LONG, SERVICE_DOWN, NO_CONNECTION, fetchTripPlan } from './planApi'
import type { TripQuery } from './contracts'

const QUERY: TripQuery = {
  origin: 'Dallas, TX',
  destination: 'Denver, CO',
  departure: '2026-10-25T14:00:00-05:00',
  load_lb: 35000,
  interval_miles: 25,
}
const SAMPLE_PLAN = { routes: [{ id: 'A' }], heatmap: { cells: [] } }

function answer(status: number, body: string, contentType = 'application/json') {
  const fakeFetch = vi.fn(async () => new Response(body, { status, headers: { 'Content-Type': contentType } }))
  vi.stubGlobal('fetch', fakeFetch)
  return fakeFetch
}

async function failure(): Promise<TripPlanError> {
  try {
    await fetchTripPlan(QUERY)
  } catch (error) {
    if (error instanceof TripPlanError) return error
    throw error
  }
  throw new Error('the request did not fail')
}

afterEach(() => vi.unstubAllGlobals())

describe('requestPlan', () => {
  it('posts the request as JSON and returns the plan', async () => {
    const fakeFetch = answer(200, JSON.stringify(SAMPLE_PLAN))
    expect(await fetchTripPlan(QUERY)).toEqual(SAMPLE_PLAN)
    const [url, init] = fakeFetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/plan/')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual(QUERY)
  })

  it('reports field errors with the first message for each field', async () => {
    answer(400, JSON.stringify({ error: 'Please correct the highlighted fields.', fields: { origin: ['Enter where the trip starts.'], other: ['x'] } }))
    const error = await failure()
    expect(error.message).toBe('Please correct the highlighted fields.')
    expect(error.fields).toEqual({ origin: 'Enter where the trip starts.' })
  })

  it('passes on when to retry after a rate limit', async () => {
    answer(503, JSON.stringify({ error: 'The weather service is busy.', retry_after_seconds: 42 }))
    const error = await failure()
    expect([error.message, error.retryAfterS]).toEqual(['The weather service is busy.', 42])
  })

  it.each([
    [502, '<html>Bad Gateway</html>', 'text/html'],
    [504, '', 'text/plain'],
    [200, '{"routes": []}', 'application/json'], // no route: not a plan
    [500, '{"detail": "x"}', 'application/json'], // not the API's error shape
  ])('says the server is unavailable for an unusable answer (%i %j)', async (status, body, type) => {
    answer(status, body, type)
    expect((await failure()).message).toBe(SERVICE_DOWN)
  })

  it('says the server cannot be reached when the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))))
    expect((await failure()).message).toBe(NO_CONNECTION)
  })

  it('gives up after the timeout with its own message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
      })),
    )
    await expect(fetchTripPlan(QUERY, 20)).rejects.toMatchObject({ message: TOOK_TOO_LONG })
  })
})
