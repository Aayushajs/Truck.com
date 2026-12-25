/** The weather round the truck while the camera rides with it: rain, snow and blowing dust drawn over the
 * map, as heavy as the forecast at the checkpoint the truck is passing. Nothing is drawn in calm, dry air. */

import type { RouteCheckpoint } from '../services/contracts'

const DROPS = { rain: 260, snow: 240, wind: 46 } // at full strength
const FULL = { rain: 0.5, snow: 1.5, wind: 45 } // in/hr, in/hr and mph: about where Severe begins
const WINDY = 15 // mph: below this the air shows no streaks
const EASE_MS = 500

export interface Weather {
  rain: number // each 0 to 1
  snow: number
  wind: number
}

const CALM: Weather = { rain: 0, snow: 0, wind: 0 }

/** How strongly to draw a checkpoint's forecast. A trace still shows as a little. */
export function weatherAt(checkpoint: RouteCheckpoint | undefined): Weather {
  if (!checkpoint) return CALM
  const strength = (value: number | null, full: number) => (value === null || value <= 0 ? 0 : Math.min(1, 0.15 + (0.85 * value) / full))
  const wind = checkpoint.wind_mph ?? 0
  return {
    rain: strength(checkpoint.rain_in_hr, FULL.rain),
    snow: strength(checkpoint.snow_in_hr, FULL.snow),
    wind: wind < WINDY ? 0 : Math.min(1, (wind - WINDY) / (FULL.wind - WINDY)),
  }
}

/** Draws the falling weather on its own canvas over the map; `step` once a frame, `clear` when the ride ends. */
export class WeatherVeil {
  private readonly canvas = document.createElement('canvas')
  private readonly shown: Weather = { ...CALM }
  private seeds = Array.from({ length: 260 }, () => [Math.random(), Math.random(), 0.5 + Math.random() / 2])
  private clock = 0

  constructor(frame: HTMLElement) {
    this.canvas.className = 'weather-veil'
    this.canvas.setAttribute('aria-hidden', 'true')
    frame.append(this.canvas)
  }

  step(elapsed: number, target: Weather): void {
    const near = 1 - Math.exp(-elapsed / EASE_MS)
    for (const kind of ['rain', 'snow', 'wind'] as const) this.shown[kind] += (target[kind] - this.shown[kind]) * near
    const { rain, snow, wind } = this.shown
    const width = this.canvas.clientWidth
    const height = this.canvas.clientHeight
    if (this.canvas.width !== width || this.canvas.height !== height) Object.assign(this.canvas, { width, height })
    const context = this.canvas.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, width, height)
    if (Math.max(rain, snow, wind) < 0.02) return
    this.clock += Math.min(elapsed, 100) / 1000
    const lean = 0.12 + wind * 0.9 // the wind blows it aside

    const wrap = (value: number, size: number) => ((value % size) + size) % size
    context.lineCap = 'round'
    if (rain > 0.02) {
      context.strokeStyle = 'rgba(214, 232, 246, 0.55)'
      context.lineWidth = 1.2
      context.beginPath()
      for (const [x, y, near] of this.seeds.slice(0, rain * DROPS.rain)) {
        const top = wrap(y * height + this.clock * 900 * near, height + 40) - 40
        const left = wrap(x * width + this.clock * 900 * near * lean, width + 40) - 20
        context.moveTo(left, top)
        context.lineTo(left + 22 * near * lean, top + 22 * near)
      }
      context.stroke()
    }
    if (snow > 0.02) {
      context.fillStyle = 'rgba(255, 255, 255, 0.85)'
      context.beginPath()
      for (const [x, y, near] of this.seeds.slice(0, snow * DROPS.snow)) {
        const top = wrap(y * height + this.clock * 130 * near, height + 10) - 5
        const left = wrap(x * width + this.clock * 130 * lean * 2.4 * near + Math.sin(this.clock * 1.6 + x * 40) * 10, width + 10) - 5
        const radius = 0.8 + 2 * near * near
        context.moveTo(left + radius, top)
        context.arc(left, top, radius, 0, 2 * Math.PI)
      }
      context.fill()
    }
    if (wind > 0.02) {
      context.strokeStyle = 'rgba(255, 255, 255, 0.32)'
      context.lineWidth = 1.4
      context.beginPath()
      for (const [x, y, near] of this.seeds.slice(0, Math.ceil(wind * DROPS.wind))) {
        const length = 60 + 130 * near * wind
        const left = wrap(x * width * 1.4 + this.clock * (380 + 700 * wind) * near, width + 2 * length) - length
        const top = y * height
        context.moveTo(left, top)
        context.quadraticCurveTo(left + length / 2, top - 7 * near, left + length, top)
      }
      context.stroke()
    }
  }

  clear(): void {
    Object.assign(this.shown, CALM)
    this.canvas.getContext('2d')?.clearRect(0, 0, this.canvas.width, this.canvas.height)
  }

  remove(): void {
    this.canvas.remove()
  }
}
