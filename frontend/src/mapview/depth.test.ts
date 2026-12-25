import { describe, expect, it } from 'vitest'
import type { RiskLevel } from '../services/contracts'
import { makeCheckpoint, makeGrid, makeRoute } from '../testing/samples'
import { growTowers, towerFeatures, towersAt, truckBodies } from './depth'
import { truckPath } from './truckMotion'

describe('risk towers', () => {
  const LEVELS: RiskLevel[] = [null, 0, 1, 2, 3, 4]

  it('stand taller the worse the risk, and not at all for Low or No data', () => {
    const { features } = towerFeatures(makeGrid(LEVELS.length), towersAt(LEVELS))
    const caps = features.filter(tower => tower.properties.part === 'cap')
    const shafts = features.filter(tower => tower.properties.part === 'shaft')
    expect(caps.map(tower => tower.properties.lvl)).toEqual([1, 2, 3, 4])
    expect(shafts.map(tower => tower.properties.lvl)).toEqual([1, 2, 3, 4])
    const heights = caps.map(tower => tower.properties.height)
    expect(heights[0]).toBeGreaterThan(0)
    expect(heights).toEqual([...new Set(heights)].sort((a, b) => a - b))
  })

  it('stand inside their own square', () => {
    const map = makeGrid(1)
    const [west, south, east, north] = map.cells[0]
    const [ring] = towerFeatures(map, towersAt([3])).features[0].geometry.coordinates
    for (const [lon, lat] of ring) {
      expect(lon > west && lon < east && lat > south && lat < north).toBe(true)
    }
    expect(ring.at(-1)).toEqual(ring[0])
  })

  it('rise to their height over a few frames', () => {
    const goal = towersAt([4]).heights[0]
    const first = growTowers(towersAt([0]), [4], 16)
    expect(first.settled).toBe(false)
    expect(first.towers.levels[0]).toBe(4) // in the new colour from the ground up
    expect(first.towers.heights[0]).toBeGreaterThan(0)
    expect(first.towers.heights[0]).toBeLessThan(goal)
    const later = growTowers(first.towers, [4], 5_000)
    expect(later.settled).toBe(true)
    expect(later.towers.heights[0]).toBe(goal)
  })

  it('keep their colour while they sink, until they are gone', () => {
    for (const calm of [0, null] as const) {
      const full = towersAt([3])
      const sinking = growTowers(full, [calm], 50)
      expect(sinking.settled).toBe(false)
      expect(sinking.towers.levels[0]).toBe(3)
      expect(sinking.towers.heights[0]).toBeLessThan(full.heights[0])
      expect(towerFeatures(makeGrid(1), sinking.towers).features[0].properties.lvl).toBe(3)
      const gone = growTowers(sinking.towers, [calm], 5_000)
      expect(gone.settled).toBe(true)
      expect(towerFeatures(makeGrid(1), gone.towers).features).toEqual([])
    }
  })

  it('take the new colour at once when the risk changes but stays above Low', () => {
    expect(growTowers(towersAt([4]), [1], 16).towers.levels[0]).toBe(1)
  })
})

describe('solid trucks', () => {
  const START = Date.parse('2026-10-25T14:00:00Z')
  const HOUR = 3_600_000

  /** Three routes from one start: A west, B east, C north. Each drives for 10 hours. */
  function tracks() {
    const ends = { A: [-107, 35], B: [-87, 35], C: [-97, 42] } as const
    return (['A', 'B', 'C'] as const).map((id, i) => {
      const r = makeRoute(id, { rank: [2, 1, 3][i] })
      r.geometry = [[-97, 35], [...ends[id]]]
      r.checkpoints = [makeCheckpoint({ mile: 0 }), makeCheckpoint({ mile: r.distance_miles, eta: new Date(START + 10 * HOUR).toISOString() })]
      return truckPath(r)
    })
  }
  const letters = (time: number, first: string | null, zoom = 5) =>
    truckBodies(tracks(), time, zoom, first).features.flatMap(({ properties: p }) => (p.part === 'letter' ? [p.rid] : []))

  it('are drawn once where they share a place: the best ranked, or the route pointed at', () => {
    expect(letters(START, null)).toEqual(['B'])
    expect(letters(START, 'C')).toEqual(['C'])
  })

  it('are all drawn once they have parted', () => {
    expect(letters(START + 5 * HOUR, null)).toEqual(['B', 'A', 'C'])
  })

  it('keep their route’s id, which lights and dims them', () => {
    const { features } = truckBodies(tracks(), START, 5, 'C')
    expect(new Set(features.map(feature => feature.id))).toEqual(new Set([2]))
  })

  it('shrink on the ground as the map zooms in, to hold their size on the screen', () => {
    const height = (zoom: number) =>
      Math.max(...truckBodies(tracks(), START, zoom, null).features.map(({ properties: p }) => (p.part === 'letter' ? 0 : p.top)))
    expect(height(6)).toBeCloseTo(height(5) / 2, 6)
  })
})
