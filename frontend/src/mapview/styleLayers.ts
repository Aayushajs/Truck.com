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

/** Sources and layers for a plan, all empty until the first plan. Call once the style has loaded. */
export function addTripLayers(map: MapLibreMap): void {
  addBadgeSprites(map)
  addRoomImage(map)
  addStripeSprite(map)
  addTruckSprites(map)
  const { layers } = map.getStyle()
  const belowLabels = layers.find(layer => layer.type === 'symbol')?.id // under the basemap's labels
  // The heat tints the land and water; roads, boundaries and labels stay on top of it.
  const belowLines = layers.find(layer => layer.type === 'line')?.id ?? belowLabels

  for (const id of Object.values(SOURCE_IDS)) {
    // Squares and small boxes: simplifying them would bend their edges.
    map.addSource(id, { type: 'geojson', data: NO_FEATURES, ...(SQUARE_CUT.has(id) && { tolerance: 0 }) })
  }

  // The mountains' light and shade, under the heat. Asked for as 512 px tiles: a zoom level coarser, so
  // a quarter of the downloads.
  map.addSource(RELIEF_SOURCE, {
    type: 'raster-dem',
    tiles: [RELIEF.tiles],
    encoding: 'terrarium',
    tileSize: 512,
    maxzoom: RELIEF.maxzoom,
    attribution: RELIEF.attribution,
  })
  map.addLayer(
    {
      id: 'relief',
      type: 'hillshade',
      source: RELIEF_SOURCE,
      paint: {
        'hillshade-exaggeration': 0.6,
        'hillshade-shadow-color': '#10180f',
        'hillshade-highlight-color': '#fff3d9',
        'hillshade-accent-color': '#2a2f1e',
      },
    },
    belowLines,
  )

  map.addLayer(
    {
      id: LAYER_IDS.heat,
      type: 'fill',
      source: SOURCE_IDS.heat,
      paint: {
        'fill-antialias': false, // neighbouring cells share their edges exactly, so no seams show
        'fill-color': ['match', GRID_LEVEL, 0, TONE.low, 1, TONE.moderate, 2, TONE.high, 3, TONE.severe, 4, TONE.noTravel, TONE.noData],
        'fill-opacity': [
          'match', GRID_LEVEL,
          0, GRID_OPACITY[0], 1, GRID_OPACITY[1], 2, GRID_OPACITY[2], 3, GRID_OPACITY[3], 4, GRID_OPACITY[4],
          UNKNOWN_LEVEL, GRID_OPACITY.noData,
          0,
        ],
      },
    },
    belowLines,
  )
  map.addLayer(
    {
      id: LAYER_IDS.heatNoData,
      type: 'fill',
      source: SOURCE_IDS.heat,
      paint: {
        'fill-antialias': false,
        'fill-pattern': STRIPES,
        'fill-opacity': ['case', ['==', GRID_LEVEL, UNKNOWN_LEVEL], 1, 0], // a pattern can't read feature-state; opacity can
      },
    },
    belowLines,
  )

  // Under the routes and labels, which draw over the towers, so a storm never hides the road through it.
  // A tower is a clear shaft with a solid cap: the cap carries the level, the shaft lets the map through.
  const tall = (property: 'base' | 'height'): ExpressionSpecification => [
    'interpolate', ['exponential', 0.5], ['zoom'],
    TOWER_CAP_ZOOM, ['get', property], // to scale with the squares until they are large on the screen,
    TOWER_CAP_ZOOM + 8, ['/', ['get', property], 256], // then no taller
  ]
  for (const part of ['shaft', 'cap'] as const) {
    map.addLayer(
      {
        id: part === 'cap' ? 'towers' : 'tower-shafts',
        type: 'fill-extrusion',
        source: SOURCE_IDS.towers,
        filter: ['==', ['get', 'part'], part],
        layout: { visibility: 'none' },
        paint: {
          'fill-extrusion-color': ['match', LEVEL_PROP, 1, TONE.moderate, 2, TONE.high, 3, TONE.severe, 4, TONE.noTravel, TONE.low],
          'fill-extrusion-base': tall('base'),
          'fill-extrusion-height': tall('height'),
          'fill-extrusion-opacity': part === 'cap' ? 0.96 : 0.42,
        },
      },
      belowLabels,
    )
  }

  const rankOrder: ExpressionSpecification = ['-', 0, ['get', 'rank']]
  map.addLayer(
    {
      id: 'route-casing',
      type: 'line',
      source: SOURCE_IDS.routes,
      layout: { ...ROUNDED, 'line-sort-key': rankOrder },
      paint: { 'line-color': TONE.casing, 'line-width': byZoom(3, 4, 6, 5.5, 9, 7, 12, 9) },
    },
    belowLabels,
  )
  map.addLayer(
    {
      id: 'route-line',
      type: 'line',
      source: SOURCE_IDS.routes,
      layout: { ...ROUNDED, 'line-sort-key': rankOrder },
      paint: { 'line-color': ['case', flag('dim'), TONE.dim, TONE.line], 'line-width': byZoom(3, 2, 6, 3, 9, 4, 12, 5) },
    },
    belowLabels,
  )
  map.addLayer(
    {
      id: 'route-glow',
      type: 'line',
      source: SOURCE_IDS.routes,
      layout: ROUNDED,
      paint: {
        'line-color': TONE.glow,
        'line-width': byZoom(3, 16, 6, 24, 9, 34, 12, 44),
        'line-blur': byZoom(3, 12, 6, 18, 9, 26, 12, 34),
        'line-opacity': ['case', flag('spot'), 0.5, 0],
      },
    },
    belowLabels,
  )
  // Sort keys can't read feature-state, so the spotlighted route is drawn again by its own pair of layers.
  map.addLayer(
    {
      id: 'route-spot-casing',
      type: 'line',
      source: SOURCE_IDS.routes,
      layout: ROUNDED,
      paint: {
        'line-color': TONE.casing,
        'line-width': byZoom(3, 7, 6, 9, 9, 12, 12, 14),
        'line-opacity': ['case', flag('spot'), 1, 0],
      },
    },
    belowLabels,
  )
  map.addLayer(
    {
      id: 'route-spot-line',
      type: 'line',
      source: SOURCE_IDS.routes,
      layout: ROUNDED,
      paint: {
        'line-color': TONE.white,
        'line-width': byZoom(3, 3.5, 6, 5, 9, 7, 12, 9),
        'line-opacity': ['case', flag('spot'), 1, 0],
      },
    },
    belowLabels,
  )
  // Letters along stretches no other route shares, below the basemap's labels so they give way to them.
  map.addLayer(
    {
      id: 'route-letters',
      type: 'symbol',
      source: SOURCE_IDS.solo,
      minzoom: 7,
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 360,
        'text-field': ['get', 'rid'],
        'text-font': ['Noto Sans Bold'],
        'text-size': byZoom(7, 13, 12, 16),
        'text-rotation-alignment': 'map',
        'text-keep-upright': true,
        'text-offset': [0, -1.3], // beside the line, so dots never cover it
        'text-padding': 0,
      },
      paint: {
        'text-color': ['case', flag('spot'), TONE.white, flag('dim'), TONE.dimText, TONE.line],
        'text-halo-color': TONE.casing,
        'text-halo-width': 2,
        'text-halo-blur': 0.5,
      },
    },
    belowLabels,
  )

  // Above the basemap's labels:
  map.addLayer({
    id: LAYER_IDS.checkpoints,
    type: 'circle',
    source: SOURCE_IDS.checkpoints,
    layout: { 'circle-sort-key': DOT_ORDER },
    paint: { 'circle-pitch-scale': 'viewport', ...dotStyle(FALLBACK_ZOOMS), 'circle-opacity': ['case', flag('dim'), 0.25, 1], 'circle-stroke-opacity': ['case', flag('dim'), 0.25, 1] },
  })
  map.addLayer({
    id: LAYER_IDS.checkpointsSpot,
    type: 'circle',
    source: SOURCE_IDS.checkpoints,
    layout: { 'circle-sort-key': DOT_ORDER },
    paint: { 'circle-pitch-scale': 'viewport', ...dotStyle(FALLBACK_ZOOMS), 'circle-opacity': ['case', flag('spot'), 1, 0], 'circle-stroke-opacity': ['case', flag('spot'), 1, 0] },
  })
  // Clear marks along the routes and on the dots: towns' names step aside for them.
  for (const [id, source, size] of [['road-room', SOURCE_IDS.routes, 1], ['dot-room', SOURCE_IDS.checkpoints, 2]] as const) {
    map.addLayer({
      id,
      type: 'symbol',
      source,
      layout: {
        'icon-image': ROOM,
        'icon-size': size,
        'icon-padding': 0,
        'icon-allow-overlap': true,
        ...(source === SOURCE_IDS.routes && { 'symbol-placement': 'line', 'symbol-spacing': 24, 'icon-rotation-alignment': 'viewport' }),
      },
    })
  }
  // A ring round the dot whose details are open.
  map.addLayer({
    id: LAYER_IDS.selected,
    type: 'circle',
    source: SOURCE_IDS.checkpoints,
    paint: {
      'circle-radius': ringSize(FALLBACK_ZOOMS),
      'circle-color': 'rgba(0,0,0,0)',
      'circle-stroke-color': TONE.white,
      'circle-stroke-width': 2.5,
      'circle-stroke-opacity': ['case', flag('selected'), 1, 0],
    },
  })
  map.addLayer({
    id: LAYER_IDS.noDataMark,
    type: 'symbol',
    source: SOURCE_IDS.checkpoints,
    minzoom: FALLBACK_ZOOMS.zB,
    filter: ['==', LEVEL_PROP, -1],
    layout: {
      'text-field': '?',
      'text-font': ['Noto Sans Bold'],
      'text-size': unknownMarkSize(FALLBACK_ZOOMS),
      'text-allow-overlap': true,
      'text-ignore-placement': true,
    },
    paint: { 'text-color': TONE.ink, 'text-opacity': ['case', flag('dim'), 0.25, 1] },
  })
  map.addLayer({
    id: 'endpoint-rings',
    type: 'circle',
    source: SOURCE_IDS.ends,
    paint: {
      'circle-radius': byZoom(3, 6, 8, 8, 12, 10),
      'circle-color': 'rgba(0,0,0,0)', // hollow, so the first and last dots show inside
      'circle-stroke-width': 2.5,
      'circle-stroke-color': TONE.white,
    },
  })
  const side: ExpressionSpecification = ['get', 'side']
  const offset = BADGE_LETTER_SHIFT
  map.addLayer({
    id: 'route-plates',
    type: 'symbol',
    source: SOURCE_IDS.plates,
    layout: {
      'icon-image': ['concat', 'plate-', ['case', IS_RECOMMENDED, 'rec', 'alt'], '-', side],
      'icon-anchor': ['match', side, 'n', 'bottom', 's', 'top', 'e', 'left', 'right'],
      'icon-allow-overlap': true,
      'text-field': ['get', 'rid'],
      'text-font': ['Noto Sans Bold'],
      'text-size': BADGE.textSize,
      'text-anchor': 'center',
      'text-offset': [
        'match',
        side,
        'n', ['literal', [0, -offset]],
        's', ['literal', [0, offset]],
        'e', ['literal', [offset, 0]],
        ['literal', [-offset, 0]],
      ],
      'text-allow-overlap': true,
      'symbol-sort-key': ['case', IS_RECOMMENDED, 1, 0], // with overlap allowed, a higher key draws on top
    },
    paint: {
      'text-color': ['case', IS_RECOMMENDED, TONE.white, TONE.ink2],
      'icon-opacity': ['case', flag('dim'), 0.45, 1],
      'text-opacity': ['case', flag('dim'), 0.45, 1],
    },
  })
  // Each route's truck where it is at the slider's hour, seen from above and turned to the road, with the
  // route's letter on its roof: grey, and the spotlighted route's drawn again in ink on top, as the route
  // lines are.
  for (const colour of ['other', 'ink'] as const) {
    map.addLayer({
      id: colour === 'ink' ? 'trucks-spot' : 'trucks',
      type: 'symbol',
      source: SOURCE_IDS.trucks,
      layout: {
        'icon-image': truckSprite(colour),
        'icon-rotate': ['number', ['get', 'rotate'], 0],
        'icon-rotation-alignment': 'map', // turned with the road, centred on it
        'icon-size': byZoom(3, 0.85, 8, 1, 12, 1.15),
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'symbol-sort-key': ['-', 0, ['get', 'rank']], // with overlap allowed, a higher key draws on top
      },
      paint: { 'icon-opacity': colour === 'ink' ? ['case', flag('spot'), 1, 0] : ['case', flag('dim'), 0.45, 1] },
    })
  }
  addTruckBodies(map)
}

