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

/** Why first ranks above second: the first measure, in ranking order, on which they differ. */
function decidingColumn(first: Forecasted, second: RouteOption): RankReason {
  if (!isForecasted(second)) return { text: 'The only route with forecast data.', column: null }
  const a = first.summary
  const b = second.summary
  const other = `Route ${second.id}`
  for (const [column, name] of MILEAGE_COLUMNS) {
    const mine = a.miles_by_level[column]
    const theirs = b.miles_by_level[column]
    if (mine !== theirs) {
      const text = `Fewest ${name} miles: ${showRiskMiles(mine)} mi, against ${showRiskMiles(theirs)} mi on ${other}.`
      return { text, column }
    }
  }
  if (a.average_risk !== b.average_risk) {
    const [mine, theirs] = [showAverageRisk(a.average_risk), showAverageRisk(b.average_risk)]
    return { text: `Lowest average risk: ${mine}, against ${theirs} on ${other}.`, column: 'average_risk' }
  }
  if (second.travel_time_s > first.travel_time_s) {
    const minutes = displayedMinutes(second) - displayedMinutes(first)
    const by = minutes === 0 ? 'under a minute' : showDuration(minutes * SECONDS_PER_MINUTE)
    const text = `Ties with ${other} on No Travel, Severe and High miles and average risk, and is ${by} faster.`
    return { text, column: 'drive' }
  }
  return { text: `Ties with ${other} on every measure; listed first by route letter.`, column: null }
}

/** " Route C is 18 min faster." when another route shows a shorter drive, otherwise ''. */
function speedCost(first: RouteOption, others: RouteOption[]): string {
  // others are in rank order, so a tie on time goes to the better-ranked route
  const fastest = others.reduce((best, route) => (route.travel_time_s < best.travel_time_s ? route : best))
  const minutes = displayedMinutes(first) - displayedMinutes(fastest)
  return minutes < 1 ? '' : ` Route ${fastest.id} is ${showDuration(minutes * SECONDS_PER_MINUTE)} faster${fastest === others[0] ? '' : price(first, fastest)}.`
}

/** What the faster route costs, when the sentence hasn't compared it yet: its miles at the worst level it has more of, ", with 75.0 mi Severe". */
function price(first: RouteOption, fastest: RouteOption): string {
  const [mine, theirs] = [first.summary.miles_by_level, fastest.summary.miles_by_level]
  const worse = MILEAGE_COLUMNS.find(([column]) => theirs[column] !== mine[column])
  if (!worse || theirs[worse[0]] < mine[worse[0]]) return ''
  return `, with ${showRiskMiles(theirs[worse[0]])} mi ${worse[1]}`
}

/** A drive time in whole minutes, as the page shows it, so a difference in a sentence matches the
 *  difference between the two times on screen (each is rounded on its own). */
function displayedMinutes(route: RouteOption): number {
  return Math.round(route.travel_time_s / SECONDS_PER_MINUTE)
}

/** The server's ranking key (backend/weather_routing/risk/recommendation.py), on the rounded values the JSON carries. */
function sortKey(route: RouteOption): (number | string)[] {
  const { miles_by_level: miles, average_risk: risk } = route.summary
  const unknownRisk = risk === null ? 1 : 0
  return [unknownRisk, miles.no_travel, miles.severe, miles.high, risk ?? Infinity, route.travel_time_s, route.id]
}

/** As Python compares tuples: the first element that differs decides. */
function compareSortKeys(a: (number | string)[], b: (number | string)[]): number {
  const i = a.findIndex((value, j) => value !== b[j])
  return i === -1 ? 0 : a[i] < b[i] ? -1 : 1
}

function isForecasted(route: RouteOption): route is Forecasted {
  return route.summary.average_risk !== null
}
