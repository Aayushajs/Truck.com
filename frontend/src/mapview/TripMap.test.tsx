/** TripMap with MapLibre's real Popup and event dispatch; only the WebGL map is faked (jsdom has no
 * WebGL). The fake projects lon/lat linearly and answers queryRenderedFeatures from the data set on it. */

import { act, fireEvent, render, screen } from '@testing-library/react'
import type { CameraOptions } from 'maplibre-gl'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RiskLevel, TripPlan } from '../services/contracts'
import { type CheckpointRequests, createCheckpointRequests } from '../core/checkpointRequests'
import { type HourSignal, makeHourSignal } from '../core/hourSignal'
import { showDayTime } from '../core/clock'
import { CALM_MOTION_QUERY } from '../core/useMediaMatch'
import { makeCheckpoint, makeGrid, makePlan, makeRoute } from '../testing/samples'
import { FLAT, RIDE, TILT } from './depth'
import { GRID_ID_SPAN } from './riskGrid'
import { BASEMAP } from './palette'
import { TripMap } from './TripMap'
import { truckWhere, truckPath } from './truckMotion'

vi.mock('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url', () => ({ default: '/worker.js' }))
vi.mock('./styleLayers', async importOriginal => ({
  ...(await importOriginal<typeof import('./styleLayers')>()),
  addTripLayers: () => {}, // needs a real style
  setDotZooms: () => {},
  hideBaseNames: () => {},
}))
vi.mock('./daylight', async importOriginal => ({
  ...(await importOriginal<typeof import('./daylight')>()),
  applyDaylight: () => {}, // needs a real style too
}))
vi.mock('maplibre-gl', async importOriginal => {
  const real = await importOriginal<typeof import('maplibre-gl')>()
  class MockMap extends real.Evented {
    container: HTMLElement
    _canvasContainer = document.createElement('div')
    canvas = document.createElement('canvas')
    _camera = {
      transform: {
        width: 800,
        height: 600,
        getCoveringTilesDetailsProvider: () => ({ allowWorldCopies: () => false }),
        isLocationOccluded: () => false,
      },
    }
    rotating = false // with two fingers and the keyboard, as only the 3D view allows
    touchZoomRotate = { enableRotation: () => void (this.rotating = true), disableRotation: () => void (this.rotating = false) }
    keyboard = { enableRotation() {}, disableRotation() {} }
    dragRotate = { enable() {}, disable() {} }
    cooperativeGestures = { enable() {}, disable() {} }
    data = new Map<string, GeoJSON.FeatureCollection>()
    states: { source: string; id: number; state: Record<string, boolean | number> }[] = []
    constructor(options: { container: HTMLElement }) {
      super()
      this.container = options.container
      this.canvas.tabIndex = 0
      this._canvasContainer.append(this.canvas)
      this.container.append(this._canvasContainer)
      maps.push(this)
    }
    addControl(control: { onAdd?: (map: unknown) => HTMLElement }) {
      if (control.onAdd) this.container.append(control.onAdd(this))
      return this
    }
    resize() {
      return this
    }
    camera = { center: { lng: -96, lat: 38 }, zoom: 3, bearing: 0, pitch: 0 }
    /** Every camera move lands at once. */
    jumpTo({ center, zoom, bearing, pitch }: CameraOptions) {
      const at = center && real.LngLat.convert(center)
      this.camera = {
        center: at ?? this.camera.center,
        zoom: zoom ?? this.camera.zoom,
        bearing: bearing ?? this.camera.bearing,
        pitch: pitch ?? this.camera.pitch,
      }
      return this
    }
    easeTo(to: CameraOptions) {
      return this.jumpTo(to)
    }
    fitBounds(_: unknown, { bearing, pitch }: CameraOptions) {
      return this.jumpTo({ bearing, pitch }) // where the bounds are doesn't matter here
    }
    getCenter() {
      return this.camera.center
    }
    getZoom() {
      return this.camera.zoom
    }
    getBearing() {
      return this.camera.bearing
    }
    getPitch() {
      return this.camera.pitch
    }
    panBy() {
      return this
    }
    getContainer() {
      return this.container
    }
    getCanvas() {
      return this.canvas
    }
    getCanvasContainer() {
      return this._canvasContainer
    }
    _getUIString() {
      return 'Close popup'
    }
    project(at: [number, number] | { lng: number; lat: number }) {
      const { lng, lat } = Array.isArray(at) ? { lng: at[0], lat: at[1] } : at
      return new real.Point((lng + 110) * 40, (45 - lat) * 40)
    }
    styleGone = false // as MapLibre's map has no style while its WebGL context is lost
    styles: string[] = [] // the styles set after the map was made
    setStyle(url: string) {
      this.styles.push(url)
      return this
    }
    getSource(id: string) {
      if (this.styleGone) return undefined
      return { setData: (data: GeoJSON.FeatureCollection) => this.data.set(id, data) }
    }
    getLayer(id: string) {
      if (this.styleGone) throw new TypeError("Cannot read properties of undefined (reading 'getLayer')")
      return { id } // every layer is there: addTripLayers is left out above
    }
    hidden = new Set<string>()
    setLayoutProperty(layer: string, property: string, value: unknown) {
      if (this.styleGone) throw new TypeError("Cannot read properties of undefined (reading 'setLayoutProperty')")
      if (property !== 'visibility') return
      if (value === 'none') this.hidden.add(layer)
      else this.hidden.delete(layer)
    }
    cleared: string[] = []
    removeFeatureState({ source }: { source: string }) {
      if (this.styleGone) throw new TypeError("Cannot read properties of null (reading 'removeFeatureState')")
      this.cleared.push(source)
    }
    setFeatureState(feature: { source: string; id: number }, state: Record<string, boolean | number>) {
      if (this.styleGone) throw new TypeError("Cannot read properties of null (reading 'setFeatureState')")
      this.states.push({ ...feature, state })
    }
    queryRenderedFeatures(box: [[number, number], [number, number]]) {
      if (this.styleGone) return []
      const [[x0, y0], [x1, y1]] = box
      return (this.data.get('checkpoints')?.features ?? []).filter(feature => {
        const at = this.project((feature.geometry as GeoJSON.Point).coordinates as [number, number])
        return at.x >= x0 && at.x <= x1 && at.y >= y0 && at.y <= y1
      })
    }
    remove() {}
  }
  const maps: MockMap[] = []
  return { ...real, MapLibreMap: MockMap, NavigationControl: class {}, setWorkerUrl: () => {}, __maps: maps }
})

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

