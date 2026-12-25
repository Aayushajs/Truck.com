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

