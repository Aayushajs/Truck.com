import { describe, expect, it } from 'vitest'
import { chartScale, concern, corridorOutlook, formatShare, hourShares } from './corridor'
import { makeGrid } from '../testing/samples'

describe('corridor outlook', () => {
  it('counts each level as a share of the squares, No data on its own', () => {
    expect(hourShares([0, 0, 1, 4])).toEqual([0.5, 0.25, 0, 0, 0.25, 0])
    expect(hourShares([null, 0])).toEqual([0.5, 0, 0, 0, 0, 0.5])
    expect(hourShares([])).toEqual([0, 0, 0, 0, 0, 0])
  })

  it('covers every slider hour', () => {
    const outlook = corridorOutlook(makeGrid(4))
    expect(outlook).toHaveLength(49)
    expect(outlook.every(shares => concern(shares) === 0)).toBe(true)
  })

  it('scales the chart to the worst hour, in round steps', () => {
    expect(chartScale([hourShares([0, 0])])).toBe(0.1)
    expect(chartScale([hourShares([0, 0, 0, 1])])).toBe(0.25)
    expect(chartScale([hourShares([0, 0, 0, 1]), hourShares([1, 2, 3, null])])).toBe(1)
  })

  it('never rounds a square or two down to none', () => {
    expect([0, 0.004, 0.124, 1].map(formatShare)).toEqual(['0%', '<1%', '12%', '100%'])
  })
})
