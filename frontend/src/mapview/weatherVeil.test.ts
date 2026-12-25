import { describe, expect, it } from 'vitest'
import { makeCheckpoint } from '../testing/samples'
import { passing } from '../core/outlook'
import { weatherAt } from './weatherVeil'

describe('weather round the truck', () => {
  it('is as strong as the forecast, and none in calm, dry air or without one', () => {
    expect(weatherAt(makeCheckpoint({ wind_mph: 8 }))).toEqual({ rain: 0, snow: 0, wind: 0 })
    expect(weatherAt(makeCheckpoint({ wind_mph: null, rain_in_hr: null, snow_in_hr: null }))).toEqual({ rain: 0, snow: 0, wind: 0 })
    const light = weatherAt(makeCheckpoint({ rain_in_hr: 0.05 })).rain
    const heavy = weatherAt(makeCheckpoint({ rain_in_hr: 0.4 })).rain
    expect(light).toBeGreaterThan(0)
    expect(heavy).toBeGreaterThan(light)
    expect(weatherAt(makeCheckpoint({ snow_in_hr: 9, wind_mph: 90 }))).toEqual({ rain: 0, snow: 1, wind: 1 })
  })

  it('comes from the checkpoint nearest in time', () => {
    const [first, second] = [makeCheckpoint({ mile: 0 }), makeCheckpoint({ mile: 25, eta: '2026-10-25T15:00:00Z' })]
    expect(passing([first, second], Date.parse('2026-10-25T14:40:00Z'))).toBe(second)
    expect(passing([], 0)).toBeUndefined()
  })
})
