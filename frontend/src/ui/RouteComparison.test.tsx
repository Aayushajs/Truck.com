import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { explainRanking } from '../core/rankReason'
import { makePlan, makeRoute } from '../testing/samples'
import { RouteComparison } from './RouteComparison'

function compare(routes: ReturnType<typeof makeRoute>[]) {
  const p = makePlan(routes)
  render(<RouteComparison plan={p} why={explainRanking(p.routes)} />)
}

/** A measure's cells, in the order of the columns. */
function cells(measure: string): HTMLTableCellElement[] {
  const row = [...document.querySelectorAll('tbody tr')].find(tr => tr.querySelector('th')?.textContent?.startsWith(measure))
  return [...row!.querySelectorAll('td')]
}
const values = (measure: string) => cells(measure).map(cell => cell.textContent)
const decided = () => [...document.querySelectorAll('.is-decided th')].map(th => th.textContent)

describe('route comparison', () => {
  it('puts the routes in rank order and marks the row that decided', () => {
    compare([
      makeRoute('A', { rank: 2, miles: { high: 25 }, average: 0.1 }),
      makeRoute('C', { rank: 3, miles: { severe: 25 }, average: 0.15 }),
      makeRoute('B', { rank: 1, average: 0.03 }),
    ])
    expect(screen.getAllByRole('columnheader').map(th => th.querySelector('.visually-hidden')?.textContent).filter(Boolean)).toEqual([
      'Route B',
      'Route A',
      'Route C',
    ])
    expect(document.querySelector('.plate-rec')?.textContent).toBe('B')
    expect(decided()).toEqual(['High miles (decided the ranking)'])
    expect(screen.getByText(/marked row put Route B ahead of Route A/)).toBeTruthy()
    expect(values('High miles')).toEqual(['0', '25.0', '0'])
    expect(cells('High miles').map(cell => cell.className)).toEqual(['is-quiet', 'is-level-2', 'is-quiet'])
    expect(values('Average risk')).toEqual(['0.03', '0.10', '0.15'])
  })

  it('lists the ranking measures in the order they are compared', () => {
    compare([makeRoute('B', { rank: 1 }), makeRoute('A', { rank: 2, average: 0.1 })])
    const ranking = [...document.querySelectorAll('tbody:not(.compare-other) th')].map(th => th.firstChild?.textContent)
    expect(ranking).toEqual(['No Travel miles', 'Severe miles', 'High miles', 'Average risk', 'Drive time'])
  })

  it('shows No data for a route without forecasts, not zeros', () => {
    compare([makeRoute('B', { rank: 1, average: 0 }), makeRoute('A', { rank: 2, average: null, miles: { low: 0, no_data: 812.6 } })])
    for (const measure of ['No Travel miles', 'Severe miles', 'High miles', 'Average risk', 'Moderate miles']) {
      expect(values(measure)[1]).toBe('No data')
    }
    expect(values('No data miles')).toEqual(['0', '812.6'])
  })

  it('marks no row when no route has forecasts', () => {
    compare([makeRoute('B', { rank: 1, average: null }), makeRoute('A', { rank: 2, average: null })])
    expect(decided()).toEqual([]) // no why, so nothing is marked
    expect(screen.queryByText(/marked row/)).toBeNull()
  })

  it('shows 1,000 miles or more as whole miles, so the columns hold', () => {
    compare([makeRoute('B', { rank: 1, miles: { severe: 1234.5 }, average: 2.4 })])
    expect(values('Severe miles')).toEqual(['1,235'])
  })

  it('does not speak of a ranking when there is one route', () => {
    compare([makeRoute('B', { rank: 1 })])
    expect(screen.getByRole('heading', { name: 'Route B in numbers' })).toBeTruthy()
    expect(screen.queryByText(/rank|Compared/)).toBeNull()
  })
})
