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

/** From night to day. The night is a bright one: the map must still be read. */
const LOOKS: Look[] = [
  { altitude: -12, bright: 0.74, saturation: 0.05, lights: 0.38, sky: [9, 18, 38], horizon: [38, 58, 92], haze: [30, 46, 74], lamp: [196, 212, 255] },
  { altitude: -4, bright: 0.82, saturation: 0.1, lights: 0.18, sky: [31, 52, 96], horizon: [232, 142, 104], haze: [120, 104, 118], lamp: [255, 214, 196] },
  { altitude: 3, bright: 0.92, saturation: 0.12, lights: 0, sky: [84, 134, 190], horizon: [255, 206, 150], haze: [214, 190, 168], lamp: [255, 226, 190] },
  { altitude: 14, bright: 1, saturation: 0.12, lights: 0, sky: [70, 142, 214], horizon: [206, 228, 242], haze: [196, 214, 226], lamp: [255, 250, 240] },
]

export function lookAt(altitude: number): Look {
  const above = LOOKS.findIndex(look => look.altitude >= altitude)
  if (above === 0) return LOOKS[0]
  if (above < 0) return LOOKS[LOOKS.length - 1]
  const [a, b] = [LOOKS[above - 1], LOOKS[above]]
  const t = (altitude - a.altitude) / (b.altitude - a.altitude)
  const mix = (x: number, y: number) => x + (y - x) * t
  const blend = (x: Rgb, y: Rgb): Rgb => [mix(x[0], y[0]), mix(x[1], y[1]), mix(x[2], y[2])]
  return {
    altitude,
    bright: mix(a.bright, b.bright),
    saturation: mix(a.saturation, b.saturation),
    lights: mix(a.lights, b.lights),
    sky: blend(a.sky, b.sky),
    horizon: blend(a.horizon, b.horizon),
    haze: blend(a.haze, b.haze),
    lamp: blend(a.lamp, b.lamp),
  }
}

const css = ([r, g, b]: Rgb) => `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`

/** Light the map as at this sun: the land, the mountains' shading, the sky, and the cities at night. */
export function applyDaylight(map: MapLibreMap, sun: Sun): void {
  const look = lookAt(sun.altitude)
  map.setPaintProperty('satellite', 'raster-brightness-max', look.bright)
  map.setPaintProperty('satellite', 'raster-saturation', look.saturation)
  map.setLayoutProperty('city-lights', 'visibility', look.lights > 0 ? 'visible' : 'none')
  map.setPaintProperty('city-lights', 'raster-opacity', look.lights)
  if (sun.altitude > 0) map.setPaintProperty('relief', 'hillshade-illumination-direction', sun.azimuth)
  map.setLight({ anchor: 'map', color: css(look.lamp), intensity: 0.45, position: [1.3, sun.azimuth, Math.min(70, Math.max(25, 90 - sun.altitude))] })
  map.setSky({
    'sky-color': css(look.sky),
    'horizon-color': css(look.horizon),
    'sky-horizon-blend': 0.85,
  })
  map.getContainer().parentElement?.style.setProperty('--haze', look.haze.map(Math.round).join(' ')) // styles/map.css
}
