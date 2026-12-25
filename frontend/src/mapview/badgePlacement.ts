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

function badgeFor(route: number, line: Polyline, { step, along }: Resampled, separation: number[], others: Float64Array): Badge {
  const at = badgeDistance(line.length, along, separation)
  const position = positionAt(line, at)
  return { route, position, side: badgeSide(line, at, step, position, others) }
}

/** Metres along the route to its plate: the sample farthest from the other routes between 15 % and 85 % of the way,
 * or halfway when even that one is on shared road or there is no other route (separation Infinity). */
function badgeDistance(length: number, along: number[], separation: number[]): number {
  let best = -1
  along.forEach((at, i) => {
    // 1 mm of slack: the samples at exactly 15 % and 85 % can round a hair outside the window.
    if (at < 0.15 * length - 0.001 || at > 0.85 * length + 0.001) return
    if (best < 0 || separation[i] > separation[best]) best = i
  })
  const apart = best >= 0 && separation[best] >= OVERLAP_M && separation[best] < Infinity
  return apart ? along[best] : length / 2
}

/** The side with more room before the other routes, snapped to n, s, e or w. A tie, as when there is no other route,
 * gives n, or e where the route runs north-south. */
function badgeSide(line: Polyline, at: number, step: number, position: LonLat, others: Float64Array): BadgeSide {
  const [east, north] = eastNorth(positionAt(line, at - step), positionAt(line, at + step))
  const size = Math.hypot(east, north)
  if (size === 0) return 'n'
  // the left-hand normal as a unit vector, x east and y north
  const x = -north / size
  const y = east / size
  const left = nearestTo(others, shiftPoint(position, x * ROOM_CHECK_M, y * ROOM_CHECK_M))
  const right = nearestTo(others, shiftPoint(position, -x * ROOM_CHECK_M, -y * ROOM_CHECK_M))
  if (left > right + EVEN_M) return toSide(x, y)
  if (right > left + EVEN_M) return toSide(-x, -y)
  return Math.abs(x) > Math.abs(y) ? 'e' : 'n'
}

function toSide(x: number, y: number): BadgeSide {
  if (Math.abs(x) > Math.abs(y)) return x > 0 ? 'e' : 'w'
  return y < 0 ? 's' : 'n'
}

/** Runs of samples at least OVERLAP_M from every other route and at least MIN_SOLO_M long, cut from the route's own
 * line. With no other route, the whole line is one run (if it has any length). */
function unsharedStretches(line: Polyline, along: number[], separation: number[], alone: boolean): LonLat[][] {
  if (alone) return line.length > 0 ? [[...line.points]] : []
  const runs: LonLat[][] = []
  let first = 0
  while (first < separation.length) {
    if (separation[first] < OVERLAP_M) {
      first++
      continue
    }
    let last = first
    while (last + 1 < separation.length && separation[last + 1] >= OVERLAP_M) last++
    if (along[last] - along[first] >= MIN_SOLO_M) runs.push(sliceLine(line, along[first], along[last]))
    first = last + 1
  }
  return runs
}

/** The line between two distances along it: interpolated ends, with the original points strictly between. */
function sliceLine(line: Polyline, from: number, to: number): LonLat[] {
  const first = countWhere(line.along, metres => metres <= from)
  const end = countWhere(line.along, metres => metres < to)
  return [positionAt(line, from), ...line.points.slice(first, end), positionAt(line, to)]
}

/** Metres east and north from a to b, equirectangular at a's latitude: accurate over the short distances that decide
 * anything here. */
function eastNorth([lon1, lat1]: LonLat, [lon2, lat2]: LonLat): [number, number] {
  return [(lon2 - lon1) * Math.cos(lat1 * DEG_TO_RAD) * M_PER_DEGREE, (lat2 - lat1) * M_PER_DEGREE]
}

/** The point `east` and `north` metres from the given one. */
function shiftPoint([lon, lat]: LonLat, east: number, north: number): LonLat {
  return [lon + east / (Math.cos(lat * DEG_TO_RAD) * M_PER_DEGREE), lat + north / M_PER_DEGREE]
}

/** Points as flat lon, lat, cos(lat) triples, for a fast nearest-point search. */
function flatten(points: LonLat[]): Float64Array {
  const packed = new Float64Array(points.length * 3)
  points.forEach(([lon, lat], i) => packed.set([lon, lat, Math.cos(lat * DEG_TO_RAD)], i * 3))
  return packed
}

/** Metres to the nearest packed point, or Infinity when there is none. East-west gaps use the packed point's
 * latitude, so two points mirrored across a route measure the same. */
function nearestTo(packed: Float64Array, [lon, lat]: LonLat): number {
  let best = Infinity
  for (let j = 0; j < packed.length; j += 3) {
    const dx = (packed[j] - lon) * packed[j + 2]
    const dy = packed[j + 1] - lat
    const squared = dx * dx + dy * dy
    if (squared < best) best = squared
  }
  return Math.sqrt(best) * M_PER_DEGREE
}
