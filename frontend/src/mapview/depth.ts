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

export interface TowerProps {
  part: 'shaft' | 'cap'
  lvl: number
  base: number // metres
  height: number
}

/** The towers that stand above the ground: for each a shaft, and a cap on it. */
export function towerFeatures(heatmap: RiskGrid, { heights, levels }: Towers): FeatureCollection<Polygon, TowerProps> {
  const unit = heatmap.cell_deg * METERS_PER_DEGREE
  return {
    type: 'FeatureCollection',
    features: heatmap.cells.flatMap((cell, i): Feature<Polygon, TowerProps>[] => {
      const top = heights[i] * unit
      if (!(top > 0)) return []
      return [
        { type: 'Feature', geometry: square(cell, GAP), properties: { part: 'shaft', lvl: levels[i], base: 0, height: top * (1 - CAP) } },
        { type: 'Feature', geometry: square(cell, GAP), properties: { part: 'cap', lvl: levels[i], base: top * (1 - CAP), height: top } },
      ]
    }),
  }
}

/** A cell with `gap` of its size taken off each side. */
function square([west, south, east, north]: RiskGrid['cells'][number], gap: number): Polygon {
  const x = (east - west) * gap
  const y = (north - south) * gap
  const [w, s, e, n] = [west + x, south + y, east - x, north - y]
  return { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] }
}

export type SolidPart = 'beam' | 'shadow' | 'wheels' | 'chassis' | 'trailer' | 'stripe' | 'tail' | 'cab' | 'glass' | 'lamp'

/** A box of the truck, in px on the map: along the road (front positive), half its width, base and top, and
 * half its width at the front where that differs. */
type Block = [part: SolidPart, back: number, front: number, half: number, base: number, top: number, halfFront?: number]

const TRUCK: Block[] = [
  ['beam', 25, 52, 4, 0, 0, 11], // light on the road, stronger near the truck
  ['beam', 25, 78, 4, 0, 0, 19],
  ['shadow', -25, 26, 8, 0, 0],
  ['wheels', -22, -17, 7, 0, 5],
  ['wheels', -16, -11, 7, 0, 5],
  ['wheels', 3, 8, 7, 0, 5],
  ['wheels', 9, 14, 7, 0, 5],
  ['wheels', 19, 23, 6.5, 0, 5],
  ['chassis', -23, 24, 5, 3, 5],
  ['trailer', -25, 11, 7, 5, 21],
  ['stripe', -24.6, 10.6, 7.25, 9, 12],
  ['tail', -25.4, -25, 6, 6, 8],
  ['cab', 13, 21, 6.5, 4, 17],
  ['cab', 13, 18, 5.5, 17, 20.5], // the fairing on its roof
  ['glass', 20, 21.5, 5.5, 10.5, 15.5],
  ['cab', 21, 26, 5.2, 4, 10],
  ['lamp', 26, 26.5, 4.6, 5, 7],
]
const SAME_PLACE_PX = 26 // trucks closer than this would stand in each other: only the first is drawn

