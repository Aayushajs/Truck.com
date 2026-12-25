import { WarningIcon } from '@phosphor-icons/react'
import { memo } from 'react'
import type { RouteOption } from '../services/contracts'
import { showDayTime } from '../core/clock'
import { type AlertAnswer, FAILED } from '../core/useAlerts'

/** National Weather Service warnings in force when the truck passes. */
export const OfficialWarnings = memo(function OfficialWarnings({ route, report, onOpen }: { route: RouteOption; report: AlertAnswer; onOpen: (index: number, from: HTMLElement) => void }) {
  return (
    <section className="block" aria-labelledby="alerts-heading">
      <h2 id="alerts-heading">Weather service warnings</h2>
      <div role="status">
        {report === null && <p className="caption">Checking the National Weather Service…</p>}
        {report === FAILED && <p className="caption">The National Weather Service didn't answer. Check weather.gov before leaving.</p>}
        {report !== null && report !== FAILED && report.meets.length === 0 && (
          <p className="caption">No US warning is in force where and when the truck passes.{moreWarnings(report.others)}</p>
        )}
      </div>
      {report !== null && report !== FAILED && report.meets.length > 0 && (
        <>
          <p className="caption">In force when the truck passes, from the US National Weather Service.{moreWarnings(report.others)}</p>
          <ul className="alerts" role="list">
            {report.meets.map(alert => (
              <li key={alert.id} className="alert">
                <WarningIcon size={22} weight="fill" aria-hidden />
                <div>
                  <h3>{alert.event}</h3>
                  <p>
                    <button type="button" className="link" onClick={event => onOpen(alert.checkpoint, event.currentTarget)}>
                      From mile {Math.round(route.checkpoints[alert.checkpoint].mile).toLocaleString('en-US')}
                    </button>
                    {Number.isFinite(alert.ends) && `, until ${showDayTime(new Date(alert.ends).toISOString())}`}
                  </p>
                  {(alert.area || alert.instruction) && (
                    <details>
                      <summary>Area and advice</summary>
                      <p>{alert.area}</p>
                      {alert.instruction && <p>{alert.instruction}</p>}
                    </details>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
})

function moreWarnings(count: number): string {
  if (count === 0) return ''
  return count === 1 ? ' One more on the route applies at another time.' : ` ${count} more on the route apply at other times.`
}
