import { type Polyline, M_PER_DEGREE, type LonLat, DEG_TO_RAD, countWhere, toPolyline, positionAt } from './polyline'

export type BadgeSide = 'n' | 's' | 'e' | 'w'

export interface Badge {
  route: number // index into the input
  position: [number, number] // [lon, lat], on the route
  side: BadgeSide // the side of the route the plate sits on, away from the other routes
}

export interface BadgeLayout {
  plates: Badge[] // one per route, same order as the input
  solo: [number, number][][][] // per route (input order): its unshared runs, each a [lon, lat] line
}

interface Resampled {
  step: number // metres between samples
  along: number[] // metres from the start to each sample
  points: LonLat[]
}

const OVERLAP_M = 5_000 // samples nearer than this to another route's are on shared road
const MIN_SOLO_M = 10_000 // shorter unshared runs get no repeated letters
const ROOM_CHECK_M = 15_000 // how far out each side of the route is checked for room
const EVEN_M = 1 // sides whose room differs by no more than this are a tie

/**
 * Routes between the same two places share stretches of road. Each route gets one letter plate where it runs
 * farthest from the others, on the side away from them, and its solo runs: the stretches no other route shares,
 * where its letter can repeat along the line.
 */
export function layoutBadges(routes: { geometry: [number, number][] }[]): BadgeLayout {
  const lines = routes.map(route => toPolyline(route.geometry))
  const samples = lines.map(evenPoints)
  const others = samples.map((_, r) => flatten(samples.flatMap((s, q) => (q === r ? [] : s.points))))
  // each sample's distance to the nearest sample of any other route
  const separation = samples.map((s, r) => s.points.map(point => nearestTo(others[r], point)))
  return {
    plates: lines.map((line, r) => badgeFor(r, line, samples[r], separation[r], others[r])),
    solo: lines.map((line, r) => unsharedStretches(line, samples[r].along, separation[r], others[r].length === 0)),
  }
}

/** Points every `step` metres along the line, and its end; the step is a 400th of the length, kept within 1 to 5 km. */
function evenPoints(line: Polyline): Resampled {
  const step = Math.min(Math.max(line.length / 400, 1_000), 5_000)
  const along: number[] = []
  for (let i = 0; i * step < line.length; i++) along.push(i * step)
  if (line.points.length > 0) along.push(line.length)
  return { step, along, points: along.map(at => positionAt(line, at)) }
}

