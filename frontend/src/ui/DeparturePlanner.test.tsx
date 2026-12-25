import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { MS_PER_HOUR } from '../core/outlook'
import { makeCheckpoint, makeGrid, makePlan, makeRoute } from '../testing/samples'
import { DeparturePlanner } from './DeparturePlanner'

/** An hour's drive through one square that is High for the first three hours. */
function windyMorning() {
  const map = makeGrid(1)
  map.levels = map.hours.map((_, h) => [h < 3 ? 2 : 0])
  const a = makeRoute('A', { rank: 1, travel: 3600 })
  a.checkpoints = [makeCheckpoint({ lon: -96.8, lat: 33.2, eta: map.hours[0], covered_miles: 60, level: 2 })]
  return makePlan([a], { heatmap: map })
}

it('opens on the soonest departure that avoids the weather, and plans for it', () => {
  const onLeaveAt = vi.fn()
  const trip = windyMorning()
  render(<DeparturePlanner plan={trip} busy={false} onLeaveAt={onLeaveAt} />)
  expect(screen.getByText('Waiting 3 hours avoids all 60 mi of High weather.')).toBeTruthy()
  const slider = screen.getByRole<HTMLInputElement>('slider', { name: 'Departure' })
  expect(slider.value).toBe('3')
  fireEvent.click(screen.getByRole('button', { name: 'Plan for this time' }))
  expect(onLeaveAt).toHaveBeenCalledWith(Date.parse(trip.departure) + 3 * MS_PER_HOUR)
  fireEvent.change(slider, { target: { value: '0' } })
  expect(screen.queryByRole('button', { name: 'Plan for this time' })).toBeNull() // that is the plan shown
  expect(slider.getAttribute('aria-valuetext')).toContain('60.0 miles High')
})

it('says so when the planned time is already calm', () => {
  const trip = windyMorning()
  trip.routes[0].checkpoints[0].level = 0
  render(<DeparturePlanner plan={{ ...trip, heatmap: makeGrid(1) }} busy={false} onLeaveAt={() => {}} />)
  expect(screen.getByText('Leaving as planned, Route A meets Low risk all the way.')).toBeTruthy()
  expect(screen.queryByRole('slider')).toBeNull()
})
