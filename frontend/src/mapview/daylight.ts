/** The time of day on the map: where the sun stands over the truck at the slider's hour, and how that
 * lights the land and the sky. */

import type { MapLibreMap } from 'maplibre-gl'
import { type LonLat, DEG_TO_RAD } from './polyline'

const DAY_MS = 86_400_000
const J2000_MS = Date.UTC(2000, 0, 1, 12)

export interface Sun {
  altitude: number // degrees above the horizon
  azimuth: number // degrees clockwise from north
}

/** The sun's place in the sky, by the Astronomical Almanac's short formula: good to a small part of a degree. */
export function sunAt(time: number, [lon, lat]: LonLat): Sun {
  const days = (time - J2000_MS) / DAY_MS
  const anomaly = (357.528 + 0.9856003 * days) * DEG_TO_RAD
  const mean = 280.46 + 0.9856474 * days
  const ecliptic = (mean + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * DEG_TO_RAD
  const axis = (23.439 - 0.0000004 * days) * DEG_TO_RAD
  const ascension = Math.atan2(Math.cos(axis) * Math.sin(ecliptic), Math.cos(ecliptic))
  const declination = Math.asin(Math.sin(axis) * Math.sin(ecliptic))
  const sidereal = (280.46062 + 360.98564737 * days + lon) * DEG_TO_RAD
  const hourAngle = sidereal - ascension
  const phi = lat * DEG_TO_RAD
  const altitude = Math.asin(Math.sin(phi) * Math.sin(declination) + Math.cos(phi) * Math.cos(declination) * Math.cos(hourAngle))
  const azimuth = Math.atan2(
    -Math.sin(hourAngle),
    Math.tan(declination) * Math.cos(phi) - Math.sin(phi) * Math.cos(hourAngle),
  )
  return { altitude: altitude / DEG_TO_RAD, azimuth: (azimuth / DEG_TO_RAD + 360) % 360 }
}

/** What it is like outside at a place and time, in a word: the page's clock may be hours from the truck's. */
export function lightAt(time: number, at: LonLat): 'Day' | 'Twilight' | 'Night' {
  const { altitude } = sunAt(time, at)
  return altitude > -0.8 ? 'Day' : altitude > -6 ? 'Twilight' : 'Night'
}

type Rgb = [number, number, number]

interface Look {
  altitude: number
  bright: number // the land: 1 is the satellite picture as it is
  saturation: number
  lights: number // how much of the cities' lights shows
  sky: Rgb
  horizon: Rgb
  haze: Rgb
  lamp: Rgb // the light on the towers and trucks
}

