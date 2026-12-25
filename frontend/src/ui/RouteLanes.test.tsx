import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createCheckpointRequests } from '../core/checkpointRequests'
import { makeCheckpoint, makePlan, makeRoute } from '../testing/samples'
import { RouteLanes } from './RouteLanes'

function lanes(routes: ReturnType<typeof makeRoute>[], pinned: string | null = null) {
  const p = makePlan(routes)
  const onPin = vi.fn()
  const onPoint = vi.fn()
  const asked = vi.fn()
  const requests = createCheckpointRequests()
  requests.subscribe(asked)
  render(
    <RouteLanes plan={p} spotlight={pinned ?? p.recommendation.route_id} pinned={pinned} hour={null} requests={requests} onPoint={onPoint} onPin={onPin} />,
  )
  const buttons = screen.getAllByRole('button')
  return { onPin, onPoint, asked, buttons, rows: buttons.map(button => button.closest('li')!) }
}

const two = () => [makeRoute('B', { rank: 1 }), makeRoute('A', { rank: 2, average: 0.1 })]

describe('route lanes', () => {
  it('lists routes in rank order and marks the recommended one', () => {
    const { rows, buttons } = lanes([
      makeRoute('A', { rank: 2, miles: { high: 25 }, average: 0.1 }),
      makeRoute('C', { rank: 3, miles: { severe: 25 }, average: 0.15 }),
      makeRoute('B', { rank: 1, average: 0.03 }),
    ])
    expect(screen.getByRole('heading', { name: '3 routes, best first' })).toBeTruthy()
    expect(buttons.map(button => button.textContent?.slice(0, 1))).toEqual(['B', 'A', 'C'])
    expect(within(rows[0]).getByText('Recommended')).toBeTruthy()
    expect(screen.getAllByText('Recommended')).toHaveLength(1)
    expect(rows[0].className).toContain('is-spot')
  })

  it('says which risks a route meets, worst first, or that there are none', () => {
    const { rows } = lanes([makeRoute('B', { rank: 1 }), makeRoute('A', { rank: 2, miles: { moderate: 12.5, high: 25, severe: 1234.5 }, average: 2 })])
    const risks = (row: HTMLElement) => [...row.querySelectorAll('.risk-miles')].map(risk => risk.textContent?.replace(/, $/, ''))
    expect(risks(rows[0])).toEqual(['Low risk all the way'])
    expect(risks(rows[1])).toEqual(['1,234.5 mi Severe', '25.0 mi High', '12.5 mi Moderate'])
  })

  it('marks unsafe routes, and the recommended one as the least bad', () => {
    const { rows } = lanes([
      makeRoute('B', { rank: 1, miles: { no_travel: 12.5 }, average: 0.5 }),
      makeRoute('A', { rank: 2, miles: { no_travel: 30 }, average: 1 }),
    ])
    expect(within(rows[0]).getByText('Least bad')).toBeTruthy()
    expect(within(rows[0]).getByText('Unsafe')).toBeTruthy()
    expect(within(rows[1]).getByText('Unsafe')).toBeTruthy()
    expect(screen.queryByText('Recommended')).toBeNull()
  })

  it('shows No forecast data for a route without forecasts', () => {
    const { rows } = lanes([makeRoute('B', { rank: 1, average: 0 }), makeRoute('A', { rank: 2, average: null })])
    expect(within(rows[1]).getByText('No forecast data')).toBeTruthy()
    expect(within(rows[0]).queryByText('No forecast data')).toBeNull()
  })

  it('does not call a route without forecasts Recommended', () => {
    lanes([makeRoute('B', { rank: 1, average: null }), makeRoute('A', { rank: 2, average: null })])
    expect(screen.queryByText('Recommended')).toBeNull()
  })

  it('pins a route on click and unpins it on a second click or Escape', () => {
    const { buttons, rows, onPin } = lanes(two(), 'A')
    expect(buttons.map(button => button.getAttribute('aria-pressed'))).toEqual(['false', 'true'])
    expect(rows[1].className).toContain('is-pinned')
    fireEvent.click(buttons[0])
    fireEvent.click(buttons[1])
    fireEvent.keyDown(buttons[0], { key: 'Escape' })
    expect(onPin.mock.calls).toEqual([['B'], [null], [null]])
  })

  it('leaves Escape alone while nothing is pinned', () => {
    const { buttons, onPin } = lanes(two())
    fireEvent.keyDown(buttons[0], { key: 'Escape' })
    expect(onPin).not.toHaveBeenCalled()
  })

  it('spotlights a route while a mouse rests on it or the keyboard focuses it', () => {
    const { buttons, rows, onPoint } = lanes(two())
    fireEvent.pointerEnter(rows[1], { pointerType: 'mouse' })
    expect(onPoint).toHaveBeenLastCalledWith('hover', 'A')
    fireEvent.pointerLeave(rows[1], { pointerType: 'mouse' })
    expect(onPoint).toHaveBeenLastCalledWith('hover', null)
    fireEvent.keyDown(document.body, { key: 'Tab' }) // :focus-visible follows the last input, as in browsers
    act(() => buttons[0].focus())
    expect(onPoint).toHaveBeenLastCalledWith('focus', 'B')
    act(() => buttons[0].blur())
    expect(onPoint).toHaveBeenLastCalledWith('focus', null)
  })

  it('keeps a route spotlighted while the mouse crosses from one lane to the next', () => {
    const { rows, onPoint } = lanes(two())
    const list = rows[0].parentElement! // what lies between two lanes
    fireEvent.pointerEnter(rows[0], { pointerType: 'mouse' })
    fireEvent.pointerOut(rows[0], { pointerType: 'mouse', relatedTarget: list })
    fireEvent.pointerOut(list, { pointerType: 'mouse', relatedTarget: rows[1] })
    expect(onPoint.mock.calls).toEqual([
      ['hover', 'B'],
      ['hover', 'A'],
    ])
    fireEvent.pointerOut(rows[1], { pointerType: 'mouse', relatedTarget: document.body }) // off the list
    expect(onPoint).toHaveBeenLastCalledWith('hover', null)
  })

  it('only pins on a tap or a click: no sticky hover or click focus keeps a route spotlighted', () => {
    const { buttons, rows, onPoint, onPin } = lanes(two())
    fireEvent.pointerEnter(rows[1], { pointerType: 'touch' })
    fireEvent.mouseEnter(rows[1]) // the compatibility event a tap sends
    fireEvent.mouseDown(buttons[1])
    act(() => buttons[1].focus()) // Chrome focuses a clicked button
    fireEvent.click(buttons[1])
    expect(onPoint).not.toHaveBeenCalled()
    expect(onPin).toHaveBeenLastCalledWith('A')
  })

  it('pins the route and opens the nearest checkpoint when its strip is clicked', () => {
    const b = makeRoute('B', { rank: 1, travel: 4 * 3600 })
    b.checkpoints = [14, 15, 16, 18].map((hour, i) => makeCheckpoint({ mile: i * 25, eta: `2026-10-25T${hour}:00:00Z` }))
    const { rows, onPin, asked } = lanes([makeRoute('A', { rank: 2, average: 0.1 }), b])
    const strip = rows[0].querySelector('.strip')!
    vi.spyOn(strip, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 400, 32))
    fireEvent.click(strip, { clientX: 290 }) // 1 h 54 min into a 4 h drive
    expect(onPin).toHaveBeenLastCalledWith('B')
    expect(asked).toHaveBeenCalledWith({ route: 1, index: 2, from: null }) // B is second in the plan
  })
})
