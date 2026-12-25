import { MoonIcon, PauseIcon, PlayIcon, SunHorizonIcon, SunIcon, TruckIcon } from '@phosphor-icons/react'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { RiskGrid, RouteOption } from '../services/contracts'
import { type Shares, chartScale, concern, corridorOutlook, formatShare } from '../core/corridor'
import { LEVEL_LABELS, NO_FORECAST } from '../core/display'
import type { HourSignal } from '../core/hourSignal'
import { passing } from '../core/outlook'
import { showDayTime, speakDayTime } from '../core/clock'
import { lightAt } from '../mapview/daylight'

const TICK_HOURS = 6 // hours between tick marks
const LABEL_HOURS = 12 // hours between tick labels
export const PLAY_STEP_MS = 400 // an hour of forecast while playing
export const RIDE_STEP_MS = 1_600 // slower while riding along, or the land rushes by

const NAMES = [...LEVEL_LABELS, NO_FORECAST]
const KEYS = ['0', '1', '2', '3', '4', 'none'] // class suffixes, in the order of Shares
const LOW = 0
const LIGHT_ICONS = {
  Day: <SunIcon size={16} weight="fill" aria-hidden />,
  Twilight: <SunHorizonIcon size={16} weight="fill" aria-hidden />,
  Night: <MoonIcon size={16} weight="fill" aria-hidden />,
}

interface Props {
  heatmap: RiskGrid // with at least two hours
  hour: HourSignal
  riding?: boolean // the map's camera rides with the truck
  onRide?: (riding: boolean) => void
  rideEnd?: number // the hour by which that truck has arrived; none: the last
  route?: RouteOption // the one that truck drives
}

