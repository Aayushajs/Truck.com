import { act, createEvent, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type PlaceOption, searchPlaces } from '../services/placeSearch'
import { PlaceInput, SEARCH_DELAY_MS } from './PlaceInput'

vi.mock('../services/placeSearch', () => ({ searchPlaces: vi.fn() }))
const lookup = vi.mocked(searchPlaces)
const places = (...names: string[]): PlaceOption[] => names.map(name => ({ name, also: [] }))

function PlaceHost({ initial = '' }: { initial?: string }) {
  const [value, setValue] = useState(initial)
  return (
    <>
      <label htmlFor="origin">From</label>
      <PlaceInput id="origin" name="origin" className="input" placeholder="City" value={value} onChange={setValue} />
    </>
  )
}

const field = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'From' })
const type = (text: string) => fireEvent.change(field(), { target: { value: text } })
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const options = () => screen.queryAllByRole('option').map(option => option.textContent)

/** Presses a key in the field; true if the field kept the key's default action (Enter sends the form). */
function press(key: string): boolean {
  const event = createEvent.keyDown(field(), { key })
  fireEvent(field(), event)
  return !event.defaultPrevented
}

beforeEach(() => {
  vi.useFakeTimers()
  lookup.mockReset()
})
afterEach(() => vi.useRealTimers())

