/** A route drawn as a strip of time: which risk the truck meets, and when, from departure to arrival. */

import type { RiskLevel, TripPlan, RouteOption } from '../services/contracts'

const MS_PER_HOUR = 3_600_000
const MAX_TICKS = 6
const TICK_STEPS_H = [1, 2, 3, 4, 6, 8, 12, 24]

/** A stretch of the drive at one risk level; `from` and `to` are ms after departure. */
export interface Stretch {
  level: RiskLevel
  from: number
  to: number
}

/** The route's drive cut into stretches of equal risk. A checkpoint stands for the time halfway to its
 * neighbours on either side, as the server gives it the miles halfway to them. */
export function stretches(route: RouteOption, departure: string): Stretch[] {
  const start = Date.parse(departure)
  const times = route.checkpoints.map(checkpoint => Date.parse(checkpoint.eta) - start)
  const result: Stretch[] = []
  route.checkpoints.forEach(({ level }, i) => {
    const from = i === 0 ? times[0] : (times[i - 1] + times[i]) / 2
    const to = i === times.length - 1 ? times[i] : (times[i] + times[i + 1]) / 2
    const last = result.at(-1)
    if (last && last.level === level) last.to = to
    else result.push({ level, from, to })
  })
  return result
}

/** How long the slowest route takes, in ms: the length every strip is drawn against. */
export function longestDrive(routes: RouteOption[]): number {
  return Math.max(...routes.map(route => route.travel_time_s * 1000), 1)
}

/** The checkpoint whose ETA is nearest to `after` ms from departure. */
export function checkpointNear(route: RouteOption, departure: string, after: number): number {
  const at = Date.parse(departure) + after
  let best = 0
  route.checkpoints.forEach((checkpoint, i) => {
    const distance = Math.abs(Date.parse(checkpoint.eta) - at)
    if (distance < Math.abs(Date.parse(route.checkpoints[best].eta) - at)) best = i
  })
  return best
}

/** Round hour marks for a scale of `span` ms, as hours after departure: at most six, starting at 0. */
export function hourTicks(span: number): number[] {
  const hours = span / MS_PER_HOUR
  const step = TICK_STEPS_H.find(candidate => Math.floor(hours / candidate) < MAX_TICKS) ?? 24
  return Array.from({ length: Math.floor(hours / step) + 1 }, (_, i) => i * step)
}

/** The route the page details: the pinned one, or else the recommended one. */
export function detailedRoute(plan: TripPlan, pinned: string | null): RouteOption {
  return (
    plan.routes.find(route => route.id === pinned) ??
    plan.routes.find(route => route.id === plan.recommendation.route_id) ??
    plan.routes[0]
  )
}
