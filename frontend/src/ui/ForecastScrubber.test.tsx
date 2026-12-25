import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type HourSignal, makeHourSignal } from '../core/hourSignal'
import { makeGrid } from '../testing/samples'
import { ForecastScrubber, PLAY_STEP_MS, RIDE_STEP_MS } from './ForecastScrubber'

const slider = () => screen.getByRole<HTMLInputElement>('slider', { name: 'Forecast hour' })
const shown = (selector: string) => document.querySelector(selector)?.textContent

describe('heatmap slider', () => {
  it('shows the forecast hour at departure, then each hour it moves to', () => {
    const hour = makeHourSignal()
    render(<ForecastScrubber heatmap={makeGrid()} hour={hour} />)
    expect([shown('.heat-time'), shown('.heat-offset')]).toEqual(['Sun, 9:00 AM CDT', 'near departure'])
    expect(slider().getAttribute('aria-valuetext')).toBe('Sunday, 9:00 AM CDT, the forecast hour nearest departure')

    fireEvent.change(slider(), { target: { value: '7' } })
    expect(hour.get()).toBe(7)
    expect([shown('.heat-time'), shown('.heat-offset')]).toEqual(['Sun, 4:00 PM CDT', '+7 h'])
    expect(slider().getAttribute('aria-valuetext')).toBe('Sunday, 4:00 PM CDT, 7 hours after departure')
    // The chart behind the slider marks the same hour.
    const marked = [...document.querySelectorAll<HTMLElement>('.outlook-hour.is-current')].map(bar => parseFloat(bar.style.left))
    expect(marked).toEqual([expect.closeTo((7 / 48) * 100)])

    fireEvent.change(slider(), { target: { value: '1' } })
    expect(slider().getAttribute('aria-valuetext')).toBe('Sunday, 10:00 AM CDT, 1 hour after departure')
  })

  it('follows the hour store, as when a new plan sets it back to departure', () => {
    const hour = makeHourSignal()
    hour.set(30)
    render(<ForecastScrubber heatmap={makeGrid()} hour={hour} />)
    expect(slider().value).toBe('30')
    expect(shown('.heat-time')).toBe('Mon, 3:00 PM CDT')
    act(() => hour.set(0))
    expect(slider().value).toBe('0')
  })

  it('goes back to its hour when a touch on it turns out to be a page scroll', () => {
    const hour = makeHourSignal()
    render(<ForecastScrubber heatmap={makeGrid()} hour={hour} />)
    // Android Chrome: the thumb jumps to the finger, then the browser takes the touch for a scroll.
    fireEvent.pointerDown(slider(), { pointerType: 'touch' })
    fireEvent.change(slider(), { target: { value: '40' } })
    fireEvent.pointerCancel(slider(), { pointerType: 'touch' })
    expect(hour.get()).toBe(0)
    // A sideways drag ends normally and keeps its hour.
    fireEvent.pointerDown(slider(), { pointerType: 'touch' })
    fireEvent.change(slider(), { target: { value: '18' } })
    fireEvent.pointerUp(slider(), { pointerType: 'touch' })
    expect(hour.get()).toBe(18)
  })

  it('marks every 6 hours and labels every 12', () => {
    render(<ForecastScrubber heatmap={makeGrid()} hour={makeHourSignal()} />)
    expect(document.querySelectorAll('.heat-tick')).toHaveLength(9)
    expect([...document.querySelectorAll('.heat-tick-label')].map(label => label.textContent)).toEqual([
      '+0 h',
      '+12 h',
      '+24 h',
      '+36 h',
      '+48 h',
    ])
  })
})

describe('playing the forecast', () => {
  afterEach(() => vi.useRealTimers())

  function Riding({ hour, onRide }: { hour: HourSignal; onRide: (riding: boolean) => void }) {
    const [riding, setRiding] = useState(false)
    const ride = (next: boolean) => {
      onRide(next)
      setRiding(next)
    }
    return <ForecastScrubber heatmap={makeGrid()} hour={hour} riding={riding} onRide={ride} />
  }
  const setUp = () => {
    vi.useFakeTimers()
    const hour = makeHourSignal()
    const onRide = vi.fn()
    render(<Riding hour={hour} onRide={onRide} />)
    return { hour, onRide }
  }
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms))
  const button = (name: string) => screen.getByRole('button', { name })

  it('moves an hour a step, and pauses', () => {
    const { hour } = setUp()
    fireEvent.click(button('Play the forecast'))
    wait(PLAY_STEP_MS * 3)
    expect([hour.get(), hour.pace()]).toEqual([3, PLAY_STEP_MS])
    fireEvent.click(button('Pause the forecast'))
    wait(PLAY_STEP_MS * 3)
    expect(hour.get()).toBe(3)
  })

  it('stops at the last hour, and plays from departure again', () => {
    const { hour } = setUp()
    act(() => hour.set(47))
    fireEvent.click(button('Play the forecast'))
    wait(PLAY_STEP_MS * 5)
    expect(hour.get()).toBe(48)
    fireEvent.click(button('Play the forecast'))
    expect(hour.get()).toBe(0)
  })

  it('stops when the slider is moved by hand', () => {
    const { hour } = setUp()
    fireEvent.click(button('Play the forecast'))
    fireEvent.change(slider(), { target: { value: '20' } })
    wait(PLAY_STEP_MS * 3)
    expect([hour.get(), hour.pace()]).toEqual([20, 0])
    expect(button('Play the forecast')).toBeTruthy()
  })

  it('starts the drive when riding along, at a slower step', () => {
    const { hour, onRide } = setUp()
    expect(RIDE_STEP_MS).toBeGreaterThan(PLAY_STEP_MS)
    fireEvent.click(button('Ride along'))
    expect(onRide).toHaveBeenLastCalledWith(true)
    expect(button('Ride along').getAttribute('aria-pressed')).toBe('true')
    expect(button('Pause the forecast')).toBeTruthy() // it plays
    wait(RIDE_STEP_MS - 1)
    expect(hour.get()).toBe(0)
    wait(1)
    expect([hour.get(), hour.pace()]).toEqual([1, RIDE_STEP_MS])
  })

  it('ends the ride, and stops, once the truck has arrived', () => {
    vi.useFakeTimers()
    const hour = makeHourSignal()
    const onRide = vi.fn()
    render(<ForecastScrubber heatmap={makeGrid()} hour={hour} riding onRide={onRide} rideEnd={2} />)
    fireEvent.click(button('Play the forecast'))
    wait(RIDE_STEP_MS * 2)
    expect(onRide).not.toHaveBeenCalled() // still rolling in
    wait(RIDE_STEP_MS * 3)
    expect(onRide.mock.calls).toEqual([[false]])
    expect(hour.get()).toBe(2)
    expect(button('Play the forecast')).toBeTruthy()
  })

  it('stops the forecast when the ride ends, from here or from the map', () => {
    const { hour, onRide } = setUp()
    fireEvent.click(button('Ride along'))
    fireEvent.click(button('Ride along'))
    expect(onRide).toHaveBeenLastCalledWith(false)
    wait(RIDE_STEP_MS * 2)
    expect(hour.get()).toBe(0)
    expect(button('Play the forecast')).toBeTruthy()
  })

  it('has no ride without a map to ride on', () => {
    render(<ForecastScrubber heatmap={makeGrid()} hour={makeHourSignal()} />)
    expect(screen.queryByRole('button', { name: 'Ride along' })).toBeNull()
  })
})