interface MockMap {
  fire: (type: string, data?: object) => void
  project: (at: [number, number]) => { x: number; y: number }
  getCanvas: () => HTMLCanvasElement
  getContainer: () => HTMLElement
  states: { source: string; id: number; state: Record<string, boolean | number> }[]
  cleared: string[]
  data: Map<string, GeoJSON.FeatureCollection>
  styleGone: boolean
  styles: string[]
  camera: { center: { lng: number; lat: number }; zoom: number; bearing: number; pitch: number }
  rotating: boolean
  hidden: Set<string>
}

const A = makeRoute('A', { rank: 1 })
A.checkpoints = [
  makeCheckpoint({ mile: 0, lat: 33, lon: -97 }),
  // Its own times, so a test can tell its ETA from the card's other times.
  makeCheckpoint({ mile: 25, lat: 35, lon: -100, level: 1, eta: '2026-10-25T15:20:00Z', forecast_time: '2026-10-25T15:00:00Z', totals_time: '2026-10-25T16:00:00Z' }),
  makeCheckpoint({ mile: 50, lat: 37, lon: -103, level: 2 }),
]
const B = makeRoute('B', { rank: 2, average: 0.1 })
B.checkpoints = B.checkpoints.map((dot, i) => ({ ...dot, lat: 31, lon: -95 + i })) // clear of A's dots: a click opens one
const SAMPLE_PLAN = makePlan([A, B])

async function mountMap(
  options: { plan?: TripPlan | null; spotlight?: string | null; hour?: HourSignal } = {},
): Promise<MockMap> {
  const { plan = SAMPLE_PLAN, spotlight = null, hour = makeHourSignal() } = options
  render(
    <TripMap
      plan={plan}
      spotlight={spotlight}
      stacked={false}
      hour={hour}
      padding={() => ({ top: 0, bottom: 0, left: 0, right: 0 })}
    />,
  )
  const maps = ((await import('maplibre-gl')) as unknown as { __maps: MockMap[] }).__maps
  return maps[maps.length - 1]
}

function load(map: MockMap) {
  act(() => {
    map.fire('style.load')
    map.fire('sourcedata', { tile: {} })
    map.fire('load')
  })
}

function tapAt(map: MockMap, point: { x: number; y: number }) {
  act(() => map.fire('click', { point, originalEvent: new MouseEvent('click') }))
}

function tapDot(map: MockMap, i: number) {
  const dot = A.checkpoints[i]
  tapAt(map, map.project([dot.lon, dot.lat]))
}

/** The open card's title (a card that is closing doesn't count). */
const popupTitle = () => document.querySelector('.cp-popup:not(.is-closing) .cp-title')?.textContent ?? null
const selected = (map: MockMap) =>
  map.states.filter(s => s.source === 'checkpoints' && 'selected' in s.state).map(s => [s.id, s.state.selected])
const issueCard = () => document.querySelector('.map-problem')?.textContent ?? null

afterEach(() => vi.restoreAllMocks())

describe('checkpoint popup', () => {
  it('moves from dot to dot, each click showing the dot clicked and ringing it', async () => {
    const map = await mountMap()
    load(map)
    tapDot(map, 0)
    expect(popupTitle()).toBe('Route A, start (mile 0.0)')
    tapDot(map, 1)
    expect(popupTitle()).toBe('Route A, mile 25.0')
    tapDot(map, 2)
    expect(popupTitle()).toBe('Route A, destination (mile 50.0)')
    expect(document.activeElement?.className).toBe('cp-close')
    expect(selected(map)).toEqual([
      [0, true],
      [0, false],
      [1, true],
      [1, false],
      [2, true],
    ])
  })

  it('animates a card out, then removes it', async () => {
    const map = await mountMap()
    load(map)
    tapDot(map, 1)
    tapAt(map, { x: 5, y: 5 }) // no dot here
    expect(popupTitle()).toBeNull()
    expect(document.querySelectorAll('.cp-popup.is-closing')).toHaveLength(1)
    await new Promise(resolve => setTimeout(resolve, 200))
    expect(document.querySelectorAll('.cp-popup')).toHaveLength(0)
  })

  it('leaves an open card alone when its dot is clicked again', async () => {
    const map = await mountMap()
    load(map)
    tapDot(map, 2)
    const card = document.querySelector('.cp-popup')
    tapDot(map, 2)
    expect(document.querySelectorAll('.cp-popup')).toHaveLength(1)
    expect(document.querySelector('.cp-popup')).toBe(card)
    expect(card?.classList.contains('cp-level-2')).toBe(true) // the tip takes the level's colour
    expect(selected(map)).toEqual([[2, true]])
  })

  it('ignores the close button of a card that is already closing', async () => {
    const map = await mountMap()
    load(map)
    tapDot(map, 0)
    tapDot(map, 2)
    fireEvent.click(document.querySelector('.cp-popup.is-closing .cp-close')!)
    expect(popupTitle()).toBe('Route A, destination (mile 50.0)')
  })

  it('returns focus to the map when closed with Escape or the close button', async () => {
    const map = await mountMap()
    load(map)
    tapDot(map, 1)
    fireEvent.keyDown(document.querySelector('.cp-popup:not(.is-closing)')!, { key: 'Escape' })
    expect(popupTitle()).toBeNull()
    expect(document.activeElement).toBe(map.getCanvas())
    tapDot(map, 2)
    fireEvent.click(document.querySelector('.cp-popup:not(.is-closing) .cp-close')!)
    expect(popupTitle()).toBeNull()
    expect(document.activeElement).toBe(map.getCanvas())
  })
})

