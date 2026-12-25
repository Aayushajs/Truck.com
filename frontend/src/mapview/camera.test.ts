import { describe, expect, it } from 'vitest'
import { fitTilted } from './camera'
import type { LonLat } from './polyline'

const MAP = { width: 900, height: 700, room: { top: 50, right: 90, bottom: 60, left: 70 }, maxZoom: 10 }
const TALL: LonLat[] = [[-111, 45.7], [-108, 45.7], [-105, 42.8], [-105, 39.7]]

/** Where a point lands on the map, in px from its top left. */
function onScreen([lon, lat]: LonLat, { center, zoom }: { center: LonLat; zoom: number }, pitch: number, bearing: number): LonLat {
  const world = 512 * 2 ** zoom
  const y = (l: number) => 0.5 - Math.asinh(Math.tan((l * Math.PI) / 180)) / (2 * Math.PI)
  const east = ((lon - center[0]) / 360) * world
  const south = (y(lat) - y(center[1])) * world
  const [turn, tilt] = [(bearing * Math.PI) / 180, (pitch * Math.PI) / 180]
  const right = east * Math.cos(turn) + south * Math.sin(turn)
  const near = south * Math.cos(turn) - east * Math.sin(turn)
  const scale = 1050 / (1050 - near * Math.sin(tilt))
  return [450 + right * scale, 350 + near * Math.cos(tilt) * scale]
}

describe('fitTilted', () => {
  it.each([[0, 0], [50, -14], [60, 120]])('keeps every point in the free part, touching its edges (pitch %i, bearing %i)', (pitch, bearing) => {
    const camera = fitTilted(TALL, { ...MAP, pitch, bearing })
    const at = TALL.map(point => onScreen(point, camera, pitch, bearing))
    const xs = at.map(p => p[0])
    const ys = at.map(p => p[1])
    expect(Math.min(...xs)).toBeGreaterThan(69)
    expect(Math.max(...xs)).toBeLessThan(811)
    expect(Math.min(...ys)).toBeGreaterThan(49)
    expect(Math.max(...ys)).toBeLessThan(641)
    const slack = Math.min(740 - (Math.max(...xs) - Math.min(...xs)), 590 - (Math.max(...ys) - Math.min(...ys)))
    expect(slack).toBeLessThan(4)
  })

  it('stops at the closest zoom allowed for a short trip', () => {
    expect(fitTilted([[-100, 40], [-100.01, 40.01]], { ...MAP, pitch: 50, bearing: 0 }).zoom).toBe(10)
  })
})
