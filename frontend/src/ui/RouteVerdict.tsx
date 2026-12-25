import { WarningDiamondIcon } from '@phosphor-icons/react'
import type { ReactNode, Ref } from 'react'
import type { TripPlan, RouteOption } from '../services/contracts'
import { showDuration, showRiskMiles, showMiles } from '../core/display'
import { showDayTime } from '../core/clock'
import type { RankReason } from '../core/rankReason'

interface Props {
  plan: TripPlan
  why: RankReason | null
  headingRef: Ref<HTMLHeadingElement>
}

type Tone = 'go' | 'stop' | 'unknown'

/** The answer, on a highway guide sign: which route to take, or that travel is not advised. Why it was
 * picked, and the server's warnings, stand under the sign. */
export function RouteVerdict({ plan, why, headingRef }: Props) {
  const route = plan.routes.find(r => r.id === plan.recommendation.route_id) ?? plan.routes[0]
  const forecastCount = plan.routes.filter(r => r.summary.average_risk !== null).length
  const sign = (tone: Tone, title: string, lead: string | null) => (
    <Sign tone={tone} route={route} lead={lead}>
      <h2 id="answer-heading" className="sign-title" tabIndex={-1} ref={headingRef}>
        {title}
      </h2>
    </Sign>
  )

  let board: ReactNode
  let reason: string | null = why?.text ?? null
  if (route.summary.average_risk === null) {
    board = sign('unknown', 'Weather risk unknown', 'Fastest route')
    reason = null
  } else if (route.summary.unsafe) {
    const lead = plan.routes.length === 1 ? 'Only route found' : forecastCount === 1 ? 'Only route with forecast data' : 'Least bad option'
    board = sign('stop', 'No travel advised', lead)
    if (lead !== 'Least bad option') reason = null
  } else {
    board = sign('go', `Take Route ${route.id}`, null)
  }

  return (
    <section className="answer" aria-labelledby="answer-heading">
      {board}
      {plan.recommendation.warnings.map(text => (
        <p key={text} className="answer-warning">
          <WarningDiamondIcon size={20} weight="bold" aria-hidden />
          {text}
        </p>
      ))}
      {reason && <p className="answer-why">{reason}</p>}
    </section>
  )
}

/** The board itself: white on guide-sign green, on the No Travel colour, or black on white while the risk is unknown. */
function Sign({ tone, route, lead, children }: { tone: Tone; route: RouteOption; lead: string | null; children: ReactNode }) {
  return (
    <div className={`sign sign-${tone}`}>
      <span className="sign-plate" aria-hidden="true">
        {route.id}
      </span>
      <div className="sign-text">
        {children}
        <p className="sign-arrival">
          {lead ? `${lead}: Route ${route.id}, arrives` : 'Arrives'} {showDayTime(route.arrival)}
        </p>
        <p className="sign-trip">
          {showDuration(route.travel_time_s)}, {showMiles(route.distance_miles)}
        </p>
        {tone !== 'unknown' && route.summary.miles_by_level.no_data > 0 && (
          <p className="sign-gap">No forecast for {showRiskMiles(route.summary.miles_by_level.no_data)} mi of it</p>
        )}
      </div>
    </div>
  )
}
