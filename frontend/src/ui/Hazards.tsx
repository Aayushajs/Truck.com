import { memo } from 'react'
import type { RouteOption } from '../services/contracts'
import { levelLabel } from '../core/display'
import { causes, hazards } from '../core/outlook'
import { showDayTime } from '../core/clock'
import { RiskDot } from './glyphs'

/** The bad stretches of one route in the order the driver meets them. Each opens its worst checkpoint on the map. */
export const Hazards = memo(function Hazards({ route, onOpen }: { route: RouteOption; onOpen: (index: number, from: HTMLElement) => void }) {
  const runs = hazards(route.checkpoints)
  return (
    <section className="block" aria-labelledby="hazards-heading">
      <h2 id="hazards-heading">Bad weather on Route {route.id}</h2>
      {runs.length === 0 ? (
        <p className="caption">Low risk at every checkpoint.</p>
      ) : (
        <ol className="hazards" role="list">
          {runs.map(({ level, from, to, peak }) => {
            const [first, last, worst] = [route.checkpoints[from], route.checkpoints[to], route.checkpoints[peak]]
            const mile = (value: number) => Math.round(value).toLocaleString('en-US')
            return (
              <li key={from}>
                <button type="button" onClick={event => onOpen(peak, event.currentTarget)}>
                  <span className="hazard-time">{showDayTime(first.eta)}</span>
                  <span className="hazard-level">
                    <RiskDot level={level} />
                    {levelLabel(level)}
                  </span>
                  <span className="hazard-cause">{causes(worst)}</span>
                  <span className="hazard-mile">{from === to ? `Mile ${mile(first.mile)}` : `Miles ${mile(first.mile)} to ${mile(last.mile)}`}</span>
                </button>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
})
