import { describe, expect, it } from 'vitest'
import type { RouteOption } from '../services/contracts'
import { rankRoutes, explainRanking } from './rankReason'

interface MetricSet {
  noTravel?: number
  severe?: number
  high?: number
  risk?: number | null // average risk; null when no mile has forecast data
  time?: number // travel_time_s
}

// Only the ranking fields vary. By default a route has forecast data, no risky miles and a 10-hour drive.
function route(id: string, rank: number, measures: MetricSet = {}): RouteOption {
  const { noTravel = 0, severe = 0, high = 0, risk = 0.5, time = 36_000 } = measures
  return {
    id, rank, recommended: rank === 1, source: 'tomtom', distance_miles: 0, travel_time_s: time, arrival: '', geometry: [],
    summary: {
      miles_by_level: { low: 0, moderate: 0, high, severe, no_travel: noTravel, no_data: 0 },
      average_risk: risk,
      unsafe: noTravel > 0,
    },
    checkpoints: [],
  }
}

const ids = (routes: RouteOption[]) => routes.map(r => r.id)

describe('client order', () => {
  // B can only come first through the measure named: A is better on the measures after it and on the letter.
  it.each([
    ['forecast data', { risk: null }, { noTravel: 9, severe: 9, high: 9, risk: 4, time: 90_000 }],
    ['No Travel miles', { noTravel: 0.2 }, { noTravel: 0.1, severe: 9, high: 9, risk: 4, time: 90_000 }],
    ['Severe miles', { severe: 0.2 }, { severe: 0.1, high: 9, risk: 4, time: 90_000 }],
    ['High miles', { high: 0.2 }, { high: 0.1, risk: 4, time: 90_000 }],
    ['average risk', { risk: 0.02 }, { risk: 0.01, time: 90_000 }],
    ['travel time', { time: 36_001 }, { time: 36_000 }],
  ])('ranks on %s before the measures after it', (_, a, b) => {
    expect(ids(rankRoutes([route('A', 2, a), route('B', 1, b)]))).toEqual(['B', 'A'])
  })

  it('breaks a full tie by route letter', () => {
    expect(ids(rankRoutes([route('C', 3), route('A', 1), route('B', 2)]))).toEqual(['A', 'B', 'C'])
  })

  it('leaves the array it was given as it was', () => {
    const routes = [route('B', 2), route('A', 1)]
    rankRoutes(routes)
    expect(ids(routes)).toEqual(['B', 'A'])
  })
})

