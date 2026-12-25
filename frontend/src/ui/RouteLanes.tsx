import type { KeyboardEvent } from 'react'
import type { RiskLevel, TripPlan, RouteOption } from '../services/contracts'
import type { CheckpointRequests } from '../core/checkpointRequests'
import { NO_FORECAST, LEVEL_LABELS, showDuration, showRiskMiles, showMiles } from '../core/display'
import type { HourSignal } from '../core/hourSignal'
import { hourTicks, longestDrive } from '../core/ribbon'
import { formatClock, showDayTime } from '../core/clock'
import { RouteStrip } from './RouteStrip'
import { RouteBadge, RiskDot } from './glyphs'

const MS_PER_HOUR = 3_600_000

export type LaneFocus = 'hover' | 'focus'

interface Props {
  plan: TripPlan
  spotlight: string // the route drawn strongest on the map
  pinned: string | null
  hour: HourSignal | null // the forecast slider's hour; null when the plan has no slider
  requests: CheckpointRequests
  onPoint: (pointer: LaneFocus, route: string | null) => void
  onPin: (route: string | null) => void
}

