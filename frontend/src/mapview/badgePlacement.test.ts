import { describe, expect, it } from 'vitest'
import { layoutBadges } from './badgePlacement'

type Point = [number, number]

/** count + 1 points f(t), for t from 0 to 1. */
function path(count: number, f: (t: number) => Point): Point[] {
  return Array.from({ length: count + 1 }, (_, i) => f(i / count))
}

/** East from (-104, 35) to (-96, 35), about 730 km. Between its first and last quarters (about 180 km each, the same
 * for every such route) it bows `height` degrees north at the middle, or south when negative. */
function bowed(height: number): Point[] {
  return path(800, t => [-104 + 8 * t, t > 0.25 && t < 0.75 ? 35 + height * Math.sin(2 * Math.PI * (t - 0.25)) : 35])
}

const STRAIGHT = bowed(0)
const NORTH = bowed(1) // about 111 km out at the middle
const SOUTH = bowed(-0.8) // about 89 km out, so the direct route has more room to the north

const KM_PER_DEG = (6371.0088 * Math.PI) / 180

function lengthInKm(line: Point[]): number {
  return line.slice(1).reduce((sum, [lon, lat], i) => {
    const [lon0, lat0] = line[i]
    return sum + Math.hypot((lon - lon0) * Math.cos((lat0 * Math.PI) / 180), lat - lat0) * KM_PER_DEG
  }, 0)
}

function onLine([x, y]: Point, [ax, ay]: Point, [bx, by]: Point): boolean {
  const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax)
  const dot = (bx - ax) * (x - ax) + (by - ay) * (y - ay)
  return Math.abs(cross) < 1e-12 && dot >= 0 && dot <= (bx - ax) ** 2 + (by - ay) ** 2
}

/** Expects the run to be cut from the line: its ends on the line's segments, the line's own points in between. */
function expectSliceOf(line: Point[], run: Point[]) {
  const inner = run.slice(1, -1)
  const first = line.findIndex(([lon, lat]) => lon === inner[0][0] && lat === inner[0][1])
  const end = first + inner.length
  expect(first).toBeGreaterThan(0)
  expect(inner).toEqual(line.slice(first, end))
  expect(onLine(run[0], line[first - 1], line[first])).toBe(true)
  expect(onLine(run[run.length - 1], line[end - 1], line[end])).toBe(true)
}

function expectClose([lon, lat]: Point, [lon0, lat0]: Point, degrees: number) {
  expect(Math.abs(lon - lon0)).toBeLessThan(degrees)
  expect(Math.abs(lat - lat0)).toBeLessThan(degrees)
}

function dedupe(line: Point[]): Point[] {
  return line.filter((point, i) => i === 0 || point[0] !== line[i - 1][0] || point[1] !== line[i - 1][1])
}

