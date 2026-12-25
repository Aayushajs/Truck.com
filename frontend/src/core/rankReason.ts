import type { RouteOption } from '../services/contracts'
import { showAverageRisk, showDuration, showRiskMiles } from './display'

export type RankColumn = 'no_travel' | 'severe' | 'high' | 'average_risk' | 'drive'

export interface RankReason {
  text: string
  column: RankColumn | null
}

/** A route with forecast data for at least one mile, so with an average risk. */
type Forecasted = RouteOption & { summary: { average_risk: number } }

/** The mile columns, in the order the server compares them. */
const MILEAGE_COLUMNS = [
  ['no_travel', 'No Travel'],
  ['severe', 'Severe'],
  ['high', 'High'],
] as const

const SECONDS_PER_MINUTE = 60

/** The sentence saying why the rank-1 route was picked, and the board column that decided it.
 *  null when there is nothing to say (the rank-1 route has no forecast data) or when the client's
 *  own ordering disagrees with the API's rank (then the UI hides the line and the column mark). */
export function explainRanking(routes: RouteOption[]): RankReason | null {
  const ordered = rankRoutes(routes)
  if (!ordered.every((route, i) => route.rank === i + 1)) return null
  const [first, ...others] = ordered
  if (first === undefined || !isForecasted(first)) return null
  if (others.length === 0) return { text: 'The only route found.', column: null }
  const why = decidingColumn(first, others[0])
  // A faster route is a trade-off only when drive time didn't decide.
  return why.column === 'drive' ? why : { ...why, text: why.text + speedCost(first, others) }
}

/** Routes in the order the server ranks them, recomputed from the JSON values. */
export function rankRoutes(routes: RouteOption[]): RouteOption[] {
  return [...routes].sort((x, y) => compareSortKeys(sortKey(x), sortKey(y)))
}

