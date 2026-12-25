import { describe, expect, it } from 'vitest'
import type { RiskLevel } from '../services/contracts'
import { makeGrid } from '../testing/samples'
import { GRID_ID_SPAN, hasHourControl, gridCells, gridUpdates } from './riskGrid'
import { UNKNOWN_LEVEL } from './palette'

describe('heat cells', () => {
  it('draws each cell as a square, with its index after the plan’s first id as its id', () => {
    const heatmap = {
      cell_deg: 0.5,
      band_miles: 30,
      cells: [
        [-97.5, 33, -97, 33.5],
        [-97, 33, -96.5, 33.5],
      ] as [number, number, number, number][],
      hours: [],
      levels: [],
    }
    const cells = gridCells(heatmap, GRID_ID_SPAN)
    expect(cells.features.map(feature => feature.id)).toEqual([GRID_ID_SPAN, GRID_ID_SPAN + 1])
    expect(cells.features[1].geometry.coordinates).toEqual([
      [
        [-97, 33],
        [-96.5, 33],
        [-96.5, 33.5],
        [-97, 33.5],
        [-97, 33],
      ],
    ])
  })
})

describe('heat changes', () => {
  const levels: RiskLevel[][] = [
    [0, null, 3],
    [0, 1, 3],
    [2, 1, null],
  ]

  it('colours every cell for a plan’s first hour, No data included', () => {
    expect(gridUpdates(levels, null, 0)).toEqual([
      [0, 0],
      [1, UNKNOWN_LEVEL],
      [2, 3],
    ])
  })

  it('sets only the cells whose level differs between two hours', () => {
    expect(gridUpdates(levels, 0, 1)).toEqual([[1, 1]])
    expect(gridUpdates(levels, 1, 2)).toEqual([
      [0, 2],
      [2, UNKNOWN_LEVEL],
    ])
    expect(gridUpdates(levels, 2, 0)).toEqual([
      [0, 0],
      [1, UNKNOWN_LEVEL],
      [2, 3],
    ])
    expect(gridUpdates(levels, 1, 1)).toEqual([])
  })
})

describe('the slider', () => {
  it('comes with squares over more than one hour', () => {
    expect(hasHourControl(makeGrid(2))).toBe(true)
    expect(hasHourControl(makeGrid(0))).toBe(false) // no squares
    expect(hasHourControl({ ...makeGrid(2), hours: makeGrid(2).hours.slice(0, 1) })).toBe(false) // one hour
  })
})
