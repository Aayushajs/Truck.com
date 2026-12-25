import { describe, expect, it } from 'vitest'
import { makeCheckpoint, makePlan, makeRoute } from '../testing/samples'
import { checkpointNear, detailedRoute, hourTicks, longestDrive, stretches } from './ribbon'

const DEPARTURE = '2026-10-25T14:00:00Z'
const ONE_HOUR = 3_600_000

function drive(levels: (0 | 1 | 2 | 3 | 4 | null)[]) {
  const r = makeRoute('A', { rank: 1, travel: ((levels.length - 1) * ONE_HOUR) / 1000 })
  r.checkpoints = levels.map((level, i) =>
    makeCheckpoint({ level, eta: new Date(Date.parse(DEPARTURE) + i * ONE_HOUR).toISOString() }),
  )
  return r
}

describe('risk strip', () => {
  it('joins neighbours at the same level and changes halfway between two checkpoints', () => {
    expect(stretches(drive([0, 0, 3, 0]), DEPARTURE)).toEqual([
      { level: 0, from: 0, to: 1.5 * ONE_HOUR },
      { level: 3, from: 1.5 * ONE_HOUR, to: 2.5 * ONE_HOUR },
      { level: 0, from: 2.5 * ONE_HOUR, to: 3 * ONE_HOUR },
    ])
  })

  it('keeps No data apart from Low', () => {
    expect(stretches(drive([0, null]), DEPARTURE).map(s => s.level)).toEqual([0, null])
  })

  it('finds the checkpoint nearest a moment, clamped to the ends', () => {
    const r = drive([0, 0, 0])
    expect([-ONE_HOUR, 0.4 * ONE_HOUR, 0.6 * ONE_HOUR, 9 * ONE_HOUR].map(at => checkpointNear(r, DEPARTURE, at))).toEqual([0, 0, 1, 2])
  })

  it('is drawn against the slowest route', () => {
    expect(longestDrive([makeRoute('A', { rank: 1, travel: 100 }), makeRoute('B', { rank: 2, travel: 250 })])).toBe(250_000)
  })

  it('marks round hours, never more than six', () => {
    expect(hourTicks(5.5 * ONE_HOUR)).toEqual([0, 1, 2, 3, 4, 5])
    expect(hourTicks(10.5 * ONE_HOUR)).toEqual([0, 2, 4, 6, 8, 10])
    expect(hourTicks(0.5 * ONE_HOUR)).toEqual([0])
    for (let h = 1; h < 120; h++) expect(hourTicks(h * ONE_HOUR).length).toBeLessThanOrEqual(6)
  })
})

describe('the detailed route', () => {
  it('is the pinned one, or else the recommended one', () => {
    const p = makePlan([makeRoute('A', { rank: 2 }), makeRoute('B', { rank: 1 })])
    expect(detailedRoute(p, 'A').id).toBe('A')
    expect(detailedRoute(p, null).id).toBe('B')
    expect(detailedRoute(p, 'Z').id).toBe('B')
  })
})
