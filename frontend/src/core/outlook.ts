/** What the truck would meet if it left later, or stopped to rest: the same drive, read against the heatmap,
 * which holds every square's risk for 48 hours. The squares are coarser than the checkpoints, so they only say
 * how a checkpoint's own forecast changes with time. "Plan for this time" asks the server. */

import type { RouteCheckpoint, RiskGrid, RiskLevel, LevelMiles, TripPlan, RouteOption } from '../services/contracts'

export const MS_PER_HOUR = 3_600_000
const LEVEL_KEYS = ['low', 'moderate', 'high', 'severe', 'no_travel'] as const
const RISKS = ['no_travel', 'severe', 'high', 'moderate'] as const // worst first

/** A stop on the way: how long after the start of driving it comes, and how long it lasts. */
export interface OutlookStop {
  kind: 'break' | 'rest'
  driven: number // ms of driving before it
  lasts: number // ms
}

/** US rules for a truck driver carrying freight (49 CFR 395.3), for one who starts rested: at most 11 hours
 * of driving between 10-hour rests, and 30 minutes off after 8 hours of driving. */
const BREAK_AFTER = 8 * MS_PER_HOUR
const REST_AFTER = 11 * MS_PER_HOUR
const BREAK_MS = 0.5 * MS_PER_HOUR
const REST_MS = 10 * MS_PER_HOUR

export function requiredStops(drive: number): OutlookStop[] {
  const stops: OutlookStop[] = []
  for (let shift = 0; shift < drive; shift += REST_AFTER) {
    if (shift > 0) stops.push({ kind: 'rest', driven: shift, lasts: REST_MS })
    if (drive - shift > BREAK_AFTER) stops.push({ kind: 'break', driven: shift + BREAK_AFTER, lasts: BREAK_MS })
  }
  return stops
}

/** Looks up a square's level by place and time. */
export function squareReader(heatmap: RiskGrid): (lon: number, lat: number, time: number) => RiskLevel {
  const size = heatmap.cell_deg
  const key = (column: number, row: number) => `${column}/${row}`
  const cells = new Map(heatmap.cells.map(([west, south], i) => [key(Math.round(west / size), Math.round(south / size)), i]))
  const first = Date.parse(heatmap.hours[0])
  return (lon, lat, time) => {
    const cell = cells.get(key(Math.floor(lon / size + 1e-9), Math.floor(lat / size + 1e-9)))
    const hour = Math.round((time - first) / MS_PER_HOUR)
    return cell === undefined ? null : (heatmap.levels[hour]?.[cell] ?? null)
  }
}

export interface Drive {
  route: RouteOption
  start: number // ms
  arrival: number
  levels: RiskLevel[] // at each checkpoint
  miles: LevelMiles
}

/** When the truck passes a checkpoint, given its stops. */
export function passes(checkpoint: RouteCheckpoint, departure: number, start: number, stops: OutlookStop[]): number {
  const driven = Date.parse(checkpoint.eta) - departure
  const paused = stops.reduce((sum, stop) => (stop.driven < driven ? sum + stop.lasts : sum), 0)
  return start + driven + paused
}

/** A checkpoint's level at another time than the plan's: its own, moved by as much as its square moves. So at
 * the planned time it is what the rest of the page shows, and a square that stays the same promises nothing. */
function levelAt(checkpoint: RouteCheckpoint, time: number, read: ReturnType<typeof squareReader>): RiskLevel {
  const { level, lon, lat } = checkpoint
  const planned = Date.parse(checkpoint.eta)
  if (level === null || time === planned) return level
  const [before, after] = [read(lon, lat, planned), read(lon, lat, time)]
  if (after === null) return null
  return Math.min(4, Math.max(0, level + after - (before ?? level))) as RiskLevel
}

/** The checkpoint the truck is nearest to in time. */
export function passing(checkpoints: RouteCheckpoint[], time: number): RouteCheckpoint | undefined {
  let best: RouteCheckpoint | undefined
  let least = Infinity
  for (const checkpoint of checkpoints) {
    const apart = Math.abs(Date.parse(checkpoint.eta) - time)
    if (apart < least) [best, least] = [checkpoint, apart]
  }
  return best
}

/** One route driven from `start`, with these stops, through the forecast in the squares. */
export function drive(plan: TripPlan, route: RouteOption, start: number, stops: OutlookStop[], read: ReturnType<typeof squareReader>): Drive {
  const departure = Date.parse(plan.departure)
  const miles: LevelMiles = { low: 0, moderate: 0, high: 0, severe: 0, no_travel: 0, no_data: 0 }
  const levels = route.checkpoints.map(checkpoint => {
    const level = levelAt(checkpoint, passes(checkpoint, departure, start, stops), read)
    miles[level === null ? 'no_data' : LEVEL_KEYS[level]] += checkpoint.covered_miles
    return level
  })
  const arrival = start + route.travel_time_s * 1000 + stops.reduce((sum, stop) => sum + stop.lasts, 0)
  return { route, start, arrival, levels, miles }
}

/** Whether `a` meets less bad weather than `b`: fewer miles at the worst level they differ on, to a tenth. */
export function safer(a: LevelMiles, b: LevelMiles): boolean {
  const worst = RISKS.find(key => Math.abs(a[key] - b[key]) >= 0.05)
  return worst !== undefined && a[worst] < b[worst]
}

/** Miles above Low. */
export const riskyMiles = (miles: LevelMiles) => RISKS.reduce((sum, key) => sum + miles[key], 0)

