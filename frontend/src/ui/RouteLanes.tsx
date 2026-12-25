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

/** The routes, best first, each a strip on one shared clock; pointing at one spotlights it on the map. */
export function RouteLanes({ plan, spotlight, pinned, hour, requests, onPoint, onPin }: Props) {
  const routes = [...plan.routes].sort((a, b) => a.rank - b.rank)
  const forecastCount = plan.routes.filter(r => r.summary.average_risk !== null).length
  const span = longestDrive(routes)
  const releaseOnEscape = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && pinned !== null) {
      event.stopPropagation()
      onPin(null)
    }
  }

  return (
    <section className="block lanes" aria-labelledby="lanes-heading">
      <h2 id="lanes-heading">{routes.length === 1 ? 'The route' : `${routes.length} routes, ${forecastCount === 0 ? 'fastest' : 'best'} first`}</h2>
      <p className="caption">
        Each strip is the drive from start to arrival. It rises where the truck meets worse weather.
      </p>
      <ul
        className="lane-list"
        role="list"
        onKeyDown={releaseOnEscape}
        // A hover ends when the mouse leaves the list, not a lane: between two lanes it crosses a gap that
        // belongs to neither, and letting go of the spotlight there would make the map flicker.
        onPointerLeave={event => {
          if (event.pointerType === 'mouse') onPoint('hover', null)
        }}
      >
        {routes.map(route => (
          <li
            key={route.id}
            className={`lane${route.id === spotlight ? ' is-spot' : ''}${route.id === pinned ? ' is-pinned' : ''}`}
            // Only a resting mouse and keyboard focus spotlight a lane. A tap leaves a sticky hover,
            // and Chrome focuses a clicked button, so either would stop a second click from unpinning.
            onPointerEnter={event => {
              if (event.pointerType === 'mouse') onPoint('hover', route.id)
            }}
          >
            <button
              type="button"
              className="lane-button"
              aria-pressed={pinned === route.id}
              onFocus={event => {
                if (event.currentTarget.matches(':focus-visible')) onPoint('focus', route.id)
              }}
              onBlur={() => onPoint('focus', null)}
              onClick={() => onPin(pinned === route.id ? null : route.id)}
            >
              <LaneHead route={route} recommended={route.id === plan.recommendation.route_id} routesWithData={forecastCount} />
            </button>
            <RouteStrip
              route={route}
              departure={plan.departure}
              span={span}
              hour={hour}
              onOpen={index => {
                onPin(route.id)
                requests.ask({ route: plan.routes.indexOf(route), index, from: null })
              }}
            />
          </li>
        ))}
      </ul>
      <Clock departure={plan.departure} span={span} />
    </section>
  )
}

/** The plate, the route's standing, its times, and the risk it meets in words. */
function LaneHead({ route, recommended, routesWithData }: { route: RouteOption; recommended: boolean; routesWithData: number }) {
  const { average_risk: average, unsafe } = route.summary
  const standing = !recommended
    ? null
    : unsafe
      ? routesWithData >= 2 && 'Least bad'
      : average !== null && 'Recommended' // with no data, the sign says "Fastest route"
  return (
    <>
      <RouteBadge letter={route.id} recommended={recommended && !unsafe} />
      <span className="lane-main">
        <span className="visually-hidden">Route {route.id}. </span>
        Arrives {showDayTime(route.arrival)}
        <span className="visually-hidden">, </span>
      </span>
      <span className="lane-drive">
        {showDuration(route.travel_time_s)}
        <span className="visually-hidden">, </span>
      </span>
      <span className="lane-risk">
        {standing && (
          <span className={`standing${unsafe ? ' standing-least' : ''}`}>
            {standing}
            <span className="visually-hidden">, </span>
          </span>
        )}
        {unsafe && (
          <span className="standing standing-unsafe">
            Unsafe<span className="visually-hidden">, </span>
          </span>
        )}
        <RiskMiles route={route} />
      </span>
      <span className="lane-distance">
        <span className="visually-hidden">, </span>
        {showMiles(route.distance_miles)}
      </span>
    </>
  )
}

const HAZARDS = [
  { key: 'no_travel', name: LEVEL_LABELS[4], level: 4 },
  { key: 'severe', name: LEVEL_LABELS[3], level: 3 },
  { key: 'high', name: LEVEL_LABELS[2], level: 2 },
  { key: 'moderate', name: LEVEL_LABELS[1], level: 1 },
  { key: 'no_data', name: NO_FORECAST, level: null },
] as const satisfies readonly { key: string; name: string; level: RiskLevel }[]

/** "25.0 mi High, 12.5 mi Moderate", worst first, or that the risk is Low throughout. */
function RiskMiles({ route }: { route: RouteOption }) {
  const { miles_by_level: miles, average_risk: average } = route.summary
  if (average === null) {
    return (
      <span className="risk-miles">
        <RiskDot level={null} />
        No forecast data
      </span>
    )
  }
  const met = HAZARDS.filter(({ key }) => miles[key] > 0)
  if (met.length === 0) {
    return (
      <span className="risk-miles">
        <RiskDot level={0} />
        Low risk all the way
      </span>
    )
  }
  return met.map(({ key, name, level }, i) => (
    <span key={key} className="risk-miles">
      <RiskDot level={level} />
      {showRiskMiles(miles[key])} mi {name}
      {i < met.length - 1 && <span className="visually-hidden">, </span>}
    </span>
  ))
}

const NEAR_END = 0.88 // of the scale: past this a label stands before its mark
const NARROWEST_PX = 280 // the scale on a small phone
const LETTER_PX = 7.5

/** Whether the last mark's label, which stands before its mark, would run into the one before it. */
function crowded(marks: number[], i: number, start: number, span: number, label: (i: number) => string): boolean {
  if (i === 0 || (marks[i] - start) / span <= NEAR_END) return false
  const between = ((marks[i] - marks[i - 1]) / span) * NARROWEST_PX
  return between < (label(i).length + label(i - 1).length) * LETTER_PX + 8
}

/** The strips' shared scale, in the browser's time zone. A mark names its day when it is the first of that day. */
function Clock({ departure, span }: { departure: string; span: number }) {
  const start = Date.parse(departure)
  const day = (ms: number) => new Date(ms).toDateString()
  const marks = hourTicks(span).map(h => start + h * MS_PER_HOUR)
  const label = (i: number) => formatClock(marks[i], i === 0 || day(marks[i]) !== day(marks[i - 1]))
  return (
    <div className="clock" aria-hidden="true">
      {marks.map((ms, i) => (
        <span key={ms} className={(ms - start) / span > NEAR_END ? 'is-last' : undefined} style={{ left: `${((ms - start) / span) * 100}%` }}>
          {crowded(marks, i, start, span, label) ? null : label(i)}
        </span>
      ))}
    </div>
  )
}
