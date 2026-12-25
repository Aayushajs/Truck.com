/** The 3D view: the forecast squares at risk stand up as towers, as tall as their risk, and each route's
 * truck is a solid model. Plain polygons that MapLibre extrudes itself, so it needs no 3D library. */

import type { Feature, FeatureCollection, Point as GeoPoint, Polygon } from 'geojson'
import type { RiskGrid, RiskLevel } from '../services/contracts'
import { type LonLat, DEG_TO_RAD } from './polyline'
import { type TruckPath, truckWhere } from './truckMotion'

export const TILT = { pitch: 50, bearing: -14 } as const
/** The camera riding with a truck: `aside` degrees off its tail, so its side shows, with the truck drawn larger. */
export const RIDE = { pitch: 71, zoom: 8.3, aside: 32, truck: 1.9 } as const
export const FLAT = { pitch: 0, bearing: 0 } as const

const METERS_PER_DEGREE = 111_320 // of latitude
const EARTH_AROUND_M = 40_075_017
const TILE_PX = 512

const GAP = 0.13 // of a cell, left free on each side
const CAP = 0.28 // of a tower's height
const TOWER_HEIGHT = [0, 0.45, 1, 1.7, 2.5] // by level, in cell heights: Low squares stay on the ground
const TOWER_EASE_MS = 90 // how fast towers rise and sink: 95 % of the way in about 3 times this
const SETTLED = 0.01 // of a cell height

/** Every cell's tower as drawn now: its height in cell heights, and the level it takes its colour from. */
export interface Towers {
  heights: Float32Array
  levels: Uint8Array
}

const towerHeight = (level: RiskLevel) => TOWER_HEIGHT[level ?? 0]

/** The towers of one slider hour, at their full height. */
export function towersAt(levels: RiskLevel[]): Towers {
  return { heights: Float32Array.from(levels, towerHeight), levels: Uint8Array.from(levels, level => level ?? 0) }
}

/** The towers `elapsed` ms further on their way to an hour's levels, and whether they have arrived. A
 * tower sinking into the ground keeps its colour until it is gone. */
export function growTowers(shown: Towers, target: RiskLevel[], elapsed: number): { towers: Towers; settled: boolean } {
  const left = Math.exp(-Math.max(elapsed, 0) / TOWER_EASE_MS)
  let settled = true
  const towers = { heights: new Float32Array(target.length), levels: new Uint8Array(target.length) }
  target.forEach((level, i) => {
    const goal = towerHeight(level)
    const next = goal + ((shown.heights[i] ?? 0) - goal) * left
    const there = Math.abs(goal - next) < SETTLED
    towers.heights[i] = there ? goal : next
    towers.levels[i] = goal > 0 || there ? (level ?? 0) : (shown.levels[i] ?? 0)
    settled &&= there
  })
  return { towers, settled }
}

