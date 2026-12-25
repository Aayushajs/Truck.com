import type { CustomLayerInterface, DataDrivenPropertyValueSpecification, ExpressionSpecification, FilterSpecification, MapLibreMap } from 'maplibre-gl'
import type { DotZoomRange } from './features'
import { STRIPES, ROOM, addStripeSprite, addBadgeSprites, addRoomImage, addTruckSprites, truckSprite } from './sprites'
import { BASEMAP, TONE, DOT_SIZE, GRID_OPACITY, LEVEL_SCALE_PX, UNKNOWN_LEVEL, BADGE, BADGE_LETTER_SHIFT, RELIEF } from './palette'

export const SOURCE_IDS = {
  heat: 'heat',
  routes: 'routes',
  solo: 'route-solo',
  plates: 'plates',
  checkpoints: 'checkpoints',
  ends: 'ends',
  trucks: 'trucks',
  towers: 'towers',
  bodies: 'truck-bodies',
} as const

export const RELIEF_SOURCE = 'relief'

export const LAYER_IDS = {
  heat: 'heat-fill',
  heatNoData: 'heat-nodata',
  checkpoints: 'checkpoints',
  checkpointsSpot: 'checkpoints-spot',
  selected: 'checkpoint-selected',
  noDataMark: 'checkpoint-nodata-mark',
} as const

/** The layers of the 3D view, and those of the flat map they stand in for. */
const TILTED_LAYERS = ['tower-shafts', 'towers', 'truck-beams', 'truck-shadows', 'truck-bodies', 'truck-letters']
const FLAT_LAYERS = ['trucks', 'trucks-spot']
const UNDER_BODIES = 'fresh-depth'

/** A heat cell's level at the slider's hour, set as feature-state; -2 (drawn clear) until it is set. */
const GRID_LEVEL: ExpressionSpecification = ['number', ['feature-state', 'lvl'], -2]

const SQUARE_CUT = new Set<string>([SOURCE_IDS.heat, SOURCE_IDS.towers, SOURCE_IDS.bodies])
const NO_FEATURES: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
const ROUNDED = { 'line-join': 'round', 'line-cap': 'round' } as const

const byZoom = (...stops: number[]): ExpressionSpecification => ['interpolate', ['linear'], ['zoom'], ...stops]
const flag = (key: string): ExpressionSpecification => ['boolean', ['feature-state', key], false]
const LEVEL_PROP: ExpressionSpecification = ['get', 'lvl']
const IS_RECOMMENDED: ExpressionSpecification = ['boolean', ['get', 'rec'], false]

/** Worse levels, and the recommended route's dots, draw on top. */
const DOT_ORDER: ExpressionSpecification = ['+', ['match', LEVEL_PROP, -1, 0.5, LEVEL_PROP], ['case', IS_RECOMMENDED, 0.05, 0]]

const TOWER_CAP_ZOOM = 7.4

/** Starting dot sizes, replaced for each plan by dotStyle(). */
const FALLBACK_ZOOMS: DotZoomRange = { zA: 3.5, zB: 4.5 } // checkpoints every 25 mi at the US's latitude

