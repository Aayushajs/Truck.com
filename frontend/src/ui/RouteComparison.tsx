import { memo } from 'react'
import type { TripPlan, RouteOption } from '../services/contracts'
import { showAverageRisk, showTableMiles, showDuration, showMiles } from '../core/display'
import type { RankColumn, RankReason } from '../core/rankReason'
import { RouteBadge } from './glyphs'

interface Metric {
  key: string
  label: string
  value: (route: RouteOption) => string
}

/** The measures that rank the routes, in ranking order (README "Assumptions" 10). */
const RANKING: (Metric & { key: RankColumn; level?: 2 | 3 | 4 })[] = [
  { key: 'no_travel', label: 'No Travel miles', level: 4, value: r => showTableMiles(r.summary.miles_by_level.no_travel) },
  { key: 'severe', label: 'Severe miles', level: 3, value: r => showTableMiles(r.summary.miles_by_level.severe) },
  { key: 'high', label: 'High miles', level: 2, value: r => showTableMiles(r.summary.miles_by_level.high) },
  { key: 'average_risk', label: 'Average risk', value: r => (r.summary.average_risk === null ? '' : showAverageRisk(r.summary.average_risk)) },
  { key: 'drive', label: 'Drive time', value: r => showDuration(r.travel_time_s) },
]

const OTHER: Metric[] = [
  { key: 'moderate', label: 'Moderate miles', value: r => showTableMiles(r.summary.miles_by_level.moderate) },
  { key: 'no_data', label: 'No data miles', value: r => showTableMiles(r.summary.miles_by_level.no_data) },
  { key: 'distance', label: 'Distance', value: r => showMiles(r.distance_miles) },
  { key: 'checkpoints', label: 'Checkpoints', value: r => String(r.checkpoints.length) },
]

