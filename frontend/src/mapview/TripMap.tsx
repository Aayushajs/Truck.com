import { memo, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import {
  GPUInitializationError,
  MapLibreMap,
  NavigationControl,
  Popup,
  setWorkerUrl,
  type GeoJSONSource,
  type CameraOptions,
  type LngLatBoundsLike,
  type PointLike,
} from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { RiskLevel, TripPlan } from '../services/contracts'
import type { CheckpointRequest, CheckpointRequests } from '../core/checkpointRequests'
import type { HourSignal } from '../core/hourSignal'
import { MapLoader } from '../ui/MapLoader'
import { passing } from '../core/outlook'
import { wantsCalmMotion } from '../core/useMediaMatch'
import { fitTilted } from './camera'
import { FLAT, RIDE, TILT, type Towers, growTowers, towerFeatures, towersAt, truckBodies } from './depth'
import { type TripFeatures, checkpointKey, checkpointFrom, tripFeatures } from './features'
import { GRID_ID_SPAN, hasHourControl, gridCells, gridUpdates } from './riskGrid'
import { cardNudge, cardSide, listMaxHeight, clearArea } from './framing'
import { LAYER_IDS, RELIEF_SOURCE, SOURCE_IDS, addTripLayers, setDotZooms, hideBaseNames, separateBodies, showTilted } from './styleLayers'
import { BASEMAP, CONTIGUOUS_US } from './palette'
import { buildCheckpointCard, buildCheckpointTooltip } from './callouts'
import { FitControl, ViewControl } from './ViewControl'
import { WeatherVeil, weatherAt } from './weatherVeil'
import { applyDaylight, sunAt } from './daylight'
import { type TruckPath, easeToward, truckWhere, truckPoints, truckPath } from './truckMotion'

setWorkerUrl(workerUrl) // MapLibre 6 needs its worker's URL when bundled

const CREDITS = [
  '<a href="https://www.tomtom.com/" target="_blank" rel="noopener">Routing © TomTom</a>',
  '<a href="https://open-meteo.com/" target="_blank" rel="noopener">Weather data by Open-Meteo.com</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>)',
]
const WEBGL_MISSING = "This browser can't draw the map (WebGL 2 is off or unavailable). The route comparison still works."
const BASEMAP_MISSING = "The base map didn't load. Check your connection and reload the page. The route comparison still works."
const NO_FEATURES: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
// Not the heat: each plan's cells have their own ids, and every one is coloured when the plan is shown.
const TRIP_SOURCES = [SOURCE_IDS.routes, SOURCE_IDS.solo, SOURCE_IDS.plates, SOURCE_IDS.checkpoints, SOURCE_IDS.ends, SOURCE_IDS.trucks, SOURCE_IDS.bodies]

export interface Insets {
  top: number
  bottom: number
  left: number
  right: number
}

interface Props {
  plan: TripPlan | null
  spotlight: string | null // a route letter pointed at or pinned on the board; null shows the default
  stacked: boolean // the phone layout: the page scrolls, so the map needs two fingers to move
  hour: HourSignal // the heatmap slider's hour, applied to the heat cells as it moves
  requests?: CheckpointRequests // checkpoints to open, asked for outside the map (the strips and the table)
  riding?: boolean // the camera follows the lit route's truck
  onRide?: (riding: boolean) => void // the user took the camera back, or the view ends the ride
  padding: () => Insets // room to leave around fitted routes
}

/** The one MapLibre map. React never re-renders it: plans, the spotlight and the slider hour are
 * applied imperatively. */
export const TripMap = memo(function TripMap({ plan, spotlight, stacked, hour, requests, riding = false, onRide, padding }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const mapHandle = useRef<MapLibreMap | null>(null)
  const cardRef = useRef<Popup | null>(null) // the open details card (a closing one is let go)
  const cardStopsRef = useRef<number[]>([]) // the checkpoints the open card lists
  const returnTo = useRef<HTMLElement | null>(null) // where focus goes when the open card closes; null: the map
  const tooltipRef = useRef<Popup | null>(null) // the label shown while the mouse rests on a checkpoint
  const tipAt = useRef<number | null>(null) // the checkpoint the label shows, while it is shown
  const shown = useRef<{ plan: TripPlan; data: TripFeatures; tracks: TruckPath[] } | null>(null)
  const gridHour = useRef<number | null>(null) // the hour the heat cells show; null: none yet
  const gridIdBase = useRef(0) // the shown plan's first heat cell id (0 or GRID_ID_SPAN, alternating)
  const truckMoment = useRef<number | null>(null) // the moment the trucks are drawn at; null: none drawn
  const towers = useRef<Towers | null>(null) // the 3D view's towers as drawn now; null: none drawn
  const motionFrame = useRef(0) // the next step of the trucks and towers toward the slider's hour
  const litBy = useRef(Infinity) // the sun's altitude the map is lit for
  const moved = useRef(false) // the user has moved the map since the routes were last fitted
  const stay = useRef(false) // the ride ended by hand: leave the camera there
  const beforeCard = useRef<CameraOptions | null>(null) // where the map was before a card moved it
  const veil = useRef<WeatherVeil | null>(null)
  const opened = useRef(false) // a plan has been shown
  const rideFrame = useRef(0) // the next step of the camera while it rides with a truck
  const viewRef = useRef<ViewControl | null>(null)
  const fitRef = useRef<FitControl | null>(null)
  const lost = useRef(false) // the browser has taken the map's WebGL context away: MapLibre has no style until it's back
  const [ready, setReady] = useState(false)
  const [wanted3d, setWanted3d] = useState(!stacked) // a phone's small map starts flat
  const tilted = wanted3d || riding // the 3D view
  const viewed = useRef(tilted) // the view last applied
  const [compact] = useState(stacked) // a phone's small map folds its credits behind a button once there is a plan
  const [arriving, setArriving] = useState(true) // the first tiles are on their way
  const [problem, setProblem] = useState<string | null>(null)
  const data = useMemo(() => (plan ? tripFeatures(plan) : null), [plan])

  /** The checkpoint nearest a point, if one is drawn within reach. */
  const pick = useEffectEvent((point: { x: number; y: number }, touch: boolean) => {
    const map = mapHandle.current
    const current = shown.current
    if (!map || !current || lost.current) return null
    const reach = touch ? 16 : 12
    const box: [PointLike, PointLike] = [
      [point.x - reach, point.y - reach],
      [point.x + reach, point.y + reach],
    ]
    // The pointed-at route's dots are drawn above all others (highlightRoute, checkpoints-spot).
    const pointed = current.plan.routes.some(r => r.id === spotlight) ? spotlight : null
    let best: { route: number; index: number; distance: number; priority: number[] } | null = null
    const seen = new Set<number>()
    for (const feature of map.queryRenderedFeatures(box, { layers: [LAYER_IDS.checkpoints, LAYER_IDS.checkpointsSpot] })) {
      const id = Number(feature.id)
      if (seen.has(id)) continue
      seen.add(id)
      const { route, index } = checkpointFrom(id)
      const routeInfo = current.plan.routes[route]
      const checkpoint = routeInfo?.checkpoints[index]
      if (!checkpoint) continue
      const at = map.project([checkpoint.lon, checkpoint.lat])
      const distance = Math.hypot(at.x - point.x, at.y - point.y)
      // Within a pixel, take the dot drawn on top: the pointed-at route's, then the worse level (No data
      // between Low and Moderate), then the recommended route's, as styleLayers.ts's DOT_ORDER draws them.
      const priority = [routeInfo.id === pointed ? 1 : 0, checkpoint.level ?? 0.5, routeInfo.recommended ? 1 : 0]
      if (!best || distance < best.distance - 1 || (distance <= best.distance + 1 && ranksHigher(priority, best.priority))) {
        best = { route, index, distance, priority }
      }
    }
    return best
  })

  /** What a click lists: the dot clicked (the one on top, which the hover label names) and each other
   * route's checkpoint drawn on it, its centre within NEAR_PX px (at the ends and on shared roads). One
   * per route, the spotlighted route first, then the others in ranking order. */
  const stopsNear = useEffectEvent((point: { x: number; y: number }, touch: boolean): CardStop[] => {
    const map = mapHandle.current
    const routes = shown.current?.plan.routes
    const clicked = pick(point, touch)
    if (!map || !routes || !clicked) return []
    const { lon, lat } = routes[clicked.route].checkpoints[clicked.index]
    const at = map.project([lon, lat])
    const stops = routes.flatMap((route, r): CardStop[] => {
      if (r === clicked.route) return [{ route: r, index: clicked.index }]
      const [nearest] = route.checkpoints
        .map((checkpoint, index) => {
          const dot = map.project([checkpoint.lon, checkpoint.lat])
          return { route: r, index, distance: Math.hypot(dot.x - at.x, dot.y - at.y) }
        })
        .filter(stop => stop.distance <= NEAR_PX)
        .sort((a, b) => a.distance - b.distance)
      return nearest ? [nearest] : []
    })
    const pointed = routes.findIndex(route => route.id === spotlight)
    const lit = pointed >= 0 ? pointed : routes.findIndex(route => route.recommended)
    return stops.sort((a, b) => Number(b.route === lit) - Number(a.route === lit) || routes[a.route].rank - routes[b.route].rank)
  })

  const hideTooltip = useEffectEvent(() => {
    tooltipRef.current?.remove()
    tipAt.current = null
  })

  /** Label the checkpoint under the mouse with its ETA and risk. Not one the open card lists: the card
   * already says the same. */
  const showTooltip = useEffectEvent((hit: { route: number; index: number } | null) => {
    const map = mapHandle.current
    const routeInfo = hit ? shown.current?.plan.routes[hit.route] : undefined
    if (!map || !hit || !routeInfo) return hideTooltip()
    const id = checkpointKey(hit.route, hit.index)
    if (cardStopsRef.current.includes(id)) return hideTooltip()
    if (id === tipAt.current) return
    const checkpoint = routeInfo.checkpoints[hit.index]
    tooltipRef.current ??= new Popup({
      offset: 10,
      maxWidth: 'none',
      focusAfterOpen: false,
      closeButton: false,
      closeOnClick: false,
      className: 'cp-tip',
    })
    tooltipRef.current.setLngLat([checkpoint.lon, checkpoint.lat]).setDOMContent(buildCheckpointTooltip(routeInfo, hit.index))
    if (!tooltipRef.current.isOpen()) tooltipRef.current.addTo(map)
    tipAt.current = id
  })

  /** Keep the view a card is about to move, to go back to once it closes. */
  const keepView = useEffectEvent((map: MapLibreMap) => {
    beforeCard.current ??= { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() }
  })

  /** The user is done with the cards: back to the view they moved, unless the user has moved it since. */
  const returnView = useEffectEvent(() => {
    const before = beforeCard.current
    beforeCard.current = null
    if (before && !lost.current) mapHandle.current?.easeTo({ ...before, duration: 350 })
  })

  /** Close the open card with its closing animation; `giveFocusBack` when the user closed it from the card. */
  const closeCard = useEffectEvent((giveFocusBack: boolean) => {
    const map = mapHandle.current
    const popup = cardRef.current
    cardRef.current = null
    if (map && map.getSource(SOURCE_IDS.checkpoints)) {
      for (const id of cardStopsRef.current) map.setFeatureState({ source: SOURCE_IDS.checkpoints, id }, { selected: false })
    }
    cardStopsRef.current = []
    if (popup) fadeOut(popup)
    if (giveFocusBack) {
      if (returnTo.current?.isConnected) returnTo.current.focus()
      else map?.getCanvas().focus({ preventScroll: true }) // the phone page mustn't jump
    }
    returnTo.current = null
  })

  /** The ride ends. `here`: the user took hold of the map, so the camera stays where they are. */
  const endRide = useEffectEvent((here: boolean) => {
    if (!riding) return
    stay.current = here
    onRide?.(false)
  })

  /** Open the card for the checkpoints a click lists (stopsNear), anchored at the first. A card already open
   * closes as this one opens, each with its animation. */
  const openCard = useEffectEvent((stops: { route: number; index: number }[], from: HTMLElement | null = null) => {
    const map = mapHandle.current
    const routes = shown.current?.plan.routes
    if (!map || !routes || stops.length === 0) return
    endRide(true) // a card can't be read while its dot drives away
    hideTooltip() // the card says the same, and more
    const ids = stops.map(stop => checkpointKey(stop.route, stop.index))
    // Already open: a second click changes nothing.
    if (cardRef.current && ids.length === cardStopsRef.current.length && ids.every((id, i) => id === cardStopsRef.current[i])) return
    closeCard(false)
    returnTo.current = from
    const first = routes[stops[0].route].checkpoints[stops[0].index]
    const popup = new Popup({
      maxWidth: 'min(340px, calc(100vw - 32px))',
      offset: 12,
      focusAfterOpen: false, // focused below, once the card is in view
      closeButton: false, // the card has its own, so closing can animate
      closeOnClick: false, // map clicks are handled below
      className: `cp-popup cp-level-${first.level ?? 'none'}`, // the tip takes the first section's colour
    })
    // A card that is already closing ignores its close button and Escape: they would close its successor.
    const close = () => {
      if (cardRef.current !== popup) return
      closeCard(true)
      returnView()
    }
    const container = map.getContainer()
    const card = buildCheckpointCard(
      stops.map(stop => ({ route: routes[stop.route], index: stop.index })),
      close,
    )
    // A long list scrolls inside the card. Set before the card is placed: MapLibre picks the side of the
    // dot it hangs on from its height.
    const cardMaxHeight = stops.length > 1 ? listMaxHeight(clearArea(container)) : null
    if (cardMaxHeight !== null) card.style.maxHeight = `${cardMaxHeight}px`
    popup.setLngLat([first.lon, first.lat]).setDOMContent(card).addTo(map)
    cardRef.current = popup
    cardStopsRef.current = ids
    for (const id of ids) map.setFeatureState({ source: SOURCE_IDS.checkpoints, id }, { selected: true })
    const element = popup.getElement()
    if (!element) return
    element.addEventListener('keydown', event => {
      if (event.key === 'Escape') close()
    })
    const controls = [...container.querySelectorAll('.maplibregl-ctrl-top-right .maplibregl-ctrl')].map(control => control.getBoundingClientRect())
    const area = clearArea(container)
    if (area) {
      const { left, top } = container.getBoundingClientRect()
      const onPage = ({ lon, lat }: { lon: number; lat: number }) => {
        const { x, y } = map.project([lon, lat])
        return { x: x + left, y: y + top }
      }
      popup.options.anchor = cardSide(onPage(first), element.getBoundingClientRect(), area, controls, routes.flatMap(route => route.checkpoints.map(onPage)))
      popup.setOffset(12) // places it again
    }
    const shift = cardNudge(element.getBoundingClientRect(), area, controls)
    if (shift.x !== 0 || shift.y !== 0) {
      keepView(map)
      // Put the dot where the card needs it. (panBy moves a tilted map by the ground in its middle, which
      // near the edges is much too far.)
      const dot = map.project([first.lon, first.lat])
      const { clientWidth: width, clientHeight: height } = container
      map.easeTo({ center: [first.lon, first.lat], offset: [dot.x + shift.x - width / 2, dot.y + shift.y - height / 2], duration: 250 })
    }
    element.querySelector<HTMLElement>('.cp-close')?.focus({ preventScroll: true })
  })

  /** Open a checkpoint asked for outside the map, bringing the map and then the checkpoint into view. */
  const openRequested = useEffectEvent(({ route, index, from }: CheckpointRequest) => {
    const map = mapHandle.current
    const checkpoint = shown.current?.plan.routes[route]?.checkpoints[index]
    if (!map || !checkpoint || lost.current) return
    const element = map.getContainer()
    if (stacked) element.scrollIntoView({ block: 'center' }) // at once: the card is placed by where the map is now
    const at: [number, number] = [checkpoint.lon, checkpoint.lat]
    const { x, y } = map.project(at)
    const visible = x > EDGE && y > EDGE && x < element.clientWidth - EDGE && y < element.clientHeight - EDGE
    if (!visible) {
      keepView(map)
      map.jumpTo({ center: at })
    }
    openCard([{ route, index }], from)
  })

  /** Ride with the lit route's truck: each frame the camera closes part of the way to just behind it, and
   * turns with the road more slowly than the truck does, so bends don't swing the whole map. */
  const ride = useEffectEvent((elapsed: number) => {
    const map = mapHandle.current
    const current = shown.current
    if (!map || !current || lost.current || truckMoment.current === null) return
    const lit = litRoute(current.plan, spotlight)
    const track = current.tracks.find(candidate => candidate.id === lit)
    if (!track || track.line.points.length === 0) return
    const { at, bearing } = truckWhere(track, truckMoment.current)
    const still = wantsCalmMotion()
    const near = still ? 1 : 1 - Math.exp(-elapsed / RIDE_MS)
    const turn = still ? 1 : 1 - Math.exp(-elapsed / RIDE_TURN_MS)
    const center = map.getCenter()
    const facing = map.getBearing()
    map.jumpTo({
      center: [center.lng + (at[0] - center.lng) * near, center.lat + (at[1] - center.lat) * near],
      zoom: map.getZoom() + (RIDE.zoom - map.getZoom()) * turn,
      pitch: map.getPitch() + (RIDE.pitch - map.getPitch()) * turn,
      bearing: facing + (((bearing - RIDE.aside - facing + 540) % 360) - 180) * turn,
    })
    const checkpoints = current.plan.routes.find(route => route.id === lit)?.checkpoints
    if (checkpoints && !still) veil.current?.step(elapsed, weatherAt(passing(checkpoints, truckMoment.current)))
  })

  const fitTo = useEffectEvent((bounds: LngLatBoundsLike, animate: boolean) => {
    const map = mapHandle.current
    if (!map) return
    moved.current = false
    beforeCard.current = null
    const plan = shown.current?.plan
    const room = clampInsets(map, padding())
    if (plan && tilted && canTilt(plan)) {
      const { clientWidth: width, clientHeight: height } = map.getContainer()
      const points = plan.routes.flatMap(route => route.checkpoints.map(({ lon, lat }): [number, number] => [lon, lat]))
      const camera = fitTilted(points, { width, height, room, maxZoom: MAX_FIT_ZOOM, ...TILT })
      // The first plan opens over its own region and tilts there: flying in from the whole country would
      // load the tiles of every zoom level on the way.
      if (!opened.current) map.jumpTo({ ...FLAT, center: camera.center, zoom: camera.zoom - 0.4 })
      opened.current = true
      map.easeTo({ ...TILT, ...camera, duration: 1_600, animate })
      return
    }
    map.fitBounds(bounds, { padding: room, maxZoom: MAX_FIT_ZOOM, linear: true, duration: 700, animate: animate && opened.current, ...FLAT })
    if (plan) opened.current = true
  })

  /** The trucks as solid models, for the 3D view: again after each zoom, to keep their size on the screen. */
  const drawBodies = useEffectEvent(() => {
    const map = mapHandle.current
    const current = shown.current
    if (!map || !tilted || !current || lost.current || truckMoment.current === null) return
    map.getSource<GeoJSONSource>(SOURCE_IDS.bodies)?.setData(truckBodies(current.tracks, truckMoment.current, map.getZoom(), litRoute(current.plan, spotlight), truckScale(map) * (riding ? RIDE.truck : 1)))
  })

  /** Light the map as the lit route's truck sees it: by day, at dusk or at night. */
  const drawDaylight = useEffectEvent(() => {
    const map = mapHandle.current
    const current = shown.current
    if (!map || !current || lost.current || truckMoment.current === null) return
    const track = current.tracks.find(candidate => candidate.id === litRoute(current.plan, spotlight))
    if (!track || track.line.points.length === 0) return
    const sun = sunAt(truckMoment.current, truckWhere(track, truckMoment.current).at)
    if (Math.abs(sun.altitude - litBy.current) < DAYLIGHT_STEP) return
    litBy.current = sun.altitude
    applyDaylight(map, sun)
  })

  /** Draw each route's truck where it is at `time`, or none. */
  const placeTrucks = useEffectEvent((time: number | null) => {
    const current = shown.current
    truckMoment.current = time
    const data = time !== null && current ? truckPoints(current.tracks, time) : NO_FEATURES
    mapHandle.current?.getSource<GeoJSONSource>(SOURCE_IDS.trucks)?.setData(data)
    drawDaylight()
    drawBodies()
  })

  const drawTowers = useEffectEvent((next: Towers | null) => {
    const heatmap = shown.current?.plan.heatmap
    towers.current = next
    mapHandle.current?.getSource<GeoJSONSource>(SOURCE_IDS.towers)?.setData(next && heatmap ? towerFeatures(heatmap, next) : NO_FEATURES)
  })

  /** Drive the trucks to where they are at `target`, a step a frame, so they turn with the road on the way,
   * while the 3D view's towers rise and sink to the hour's `levels`. At once for a new plan, or when the
   * system asks for reduced motion. */
  const moveTo = useEffectEvent((target: number | null, levels: RiskLevel[]) => {
    cancelAnimationFrame(motionFrame.current)
    if (target === null || truckMoment.current === null || wantsCalmMotion()) {
      placeTrucks(target)
      if (tilted) drawTowers(target === null ? null : towersAt(levels))
      return
    }
    const from = truckMoment.current
    const started = performance.now()
    const pace = hour.pace() // a playing forecast drives at an even speed, one hour running into the next
    let last = started
    let standing = !tilted
    const step = () => {
      const now = performance.now()
      const elapsed = now - last
      last = now
      const share = pace > 0 ? Math.min((now - started) / pace, 1) : 1
      const time = pace > 0 ? from + (target - from) * share : easeToward(truckMoment.current ?? target, target, elapsed)
      if (time !== truckMoment.current) placeTrucks(time)
      if (!standing) {
        const next = growTowers(towers.current ?? towersAt([]), levels, elapsed)
        drawTowers(next.towers)
        standing = next.settled
      }
      if (time !== target || !standing) motionFrame.current = requestAnimationFrame(step)
    }
    motionFrame.current = requestAnimationFrame(step)
  })

  /** Show the slider's hour: colour the heat cells, setting only those whose level changed, and move
   * the trucks and towers to it. */
  const renderHour = useEffectEvent(() => {
    const map = mapHandle.current
    const current = shown.current
    const levels = current?.plan.heatmap.levels
    if (!map || !current || lost.current || !levels || levels.length === 0) return
    const to = Math.min(Math.max(0, hour.get()), levels.length - 1)
    for (const [cell, lvl] of gridUpdates(levels, gridHour.current, to)) {
      map.setFeatureState({ source: SOURCE_IDS.heat, id: gridIdBase.current + cell }, { lvl })
    }
    gridHour.current = to
    const { heatmap } = current.plan
    moveTo(hasHourControl(heatmap) ? Date.parse(heatmap.hours[to]) : null, levels[to])
  })

  /** Put the shown plan on the map: its data, the dots' sizes for its spacing, the spotlight, and the
   * slider's hour (heat squares and trucks). */
  const renderTrip = useEffectEvent(() => {
    const map = mapHandle.current
    if (!map) return
    const current = shown.current
    gridHour.current = null
    const set = (source: string, value: GeoJSON.FeatureCollection | null) =>
      map.getSource<GeoJSONSource>(source)?.setData(value ?? NO_FEATURES)
    set(SOURCE_IDS.heat, current ? gridCells(current.plan.heatmap, gridIdBase.current) : null)
    set(SOURCE_IDS.routes, current?.data.routes ?? null)
    set(SOURCE_IDS.solo, current?.data.solo ?? null)
    set(SOURCE_IDS.plates, current?.data.plates ?? null)
    set(SOURCE_IDS.checkpoints, current?.data.checkpoints ?? null)
    set(SOURCE_IDS.ends, current?.data.ends ?? null)
    for (const source of [SOURCE_IDS.trucks, SOURCE_IDS.bodies, SOURCE_IDS.towers]) set(source, null) // placed by renderHour below
    towers.current = null
    litBy.current = Infinity
    viewRef.current?.show(canTilt(current?.plan), tilted)
    fitRef.current?.show(current !== null)
    showTilted(map, tilted && canTilt(current?.plan))
    if (current) {
      hideBaseNames(map, [current.plan.origin.name, current.plan.destination.name])
      setDotZooms(map, current.data.dots)
      highlightRoute(map, current.plan, spotlight)
      renderHour()
    }
  })

  const switchTrip = useEffectEvent((next: TripPlan | null, nextData: TripFeatures | null) => {
    const map = mapHandle.current
    if (!map) return
    closeCard(false)
    hideTooltip()
    cancelAnimationFrame(motionFrame.current)
    truckMoment.current = null // a new plan's trucks start where they are, without driving there
    // The old squares keep drawing until MapLibre has rebuilt the heat tiles: with ids of their own,
    // they keep their own colours meanwhile instead of taking the new plan's by index.
    gridIdBase.current = gridIdBase.current === 0 ? GRID_ID_SPAN : 0
    shown.current = next && nextData ? { plan: next, data: nextData, tracks: next.routes.map(truckPath) } : null
    if (!lost.current) {
      // Without its graphics the map has no style: the plan is drawn once they are back (restore).
      for (const source of TRIP_SOURCES) map.removeFeatureState({ source })
      renderTrip()
    }
    if (nextData) {
      map.getContainer().querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show')
      map.resize() // the forecast under the map came with the plan and took some of its height
      fitTo(nextData.bounds, true)
    }
  })

  /** The map has its graphics back, and MapLibre has rebuilt its style from a copy: with each source's
   * data, but without the feature-state that colours the heat squares, lights the spotlighted route and
   * its truck, and rings the dots the open card lists. Draw the plan again (in full, as one may have
   * arrived meanwhile), with those. */
  const restore = useEffectEvent(() => {
    const map = mapHandle.current
    lost.current = false
    if (!map) return
    separateBodies(map)
    truckMoment.current = null // the trucks go straight to the slider's hour
    renderTrip()
    for (const id of cardStopsRef.current) map.setFeatureState({ source: SOURCE_IDS.checkpoints, id }, { selected: true })
  })

  useEffect(() => {
    const element = container.current!
    let map: MapLibreMap
    try {
      map = new MapLibreMap({
        container: element,
        style: BASEMAP,
        center: [-96, 38],
        zoom: 3,
        minZoom: 2,
        maxPitch: RIDE.pitch,
        dragRotate: false, // only in the 3D view, and then around, not up and down
        pitchWithRotate: false,
        touchPitch: false,
        renderWorldCopies: false,
        fadeDuration: wantsCalmMotion() ? 0 : 300,
        // The built-in GPU is plenty for this map, towers and all. Asking for the faster one (MapLibre's default) makes
        // laptops with two GPUs switch between them, and the first frame after an idle spell stalls.
        canvasContextAttributes: { powerPreference: 'low-power' },
        locale: { 'Map.Title': 'Map of routes, checkpoints and weather risk' },
        attributionControl: { compact, customAttribution: CREDITS },
      })
    } catch (error) {
      // oxlint-disable-next-line react/set-state-in-effect -- the map could not start: an external failure to show
      setProblem(error instanceof GPUInitializationError ? WEBGL_MISSING : BASEMAP_MISSING)
      return
    }
    mapHandle.current = map
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    viewRef.current = new ViewControl(() => {
      endRide(false)
      setWanted3d(!viewed.current)
    })
    map.addControl(viewRef.current, 'top-right')
    fitRef.current = new FitControl(() => {
      endRide(false)
      if (shown.current) fitTo(shown.current.data.bounds, true)
    })
    map.addControl(fitRef.current, 'top-right')
    veil.current = new WeatherVeil(element.parentElement!)
    map.touchZoomRotate.disableRotation()
    map.keyboard.disableRotation()
    if (!shown.current) fitTo(CONTIGUOUS_US, false)

    // The base map counts as failed if its style never loads, or if not one tile arrives. A failed
    // sprite or a few failed tiles still leave a usable map.
    let styled = false
    let tiles = false
    map.on('style.load', () => {
      if (styled) {
        if (lost.current) restore()
        return
      }
      // The plan doesn't wait for the base map's tiles: a slow tile server must not hide the routes.
      styled = true
      lost.current = false
      addTripLayers(map)
      setReady(true)
    })
    // The browser can take the map's WebGL context away (after sleep, a GPU switch or with too many tabs
    // open) and later give it back. Meanwhile the map has no style; MapLibre then rebuilds it from a copy,
    // and 'style.load' above draws the plan's colours and highlights again.
    map.on('webglcontextlost', () => {
      lost.current = true
      cancelAnimationFrame(motionFrame.current)
    })
    map.on('webglcontextrestored', () => {
      if (!styled) map.setStyle(BASEMAP) // MapLibre keeps no copy of a style that hadn't loaded yet
    })
    map.on('sourcedata', event => {
      if (event.tile && !tiles && event.sourceId !== RELIEF_SOURCE) {
        tiles = true
        setProblem(current => (current === BASEMAP_MISSING ? null : current))
      }
      // 'load' would also wait for the relief, which the map reads well without.
      if (tiles && event.isSourceLoaded && event.sourceId !== RELIEF_SOURCE) setArriving(false)
    })
    map.on('load', () => {
      if (!tiles) setProblem(BASEMAP_MISSING)
      setArriving(false)
    })
    map.on('error', event => {
      console.error(event.error) // listening stops MapLibre logging errors itself; keep them visible
      if (!styled) setProblem(BASEMAP_MISSING)
    })
    map.on('zoom', () => drawBodies())
    map.on('movestart', event => {
      if (!event.originalEvent) return
      moved.current = true
      beforeCard.current = null
    })
    map.on('dragstart', () => endRide(true))
    map.on('wheel', () => endRide(true))
    map.on('click', event => {
      const touch = 'pointerType' in event.originalEvent && event.originalEvent.pointerType === 'touch'
      const stops = stopsNear(event.point, touch)
      if (stops.length > 0) openCard(stops)
      else {
        closeCard(false)
        returnView()
      }
    })
    let frame = 0
    const hover = window.matchMedia('(hover: hover)') // a mouse or trackpad; on touch screens a tap opens the card
    map.on('mousemove', event => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const hit = pick(event.point, false)
        map.getCanvas().style.cursor = hit ? 'pointer' : ''
        showTooltip(hover.matches && event.originalEvent.buttons === 0 ? hit : null) // none while a button is held
      })
    })
    // A press can start a drag, and MapLibre sends no mousemove until the drag ends: hide the label at once.
    const leave = () => {
      cancelAnimationFrame(frame)
      hideTooltip()
    }
    map.on('mousedown', leave)
    map.on('mouseout', leave)

    // Fitted routes stay clear of the attribution, whose height varies.
    const region = element.closest<HTMLElement>('.atlas')
    const attribution = element.querySelector('.maplibregl-ctrl-bottom-right')
    const observer = new ResizeObserver(([entry]) => {
      region?.style.setProperty('--attrib-h', `${Math.ceil(entry.contentRect.height)}px`)
    })
    if (attribution) observer.observe(attribution)

    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      cancelAnimationFrame(motionFrame.current)
      cardRef.current?.remove()
      cardRef.current = null
      cardStopsRef.current = []
      tooltipRef.current?.remove()
      tooltipRef.current = null
      tipAt.current = null
      viewRef.current = null
      fitRef.current = null
      veil.current?.remove()
      veil.current = null
      towers.current = null
      map.remove()
      mapHandle.current = null
      setReady(false)
    }
  }, [compact])

  useEffect(() => {
    if (ready) switchTrip(plan, data)
  }, [plan, data, ready])

  /** Switch between the flat map and the 3D view where the map is, keeping the open card. */
  const applyView = useEffectEvent((animate: boolean) => {
    const map = mapHandle.current
    const current = shown.current
    if (!map || !current) return
    const tilt = tilted && canTilt(current.plan)
    for (const handler of [map.touchZoomRotate, map.keyboard]) {
      if (tilt) handler.enableRotation()
      else handler.disableRotation()
    }
    if (tilt) map.dragRotate.enable()
    else map.dragRotate.disable()
    if (!animate) return
    beforeCard.current = null
    if (!riding) {
      if (moved.current) map.easeTo({ ...(tilt ? TILT : FLAT), duration: 600 })
      else fitTo(current.data.bounds, true) // the tilted and the flat map see the routes from different places
    }
    if (lost.current) return // drawn when the graphics are back
    viewRef.current?.show(canTilt(current.plan), tilted)
    showTilted(map, tilt)
    if (tilt) {
      drawBodies()
      renderHour() // the towers rise
    } else drawTowers(null)
  })

  useEffect(() => {
    if (!ready) return
    applyView(viewed.current !== tilted)
    viewed.current = tilted
  }, [tilted, plan, ready])

  const leaveRide = useEffectEvent(() => {
    veil.current?.clear()
    if (stay.current) {
      stay.current = false
      moved.current = true
    } else if (shown.current && !lost.current) fitTo(shown.current.data.bounds, true)
  })

  useEffect(() => {
    if (!ready || !riding) return
    closeCard(false)
    let last = performance.now()
    const step = () => {
      const now = performance.now()
      ride(now - last)
      last = now
      rideFrame.current = requestAnimationFrame(step)
    }
    rideFrame.current = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(rideFrame.current)
      leaveRide()
    }
  }, [riding, ready])

  // The slider can move many times a frame: draw only the latest hour, once per frame.
  useEffect(() => {
    let frame = 0
    const unsubscribe = hour.subscribe(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => renderHour())
    })
    return () => {
      unsubscribe()
      cancelAnimationFrame(frame)
    }
  }, [hour])

  useEffect(() => requests?.subscribe(request => openRequested(request)), [requests])

  useEffect(() => {
    const map = mapHandle.current
    const current = shown.current
    if (!ready || !map || !current || current.plan !== plan) return
    const frame = requestAnimationFrame(() => {
      if (lost.current) return // drawn when the graphics are back
      highlightRoute(map, current.plan, spotlight)
      drawBodies() // where trucks meet, the lit route's is the one shown
    })
    return () => cancelAnimationFrame(frame)
  }, [spotlight, plan, ready])

  useEffect(() => {
    const gestures = mapHandle.current?.cooperativeGestures
    if (stacked) gestures?.enable()
    else gestures?.disable()
  }, [stacked])

  return (
    <div className={`map-frame${riding ? ' is-riding' : ''}`}>
      <div className="map" ref={container} />
      <div className="map-haze" aria-hidden="true" />
      {arriving && !problem && <MapLoader />}
      {/* The live region exists from the start, so a problem shown later is announced. */}
      <div role="status">{problem && <p className="map-problem">{problem}</p>}</div>
    </div>
  )
})

