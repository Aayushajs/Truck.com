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