describe('overlapping checkpoints', () => {
  /** Three routes from one start to one destination, ranked A, C, B. B's and C's mile 25 are 4 px apart. */
  function sharing(): TripPlan {
    const a = makeRoute('A', { rank: 1 })
    a.checkpoints = [
      makeCheckpoint({ mile: 0, lat: 33, lon: -97 }),
      makeCheckpoint({ mile: 25, lat: 35, lon: -98 }),
      makeCheckpoint({ mile: 50, lat: 37, lon: -103, level: 1 }),
    ]
    const b = makeRoute('B', { rank: 3, average: 0.5 })
    b.checkpoints = [
      makeCheckpoint({ mile: 0, lat: 33, lon: -97 }),
      makeCheckpoint({ mile: 25, lat: 34, lon: -101 }),
      makeCheckpoint({ mile: 60, lat: 37, lon: -103, level: 3 }),
    ]
    const c = makeRoute('C', { rank: 2, average: 0.2 })
    c.checkpoints = [
      makeCheckpoint({ mile: 0, lat: 33, lon: -97 }),
      makeCheckpoint({ mile: 25, lat: 34.1, lon: -101 }),
      makeCheckpoint({ mile: 70, lat: 37, lon: -103, level: 2 }),
    ]
    return makePlan([a, b, c])
  }
  const titles = () => [...document.querySelectorAll('.cp-popup:not(.is-closing) .cp-title')].map(title => title.textContent)
  const destination = (map: MockMap) => map.project([-103, 37])

  it('lists every route’s checkpoint under the pointer, the recommended route first, then by rank', async () => {
    const map = await mountMap({ plan: sharing() })
    load(map)
    tapAt(map, destination(map))
    expect(titles()).toEqual(['Route A, destination (mile 50.0)', 'Route C, destination (mile 70.0)', 'Route B, destination (mile 60.0)'])
  })

  it('puts the route pointed at or pinned on the board first', async () => {
    const map = await mountMap({ plan: sharing(), spotlight: 'B' })
    load(map)
    tapAt(map, destination(map))
    expect(titles()).toEqual(['Route B, destination (mile 60.0)', 'Route A, destination (mile 50.0)', 'Route C, destination (mile 70.0)'])
  })

  it('gives each checkpoint its full details, under one close button', async () => {
    const map = await mountMap({ plan: sharing() })
    load(map)
    tapAt(map, destination(map))
    const card = document.querySelector('.cp-popup')!
    const sections = [...card.querySelectorAll('.cp')]
    expect(sections.map(section => section.className)).toEqual(['cp cp-level-1', 'cp cp-level-2', 'cp cp-level-3'])
    expect(sections.map(section => section.querySelector('.pill-level')?.textContent)).toEqual(['Moderate', 'High', 'Severe'])
    expect(sections.map(section => section.querySelectorAll('.cp-times dt, .cp-factors th').length)).toEqual([7, 7, 7])
    expect(card.querySelectorAll('.cp-close')).toHaveLength(1)
    expect(document.activeElement).toBe(sections[0].querySelector('.cp-close'))
    expect(card.classList.contains('cp-level-1')).toBe(true) // the tip takes the first section's colour
  })

  it('rings every listed dot, and lets them all go when the card closes', async () => {
    const map = await mountMap({ plan: sharing() })
    load(map)
    tapAt(map, destination(map))
    expect(selected(map)).toEqual([
      [2, true], // A's destination (route 0, checkpoint 2)
      [20_002, true], // C's
      [10_002, true], // B's
    ])
    fireEvent.click(document.querySelector('.cp-popup:not(.is-closing) .cp-close')!)
    expect(selected(map).slice(3)).toEqual([
      [2, false],
      [20_002, false],
      [10_002, false],
    ])
  })

  it('lists each other route once, at its checkpoint nearest the dot clicked', async () => {
    const a = makeRoute('A', { rank: 1 })
    a.checkpoints = [makeCheckpoint({ mile: 0, lat: 35, lon: -98 }), makeCheckpoint({ mile: 25, lat: 37, lon: -100 })]
    const b = makeRoute('B', { rank: 2 })
    b.checkpoints = [
      makeCheckpoint({ mile: 0, lat: 34.875, lon: -98 }), // 5 px from A's start
      makeCheckpoint({ mile: 10, lat: 35.1, lon: -98 }), // 4 px
      makeCheckpoint({ mile: 20, lat: 36, lon: -99 }),
    ]
    const map = await mountMap({ plan: makePlan([a, b]) })
    load(map)
    tapAt(map, map.project([-98, 35]))
    expect(titles()).toEqual(['Route A, start (mile 0.0)', 'Route B, mile 10.0'])
  })

  it('leaves out another route’s dot beside the one clicked, which can be clicked on its own', async () => {
    const a = makeRoute('A', { rank: 1 })
    a.checkpoints = [makeCheckpoint({ mile: 0, lat: 33, lon: -97 }), makeCheckpoint({ mile: 50, lat: 37, lon: -103 })]
    const b = makeRoute('B', { rank: 2 })
    b.checkpoints = [makeCheckpoint({ mile: 0, lat: 33, lon: -97 }), makeCheckpoint({ mile: 52, lat: 37, lon: -102.75 })] // 10 px
    const map = await mountMap({ plan: makePlan([a, b]) })
    load(map)
    tapAt(map, map.project([-103, 37]))
    expect(titles()).toEqual(['Route A, destination (mile 50.0)'])
    tapAt(map, map.project([-102.75, 37]))
    expect(titles()).toEqual(['Route B, destination (mile 52.0)'])
  })

  it('keeps its order while the spotlight moves', async () => {
    const props = {
      stacked: false,
      hour: makeHourSignal(),
      padding: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    }
    const plan = sharing()
    const view = render(<TripMap plan={plan} spotlight={null} {...props} />)
    const maps = ((await import('maplibre-gl')) as unknown as { __maps: MockMap[] }).__maps
    const map = maps[maps.length - 1]
    load(map)
    tapAt(map, destination(map))
    view.rerender(<TripMap plan={plan} spotlight="B" {...props} />) // the route list pointed at
    expect(titles()).toEqual(['Route A, destination (mile 50.0)', 'Route C, destination (mile 70.0)', 'Route B, destination (mile 60.0)'])
  })

  it('leaves the card alone when the same dots are clicked again, and replaces it for others', async () => {
    const map = await mountMap({ plan: sharing() })
    load(map)
    tapAt(map, destination(map))
    const card = document.querySelector('.cp-popup')
    tapAt(map, { x: destination(map).x + 2, y: destination(map).y }) // the same three dots
    expect(document.querySelector('.cp-popup:not(.is-closing)')).toBe(card)
    tapAt(map, map.project([-98, 35])) // A's mile 25, alone
    expect(titles()).toEqual(['Route A, mile 25.0'])
  })

  it('shows no hover label for a dot the card lists', async () => {
    withViewport({ hover: true })
    const map = await mountMap({ plan: sharing() })
    load(map)
    tapAt(map, destination(map))
    await hoverOver(map, destination(map)) // B's Severe dot is on top here, and the card lists it
    expect(tooltipText()).toBeNull()
    await hoverOver(map, map.project([-98, 35]))
    expect(tooltipText()).toBe('Route A, mile 25.0')
  })

  it('scrolls a list taller than the map inside the card', async () => {
    const map = await mountMap({ plan: sharing() })
    load(map)
    vi.spyOn(map.getContainer(), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600))
    tapAt(map, destination(map))
    // 600 px, less 12 px at the top and bottom, and 40 px for the tip and the dot (listMaxHeight)
    expect(document.querySelector<HTMLElement>('.cp-popup .cp-stack')?.style.maxHeight).toBe('536px')
  })
})

