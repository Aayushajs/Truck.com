import { type MouseEvent, type PointerEvent, useMemo, useState, useSyncExternalStore } from 'react'
import type { RouteOption } from '../services/contracts'
import { levelLabel } from '../core/display'
import type { HourSignal } from '../core/hourSignal'
import { checkpointNear, stretches } from '../core/ribbon'
import { showDayTime } from '../core/clock'
import { RiskDot } from './glyphs'

const MS_PER_HOUR = 3_600_000

interface Props {
  route: RouteOption
  departure: string
  span: number // ms: the slowest route's drive, which every strip is drawn against
  hour: HourSignal | null // the forecast slider's hour; null when the plan has no slider
  onOpen: (index: number) => void // a checkpoint was clicked
}

/** One route's drive as a strip: its length is the drive time, and it rises and changes colour where the
 * truck meets worse weather. For the mouse and for touch; the checkpoint table gives keyboards and screen
 * readers the same checkpoints. */
export function RouteStrip({ route, departure, span, hour, onOpen }: Props) {
  const parts = useMemo(() => stretches(route, departure), [route, departure])
  const [pointed, setPointed] = useState<number | null>(null)
  const length = route.travel_time_s * 1000
  const share = (ms: number) => `${(ms / span) * 100}%`

  const indexAt = (event: MouseEvent) => {
    const box = event.currentTarget.getBoundingClientRect()
    const along = box.width > 0 ? (event.clientX - box.left) / box.width : 0
    return checkpointNear(route, departure, along * length)
  }
  const point = (event: PointerEvent) => {
    if (event.pointerType === 'mouse') setPointed(indexAt(event))
  }
  const checkpoint = pointed === null ? null : route.checkpoints[pointed]
  const at = checkpoint ? Date.parse(checkpoint.eta) - Date.parse(departure) : 0

  return (
    <div className="strip-scale" aria-hidden="true">
      <div
        className="strip"
        style={{ width: share(length) }}
        onPointerMove={point}
        onPointerLeave={() => setPointed(null)}
        onClick={event => onOpen(indexAt(event))}
      >
        {parts.map(({ level, from, to }) => (
          <span
            key={from}
            className={`stretch stretch-${level ?? 'none'}`}
            style={{ left: `${(from / length) * 100}%`, width: `${((to - from) / length) * 100}%` }}
          />
        ))}
      </div>
      {checkpoint && (
        // Hung from whichever side keeps it on the strip.
        <p className="strip-tip" style={at < span / 2 ? { left: share(at) } : { right: share(span - at) }}>
          <RiskDot level={checkpoint.level} />
          <b>{levelLabel(checkpoint.level)}</b> mile {checkpoint.mile.toFixed(0)}, {showDayTime(checkpoint.eta)}
        </p>
      )}
      {hour && <HourMark hour={hour} length={length} span={span} />}
    </div>
  )
}

/** Where the truck is on the strip at the slider's hour; gone once it has arrived. Reads the hour itself,
 * so moving the slider draws only this. */
function HourMark({ hour, length, span }: { hour: HourSignal; length: number; span: number }) {
  const at = useSyncExternalStore(hour.subscribe, hour.get) * MS_PER_HOUR
  return at > length ? null : <span className="strip-hour" style={{ left: `${(at / span) * 100}%` }} />
}