/** The 3D view's trucks, on top of everything. */
function addTruckBodies(map: MapLibreMap): void {
  const part: ExpressionSpecification = ['get', 'part']
  map.addLayer({
    id: 'truck-beams',
    type: 'fill',
    source: SOURCE_IDS.bodies,
    filter: ['==', part, 'beam'],
    layout: { visibility: 'none' },
    paint: { 'fill-color': TONE.beam, 'fill-opacity': 0.17, 'fill-antialias': false },
  })
  map.addLayer({
    id: 'truck-shadows',
    type: 'fill',
    source: SOURCE_IDS.bodies,
    filter: ['==', part, 'shadow'],
    layout: { visibility: 'none' },
    paint: { 'fill-color': TONE.casing, 'fill-opacity': 0.5, 'fill-translate': [3, 3] },
  })
  map.addLayer({
    id: 'truck-bodies',
    type: 'fill-extrusion',
    source: SOURCE_IDS.bodies,
    filter: ['!', ['in', part, ['literal', ['shadow', 'beam', 'letter']]]],
    layout: { visibility: 'none' },
    paint: {
      'fill-extrusion-color': [
        'match', part,
        'trailer', ['case', flag('spot'), TONE.white, TONE.trailer],
        'cab', ['case', flag('spot'), TONE.sign, TONE.other],
        'stripe', ['case', flag('spot'), TONE.sign, TONE.other],
        'glass', TONE.glass,
        'lamp', TONE.beam,
        'tail', TONE.severe,
        TONE.ink,
      ],
      'fill-extrusion-base': ['get', 'base'],
      'fill-extrusion-height': ['get', 'top'],
    },
  })
  map.addLayer({
    id: 'truck-letters',
    type: 'symbol',
    source: SOURCE_IDS.bodies,
    filter: ['==', part, 'letter'],
    layout: {
      visibility: 'none',
      'text-field': ['get', 'rid'],
      'text-font': ['Noto Sans Bold'],
      'text-size': 13,
      'text-offset': [0, -1],
      'text-allow-overlap': true,
      'text-ignore-placement': true,
    },
    paint: { 'text-color': TONE.ink, 'text-halo-color': TONE.white, 'text-halo-width': 1.5 },
  })
  // Last, so a truck parked at either end doesn't hide its name.
  map.addLayer({
    id: 'endpoint-labels',
    type: 'symbol',
    source: SOURCE_IDS.ends,
    layout: {
      'text-field': ['get', 'name'],
      'text-font': ['Noto Sans Bold'],
      'text-size': 12,
      'text-variable-anchor': ['top', 'bottom', 'left', 'right'], // centred first, so a map's edge is less likely to cut it
      'text-radial-offset': 1.1,
      'text-justify': 'auto',
      'text-max-width': 12,
      'text-padding': 4,
      'text-allow-overlap': true, // the trip's two ends always have their names
    },
    paint: { 'text-color': TONE.white, 'text-halo-color': TONE.casing, 'text-halo-width': 2, 'text-halo-blur': 0.5 },
  })
  separateBodies(map)
}

