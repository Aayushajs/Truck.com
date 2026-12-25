/** TripMap with MapLibre's real Popup and event dispatch; only the WebGL map is faked (jsdom has no
 * WebGL). The fake projects lon/lat linearly and answers queryRenderedFeatures from the data set on it. */

import { act, fireEvent, render, screen } from '@testing-library/react'
import type { CameraOptions } from 'maplibre-gl'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RiskLevel, TripPlan } from '../services/contracts'
import { type CheckpointRequests, createCheckpointRequests } from '../core/checkpointRequests'
import { type HourSignal, makeHourSignal } from '../core/hourSignal'
import { showDayTime } from '../core/clock'
import { CALM_MOTION_QUERY } from '../core/useMediaMatch'
import { makeCheckpoint, makeGrid, makePlan, makeRoute } from '../testing/samples'
import { FLAT, RIDE, TILT } from './depth'
import { GRID_ID_SPAN } from './riskGrid'
import { BASEMAP } from './palette'
import { TripMap } from './TripMap'
import { truckWhere, truckPath } from './truckMotion'