/** The route drawn strongest: the one pointed at, or by default the recommended one. */
function litRoute(plan: TripPlan, pointedAt: string | null): string | null {
  return (plan.routes.find(route => route.id === pointedAt) ?? plan.routes.find(route => route.recommended))?.id ?? null
}

/** One route drawn strongest: the one pointed at (the others fade), or by default the recommended one. */
function highlightRoute(map: MapLibreMap, plan: TripPlan, pointedAt: string | null): void {
  const spotlight = plan.routes.some(route => route.id === pointedAt) ? pointedAt : null
  plan.routes.forEach((route, r) => {
    const spot = spotlight === null ? route.recommended : route.id === spotlight
    const dim = spotlight !== null && route.id !== spotlight
    for (const source of [SOURCE_IDS.routes, SOURCE_IDS.solo, SOURCE_IDS.plates, SOURCE_IDS.trucks, SOURCE_IDS.bodies]) map.setFeatureState({ source, id: r }, { spot, dim })
    const inFocus = spotlight !== null && route.id === spotlight
    route.checkpoints.forEach((_, i) => {
      map.setFeatureState({ source: SOURCE_IDS.checkpoints, id: checkpointKey(r, i) }, { spot: inFocus, dim })
    })
  })
}

/** Solid trucks a little larger than the flat ones, but smaller on a phone's small map. */
function truckScale(map: MapLibreMap): number {
  return map.getContainer().clientWidth < 600 ? 0.75 : 1.2
}

