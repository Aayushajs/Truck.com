/** Where the tilted map must stand for every route to be in view. MapLibre fits bounds as if from straight
 * above, which leaves a tilted map too far away or cuts off the near end. */

import { type LonLat, DEG_TO_RAD } from './polyline'

export interface Room {
  top: number
  right: number
  bottom: number
  left: number
}

export interface Camera {
  center: LonLat
  zoom: number
}

const TILE_PX = 512
const EYE = 1.5 // the camera's distance in map heights: MapLibre's 36.87° field of view
const MIN_ZOOM = 2
const ZOOM_STEPS = 14 // halvings of the zoom range: to about a thousandth of a level
const CENTRE_STEPS = 10

/** The closest camera at this `pitch` and `bearing` that keeps all `points` inside a `width` x `height` map
 * with `room` left free around them, centred there. */
export function fitTilted(
  points: LonLat[],
  { width, height, room, pitch, bearing, maxZoom }: { width: number; height: number; room: Room; pitch: number; bearing: number; maxZoom: number },
): Camera {
  const turn = bearing * DEG_TO_RAD
  const tilt = pitch * DEG_TO_RAD
  const eye = EYE * height
  // On the ground, turned to the bearing: x to the right, y toward the viewer, as shares of the world.
  const ground = points.map(point => {
    const [x, y] = mercator(point)
    return [x * Math.cos(turn) + y * Math.sin(turn), y * Math.cos(turn) - x * Math.sin(turn)]
  })
  const freeX = width - room.left - room.right
  const freeY = height - room.top - room.bottom
  const middle = [(room.left - room.right) / 2, (room.top - room.bottom) / 2] // of the free part, from the map's

  /** The centre that puts the points in the middle at this zoom, or null if they don't fit. */
  const centred = (zoom: number): number[] | null => {
    const world = TILE_PX * 2 ** zoom
    const extent = (axis: 0 | 1) => (Math.min(...ground.map(p => p[axis])) + Math.max(...ground.map(p => p[axis]))) / 2
    const centre = [extent(0), extent(1)]
    let fits = false
    for (let i = 0; i < CENTRE_STEPS; i++) {
      let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity]
      for (const [gx, gy] of ground) {
        const x = (gx - centre[0]) * world
        const y = (gy - centre[1]) * world
        const distance = eye - y * Math.sin(tilt)
        if (distance < eye * 0.1) return null // beside or behind the camera
        const scale = eye / distance
        left = Math.min(left, x * scale)
        right = Math.max(right, x * scale)
        top = Math.min(top, y * Math.cos(tilt) * scale)
        bottom = Math.max(bottom, y * Math.cos(tilt) * scale)
      }
      fits = right - left <= freeX && bottom - top <= freeY
      centre[0] += ((left + right) / 2 - middle[0]) / world
      centre[1] += ((top + bottom) / 2 - middle[1]) / (world * Math.cos(tilt))
    }
    return fits ? centre : null
  }

  let [low, high] = [MIN_ZOOM, maxZoom]
  let best = centred(maxZoom)
  if (best) low = maxZoom
  else {
    for (let i = 0; i < ZOOM_STEPS; i++) {
      const zoom = (low + high) / 2
      const centre = centred(zoom)
      if (centre) {
        best = centre
        low = zoom
      } else high = zoom
    }
  }
  best ??= centred(MIN_ZOOM) ?? ground[0]
  const [x, y] = best
  return { center: lngLat([x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)]), zoom: low }
}

function mercator([lon, lat]: LonLat): LonLat {
  const sine = Math.sin(lat * DEG_TO_RAD)
  return [(lon + 180) / 360, 0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)]
}

function lngLat([x, y]: LonLat): LonLat {
  return [x * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / DEG_TO_RAD]
}
