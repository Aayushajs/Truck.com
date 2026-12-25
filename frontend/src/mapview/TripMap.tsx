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

