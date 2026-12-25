import { memo, useMemo, useState } from 'react'
import type { RiskLevel, TripPlan } from '../services/contracts'
import { LEVEL_LABELS, showRiskMiles, showMiles } from '../core/display'
import { type Drive, bestDeparture, laterDepartures, riskyMiles, safer } from '../core/outlook'
import { showDayTime, speakDayTime } from '../core/clock'
import { RouteBadge, RiskDot } from './glyphs'

const BARS = [
  { key: 'no_travel', level: 4 },
  { key: 'severe', level: 3 },
  { key: 'high', level: 2 },
  { key: 'moderate', level: 1 },
] as const satisfies readonly { key: string; level: RiskLevel }[]

interface Props {
  plan: TripPlan
  busy: boolean
  onLeaveAt: (time: number) => void // plan the trip again for this departure
}