/** The trucks stand inside the towers of the weather they drive through. This layer draws nothing: it
 * empties the depth buffer after the towers, so the trucks show through them, as the routes do. MapLibre
 * leaves it out when it rebuilds a lost style, so call this again then. */
export function separateBodies(map: MapLibreMap): void {
  if (map.getLayer(UNDER_BODIES)) return
  const layer: CustomLayerInterface = {
    id: UNDER_BODIES,
    type: 'custom',
    renderingMode: '3d',
    render(gl) {
      gl.depthMask(true)
      gl.clearDepth(1)
      gl.clear(gl.DEPTH_BUFFER_BIT)
    },
  }
  map.addLayer(layer, 'truck-beams')
}

/** Draw the 3D view's layers, or the flat map's. */
export function showTilted(map: MapLibreMap, tilted: boolean): void {
  for (const id of TILTED_LAYERS) map.setLayoutProperty(id, 'visibility', tilted ? 'visible' : 'none')
  for (const id of FLAT_LAYERS) map.setLayoutProperty(id, 'visibility', tilted ? 'none' : 'visible')
}

const PLACE_LAYERS = ['label_city', 'label_city_capital', 'label_town', 'label_village']

/** Leave the trip's two ends to their own labels: "Denver, CO" makes the base map's "Denver" one too many. */
export function hideBaseNames(map: MapLibreMap, places: string[]): void {
  const names = places.map(place => place.split(',')[0])
  for (const id of PLACE_LAYERS) {
    const own = BASEMAP.layers.find(layer => layer.id === id)
    if (!own || !('filter' in own) || !own.filter) continue
    const other = ['!', ['in', ['coalesce', ['get', 'name_en'], ['get', 'name']], ['literal', names]]]
    map.setFilter(id, ['all', own.filter, other] as unknown as FilterSpecification)
  }
}

