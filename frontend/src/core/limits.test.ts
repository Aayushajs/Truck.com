import { describe, expect, it } from 'vitest'
import { limitsFor, loadEffect } from './limits'

const wind = (load: number | null) => limitsFor(load).map(row => row.wind)

describe('risk limits', () => {
  it('shows the base wind limits up to and at 30,000 lb', () => {
    const base = ['under 25', '25 and up', '35 and up', '45 and up', '55 and up']
    expect(wind(null)).toEqual(base)
    expect(wind(30_000)).toEqual(base)
  })

  it('moves Severe wind to No Travel over 30,000 lb', () => {
    expect(wind(30_001)).toEqual(['under 25', '25 and up', '35 and up', null, '45 and up'])
    expect(wind(40_000)).toEqual(['under 25', '25 and up', '35 and up', null, '45 and up'])
  })

  it('also moves High wind to Severe over 40,000 lb', () => {
    expect(wind(40_001)).toEqual(['under 25', '25 and up', null, '35 and up', '45 and up'])
  })

  it('never changes rain or snow, whose top level starts just above its number', () => {
    for (const load of [null, 35_000, 80_000]) {
      expect(limitsFor(load)[4]).toMatchObject({ rain: 'over 1.00', snow: 'over 3.0' })
    }
  })

  it('says what the load does', () => {
    expect(loadEffect(null)).toContain('over 30,000 lb')
    expect(loadEffect(20_000)).toContain('standard wind limits')
    expect(loadEffect(35_000)).toBe('With 35,000 lb, wind is No Travel from 45 mph instead of 55.')
    expect(loadEffect(42_000)).toBe('With 42,000 lb, wind is Severe from 35 mph and No Travel from 45 mph.')
  })
})
