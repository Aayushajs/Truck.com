import { memo, useState } from 'react'
import type { RouteCheckpoint, RouteOption } from '../services/contracts'
import { levelLabel } from '../core/display'
import { showDayTime } from '../core/clock'
import { RiskDot } from './glyphs'

const FIRST_ROWS = 8

interface Props {
  route: RouteOption
  onOpen: (index: number, from: HTMLElement) => void // show the checkpoint's card on the map
}

type Filter = 'all' | 'risky'

/** Every checkpoint of one route: when the truck gets there and the weather it meets. Remount it (by key)
 * for another route. */
export const CheckpointTable = memo(function CheckpointTable({ route, onOpen }: Props) {
  const rows = route.checkpoints.map((checkpoint, index) => ({ checkpoint, index }))
  const risky = rows.filter(({ checkpoint }) => checkpoint.level !== 0)
  const [filter, setFilter] = useState<Filter>('all')
  const [full, setFull] = useState(false)
  const chosen = filter === 'all' ? rows : risky
  const shown = full ? chosen : chosen.slice(0, FIRST_ROWS)
  const hidden = chosen.length - shown.length

  return (
    <section className="block" aria-labelledby="checkpoints-heading">
      <h2 id="checkpoints-heading">Checkpoints on Route {route.id}</h2>
      <p className="caption">The forecast for the hour the truck reaches each one. Select a mile to see it on the map.</p>
      {risky.length > 0 && risky.length < rows.length && (
        <div className="filter" role="group" aria-label="Checkpoints to show">
          <FilterButton pressed={filter === 'all'} onClick={() => setFilter('all')}>
            All ({rows.length})
          </FilterButton>
          <FilterButton pressed={filter === 'risky'} onClick={() => setFilter('risky')}>
            All but Low ({risky.length})
          </FilterButton>
        </div>
      )}
      <table className="checkpoints">
        <thead>
          <tr>
            <th scope="col">Mile</th>
            <th scope="col">ETA</th>
            <th scope="col">
              Wind <span className="unit">mph</span>
            </th>
            <th scope="col">
              Rain <span className="unit">in/hr</span>
            </th>
            <th scope="col">
              Snow <span className="unit">in/hr</span>
            </th>
            <th scope="col">Risk</th>
          </tr>
        </thead>
        <tbody>
          {shown.map(({ checkpoint, index }) => (
            <tr key={index}>
              <th scope="row">
                <button type="button" onClick={event => onOpen(index, event.currentTarget)}>
                  <span className="visually-hidden">Show mile </span>
                  {Math.round(checkpoint.mile).toLocaleString('en-US')}
                  <span className="visually-hidden"> on the map</span>
                </button>
              </th>
              <td>{shortEta(checkpoint)}</td>
              <td>{amount(checkpoint.wind_mph, 0)}</td>
              <td>{amount(checkpoint.rain_in_hr, 2)}</td>
              <td>{amount(checkpoint.snow_in_hr, 1)}</td>
              <td className="checkpoint-risk">
                <span>
                  <RiskDot level={checkpoint.level} />
                  {levelLabel(checkpoint.level)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {(hidden > 0 || full) && chosen.length > FIRST_ROWS && (
        <button type="button" className="button-secondary show-all" onClick={() => setFull(!full)}>
          {full ? 'Show fewer' : `Show ${hidden} more`}
        </button>
      )}
    </section>
  )
})

function FilterButton({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick}>
      {children}
    </button>
  )
}

/** "Sun, 9:00 AM": the zone is on the sign and in the card. */
function shortEta({ eta }: RouteCheckpoint): string {
  return showDayTime(eta).replace(/\s\S+$/u, '')
}

/** A value cut (not rounded) to `digits`, so one just under a limit never reads as having reached it; the
 * card has it in full. */
function amount(value: number | null, digits: number): string {
  if (value === null) return 'No data'
  if (value === 0) return '0'
  const scale = 10 ** digits
  const cut = Math.floor(value * scale + 1e-9) / scale
  return cut === 0 ? `<${(1 / scale).toFixed(digits)}` : cut.toFixed(digits)
}