/** Dot size and ring width for a plan's checkpoint spacing (see dotZoomRange). */
export function dotStyle({ zA, zB }: DotZoomRange): {
  'circle-color': DataDrivenPropertyValueSpecification<string>
  'circle-radius': DataDrivenPropertyValueSpecification<number>
  'circle-stroke-width': DataDrivenPropertyValueSpecification<number>
  'circle-stroke-color': DataDrivenPropertyValueSpecification<string>
} {
  return {
    'circle-color': ['match', LEVEL_PROP, 0, TONE.low, 1, TONE.moderate, 2, TONE.high, 3, TONE.severe, 4, TONE.noTravel, TONE.noData],
    'circle-radius': dotSize({ zA, zB }, 0),
    'circle-stroke-width': [
      'interpolate', ['linear'], ['zoom'],
      zA - 1, ['match', LEVEL_PROP, 0, 0.4, -1, 1.25, 3, 1.25, 4, 1.25, 1],
      zA, ['match', LEVEL_PROP, 0, 0.75, -1, 1.25, 3, 1.25, 4, 1.25, 1],
      zB, ['match', LEVEL_PROP, 0, 1, -1, 2, 3, 2, 4, 2, 1.5],
    ],
    // Low is pale, so it gets a thin dark ring instead of the white one the others wear.
    'circle-stroke-color': ['match', LEVEL_PROP, 0, 'rgba(20,25,28,0.7)', -1, TONE.noDataEdge, TONE.white],
  }
}

