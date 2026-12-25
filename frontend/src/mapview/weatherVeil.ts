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