/** Pretend the device has a mouse or trackpad (`(hover: hover)`), and whether the system asks for reduced motion. */
function withViewport({ hover = false, reducedMotion = false }: { hover?: boolean; reducedMotion?: boolean }) {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    query =>
      ({
        matches: (hover && query === '(hover: hover)') || (reducedMotion && query === CALM_MOTION_QUERY),
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList,
  )
}

/** Move the mouse to a point (with `buttons` held), then let the frame that handles it run. */
async function hoverOver(map: MockMap, point: { x: number; y: number }, buttons = 0) {
  act(() => map.fire('mousemove', { point, originalEvent: new MouseEvent('mousemove', { buttons }) }))
  await act(() => new Promise(resolve => requestAnimationFrame(resolve)))
}

const dotPosition = (map: MockMap, i: number) => map.project([A.checkpoints[i].lon, A.checkpoints[i].lat])
const tooltipText = () => document.querySelector('.cp-tip .cp-tip-title')?.textContent ?? null

describe('hover label', () => {
  it('labels the dot under the mouse with its ETA and risk, and goes when the mouse leaves', async () => {
    withViewport({ hover: true })
    const map = await mountMap()
    load(map)
    await hoverOver(map, dotPosition(map, 1))
    expect(tooltipText()).toBe('Route A, mile 25.0')
    expect(document.querySelector('.cp-tip')?.textContent).toContain(`ETA ${showDayTime('2026-10-25T15:20:00Z')}`)
    expect(document.querySelector('.cp-tip .pill-level')?.textContent).toBe('Moderate')
    expect(map.getCanvas().style.cursor).toBe('pointer')
    await hoverOver(map, dotPosition(map, 2))
    expect(tooltipText()).toBe('Route A, destination (mile 50.0)')
    expect(document.querySelectorAll('.cp-tip')).toHaveLength(1)
    await hoverOver(map, { x: 5, y: 5 }) // no dot here
    expect(tooltipText()).toBeNull()
    await hoverOver(map, dotPosition(map, 1))
    act(() => map.fire('mouseout'))
    expect(tooltipText()).toBeNull()
  })

  it('gives way to the card', async () => {
    withViewport({ hover: true })
    const map = await mountMap()
    load(map)
    await hoverOver(map, dotPosition(map, 1))
    tapDot(map, 1)
    expect(tooltipText()).toBeNull() // the card opened in its place
    await hoverOver(map, dotPosition(map, 1))
    expect(tooltipText()).toBeNull() // the card already shows this checkpoint
  })

  it('goes when the mouse is pressed, as a drag may start, and stays away while a button is held', async () => {
    withViewport({ hover: true })
    const map = await mountMap()
    load(map)
    await hoverOver(map, dotPosition(map, 2))
    expect(tooltipText()).toBe('Route A, destination (mile 50.0)')
    act(() => map.fire('mousedown', { point: dotPosition(map, 2), originalEvent: new MouseEvent('mousedown', { buttons: 1 }) }))
    expect(tooltipText()).toBeNull() // MapLibre sends no mousemove during a drag, so the press must hide it
    await hoverOver(map, dotPosition(map, 2), 1)
    expect(tooltipText()).toBeNull()
  })

  it('shows no label on touch screens, where a tap opens the card', async () => {
    withViewport({})
    const map = await mountMap()
    load(map)
    await hoverOver(map, dotPosition(map, 1))
    expect(tooltipText()).toBeNull()
    expect(map.getCanvas().style.cursor).toBe('pointer')
  })

  /** Routes A (recommended) and B ending at the same place, A's last dot Low and B's Severe. */
  function sharedEnd(): TripPlan {
    const a = makeRoute('A', { rank: 1 })
    a.checkpoints = [makeCheckpoint({ mile: 0, lat: 33, lon: -97 }), makeCheckpoint({ mile: 50, lat: 37, lon: -103 })]
    const b = makeRoute('B', { rank: 2, average: 0.5 })
    b.checkpoints = [makeCheckpoint({ mile: 0, lat: 33, lon: -97 }), makeCheckpoint({ mile: 60, lat: 37, lon: -103, level: 3 })]
    return makePlan([a, b])
  }

  it('names the dot drawn on top where two routes share a place', async () => {
    withViewport({ hover: true })
    const map = await mountMap({ plan: sharedEnd() })
    load(map)
    await hoverOver(map, map.project([-103, 37]))
    expect(tooltipText()).toBe('Route B, destination (mile 60.0)') // B's Severe dot is drawn over A's Low one
  })

  it('names the pointed-at route’s dot where two routes share a place', async () => {
    withViewport({ hover: true })
    const map = await mountMap({ plan: sharedEnd(), spotlight: 'A' })
    load(map)
    await hoverOver(map, map.project([-103, 37]))
    expect(tooltipText()).toBe('Route A, destination (mile 50.0)') // A's dots are drawn on top while it is pointed at
  })
})

describe('heatmap', () => {
  it('colours the cells for the slider hour, then only the cells that change, once a frame', async () => {
    const hour = makeHourSignal()
    const withRiskGrid = makePlan([A, makeRoute('B', { rank: 2, average: 0.1 })], {
      heatmap: {
        cell_deg: 0.5,
        band_miles: 30,
        cells: [
          [-97.5, 33, -97, 33.5],
          [-97, 33, -96.5, 33.5],
        ],
        hours: ['2026-10-25T14:00:00Z', '2026-10-25T15:00:00Z', '2026-10-25T16:00:00Z'],
        levels: [
          [0, null],
          [0, 2],
          [3, 2],
        ],
      },
    })
    const map = await mountMap({ plan: withRiskGrid, hour })
    load(map)
    const heat = () => map.states.filter(s => s.source === 'heat').map(s => [s.id % GRID_ID_SPAN, s.state.lvl])
    expect(heat()).toEqual([
      [0, 0],
      [1, -1], // No data
    ])
    act(() => {
      hour.set(1)
      hour.set(2) // two moves in one frame: only the last is drawn
    })
    await act(() => new Promise(resolve => requestAnimationFrame(resolve)))
    expect(heat().slice(2)).toEqual([
      [0, 3],
      [1, 2],
    ])
  })
})

describe('heatmap ids', () => {
  it('gives a new plan’s cells ids the old ones didn’t use, and leaves the old colours alone', async () => {
    const withGridCells = (levels: RiskLevel[]) =>
      makePlan([A], {
        heatmap: {
          cell_deg: 0.5,
          band_miles: 30,
          cells: levels.map((_, i) => [-97 + i * 0.5, 33, -96.5 + i * 0.5, 33.5] as [number, number, number, number]),
          hours: ['2026-10-25T14:00:00Z'],
          levels: [levels],
        },
      })
    const props = {
      spotlight: null,
      stacked: false,
      hour: makeHourSignal(),
      padding: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    }
    const view = render(<TripMap plan={withGridCells([2, 2])} {...props} />)
    const maps = ((await import('maplibre-gl')) as unknown as { __maps: MockMap[] }).__maps
    const map = maps[maps.length - 1]
    load(map)
    const gridIds = () => map.states.filter(s => s.source === 'heat').map(s => s.id)
    const first = gridIds()
    view.rerender(<TripMap plan={withGridCells([0, 1, null])} {...props} />)
    const second = gridIds().slice(first.length)
    expect(second).toHaveLength(3)
    expect(second.some(id => first.includes(id))).toBe(false)
    expect(map.cleared).not.toContain('heat')
  })
})

describe('base map problems', () => {
  it('shows no card when only some tiles fail, and still logs the failures', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const map = await mountMap()
    act(() => {
      map.fire('style.load')
      map.fire('error', { error: new Error('one tile failed') })
      map.fire('sourcedata', { tile: {} })
      map.fire('load')
    })
    expect(issueCard()).toBeNull()
    expect(log).toHaveBeenCalledWith(new Error('one tile failed'))
  })

  it('shows the card when the style itself fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const map = await mountMap()
    act(() => map.fire('error', { error: new Error('style failed') }))
    expect(issueCard()).toContain("The base map didn't load.")
  })

  it('shows the card when no tile arrived, and hides it once one does', async () => {
    const map = await mountMap()
    act(() => {
      map.fire('style.load')
      map.fire('load')
    })
    expect(issueCard()).toContain("The base map didn't load.")
    act(() => map.fire('sourcedata', { tile: {} }))
    expect(issueCard()).toBeNull()
  })
})

