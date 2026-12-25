import { memo, useMemo } from 'react'
import type { RiskLevel, TripPlan, RouteOption } from '../services/contracts'
import { LEVEL_LABELS, showRiskMiles, showMiles } from '../core/display'
import { drive, passes, requiredStops, squareReader } from '../core/outlook'
import { showDayTime } from '../core/clock'
import { RiskDot } from './glyphs'

const RISKS = [
  { key: 'no_travel', level: 4 },
  { key: 'severe', level: 3 },
  { key: 'high', level: 2 },
  { key: 'moderate', level: 1 },
] as const satisfies readonly { key: string; level: RiskLevel }[]

/** The breaks a solo driver must take on this route by the US hours-of-service rules, where they fall, and
 * the arrival and weather that go with them. */
export const RestStops = memo(function RestStops({ plan, route, onOpen }: { plan: TripPlan; route: RouteOption; onOpen: (index: number, from: HTMLElement) => void }) {
  const day = useMemo(() => {
    const departure = Date.parse(plan.departure)
    const stops = requiredStops(route.travel_time_s * 1000)
    const read = plan.heatmap.cells.length > 0 && plan.heatmap.hours.length > 0 ? squareReader(plan.heatmap) : () => null
    const result = drive(plan, route, departure, stops, read)
    const placed = stops.map(stop => {
      // The last checkpoint reached before the stop is due: stopping there is never too late.
      const index = Math.max(0, route.checkpoints.findLastIndex(checkpoint => Date.parse(checkpoint.eta) - departure <= stop.driven))
      return { ...stop, index, begins: passes(route.checkpoints[index], departure, departure, stops) }
    })
    return { ...result, stops: placed }
  }, [plan, route])
  const met = RISKS.filter(({ key }) => day.miles[key] >= 0.05)

  return (
    <section className="block" aria-labelledby="rest-heading">
      <h2 id="rest-heading">Breaks and arrival</h2>
      {day.stops.length === 0 ? (
        <p className="caption">Under 8 hours of driving: no break is required, for a driver who starts rested.</p>
      ) : (
        <>
          <p className="caption">US hours-of-service rules for one driver who starts rested. Stop at or before each mile.</p>
          <ol className="stops" role="list">
            {day.stops.map(stop => (
              <li key={stop.driven} className={`stop stop-${stop.kind}`}>
                <button type="button" onClick={event => onOpen(stop.index, event.currentTarget)}>
                  <span className="stop-time">{showDayTime(new Date(stop.begins).toISOString())}</span>
                  <span className="stop-kind">{stop.kind === 'rest' ? '10 h off duty' : '30 min break'}</span>
                  <span className="stop-mile">Mile {Math.round(route.checkpoints[stop.index].mile).toLocaleString('en-US')}</span>
                </button>
              </li>
            ))}
          </ol>
          <p className="stops-arrival">
            <strong>Arrives {showDayTime(new Date(day.arrival).toISOString())}</strong>
            {met.map(({ key, level }) => (
              <span key={key} className="risk-miles">
                <RiskDot level={level} />
                {showRiskMiles(day.miles[key])} mi {LEVEL_LABELS[level]}
              </span>
            ))}
            {met.length === 0 && day.miles.no_data < 0.05 && (
              <span className="risk-miles">
                <RiskDot level={0} />
                Low risk all the way
              </span>
            )}
            {day.miles.no_data >= 0.05 && (
              <span className="risk-miles">
                <RiskDot level={null} />
                No forecast for {showMiles(Math.max(1, day.miles.no_data))}
              </span>
            )}
          </p>
        </>
      )}
    </section>
  )
})
