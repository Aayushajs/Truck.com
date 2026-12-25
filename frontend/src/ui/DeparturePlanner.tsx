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

/** The miles of bad weather ahead for each later departure, and the soonest one with the fewest. */
export const DeparturePlanner = memo(function DeparturePlanner({ plan, busy, onLeaveAt }: Props) {
  const drives = useMemo(() => laterDepartures(plan), [plan])
  const best = useMemo(() => (drives.length > 0 ? bestDeparture(drives) : 0), [drives])
  const [chosen, setChosen] = useState<number | null>(null)
  if (drives.length === 0) return null
  const shown = chosen ?? best
  const pick = drives[shown]
  const last = drives.length - 1
  const top = Math.max(...drives.map(({ miles }) => riskyMiles(miles)), 1)
  const when = new Date(pick.start).toISOString()
  const calm = drives.every(({ miles }) => riskyMiles(miles) < 0.05)
  const met = BARS.filter(({ key }) => pick.miles[key] >= 0.05)

  return (
    <section className="block departures" aria-labelledby="departures-heading">
      <h2 id="departures-heading">Best time to leave</h2>
      <p className="departures-advice">{advice(drives, best)}</p>
      {!calm && (
        <>
      <div className="departure-track">
        <div className="departure-bars" aria-hidden="true">
          {drives.map(({ start, miles }, i) => (
            <span key={start} className={`departure-bar${i === shown ? ' is-current' : ''}${i === best ? ' is-best' : ''}`}>
              {BARS.map(({ key, level }) =>
                miles[key] >= 0.05 ? <span key={key} className={`bar-${level}`} style={{ height: `${(miles[key] / top) * 100}%` }} /> : null,
              )}
            </span>
          ))}
        </div>
        <input
          type="range"
          min={0}
          max={last}
          value={shown}
          aria-label="Departure"
          aria-valuetext={`${speakDayTime(when)}, ${riskyMiles(pick.miles) < 0.05 ? 'Low risk all the way' : met.map(({ key, level }) => `${showRiskMiles(pick.miles[key])} miles ${LEVEL_LABELS[level]}`).join(', ')}`}
          onChange={event => setChosen(Number(event.currentTarget.value))}
        />
      </div>
      <div className="departure-ends" aria-hidden="true">
        <span>As planned</span>
        <span>{last} h later</span>
      </div>
      <div className="departure-pick">
        <RouteBadge letter={pick.route.id} recommended={pick.miles.no_travel < 0.05} />
        <div>
          <p className="departure-when">
            Leave {showDayTime(when)}
            {shown > 0 && <span className="departure-later"> {shown} h later</span>}
          </p>
          <p className="departure-meets">
            <span>
              Route {pick.route.id}, arrives {showDayTime(new Date(pick.arrival).toISOString())}
            </span>
            {met.length === 0 ? (
              <span className="risk-miles">
                <RiskDot level={0} />
                Low risk all the way
              </span>
            ) : (
              met.map(({ key, level }) => (
                <span key={key} className="risk-miles">
                  <RiskDot level={level} />
                  {showRiskMiles(pick.miles[key])} mi {LEVEL_LABELS[level]}
                </span>
              ))
            )}
          </p>
        </div>
        {shown > 0 && (
          <button type="button" className="button-secondary" disabled={busy} onClick={() => onLeaveAt(pick.start)}>
            Plan for this time
          </button>
        )}
      </div>
      <p className="caption">
        Later hours are estimated from the map's forecast squares. Planning for a time checks every checkpoint again.
      </p>
        </>
      )}
    </section>
  )
})

function advice(drives: Drive[], best: number): string {
  const [now, later] = [drives[0].miles, drives[best].miles]
  if (riskyMiles(now) < 0.05) return `Leaving as planned, Route ${drives[0].route.id} meets Low risk all the way.`
  if (best === 0 || !safer(later, now)) return `No later departure in the next ${drives.length - 1} hours meets better weather.`
  const worst = BARS.find(({ key }) => Math.abs(now[key] - later[key]) >= 0.05)!
  const name = LEVEL_LABELS[worst.level]
  const hours = `${best} ${best === 1 ? 'hour' : 'hours'}`
  return later[worst.key] < 0.05
    ? `Waiting ${hours} avoids all ${showMiles(Math.max(1, now[worst.key]))} of ${name} weather.`
    : `Waiting ${hours} cuts ${name} weather from ${showMiles(now[worst.key])} to ${showMiles(later[worst.key])}.`
}
