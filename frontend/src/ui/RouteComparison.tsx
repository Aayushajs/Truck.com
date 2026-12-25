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

/** The ranking as a table read from the top: the first row where the best two routes differ decided it. */
export const RouteComparison = memo(function RouteComparison({ plan, why }: { plan: TripPlan; why: RankReason | null }) {
  const routes = [...plan.routes].sort((a, b) => a.rank - b.rank)
  const decided = why?.column ?? null
  const several = routes.length > 1
  const missing = (route: RouteOption, key: string) => route.summary.average_risk === null && ['no_travel', 'severe', 'high', 'average_risk', 'moderate'].includes(key)

  const cells = ({ key, value }: Metric, level?: number) =>
    routes.map(route => {
      const text = missing(route, key) ? 'No data' : value(route)
      const risky = level !== undefined && !missing(route, key) && text !== '0'
      return (
        <td key={route.id} className={risky ? `is-level-${level}` : text === '0' || text === 'No data' ? 'is-quiet' : undefined}>
          {text}
        </td>
      )
    })

  return (
    <section className="block" aria-labelledby="compare-heading">
      <h2 id="compare-heading">{several ? 'Why this order' : `Route ${routes[0].id} in numbers`}</h2>
      {several && (
        <p className="caption">
          Compared from the top row down.
          {decided && ` The marked row put Route ${routes[0].id} ahead of Route ${routes[1].id}.`}
        </p>
      )}
      <table className="compare">
        <thead>
          <tr>
            <td />
            {routes.map(route => (
              <th key={route.id} scope="col">
                <span className="visually-hidden">Route {route.id}</span>
                <RouteBadge letter={route.id} recommended={route.id === plan.recommendation.route_id && !route.summary.unsafe} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {RANKING.map(measure => (
            <tr key={measure.key} className={decided === measure.key ? 'is-decided' : undefined}>
              <th scope="row">
                {measure.label}
                {decided === measure.key && <span className="visually-hidden"> (decided the ranking)</span>}
              </th>
              {cells(measure, measure.level)}
            </tr>
          ))}
        </tbody>
        <tbody className="compare-other">
          <tr>
            <th scope="rowgroup" colSpan={routes.length + 1}>
              {several ? 'Not used to rank' : 'Also'}
            </th>
          </tr>
          {OTHER.map(measure => (
            <tr key={measure.key}>
              <th scope="row">{measure.label}</th>
              {cells(measure)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="footnote">
        Average risk is weighted by miles, from 0 (Low) to 4 (No Travel). Arrival times assume non-stop driving with the truck
        limited to 68 mph.
      </p>
    </section>
  )
})
