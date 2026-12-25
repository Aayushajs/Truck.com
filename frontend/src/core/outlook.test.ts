import { describe, expect, it } from 'vitest'
import type { RiskLevel } from '../services/contracts'
import { makeCheckpoint, makeGrid, makePlan, makeRoute } from '../testing/samples'
import { MS_PER_HOUR, bestDeparture, causes, drive, hazards, laterDepartures, requiredStops, safer, squareReader } from './outlook'

const LEAVE = Date.parse('2026-10-25T14:00:00Z')
const at = (hours: number) => new Date(LEAVE + hours * MS_PER_HOUR).toISOString()

/** A 10-hour drive over two squares: the first for 5 hours, then the second. */
function twoSquares(second: (hour: number) => RiskLevel) {
  const map = makeGrid(2)
  map.levels = map.hours.map((_, h) => [0, second(h)])
  const a = makeRoute('A', { rank: 1, travel: 10 * 3600 })
  a.arrival = at(10)
  a.checkpoints = [
    makeCheckpoint({ mile: 0, lon: -96.8, lat: 33.2, eta: at(0), covered_miles: 100 }),
    makeCheckpoint({ mile: 200, lon: -96.2, lat: 33.2, eta: at(6), covered_miles: 300, level: second(6) }),
    makeCheckpoint({ mile: 400, lon: -96.1, lat: 33.2, eta: at(10), covered_miles: 100, level: second(10) }),
  ]
  return makePlan([a], { heatmap: map })
}

describe('later departures', () => {
  it('read each square at the hour the truck would be there', () => {
    const drives = laterDepartures(twoSquares(h => (h < 12 ? 2 : 0))) // High until 12 h after departure
    expect(drives).toHaveLength(39) // as long as a 10-hour drive ends within the 48 hours
    expect(drives[0].miles).toMatchObject({ low: 100, high: 400 })
    expect(drives[2].miles).toMatchObject({ low: 200, high: 300 }) // the last checkpoint now falls at 12 h
    expect(drives[6].miles).toMatchObject({ low: 500, high: 0 })
    expect(bestDeparture(drives)).toBe(6) // the soonest that is clear, not the last
  })

  it('stay with the planned time when waiting helps nothing', () => {
    expect(bestDeparture(laterDepartures(twoSquares(() => 1)))).toBe(0)
  })

  it('show the plan’s own levels for the planned time, whatever the squares say', () => {
    const trip = twoSquares(() => 0)
    trip.routes[0].checkpoints[1].level = 3
    const drives = laterDepartures(trip)
    expect(drives[0].miles).toMatchObject({ low: 200, severe: 300 })
    expect(bestDeparture(drives)).toBe(0) // squares that never change promise nothing better
  })

  it('move a checkpoint’s level by as much as its square moves', () => {
    const trip = twoSquares(h => (h < 12 ? 2 : 1))
    trip.routes[0].checkpoints[2].level = 3 // the square says High
    expect(laterDepartures(trip)[2].miles).toMatchObject({ high: 400, low: 100 })
  })

  it('are none without a forecast to read', () => {
    expect(laterDepartures(makePlan([makeRoute('A', { rank: 1 })]))).toEqual([])
    expect(laterDepartures(twoSquares(() => null))).toEqual([])
  })

  it('put one worse mile above any number of milder ones, as the ranking does', () => {
    const none = { low: 0, moderate: 0, high: 0, severe: 0, no_travel: 0, no_data: 0 }
    expect(safer({ ...none, high: 90 }, { ...none, severe: 1 })).toBe(true)
    expect(safer({ ...none, severe: 1 }, { ...none, high: 90 })).toBe(false)
    expect(safer(none, none)).toBe(false)
  })
})

describe('required stops', () => {
  const hours = (drive: number) => requiredStops(drive * MS_PER_HOUR).map(stop => [stop.kind, stop.driven / MS_PER_HOUR])

  it('follow the 8, 11 and 10 hour rules', () => {
    expect(hours(8)).toEqual([])
    expect(hours(11)).toEqual([['break', 8]])
    expect(hours(15)).toEqual([['break', 8], ['rest', 11]])
    expect(hours(24)).toEqual([['break', 8], ['rest', 11], ['break', 19], ['rest', 22]])
  })

  it('move the weather the truck meets', () => {
    const trip = twoSquares(h => (h >= 9 ? 3 : 0))
    const read = squareReader(trip.heatmap)
    const stops = requiredStops(10 * MS_PER_HOUR)
    const nonStop = drive(trip, trip.routes[0], LEAVE, [], read)
    const rested = drive(trip, trip.routes[0], LEAVE, stops, read)
    expect(nonStop.miles.severe).toBe(100)
    expect(rested.arrival - nonStop.arrival).toBe(0.5 * MS_PER_HOUR)
  })
})

describe('hazards', () => {
  it('are runs of one level above Low, with the windiest checkpoint of each', () => {
    const levels: RiskLevel[] = [0, 1, 1, 2, 0, null]
    const checkpoints = levels.map((level, i) => makeCheckpoint({ level, wind_mph: 20 + i }))
    expect(hazards(checkpoints)).toEqual([
      { level: 1, from: 1, to: 2, peak: 2 },
      { level: 2, from: 3, to: 3, peak: 3 },
      { level: null, from: 5, to: 5, peak: 5 },
    ])
  })

  it('name only what makes the level', () => {
    expect(causes(makeCheckpoint({ level: 2, wind_level: 2, wind_mph: 37.6, gust_mph: 51.2, snow_level: 1, snow_in_hr: 0.6 }))).toBe('Wind 38 mph, gusts 51')
    expect(causes(makeCheckpoint({ level: 2, snow_level: 2, snow_in_hr: 1.25 }))).toBe('Snow 1.25 in/hr')
    expect(causes(makeCheckpoint({ level: null }))).toBe('No forecast')
  })
})
