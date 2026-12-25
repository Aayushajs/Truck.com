import { memo } from 'react'
import type { TripPlan, RouteOption } from '../services/contracts'
import { showDuration, showPounds, showMiles, levelLabel } from '../core/display'
import { causes, hazards, passes, requiredStops } from '../core/outlook'
import { showDateTime, showDayTime } from '../core/clock'
import { type AlertAnswer, FAILED } from '../core/useAlerts'

/** One page for the cab: only printing shows it (styles/print.css). */
export const TripSheet = memo(function TripSheet({ plan, route, alerts }: { plan: TripPlan; route: RouteOption; alerts: AlertAnswer }) {
  const departure = Date.parse(plan.departure)
  const stops = requiredStops(route.travel_time_s * 1000)
  const runs = hazards(route.checkpoints)
  return (
    <section className="trip-sheet" aria-hidden="true">
      <h2>
        {plan.origin.name} to {plan.destination.name}
      </h2>
      <p className="sheet-route">
        Route {route.id}
        {route.recommended && !route.summary.unsafe && ', recommended'}
        {route.summary.unsafe && ', travel not advised'}
        {!route.recommended && `. The planner recommends Route ${plan.recommendation.route_id}`}
      </p>
      <dl>
        <div><dt>Leave</dt><dd>{showDateTime(plan.departure)}</dd></div>
        <div><dt>Arrive, non-stop</dt><dd>{showDateTime(route.arrival)}</dd></div>
        <div><dt>Drive</dt><dd>{showDuration(route.travel_time_s)}, {showMiles(route.distance_miles)}</dd></div>
        <div><dt>Load</dt><dd>{showPounds(plan.load_lb)}</dd></div>
      </dl>
      {plan.recommendation.warnings.map(text => <p key={text} className="sheet-warning">{text}</p>)}
      <h3>Bad weather</h3>
      {runs.length === 0 ? <p>Low risk at every checkpoint.</p> : (
        <ul>
          {runs.map(({ level, from, to, peak }) => (
            <li key={from}>
              {showDayTime(route.checkpoints[from].eta)}, mile {Math.round(route.checkpoints[from].mile)}
              {to > from && ` to ${Math.round(route.checkpoints[to].mile)}`}: <strong>{levelLabel(level)}</strong>. {causes(route.checkpoints[peak])}
            </li>
          ))}
        </ul>
      )}
      <h3>Weather service warnings (US)</h3>
      {alerts === null || alerts === FAILED ? (
        <p>Not checked. See weather.gov before leaving.</p>
      ) : alerts.meets.length === 0 ? (
        <p>None in force where and when the truck passes, when this was printed.</p>
      ) : (
        <ul>
          {alerts.meets.map(alert => (
            <li key={alert.id}>
              <strong>{alert.event}</strong>, from mile {Math.round(route.checkpoints[alert.checkpoint].mile)}
              {Number.isFinite(alert.ends) && `, until ${showDayTime(new Date(alert.ends).toISOString())}`}
            </li>
          ))}
        </ul>
      )}
      {stops.length > 0 && (
        <>
          <h3>Breaks due (US rules, one driver who starts rested)</h3>
          <ul>
            {stops.map(stop => {
              const at = route.checkpoints[Math.max(0, route.checkpoints.findLastIndex(checkpoint => Date.parse(checkpoint.eta) - departure <= stop.driven))]
              return (
                <li key={stop.driven}>
                  {stop.kind === 'rest' ? '10 h off duty' : '30 min break'} by mile {Math.round(at.mile)}, {showDayTime(new Date(passes(at, departure, departure, stops)).toISOString())}
                </li>
              )
            })}
          </ul>
        </>
      )}
      <h3>Checkpoints, non-stop</h3>
      <table>
        <thead>
          <tr><th>Mile</th><th>ETA</th><th>Wind mph</th><th>Rain in/hr</th><th>Snow in/hr</th><th>Risk</th></tr>
        </thead>
        <tbody>
          {route.checkpoints.map(checkpoint => (
            <tr key={checkpoint.mile}>
              <td>{Math.round(checkpoint.mile)}</td>
              <td>{showDayTime(checkpoint.eta)}</td>
              <td>{checkpoint.wind_mph === null ? '-' : Math.round(checkpoint.wind_mph)}</td>
              <td>{checkpoint.rain_in_hr === null ? '-' : Number(checkpoint.rain_in_hr.toFixed(2))}</td>
              <td>{checkpoint.snow_in_hr === null ? '-' : Number(checkpoint.snow_in_hr.toFixed(2))}</td>
              <td>{levelLabel(checkpoint.level)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="sheet-foot">Weather data by Open-Meteo.com, routing by TomTom. Forecasts change: check again before leaving.</p>
    </section>
  )
})