describe('trucks', () => {
  /** Route A leaves at 14:00 UTC (the slider's +0 h), reaches mile 400 at 20:00 and arrives at 03:00. */
  function driving(): TripPlan {
    const a = makeRoute('A', { rank: 1 })
    a.checkpoints = [
      makeCheckpoint({ mile: 0, eta: '2026-10-25T14:00:00Z' }),
      makeCheckpoint({ mile: 400, eta: '2026-10-25T20:00:00Z' }),
      makeCheckpoint({ mile: 812.6, eta: '2026-10-26T03:00:00Z' }),
    ]
    return makePlan([a, makeRoute('B', { rank: 2, average: 0.1 })], { heatmap: makeGrid() })
  }
  const firstTruck = (map: MockMap) => (map.data.get('trucks')?.features[0]?.geometry as GeoJSON.Point | undefined)?.coordinates
  const afterFrame = () => act(() => new Promise(resolve => requestAnimationFrame(resolve)))

  it('start at the start, follow the slider along each route, and park at the end', async () => {
    withViewport({ reducedMotion: true }) // straight to each hour
    const hour = makeHourSignal()
    const plan = driving()
    const line = plan.routes[0].geometry // heads west and north
    const map = await mountMap({ plan, hour })
    load(map)
    expect(firstTruck(map)).toEqual(line[0])
    act(() => hour.set(6)) // 20:00 UTC: mile 400 of 812.6
    await afterFrame()
    const [lon, lat] = firstTruck(map)!
    expect(lon).toBeLessThan(line[0][0])
    expect(lon).toBeGreaterThan(line[2][0])
    expect(lat).toBeGreaterThan(line[0][1])
    act(() => hour.set(48)) // long after arrival
    await afterFrame()
    expect(firstTruck(map)).toEqual(line[2])
  })

  it('drive along the route to the slider’s new hour instead of jumping there', async () => {
    const hour = makeHourSignal()
    const plan = driving()
    const map = await mountMap({ plan, hour })
    load(map)
    const start = firstTruck(map)!
    const target = truckWhere(truckPath(plan.routes[0]), Date.parse(plan.heatmap.hours[6])).at
    act(() => hour.set(6))
    await afterFrame() // the slider's hour is applied
    await afterFrame() // the first step of the drive
    const [lon] = firstTruck(map)!
    expect(lon).toBeLessThan(start[0]) // under way, west along the route
    expect(lon).toBeGreaterThan(target[0]) // but not there yet
    for (let frame = 0; frame < 120 && firstTruck(map)?.[0] !== target[0]; frame++) await afterFrame()
    expect(firstTruck(map)).toEqual(target)
  })

  it('start a new plan’s trucks in place, even when it arrives mid-drive', async () => {
    const hour = makeHourSignal()
    const props = {
      spotlight: null,
      stacked: false,
      hour,
      padding: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    }
    const view = render(<TripMap plan={driving()} {...props} />)
    const maps = ((await import('maplibre-gl')) as unknown as { __maps: MockMap[] }).__maps
    const map = maps[maps.length - 1]
    load(map)
    act(() => hour.set(6))
    await afterFrame()
    await afterFrame() // the first plan's trucks are under way
    const next = driving()
    next.routes[0].geometry = [
      [-90, 30],
      [-91, 31],
      [-92, 32],
    ]
    view.rerender(<TripMap plan={next} {...props} />)
    const there = truckWhere(truckPath(next.routes[0]), Date.parse(next.heatmap.hours[6])).at
    expect(firstTruck(map)).toEqual(there) // at once, not driving in from the old plan
    await afterFrame()
    await afterFrame()
    expect(firstTruck(map)).toEqual(there) // and the old drive doesn't move it
  })

  it('go with the slider, so a plan without squares has none', async () => {
    const map = await mountMap({ plan: makePlan(driving().routes, { heatmap: makeGrid(0) }) })
    load(map)
    expect(map.data.get('trucks')?.features).toEqual([])
  })

  it('are lit and dimmed with their routes', async () => {
    const map = await mountMap({ plan: driving(), spotlight: 'B' })
    load(map)
    expect(map.states.filter(s => s.source === 'trucks')).toEqual([
      { source: 'trucks', id: 0, state: { spot: false, dim: true } },
      { source: 'trucks', id: 1, state: { spot: true, dim: false } },
    ])
  })
})

