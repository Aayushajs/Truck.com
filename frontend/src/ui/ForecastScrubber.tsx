import { MoonIcon, PauseIcon, PlayIcon, SunHorizonIcon, SunIcon, TruckIcon } from '@phosphor-icons/react'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { RiskGrid, RouteOption } from '../services/contracts'
import { type Shares, chartScale, concern, corridorOutlook, formatShare } from '../core/corridor'
import { LEVEL_LABELS, NO_FORECAST } from '../core/display'
import type { HourSignal } from '../core/hourSignal'
import { passing } from '../core/outlook'
import { showDayTime, speakDayTime } from '../core/clock'
import { lightAt } from '../mapview/daylight'

const TICK_HOURS = 6 // hours between tick marks
const LABEL_HOURS = 12 // hours between tick labels
export const PLAY_STEP_MS = 400 // an hour of forecast while playing
export const RIDE_STEP_MS = 1_600 // slower while riding along, or the land rushes by

const NAMES = [...LEVEL_LABELS, NO_FORECAST]
const KEYS = ['0', '1', '2', '3', '4', 'none'] // class suffixes, in the order of Shares
const LOW = 0
const LIGHT_ICONS = {
  Day: <SunIcon size={16} weight="fill" aria-hidden />,
  Twilight: <SunHorizonIcon size={16} weight="fill" aria-hidden />,
  Night: <MoonIcon size={16} weight="fill" aria-hidden />,
}

interface Props {
  heatmap: RiskGrid // with at least two hours
  hour: HourSignal
  riding?: boolean // the map's camera rides with the truck
  onRide?: (riding: boolean) => void
  rideEnd?: number // the hour by which that truck has arrived; none: the last
  route?: RouteOption // the one that truck drives
}

/** The forecast slider: which hour after departure the heat cells show, over a chart of how much of the
 * corridor is at risk in each hour. Every hour came with the plan, so moving it never fetches. */
