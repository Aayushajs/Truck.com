import { memo, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import {
  GPUInitializationError,
  MapLibreMap,
  NavigationControl,
  Popup,
  setWorkerUrl,
  type GeoJSONSource,
  type CameraOptions,
  type LngLatBoundsLike,
  type PointLike,
} from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { RiskLevel, TripPlan } from '../services/contracts'
import type { CheckpointRequest, CheckpointRequests } from '../core/checkpointRequests'
import type { HourSignal } from '../core/hourSignal'
import { MapLoader } from '../ui/MapLoader'
import { passing } from '../core/outlook'
import { wantsCalmMotion } from '../core/useMediaMatch'
import { fitTilted } from './camera'
import { FLAT, RIDE, TILT, type Towers, growTowers, towerFeatures, towersAt, truckBodies } from './depth'
import { type TripFeatures, checkpointKey, checkpointFrom, tripFeatures } from './features'
import { GRID_ID_SPAN, hasHourControl, gridCells, gridUpdates } from './riskGrid'
import { cardNudge, cardSide, listMaxHeight, clearArea } from './framing'
import { LAYER_IDS, RELIEF_SOURCE, SOURCE_IDS, addTripLayers, setDotZooms, hideBaseNames, separateBodies, showTilted } from './styleLayers'
import { BASEMAP, CONTIGUOUS_US } from './palette'
import { buildCheckpointCard, buildCheckpointTooltip } from './callouts'
import { FitControl, ViewControl } from './ViewControl'
import { WeatherVeil, weatherAt } from './weatherVeil'
import { applyDaylight, sunAt } from './daylight'
import { type TruckPath, easeToward, truckWhere, truckPoints, truckPath } from './truckMotion'

setWorkerUrl(workerUrl) // MapLibre 6 needs its worker's URL when bundled

const CREDITS = [
  '<a href="https://www.tomtom.com/" target="_blank" rel="noopener">Routing © TomTom</a>',
  '<a href="https://open-meteo.com/" target="_blank" rel="noopener">Weather data by Open-Meteo.com</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>)',
]
const WEBGL_MISSING = "This browser can't draw the map (WebGL 2 is off or unavailable). The route comparison still works."
const BASEMAP_MISSING = "The base map didn't load. Check your connection and reload the page. The route comparison still works."
const NO_FEATURES: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
// Not the heat: each plan's cells have their own ids, and every one is coloured when the plan is shown.
const TRIP_SOURCES = [SOURCE_IDS.routes, SOURCE_IDS.solo, SOURCE_IDS.plates, SOURCE_IDS.checkpoints, SOURCE_IDS.ends, SOURCE_IDS.trucks, SOURCE_IDS.bodies]

export interface Insets {
  top: number
  bottom: number
  left: number
  right: number
}

interface Props {
  plan: TripPlan | null
  spotlight: string | null // a route letter pointed at or pinned on the board; null shows the default
  stacked: boolean // the phone layout: the page scrolls, so the map needs two fingers to move
  hour: HourSignal // the heatmap slider's hour, applied to the heat cells as it moves
  requests?: CheckpointRequests // checkpoints to open, asked for outside the map (the strips and the table)
  riding?: boolean // the camera follows the lit route's truck
  onRide?: (riding: boolean) => void // the user took the camera back, or the view ends the ride
  padding: () => Insets // room to leave around fitted routes
}