/** The 3D view stands the forecast up: a plan without one stays flat. */
function canTilt(plan: TripPlan | undefined): boolean {
  return plan !== undefined && hasHourControl(plan.heatmap)
}

const DAYLIGHT_STEP = 1.5 // degrees the sun moves before the map is lit again
const RIDE_MS = 160 // how fast the riding camera catches up with the truck
const RIDE_TURN_MS = 650 // and with the road's direction
const MAX_FIT_ZOOM = 10
const EDGE = 48 // px: a checkpoint closer than this to the map's edge is centred before its card opens
const CARD_EXIT_MS = 140 // just over the card's 130 ms closing animation (styles/map.css: cp-fade-out, cp-shrink)
// px between two dots' centres for a click to list both: about a full-size dot's radius, so one mostly
// covers the other. Dots further apart can each be clicked on their own.
const NEAR_PX = 6

/** Remove a card after its closing animation; at once when motion is reduced. */
function fadeOut(popup: Popup): void {
  const element = popup.getElement()
  if (!element || wantsCalmMotion()) {
    popup.remove()
    return
  }
  element.classList.add('is-closing')
  window.setTimeout(() => popup.remove(), CARD_EXIT_MS)
}

/** A checkpoint the open card lists: its route's index in the plan, and its own index on the route. */
interface CardStop {
  route: number
  index: number
}

function ranksHigher(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return false
}

/** The requested padding, shrunk if it would leave less than a quarter of the map to fit into. */
function clampInsets(map: MapLibreMap, wanted: Insets): Insets {
  const { clientWidth: width, clientHeight: height } = map.getContainer()
  const squeezeX = Math.min(1, (width * 0.75) / Math.max(1, wanted.left + wanted.right))
  const squeezeY = Math.min(1, (height * 0.75) / Math.max(1, wanted.top + wanted.bottom))
  return {
    top: wanted.top * squeezeY,
    bottom: wanted.bottom * squeezeY,
    left: wanted.left * squeezeX,
    right: wanted.right * squeezeX,
  }
}