describe('waiting for the map', () => {
  it('shows the little truck until the first tiles are drawn', async () => {
    const map = await mountMap()
    const loader = () => document.querySelector('.map-loader')
    expect(loader()).not.toBeNull()
    act(() => map.fire('sourcedata', { tile: {}, sourceId: 'relief', isSourceLoaded: true }))
    expect(loader()).not.toBeNull() // shaded relief alone is not a map
    act(() => map.fire('sourcedata', { tile: {}, sourceId: 'openmaptiles', isSourceLoaded: true }))
    expect(loader()).toBeNull()
  })
})

describe('lost graphics', () => {
  /** As MapLibre does when the browser takes its WebGL context away: the style goes, so sources and
   * queries come back empty and setting feature-state throws. */
  function dropWebgl(map: MockMap) {
    act(() => {
      map.styleGone = true
      map.fire('webglcontextlost', { originalEvent: new Event('webglcontextlost') })
    })
  }
  /** As MapLibre does when the context comes back: the style is rebuilt from a copy, with each source's
   * data but no feature-state, and can be used only once it has loaded, a frame later. */
  function regainWebgl(map: MockMap) {
    act(() => map.fire('webglcontextrestored', { originalEvent: new Event('webglcontextrestored') }))
    act(() => {
      map.styleGone = false
      map.fire('style.load')
    })
  }
  /** Two heat cells over two hours, with the trucks on the slider. */
  function withRiskGrid(routes: TripPlan['routes'], levels: RiskLevel[][]): TripPlan {
    const cells: [number, number, number, number][] = [
      [-97.5, 33, -97, 33.5],
      [-97, 33, -96.5, 33.5],
    ]
    return makePlan(routes, {
      heatmap: { cell_deg: 0.5, band_miles: 30, cells, hours: ['2026-10-25T14:00:00Z', '2026-10-25T15:00:00Z'], levels },
    })
  }
  const afterFrame = () => act(() => new Promise(resolve => requestAnimationFrame(resolve)))
  const heat = (states: MockMap['states']) => states.filter(s => s.source === 'heat').map(s => [s.id % GRID_ID_SPAN, s.state.lvl])
  const lit = (states: MockMap['states'], source: string) => states.filter(s => s.source === source).map(s => [s.id, s.state] as const)

  it('draws the heat colours, the spotlight, the open card’s ring and the trucks’ highlight again', async () => {
    const hour = makeHourSignal()
    const map = await mountMap({ plan: withRiskGrid([A, B], [[0, 1], [2, 3]]), spotlight: 'B', hour })
    load(map)
    act(() => hour.set(1))
    await afterFrame()
    tapDot(map, 1) // A's mile 25
    dropWebgl(map)
    const before = map.states.length
    regainWebgl(map)
    const after = map.states.slice(before)
    expect(heat(after)).toEqual([
      [0, 2],
      [1, 3],
    ])
    for (const source of ['routes', 'route-solo', 'plates', 'trucks']) {
      expect(lit(after, source)).toEqual([
        [0, { spot: false, dim: true }],
        [1, { spot: true, dim: false }],
      ])
    }
    expect(lit(after, 'checkpoints').filter(([, state]) => 'selected' in state)).toEqual([[1, { selected: true }]])
    expect(document.querySelector('.cp-popup .cp-title')?.textContent).toBe('Route A, mile 25.0') // the card stays open
    expect(map.styles).toEqual([]) // MapLibre rebuilt the style itself
  })

  it('puts the trucks back where they are at the slider’s hour', async () => {
    withViewport({ reducedMotion: true }) // parked at the hour, not driving there
    const hour = makeHourSignal()
    const plan = withRiskGrid([A, B], [[0, 1], [2, 3]])
    const map = await mountMap({ plan, hour })
    load(map)
    act(() => hour.set(1))
    await afterFrame()
    dropWebgl(map)
    regainWebgl(map)
    const trucks = map.data.get('trucks')?.features.map(truck => (truck.geometry as GeoJSON.Point).coordinates)
    expect(trucks).toEqual(plan.routes.map(r => truckWhere(truckPath(r), Date.parse(plan.heatmap.hours[1])).at))
  })

  it('loads the base map again when the graphics went before it had loaded', async () => {
    const map = await mountMap()
    dropWebgl(map) // before 'style.load': MapLibre keeps no copy of the style to rebuild
    act(() => map.fire('webglcontextrestored', { originalEvent: new Event('webglcontextrestored') }))
    expect(map.styles).toEqual([BASEMAP])
    map.styleGone = false
    load(map) // the style loads, then the map with it
    expect(map.data.get('checkpoints')?.features).toHaveLength(6) // and the plan is drawn
  })

  it('holds back the slider, the spotlight and a new plan while the graphics are gone, then draws them', async () => {
    const hour = makeHourSignal()
    const props = {
      stacked: false,
      hour,
      padding: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    }
    const view = render(<TripMap plan={withRiskGrid([A, B], [[0, 0], [1, 2]])} spotlight={null} {...props} />)
    const maps = ((await import('maplibre-gl')) as unknown as { __maps: MockMap[] }).__maps
    const map = maps[maps.length - 1]
    load(map)
    tapDot(map, 1)
    dropWebgl(map)
    const next = withRiskGrid([makeRoute('A', { rank: 1 }), makeRoute('B', { rank: 2, average: 0.1 })], [[0, 0], [4, null]])
    next.routes[0].geometry = [
      [-90, 30],
      [-91, 31],
      [-92, 32],
    ]
    act(() => hour.set(1)) // its squares change colour, but none of this reaches the map, which would throw
    await afterFrame()
    view.rerender(<TripMap plan={next} spotlight="B" {...props} />)
    await afterFrame()
    expect(document.querySelector('.cp-popup:not(.is-closing)')).toBeNull() // a new plan closes the card, as ever
    const before = map.states.length
    regainWebgl(map)
    const after = map.states.slice(before)
    expect(heat(after)).toEqual([
      [0, 4],
      [1, -1], // No data
    ])
    expect(lit(after, 'routes')).toEqual([
      [0, { spot: false, dim: true }],
      [1, { spot: true, dim: false }],
    ])
    expect(lit(after, 'checkpoints').filter(([, state]) => 'selected' in state)).toEqual([]) // the old card's ring went with it
    expect(map.data.get('checkpoints')?.features).toHaveLength(6) // the new plan's dots
    const truck = (map.data.get('trucks')?.features[0]?.geometry as GeoJSON.Point | undefined)?.coordinates
    expect(truck).toEqual(truckWhere(truckPath(next.routes[0]), Date.parse(next.heatmap.hours[1])).at) // at the slider's hour, at once
  })

  it('finds no checkpoint under the pointer while the graphics are gone', async () => {
    const map = await mountMap()
    load(map)
    dropWebgl(map)
    tapDot(map, 1)
    expect(popupTitle()).toBeNull()
  })
})

