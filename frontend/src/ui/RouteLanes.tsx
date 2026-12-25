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

