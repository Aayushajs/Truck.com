import { lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react'
import { CheckpointTable } from './ui/CheckpointTable'
import { DeparturePlanner } from './ui/DeparturePlanner'
import { Hazards } from './ui/Hazards'
import { ForecastScrubber } from './ui/ForecastScrubber'
import { Highway } from './ui/Highway'
import { MapLoader } from './ui/MapLoader'
import { MapLegend } from './ui/MapLegend'
import { PlanNotes } from './ui/PlanNotes'
import { OfficialWarnings } from './ui/OfficialWarnings'
import { RouteVerdict } from './ui/RouteVerdict'
import { RestStops } from './ui/RestStops'
import { RiskLimits } from './ui/RiskLimits'
import { RouteComparison } from './ui/RouteComparison'
import { type LaneFocus, RouteLanes } from './ui/RouteLanes'
import { ProgressNotice, RETRY_READY_TEXT, FailureNotice, STILL_BUSY_TEXT, BUSY_TEXT } from './ui/ProgressNotice'
import { TripActions } from './ui/TripActions'
import { TripEntry } from './ui/TripEntry'
import { TripSheet } from './ui/TripSheet'
import { TripHeader } from './ui/TripHeader'
import { SiteFooter } from './ui/SiteFooter'
import { createCheckpointRequests } from './core/checkpointRequests'
import { readLoad } from './core/tripInput'
import { makeHourSignal } from './core/hourSignal'
import { detailedRoute } from './core/ribbon'
import { SIDE_BY_SIDE, wantsCalmMotion, useMediaMatch } from './core/useMediaMatch'
import { useAlerts } from './core/useAlerts'
import { type FocusTarget, usePlanner } from './core/usePlanner'
import { explainRanking } from './core/rankReason'
import { hasHourControl } from './mapview/riskGrid'
import type { Insets } from './mapview/TripMap'

/** The map is most of the app's code: the form shows and works before it has arrived. */
const TripMap = lazy(() => import('./mapview/TripMap').then(module => ({ default: module.TripMap })))

const NO_POINTER: Record<LaneFocus, string | null> = { hover: null, focus: null }

/** It opens on the trip form, over the highway. With a plan the page has three parts, in reading order: the
 * trip and its answer, the map with its forecast, and the details. Side by side on wide screens, with the
 * map staying in view; one column on phones. The map loads behind the form, so it is there with the plan. */
export default function App() {
  const sideBySide = useMediaMatch(SIDE_BY_SIDE)
  const [pinned, setPinned] = useState<string | null>(null)
  const [pointed, setPointed] = useState(NO_POINTER)
  const [hour] = useState(makeHourSignal) // the forecast slider's hour, shared with the map and the strips
  const [riding, setRiding] = useState(false) // the camera follows the lit route's truck
  const [requests] = useState(createCheckpointRequests)
  const atlasRef = useRef<HTMLElement>(null)
  const firstPlan = useRef(true)
  const titleRef = useRef<HTMLHeadingElement>(null)

  const planner = usePlanner({
    onFocus: (target: FocusTarget) => {
      if (target === 'errors') document.querySelector<HTMLElement>('#trip-form [aria-invalid="true"]')?.focus()
      if (target === 'origin') document.getElementById('origin')?.focus()
      if (target === 'answer' && titleRef.current) {
        if (firstPlan.current) window.scrollTo(0, 0) // from the start page, which may have been scrolled
        firstPlan.current = false
        titleRef.current.focus({ preventScroll: true })
        titleRef.current.scrollIntoView({ block: 'nearest', behavior: wantsCalmMotion() ? 'auto' : 'smooth' })
      }
    },
    onPlan: () => {
      hour.set(0) // each plan's forecast starts at departure
      setRiding(false)
      setPinned(null)
      setPointed(NO_POINTER) // the lanes they pointed at may be gone
    },
  })
  const { plan, busySince, slow } = planner
  const busy = busySince !== null
  const why = useMemo(() => (plan ? explainRanking(plan.routes) : null), [plan])
  const spotlight = pointed.hover ?? pointed.focus ?? pinned
  const heat = plan !== null && hasHourControl(plan.heatmap)
  // The slider's hour by which the truck the camera rides with has arrived.
  const lit = plan && (plan.routes.find(route => route.id === spotlight) ?? plan.routes.find(route => route.id === plan.recommendation.route_id))
  const rideEnd = lit ? plan.heatmap.hours.findIndex(at => Date.parse(at) >= Date.parse(lit.arrival)) : -1
  const stale = { inert: busy, 'aria-busy': busy || undefined }

  const point = useCallback((pointer: LaneFocus, route: string | null) => {
    setPointed(current => (current[pointer] === route ? current : { ...current, [pointer]: route }))
  }, [])

  /** On phones the map is further down: a pinned route brings it into view, unless most of it is. */
  const pin = useCallback((route: string | null) => {
    setPinned(route)
    const frame = atlasRef.current?.querySelector('.map-frame')
    if (route === null || sideBySide || !frame) return
    const { top, bottom, height } = frame.getBoundingClientRect()
    if (Math.min(bottom, window.innerHeight) - Math.max(top, 0) >= height / 2) return
    frame.scrollIntoView({ block: 'nearest', behavior: wantsCalmMotion() ? 'auto' : 'smooth' })
  }, [sideBySide])

  /** Room to leave around fitted routes: for a plate, the zoom buttons and the attribution. */
  const padding = useCallback((): Insets => {
    const atlas = atlasRef.current
    const attribution = atlas ? parseFloat(getComputedStyle(atlas).getPropertyValue('--attrib-h')) || 24 : 24
    return { top: 52, right: 88, bottom: attribution + 44, left: 76 }
  }, [])

  const announcement = busy ? (slow ? STILL_BUSY_TEXT : BUSY_TEXT) : planner.retryReady ? RETRY_READY_TEXT : ''
  const detailed = plan && detailedRoute(plan, pinned)
  const alerts = useAlerts(detailed || null)
  const detailedIndex = plan && detailed ? plan.routes.indexOf(detailed) : 0
  const openCheckpoint = useCallback(
    (index: number, from: HTMLElement) => requests.ask({ route: detailedIndex, index, from }),
    [requests, detailedIndex],
  )

  return (
    <main className={`app ${plan ? 'has-plan' : 'is-start'}`}>
      <div className="brief">
        {!plan && <Highway weather={busy} />}
        <header className="masthead">
          <h1>Weather-Aware Truck Routing</h1>
          {!plan && (
            <p>
              Find the safest of up to three truck routes. Every stretch is rated by the wind, rain and snow forecast for the hour
              the truck gets there.
            </p>
          )}
        </header>
        {plan && <TripHeader plan={plan} formOpen={planner.formOpen} onToggle={planner.flipForm} />}
        {(!plan || planner.formOpen) && (
          <TripEntry
            values={planner.values}
            errors={planner.errors}
            busySince={busySince}
            steps={planner.steps}
            blocked={planner.blocked}
            onChange={planner.updateInputs}
            onSubmit={planner.submit}
          />
        )}
        {busySince !== null && <ProgressNotice startedAt={busySince} slow={slow} scene={plan !== null} />}
        {/* Always present, so screen readers announce changes to it. */}
        <p className="visually-hidden" role="status">
          {announcement}
        </p>
        {planner.failure && <FailureNotice message={planner.failure.message} retryAt={planner.failure.retryAt} />}
        {plan && (
          <div key={planner.planCount} className="results" {...stale}>
            <RouteVerdict plan={plan} why={why} headingRef={titleRef} />
            <RouteLanes
              plan={plan}
              spotlight={spotlight ?? plan.recommendation.route_id}
              pinned={pinned}
              hour={heat ? hour : null}
              requests={requests}
              onPoint={point}
              onPin={pin}
            />
            <TripActions plan={plan} />
            <PlanNotes warnings={plan.warnings} />
          </div>
        )}
      </div>

      <section className="atlas" aria-label="Map" ref={atlasRef}>
        <Suspense
          fallback={
            <div className="map-frame">
              <MapLoader />
            </div>
          }
        >
          <TripMap plan={plan} spotlight={spotlight} stacked={!sideBySide} hour={hour} requests={requests} riding={riding} onRide={setRiding} padding={padding} />
        </Suspense>
        {plan && heat && <ForecastScrubber key={planner.planCount} heatmap={plan.heatmap} hour={hour} riding={riding} onRide={setRiding} rideEnd={rideEnd < 0 ? undefined : rideEnd} route={lit || undefined} />}
      </section>

      <div className="details">
        {plan && detailed && (
          <div className="results" {...stale}>
            <DeparturePlanner key={`leave-${planner.planCount}`} plan={plan} busy={busy || planner.blocked} onLeaveAt={planner.leaveAt} />
            <Hazards route={detailed} onOpen={openCheckpoint} />
            <OfficialWarnings route={detailed} report={alerts} onOpen={openCheckpoint} />
            <RestStops plan={plan} route={detailed} onOpen={openCheckpoint} />
            <RouteComparison plan={plan} why={why} />
            <CheckpointTable
              key={`${planner.planCount}-${detailed.id}`}
              route={detailed}
              onOpen={openCheckpoint}
            />
            <MapLegend cellDeg={heat ? plan.heatmap.cell_deg : null} />
          </div>
        )}
        <RiskLimits load={plan && !planner.formOpen ? plan.load_lb : readLoad(planner.values.load)} />
      </div>
      {!plan && <SiteFooter />}
      {plan && detailed && <TripSheet plan={plan} route={detailed} alerts={alerts} />}
    </main>
  )
}