describe('spotlight', () => {
  it('falls back to the recommended route for a letter the plan does not have', async () => {
    const map = await mountMap({ spotlight: 'Z' })
    load(map)
    const routeFeatureStates = map.states.filter(s => s.source === 'routes')
    expect(routeFeatureStates).toEqual([
      { source: 'routes', id: 0, state: { spot: true, dim: false } },
      { source: 'routes', id: 1, state: { spot: false, dim: false } },
    ])
  })
})

describe('3D view', () => {
  const afterFrame = () => act(() => new Promise(resolve => requestAnimationFrame(resolve)))
  const PADDING = () => ({ top: 0, bottom: 0, left: 0, right: 0 })

  interface Options {
    plan?: TripPlan
    stacked?: boolean
    riding?: boolean
    onRide?: (riding: boolean) => void
    requests?: CheckpointRequests
  }
  /** The map with a forecast on the slider: a Severe square at departure, which clears an hour later. */
  async function mountWithHeat(options: Options = {}) {
    const hour = makeHourSignal()
    const squares = makeGrid()
    squares.levels[0] = [3, 0]
    const props = { plan: makePlan([A, B], { heatmap: squares }), spotlight: null, stacked: false, hour, padding: PADDING, ...options }
    const view = render(<TripMap {...props} />)
    const maps = ((await import('maplibre-gl')) as unknown as { __maps: MockMap[] }).__maps
    const map = maps[maps.length - 1]
    load(map)
    return { map, hour, update: (next: Options) => view.rerender(<TripMap {...props} {...next} />) }
  }
  const button = () => screen.getByRole('button', { name: '3D view' })
  const towers = (map: MockMap) => map.data.get('towers')?.features ?? []
  const view = ({ camera: { pitch, bearing } }: MockMap) => ({ pitch, bearing })

  it('stands the squares at risk up, and lies flat again at the press of its button', async () => {
    withViewport({ reducedMotion: true }) // towers at their height at once
    const { map } = await mountWithHeat()
    expect(button().getAttribute('aria-pressed')).toBe('true')
    expect(view(map)).toEqual(TILT)
    expect(map.rotating).toBe(true)
    // The Severe square, as a shaft and its cap; the Low one stays on the ground.
    expect(towers(map).map(tower => tower.properties?.part)).toEqual(['shaft', 'cap'])
    expect(map.hidden).toEqual(new Set(['trucks', 'trucks-spot'])) // solid trucks stand in for the flat ones

    fireEvent.click(button())
    expect(button().getAttribute('aria-pressed')).toBe('false')
    expect(view(map)).toEqual(FLAT)
    expect(map.rotating).toBe(false)
    expect(towers(map)).toEqual([])
    expect(map.hidden.has('trucks')).toBe(false)
  })

  it('lets the towers sink when the slider moves to a calm hour', async () => {
    const { map, hour } = await mountWithHeat()
    const height = () => (towers(map)[0]?.properties?.height as number | undefined) ?? 0
    for (let frame = 0; frame < 120 && height() === 0; frame++) await afterFrame()
    act(() => hour.set(1))
    for (let frame = 0; frame < 120 && height() > 0; frame++) await afterFrame()
    expect(towers(map)).toEqual([])
  })

  it('starts flat on a phone', async () => {
    const { map } = await mountWithHeat({ stacked: true })
    expect(button().getAttribute('aria-pressed')).toBe('false')
    expect(view(map)).toEqual(FLAT)
  })

  it('has no button for a plan without a forecast to stand up', async () => {
    await mountWithHeat({ plan: SAMPLE_PLAN })
    expect(screen.queryByRole('button', { name: '3D view' })).toBeNull()
  })

  it('rides with the lit route’s truck, until the user takes the map', async () => {
    withViewport({ reducedMotion: true }) // the camera is at the truck at once
    const onRide = vi.fn()
    const { map, update } = await mountWithHeat({ onRide })
    act(() => map.fire('dragstart'))
    expect(onRide).not.toHaveBeenCalled() // there is no ride to end
    update({ onRide, riding: true })
    await afterFrame()
    const [lng, lat] = A.geometry[0] // both trucks wait at the start
    expect(map.camera.center.lng).toBeCloseTo(lng, 6)
    expect(map.camera.center.lat).toBeCloseTo(lat, 6)
    expect([map.camera.zoom, map.camera.pitch]).toEqual([RIDE.zoom, RIDE.pitch])
    act(() => map.fire('dragstart'))
    expect(onRide.mock.calls).toEqual([[false]])
    update({ onRide, riding: false })
    expect(map.camera.center.lat).toBeCloseTo(lat, 6) // the camera stays where the user took it
  })

  it('opens a checkpoint asked for from the table, and gives the focus back when its card closes', async () => {
    const requests = createCheckpointRequests()
    await mountWithHeat({ requests })
    const from = document.body.appendChild(document.createElement('button'))
    act(() => requests.ask({ route: 0, index: 1, from }))
    expect(popupTitle()).toBe('Route A, mile 25.0')
    fireEvent.click(document.querySelector('.cp-popup:not(.is-closing) .cp-close')!)
    expect(document.activeElement).toBe(from)
    from.remove()
  })
})
