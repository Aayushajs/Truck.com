import type { StyleSpecification } from 'maplibre-gl'
import basemap from './basemap.json'

/** Map colours and sizes. The panel uses the same values as CSS custom properties. */

/** The base map: the land as satellites see it, with roads, borders and names from OpenFreeMap on top (its
 * Positron style, cut down to what a route map needs and recoloured). It ships with the app, which saves the map's
 * first three downloads (the style and its icons). */
export const BASEMAP = basemap as unknown as StyleSpecification

/** The contiguous US, shown before the first plan. */
export const CONTIGUOUS_US: [[number, number], [number, number]] = [
  [-124.8, 24.4],
  [-66.9, 49.4],
]

export const TONE = {
  low: '#8edbae',
  moderate: '#ffc933',
  high: '#f77f16',
  severe: '#d42a2a',
  noTravel: '#a24cc4',
  noData: '#98a29e',
  noDataEdge: '#3a443f',
  sign: '#007f59', // the recommended route's plate, as on the recommendation
  ink: '#14191c',
  ink2: '#45524c',
  other: '#66736e',
  line: '#d3d8cf', // the routes that aren't lit; the lit one is white and wider
  dim: '#8a9186',
  dimText: '#b4bab0',
  casing: '#12181a',
  white: '#ffffff',
  trailer: '#e3e8e4', // the 3D trucks of the other routes
  glass: '#8fb0bb',
  beam: '#ffe7a3',
  glow: '#6fe3b4', // round the lit route
} as const

/** Stands for No data in feature properties and heat feature-state (MapLibre drops properties that are null). */
export const UNKNOWN_LEVEL = -1

/** Heat cells: each level's colour at this opacity over the land, so Low is a faint wash that still
 * shows where the corridor runs. No data cells are also hatched. */
export const GRID_OPACITY = { 0: 0.24, 1: 0.6, 2: 0.68, 3: 0.72, 4: 0.72, noData: 0.4 } as const

/** Checkpoint dot radius in px at the plan's small (zA), full (zB) and close-up (zB + 4) zooms,
 * before LEVEL_SCALE_PX. Between zA and zB a Moderate dot's radius is 35 % of the gap to the next checkpoint,
 * so neighbouring dots stay apart (the worst levels, drawn larger, may touch). */
export const DOT_SIZE = { small: 2.5, full: 5, close: 7 } as const
export const DOT_GAP_SHARE = 0.35

/** Dot radius multiplier by level: worse levels draw larger, so size also carries the level. */
export const LEVEL_SCALE_PX = { 0: 0.8, 1: 1, 2: 1.125, 3: 1.25, 4: 1.375, noData: 1 } as const

/** Plates: route letters on highway-sign panels. */
export const BADGE = {
  body: 22, // CSS px
  radius: 5,
  pointer: 6,
  pointerBase: 10,
  margin: 1.5,
  border: 1.5,
  textSize: 13,
} as const

/** From the plate image's anchored edge (at the pointer) to the centre of its body, in ems. */
export const BADGE_LETTER_SHIFT = (BADGE.margin + BADGE.pointer + BADGE.body / 2) / BADGE.textSize

/** Heights of the land, for the shaded mountains: public tiles, no key. */
export const RELIEF = {
  tiles: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
  attribution: '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Terrain Tiles</a>',
  maxzoom: 9, // coarser close up, where a route map doesn't need it
} as const
