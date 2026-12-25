import { describe, expect, it } from 'vitest'
import { makePlan, makeRoute } from '../testing/samples'
import { tripFromHash, tripLink } from './tripLink'

const FIXED_NOW = new Date('2026-10-25T12:00:00Z')

describe('trip link', () => {
  it('carries the trip after the #, and fills the form with it', () => {
    const link = tripLink(makePlan([makeRoute('A', { rank: 1 })]), 'https://example.com/#from=old')
    expect(link.startsWith('https://example.com/#from=Dallas')).toBe(true)
    expect(tripFromHash(new URL(link).hash, FIXED_NOW)).toEqual({
      origin: 'Dallas, TX',
      destination: 'Denver, CO',
      departure: '2026-10-25T09:00', // 14:00 UTC in the tests' time zone
      load: '35000',
      interval: 25,
    })
  })

  it('leaves out a departure that has passed, and what makes no sense', () => {
    expect(tripFromHash('#from=Dallas&leave=2026-10-25T11:00:00Z&load=heavy&every=7', FIXED_NOW)).toEqual({ origin: 'Dallas' })
    expect(tripFromHash('', FIXED_NOW)).toEqual({})
  })
})