export function ForecastScrubber({ heatmap, hour, riding = false, onRide, rideEnd, route }: Props) {
  const last = heatmap.hours.length - 1
  const arrived = Math.min(rideEnd ?? last, last)
  const h = Math.min(useSyncExternalStore(hour.subscribe, hour.get), last)
  const outlook = useMemo(() => corridorOutlook(heatmap), [heatmap])
  const [playing, setPlaying] = useState(false)
  // Android Chrome moves the thumb to where a finger lands, before it knows the finger means to scroll
  // the page: when the browser takes the touch for a scroll, the hour goes back to what it was.
  const hourBeforeTouch = useRef<number | null>(null)
  const at = heatmap.hours[h]
  const share = (n: number) => `${(n / last) * 100}%`
  const after = h === 0 ? 'the forecast hour nearest departure' : `${h} ${h === 1 ? 'hour' : 'hours'} after departure`
  const place = route && passing(route.checkpoints, Date.parse(at))
  const light = place && lightAt(Date.parse(at), [place.lon, place.lat])
  const ticks = Array.from({ length: Math.floor(last / TICK_HOURS) + 1 }, (_, i) => i * TICK_HOURS)

  const stepMs = riding ? RIDE_STEP_MS : PLAY_STEP_MS

  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(() => {
      if (riding && hour.get() >= arrived) {
        window.clearInterval(timer)
        setPlaying(false) // the truck is there
        onRide?.(false)
        return
      }
      const next = Math.min(hour.get() + 1, last)
      hour.set(next, stepMs)
      if (next === last) setPlaying(false)
    }, stepMs)
    return () => window.clearInterval(timer)
  }, [playing, hour, last, stepMs, riding, arrived, onRide])

  // However the ride ends, the forecast stops with it: at its own pace it would race on.
  useEffect(() => (riding ? () => setPlaying(false) : undefined), [riding])

  const togglePlay = () => {
    if (!playing && h === last) hour.set(0) // at the end: from departure again
    setPlaying(!playing)
  }

  /** Getting on starts the drive too. */
  const toggleRide = () => {
    if (!riding && hour.get() >= arrived) hour.set(0)
    if (!riding) setPlaying(true)
    onRide?.(!riding)
  }

  return (
    <section className="forecast" aria-labelledby="forecast-heading">
      <h2 id="forecast-heading" className="visually-hidden">
        Forecast along the corridor
      </h2>
      <div className="forecast-head">
        <button type="button" className="play" onClick={togglePlay} aria-label={playing ? 'Pause the forecast' : 'Play the forecast'}>
          {playing ? <PauseIcon size={20} weight="fill" aria-hidden /> : <PlayIcon size={20} weight="fill" aria-hidden />}
        </button>
        {/* The input says the same through aria-valuetext. */}
        <p className="heat-readout" aria-hidden="true">
          <span className="heat-time">{showDayTime(at)}</span>
          <span className="heat-offset">{h === 0 ? 'near departure' : `+${h} h`}</span>
          {light && (
            <span className="heat-light">
              {LIGHT_ICONS[light]}
              {light} at the truck
            </span>
          )}
        </p>
        {onRide && (
          <button type="button" className="ride" aria-pressed={riding} onClick={toggleRide}>
            <TruckIcon size={22} weight="fill" aria-hidden />
            Ride along
          </button>
        )}
        <CorridorNow shares={outlook[h]} />
      </div>
      <div className="forecast-track">
        <OutlookChart outlook={outlook} current={h} />
        <input
          type="range"
          className="heat-range"
          min={0}
          max={last}
          step={1}
          value={h}
          aria-label="Forecast hour"
          aria-valuetext={`${speakDayTime(at)}, ${after}${light ? `, ${light.toLowerCase()} at the truck` : ''}`}
          onChange={event => {
            setPlaying(false)
            hour.set(Number(event.currentTarget.value))
          }}
          onPointerDown={event => {
            hourBeforeTouch.current = event.pointerType === 'touch' ? hour.get() : null
          }}
          onPointerUp={() => {
            hourBeforeTouch.current = null
          }}
          onPointerCancel={() => {
            if (hourBeforeTouch.current !== null) hour.set(hourBeforeTouch.current)
            hourBeforeTouch.current = null
          }}
        />
      </div>
      <div className="heat-scale" aria-hidden="true">
        {ticks.map(t => (
          <span key={t} className="heat-tick" style={{ left: share(t) }}>
            {t % LABEL_HOURS === 0 && <span className="heat-tick-label">+{t} h</span>}
          </span>
        ))}
      </div>
    </section>
  )
}

/** How the corridor's squares divide between the levels at the slider's hour: the squares' key, with numbers. */
function CorridorNow({ shares }: { shares: Shares }) {
  return (
    <dl className="corridor-now" aria-label="Share of the corridor at each risk level">
      {NAMES.map((name, i) => (
        <div key={name} className={shares[i] === 0 ? 'is-none' : undefined}>
          <dt>
            <span className={`key-square key-square-${KEYS[i]}`} aria-hidden="true" />
            {name}
          </dt>
          <dd>{formatShare(shares[i])}</dd>
        </div>
      ))}
    </dl>
  )
}

/** A bar for each hour: the share of the corridor's squares above Low, or without data. */
function OutlookChart({ outlook, current }: { outlook: Shares[]; current: number }) {
  const top = chartScale(outlook)
  const last = outlook.length - 1
  const calm = outlook.every(shares => concern(shares) === 0)
  return (
    <div className="outlook" aria-hidden="true">
      <span className="outlook-top">{calm ? 'Low across the corridor at every hour' : `${formatShare(top)} of corridor`}</span>
      {outlook.map((shares, h) => (
        <span key={h} className={`outlook-hour${h === current ? ' is-current' : ''}`} style={{ left: `${(h / last) * 100}%` }}>
          {shares.map((share, i) =>
            i === LOW || share === 0 ? null : <span key={KEYS[i]} className={`bar-${KEYS[i]}`} style={{ height: `${(share / top) * 100}%` }} />,
          )}
        </span>
      ))}
    </div>
  )
}
