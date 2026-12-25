import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeCheckpoint } from '../testing/samples'
import { requestAlerts, samplePoints } from './alerts'

const CHECKPOINTS = [
  makeCheckpoint({ mile: 0, lat: 45, lon: -111, eta: '2026-10-25T14:00:00Z' }),
  makeCheckpoint({ mile: 25, lat: 44, lon: -110, eta: '2026-10-25T18:00:00Z' }),
]

const feature = (id: string, onset: string, ends: string | null) => ({
  properties: { id, event: 'High Wind Warning', severity: 'Severe', areaDesc: 'Livingston Area', headline: null, instruction: null, effective: onset, onset, ends, expires: '2026-10-25T20:00:00Z' },
})

function weatherService(byLatitude: Record<string, object[] | number>) {
  const fakeFetch = vi.fn(async (url: string) => {
    const found = byLatitude[url.split('point=')[1].split('.')[0]]
    return typeof found === 'number' ? new Response('', { status: found }) : Response.json({ features: found })
  })
  vi.stubGlobal('fetch', fakeFetch)
  return fakeFetch
}

const ask = () => requestAlerts(CHECKPOINTS, new AbortController().signal)

afterEach(() => vi.unstubAllGlobals())

describe('official warnings', () => {
  it('keep those in force when the truck passes, once each, and count the others', async () => {
    const early = feature('early', '2026-10-25T10:00:00Z', '2026-10-25T15:00:00Z') // over before mile 25
    const long = feature('long', '2026-10-25T10:00:00Z', null) // until it expires
    weatherService({ 45: [long], 44: [early, long] })
    const report = await ask()
    expect(report.meets.map(({ id, checkpoint: index }) => [id, index])).toEqual([['long', 0]])
    expect(report.others).toBe(1)
  })

  it('go without the places the service does not cover, and fail only when it answers for none', async () => {
    weatherService({ 45: 404, 44: [] })
    expect(await ask()).toEqual({ meets: [], others: 0 })
    weatherService({ 45: 404, 44: 500 })
    await expect(ask()).rejects.toThrow()
  })

  it('ask about at most 12 places, both ends among them', () => {
    expect(samplePoints(2)).toEqual([0, 1])
    const many = samplePoints(200)
    expect(many).toHaveLength(12)
    expect([many[0], many.at(-1)]).toEqual([0, 199])
  })
})