const LEVEL_SCALE: ExpressionSpecification = [
  'match', LEVEL_PROP,
  0, LEVEL_SCALE_PX[0], 1, LEVEL_SCALE_PX[1], 2, LEVEL_SCALE_PX[2], 3, LEVEL_SCALE_PX[3], 4, LEVEL_SCALE_PX[4],
  LEVEL_SCALE_PX.noData,
]

/** A dot's radius by zoom and level, plus `extra` px (for the ring around a selected dot). Below zA dots
 *  keep their small size, except Low ones: they go on shrinking with the gaps for one more zoom level, or
 *  zoomed out they would merge into a pale band hiding which route is the recommended one. */
function dotSize({ zA, zB }: DotZoomRange, extra: number): ExpressionSpecification {
  const at = (px: number | ExpressionSpecification): ExpressionSpecification => ['+', ['*', px, LEVEL_SCALE], extra]
  const lowIsSmaller: ExpressionSpecification = ['match', LEVEL_PROP, 0, DOT_SIZE.small / 2, DOT_SIZE.small]
  return [
    'interpolate', ['exponential', 2], ['zoom'],
    zA - 1, at(lowIsSmaller),
    zA, at(DOT_SIZE.small),
    zB, at(DOT_SIZE.full),
    zB + 4, at(DOT_SIZE.close),
  ]
}

function ringSize(zooms: DotZoomRange): ExpressionSpecification {
  return dotSize(zooms, 4)
}

export function unknownMarkSize({ zB }: DotZoomRange): ExpressionSpecification {
  return byZoom(zB, 8, zB + 4, 10)
}

/** Resize the dots for a new plan's checkpoint spacing. */
export function setDotZooms(map: MapLibreMap, zooms: DotZoomRange): void {
  const paint = dotStyle(zooms)
  for (const layer of [LAYER_IDS.checkpoints, LAYER_IDS.checkpointsSpot]) {
    map.setPaintProperty(layer, 'circle-radius', paint['circle-radius'])
    map.setPaintProperty(layer, 'circle-stroke-width', paint['circle-stroke-width'])
  }
  map.setPaintProperty(LAYER_IDS.selected, 'circle-radius', ringSize(zooms))
  map.setLayerZoomRange(LAYER_IDS.noDataMark, zooms.zB, 24)
  map.setLayoutProperty(LAYER_IDS.noDataMark, 'text-size', unknownMarkSize(zooms))
}
